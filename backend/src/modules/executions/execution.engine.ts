import { AppError } from "../../common/errors/AppError.js";
import { validateWorkflow } from "../workflows/workflow.validator.js";
import type { WorkflowDefinition, WorkflowNode, WorkflowEdge, HttpNode, TransformNode, ConditionNode, Branch } from "../workflows/workflow.schemas.js";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export const RUN_LIMITS = {
    deadlineMs: 30_000,
    responseBytes: 64 * 1024,
    valueBytes: 72 * 1024,
    concurrent: 4,
    perOwner: 1
} as const;

export class NodeFailure extends Error {
    constructor(readonly code: string, message: string, readonly retryAfterMs?: number) { super(message); }
}

export interface ExecutionContext {
    readonly executionId: string;
    readonly signal: AbortSignal;
}
export type HttpHandler = (config: HttpNode["config"], context: ExecutionContext) => Promise<Json>;
type HandlerResult = { output: Json; branch?: Branch };
export type NodeHandler<Node extends WorkflowNode> =
    (node: Node, input: Json, context: ExecutionContext) => HandlerResult | Promise<HandlerResult>;
type HandlerRegistry = {
    [Type in WorkflowNode["type"]]: NodeHandler<Extract<WorkflowNode, { type: Type }>>;
};

export interface ExecutableGraph {
    readonly snapshot: WorkflowDefinition;
    readonly nodes: ReadonlyMap<string, WorkflowNode>;
    readonly outgoing: ReadonlyMap<string, readonly WorkflowEdge[]>;
    readonly triggerId: string;
}

export function executableGraph(input: unknown): ExecutableGraph {
    const result = validateWorkflow(input);
    if (!result.valid) {
        throw new AppError(422, "INVALID_WORKFLOW", "Workflow validation failed", result.errors);
    }
    const snapshot = result.definition;
    const nodes = new Map(snapshot.nodes.map(node => [node.id, node]));
    const outgoing = new Map(snapshot.nodes.map(node => [node.id, [] as WorkflowEdge[]]));
    for (const edge of snapshot.edges) outgoing.get(edge.source)!.push(edge);
    return { snapshot, nodes, outgoing, triggerId: snapshot.nodes.find(node => node.type === "trigger")!.id };
}

// Configuration validation excludes reserved properties. Check again when reading
// data, and require an own JSON data property instead of invoking accessors.
function readField(input: Json, field: string): Json {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
        throw new NodeFailure("INVALID_NODE_INPUT", "Expected a JSON object");
    }
    if (["__proto__", "prototype", "constructor"].includes(field)) {
        throw new NodeFailure("INVALID_NODE_INPUT", "Reserved property name");
    }
    const property = Object.getOwnPropertyDescriptor(input, field);
    if (!property) throw new NodeFailure("MISSING_FIELD", "A configured input field is missing");
    if (!("value" in property) || property.value === undefined) {
        throw new NodeFailure("INVALID_NODE_INPUT", "Expected a JSON data property");
    }
    return property.value as Json;
}

function selectFields(node: TransformNode, input: Json): Json {
    return Object.fromEntries(node.config.fields.map(field => [field, structuredClone(readField(input, field))]));
}

function conditionMatches(node: ConditionNode, input: Json): boolean {
    const left = readField(input, node.config.field);
    const right = node.config.value;
    if ((left !== null && typeof left === "object") ||
        (left === null) !== (right === null) || typeof left !== typeof right) {
        throw new NodeFailure("INVALID_COMPARISON", "Comparison requires compatible scalar values");
    }
    if (typeof left === "number" && !Number.isFinite(left)) {
        throw new NodeFailure("INVALID_COMPARISON", "Comparison requires finite numbers");
    }
    const operator = node.config.operator;
    if (operator === "eq") return left === right;
    if (operator === "neq") return left !== right;
    if (typeof left !== "number" || typeof right !== "number") {
        throw new NodeFailure("INVALID_COMPARISON", "Ordered comparison requires numbers");
    }
    switch (operator) {
        case "gt": return left > right;
        case "gte": return left >= right;
        case "lt": return left < right;
        case "lte": return left <= right;
    }
}

function descendants(graph: ExecutableGraph, root: string): string[] {
    const ids: string[] = [];
    const pending = [root];
    // The validated graph has no joins or cycles, so each subtree is disjoint.
    while (pending.length) {
        const id = pending.pop()!;
        ids.push(id);
        for (const edge of graph.outgoing.get(id)!) pending.push(edge.target);
    }
    return ids;
}

export type RunError = { code: string; message: string; nodeId: string };
export type ExecutionJournal = {
    retry?(nodeId: string, error: RunError, minimumDelay?: number): Promise<boolean>;
    start(nodeId: string, input: Json): Promise<void>;
    fail(nodeId: string, error: RunError): Promise<void>;
} & ({
    checkpoint(nodeId: string, output: Json, next: string | null, skipped: string[]): Promise<void>;
} | {
    complete(nodeId: string, output: Json): Promise<void>;
    skip(nodeIds: readonly string[]): Promise<void>;
});
export type RunOutcome = { status: "COMPLETED"; output: Json } | { status: "FAILED"; error: RunError };

export async function executeGraph(graph: ExecutableGraph, context: ExecutionContext,
    http: HttpHandler, journal: ExecutionJournal, resume?: { nodeId: string; input: Json }): Promise<RunOutcome> {
    const handlers: HandlerRegistry = {
        trigger: () => ({ output: null }),
        http: async (node, _input, ctx) => ({ output: await http(node.config, ctx) }),
        transform: (node, input) => ({ output: selectFields(node, input) }),
        condition: (node, input) => ({ output: input, branch: conditionMatches(node, input) ? "true" : "false" }),
        output: (node, input) => ({ output: { message: node.config.message, data: input } })
    };
    let data: Json = resume?.input ?? null;
    let node = graph.nodes.get(resume?.nodeId ?? graph.triggerId)!;
    const visited = new Set<string>();
    while (true) {
        await journal.start(node.id, data);
        let result: HandlerResult;
        let next: WorkflowNode | undefined;
        let skipped: string[] = [];
        try {
            if (visited.has(node.id) || visited.size >= graph.nodes.size) {
                throw new NodeFailure("INVALID_EXECUTION_PATH", "Execution path exceeded graph bounds");
            }
            visited.add(node.id);
            if (context.signal.aborted) throw new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded");
            switch (node.type) {
                case "trigger": result = await handlers.trigger(node, data, context); break;
                case "http": result = await handlers.http(node, data, context); break;
                case "transform": result = await handlers.transform(node, data, context); break;
                case "condition": result = await handlers.condition(node, data, context); break;
                case "output": result = await handlers.output(node, data, context); break;
            }
            if (context.signal.aborted) throw new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded");
            if (Buffer.byteLength(JSON.stringify(result.output)) > RUN_LIMITS.valueBytes) {
                throw new NodeFailure("PAYLOAD_LIMIT", "Node output exceeds the allowed size");
            }
            if (node.type !== "output") {
                const edges = graph.outgoing.get(node.id)!;
                const selected = edges.find(edge => edge.branch === result.branch);
                next = selected && graph.nodes.get(selected.target);
                if (!next || visited.has(next.id)) {
                    throw new NodeFailure("INVALID_EXECUTION_PATH", "Selected successor is invalid");
                }
                if (node.type === "condition") {
                    const unselected = edges.find(edge => edge.branch !== result.branch)!;
                    skipped = descendants(graph, unselected.target);
                }
            }
        } catch (cause) {
            const failure = context.signal.aborted ? new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded") :
                cause instanceof NodeFailure ? cause : new NodeFailure("NODE_FAILED", "Node execution failed");
            const error = { code: failure.code, message: failure.message, nodeId: node.id };
            if (node.type === "http" && await journal.retry?.(node.id, error, failure.retryAfterMs)) {
                visited.delete(node.id);
                continue;
            }
            await journal.fail(node.id, error);
            return { status: "FAILED", error };
        }
        if ("checkpoint" in journal) await journal.checkpoint(node.id, result.output, next?.id ?? null, skipped);
        else {
            await journal.complete(node.id, result.output);
            if (skipped.length) await journal.skip(skipped);
        }
        data = result.output;
        if (node.type === "output") return { status: "COMPLETED", output: data };
        node = next!;
    }
}
