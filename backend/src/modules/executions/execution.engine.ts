import { AppError } from "../../common/errors/AppError.js";
import { validateWorkflow } from "../workflows/workflow.validator.js";
import type { WorkflowDefinition, WorkflowNode, HttpNode } from "../workflows/workflow.schemas.js";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export const RUN_LIMITS = {
    deadlineMs: 30_000,
    responseBytes: 64 * 1024,
    valueBytes: 72 * 1024,
    concurrent: 4,
    perOwner: 1
} as const;

export class NodeFailure extends Error {
    constructor(readonly code: string, message: string) { super(message); }
}

export interface ExecutionContext {
    readonly executionId: string;
    readonly signal: AbortSignal;
}
export type HttpHandler = (config: HttpNode["config"], context: ExecutionContext) => Promise<Json>;
type SupportedNode = Extract<WorkflowNode, { type: "trigger" | "http" | "output" }>;
export type NodeHandler<Node extends SupportedNode> =
    (node: Node, input: Json, context: ExecutionContext) => Json | Promise<Json>;
type HandlerRegistry = {
    [Type in SupportedNode["type"]]: NodeHandler<Extract<SupportedNode, { type: Type }>>;
};

export interface ExecutableGraph {
    readonly snapshot: WorkflowDefinition;
    readonly order: readonly SupportedNode[];
}

export function executableGraph(input: unknown): ExecutableGraph {
    const result = validateWorkflow(input);
    if (!result.valid) {
        throw new AppError(422, "INVALID_WORKFLOW", "Workflow validation failed", result.errors);
    }
    const snapshot = result.definition;
    const unsupported = snapshot.nodes.filter(node => node.type === "transform" || node.type === "condition");
    if (unsupported.length) {
        throw new AppError(422, "UNSUPPORTED_NODE_TYPE", "Transform and condition execution arrive in Module 11",
            unsupported.map(node => ({ code: "UNSUPPORTED_NODE_TYPE", message: "Node handler is unavailable", nodeId: node.id })));
    }
    const nodes = new Map(snapshot.nodes.map(node => [node.id, node]));
    const next = new Map(snapshot.edges.map(edge => [edge.source, edge.target]));
    const order: SupportedNode[] = [];
    let current: WorkflowNode | undefined = snapshot.nodes.find(node => node.type === "trigger");
    while (current) {
        if (current.type === "transform" || current.type === "condition" || order.length >= nodes.size) {
            throw new Error("Invalid executable graph");
        }
        order.push(current);
        if (current.type === "output") break;
        current = nodes.get(next.get(current.id) ?? "");
    }
    if (order.length !== nodes.size || order.at(-1)?.type !== "output") throw new Error("Invalid executable path");
    return { snapshot, order };
}

export type RunError = { code: string; message: string; nodeId: string };
export interface ExecutionJournal {
    start(nodeId: string, input: Json): Promise<void>;
    complete(nodeId: string, output: Json): Promise<void>;
    fail(nodeId: string, error: RunError): Promise<void>;
}
export type RunOutcome = { status: "COMPLETED"; output: Json } | { status: "FAILED"; error: RunError };

export async function executeGraph(graph: ExecutableGraph, context: ExecutionContext,
    http: HttpHandler, journal: ExecutionJournal): Promise<RunOutcome> {
    const handlers: HandlerRegistry = {
        trigger: () => null,
        http: (node, _input, ctx) => http(node.config, ctx),
        output: (node, input) => ({ message: node.config.message, data: input })
    };
    let data: Json = null;
    for (const node of graph.order) {
        await journal.start(node.id, data);
        let output: Json;
        try {
            if (context.signal.aborted) throw new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded");
            switch (node.type) {
                case "trigger": output = await handlers.trigger(node, data, context); break;
                case "http": output = await handlers.http(node, data, context); break;
                case "output": output = await handlers.output(node, data, context); break;
            }
            if (context.signal.aborted) throw new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded");
            if (Buffer.byteLength(JSON.stringify(output)) > RUN_LIMITS.valueBytes) {
                throw new NodeFailure("PAYLOAD_LIMIT", "Node output exceeds the allowed size");
            }
        } catch (cause) {
            const failure = context.signal.aborted ? new NodeFailure("RUN_TIMEOUT", "Execution deadline exceeded") :
                cause instanceof NodeFailure ? cause : new NodeFailure("NODE_FAILED", "Node execution failed");
            const error = { code: failure.code, message: failure.message, nodeId: node.id };
            await journal.fail(node.id, error);
            return { status: "FAILED", error };
        }
        await journal.complete(node.id, output);
        data = output;
    }
    return { status: "COMPLETED", output: data };
}
