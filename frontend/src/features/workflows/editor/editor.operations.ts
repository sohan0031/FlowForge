import {
    WORKFLOW_LIMITS,
    draftWorkflowNodeSchema,
    workflowEdgeSchema
} from "../workflow.definition.ts";

import type {
    DraftWorkflowDefinition,
    DraftWorkflowNode
} from "../workflow.definition.ts";

import { createDraftNode } from "./editor.model.ts";

import type { WorkflowNodeType } from "./editor.model.ts";


type Position = DraftWorkflowNode["position"];


export interface GraphConnection {
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
}


export class EditorRuleError extends Error {

    constructor(message: string) {

        super(message);

        this.name = "EditorRuleError";

    }

}


// Add a new node to the draft.

export function addDraftNode(
    definition: DraftWorkflowDefinition,
    type: WorkflowNodeType,
    position: Position,
    id: string
): DraftWorkflowDefinition {

    if (definition.nodes.length >= WORKFLOW_LIMITS.MAX_NODES) {

        throw new EditorRuleError(
            "A workflow can contain at most 100 nodes."
        );

    }

    if (definition.nodes.some(node => node.id === id)) {

        throw new EditorRuleError(
            "A node with this identifier already exists."
        );

    }

    if (
        type === "trigger" &&
        definition.nodes.some(node => node.type === "trigger")
    ) {

        throw new EditorRuleError(
            "A workflow can contain only one trigger."
        );

    }

    return {
        ...definition,
        nodes: [
            ...definition.nodes,
            createDraftNode(type, position, id)
        ]
    };

}


// Detect whether a prospective edge introduces a cycle.

function createsCycle(
    definition: DraftWorkflowDefinition,
    source: string,
    target: string
): boolean {

    const adjacency = new Map<string, string[]>();

    for (const edge of definition.edges) {

        const targets = adjacency.get(edge.source) ?? [];

        targets.push(edge.target);

        adjacency.set(edge.source, targets);

    }

    const stack = [target];

    const visited = new Set<string>();

    while (stack.length > 0) {

        const nodeId = stack.pop()!;

        if (nodeId === source) return true;

        if (visited.has(nodeId)) continue;

        visited.add(nodeId);

        stack.push(...(adjacency.get(nodeId) ?? []));

    }

    return false;

}


// Validate a prospective connection.

export function getConnectionError(
    definition: DraftWorkflowDefinition,
    connection: GraphConnection
): string | null {

    const {
        source,
        target,
        sourceHandle,
        targetHandle
    } = connection;

    const sourceNode = definition.nodes.find(
        node => node.id === source
    );

    const targetNode = definition.nodes.find(
        node => node.id === target
    );

    if (!sourceNode || !targetNode) {
        return "Both nodes must exist.";
    }

    if (source === target) {
        return "A node cannot connect to itself.";
    }

    if (sourceNode.type === "output") {
        return "Output nodes cannot have outgoing connections.";
    }

    if (targetNode.type === "trigger") {
        return "Triggers cannot have incoming connections.";
    }

    if (targetHandle != null) {
        return "Invalid input handle.";
    }


    if (sourceNode.type === "condition") {

        if (
            sourceHandle !== "true" &&
            sourceHandle !== "false"
        ) {

            return "Select the True or False branch.";

        }

    } else if (sourceHandle != null) {

        return "Only condition nodes support branches.";

    }


    if (definition.edges.length >= WORKFLOW_LIMITS.MAX_EDGES) {

        return "The workflow has reached its connection limit.";

    }


    if (definition.edges.some(edge =>
        edge.source === source &&
        edge.target === target
    )) {

        return "These nodes are already connected.";

    }


    if (definition.edges.some(edge => edge.target === target)) {

        return "A node can have only one incoming connection.";

    }


    const outgoing = definition.edges.filter(
        edge => edge.source === source
    );


    if (sourceNode.type === "condition") {

        if (
            outgoing.length >= 2 ||
            outgoing.some(edge => edge.branch === sourceHandle)
        ) {

            return "Each condition branch can have only one connection.";

        }

    } else if (outgoing.length > 0) {

        return "This node already has an outgoing connection.";

    }


    if (createsCycle(definition, source, target)) {

        return "This connection would create a cycle.";

    }

    return null;

}


// Create a new validated connection.

export function connectDraftNodes(
    definition: DraftWorkflowDefinition,
    connection: GraphConnection,
    id: string
): DraftWorkflowDefinition {

    const error = getConnectionError(
        definition,
        connection
    );

    if (error) throw new EditorRuleError(error);


    if (definition.edges.some(edge => edge.id === id)) {

        throw new EditorRuleError(
            "A connection with this identifier already exists."
        );

    }


    const edge = workflowEdgeSchema.parse({

        id,

        source: connection.source,

        target: connection.target,

        ...(connection.sourceHandle == null
            ? {}
            : { branch: connection.sourceHandle })

    });

    return {
        ...definition,
        edges: [...definition.edges, edge]
    };

}


// Update one or more node positions.

export function moveDraftNodes(
    definition: DraftWorkflowDefinition,
    updates: ReadonlyArray<{
        id: string;
        position: Position;
    }>
): DraftWorkflowDefinition {

    const positions = new Map(
        updates.map(update => [
            update.id,
            update.position
        ])
    );

    let changed = false;

    const nodes = definition.nodes.map(node => {

        const position = positions.get(node.id);

        if (!position || (
            position.x === node.position.x &&
            position.y === node.position.y
        )) return node;


        const parsed = draftWorkflowNodeSchema.safeParse({
            ...node,
            position
        });

        if (!parsed.success) {

            throw new EditorRuleError(
                "Invalid node position."
            );

        }

        changed = true;

        return parsed.data;

    });

    return changed
        ? { ...definition, nodes }
        : definition;

}


// Remove nodes, selected edges and incident edges.

export function removeDraftElements(
    definition: DraftWorkflowDefinition,
    nodeIds: readonly string[],
    edgeIds: readonly string[]
): DraftWorkflowDefinition {

    const removedNodes = new Set(nodeIds);

    const removedEdges = new Set(edgeIds);

    const nodes = definition.nodes.filter(
        node => !removedNodes.has(node.id)
    );

    const edges = definition.edges.filter(edge =>

        !removedEdges.has(edge.id) &&
        !removedNodes.has(edge.source) &&
        !removedNodes.has(edge.target)

    );

    if (
        nodes.length === definition.nodes.length &&
        edges.length === definition.edges.length
    ) return definition;

    return { nodes, edges };

}