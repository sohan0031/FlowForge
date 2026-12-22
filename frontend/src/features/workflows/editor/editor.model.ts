import type {
    Edge,
    Node,
    XYPosition
} from "@xyflow/react";

import {
    draftWorkflowDefinitionSchema,
    draftWorkflowNodeSchema
} from "../workflow.definition.ts";

import type {
    DraftWorkflowDefinition,
    DraftWorkflowNode
} from "../workflow.definition.ts";


export type WorkflowNodeType =
    DraftWorkflowNode["type"];


export const NODE_LABELS = {
    trigger: "Manual trigger",
    http: "HTTP request",
    transform: "Data transform",
    condition: "Condition",
    output: "Output"
} as const satisfies Record<WorkflowNodeType, string>;


export type EditorNode = Node<{
    workflowNode: DraftWorkflowNode;
    invalid?: boolean;
}, "workflow">;


export type EditorEdge = Edge;


export const UNASSIGNED_BRANCH_HANDLE = "unassigned";


export function createDraftNode(
    type: WorkflowNodeType,
    position: XYPosition,
    id: string = crypto.randomUUID()
): DraftWorkflowNode {

    const config =
        type === "trigger" ? { mode: "manual" } :
        type === "http" ? { method: "GET" } :
        type === "transform" ? { operation: "select" } :
        {};

    return draftWorkflowNodeSchema.parse({
        id,
        type,
        label: NODE_LABELS[type],
        position,
        config
    });

}


export function toEditorGraph(
    definition: DraftWorkflowDefinition
): {
    nodes: EditorNode[];
    edges: EditorEdge[];
} {

    const graph =
        draftWorkflowDefinitionSchema.parse(definition);

    const nodeTypes = new Map(
        graph.nodes.map(node => [node.id, node.type])
    );

    return {

        nodes: graph.nodes.map(node => ({
            id: node.id,
            type: "workflow",
            position: { ...node.position },
            data: { workflowNode: node }
        })),

        edges: graph.edges.map(edge => {

            const isCondition =
                nodeTypes.get(edge.source) === "condition";

            return {
                id: edge.id,
                source: edge.source,
                target: edge.target,

                type: "smoothstep",

                sourceHandle: isCondition
                    ? edge.branch ?? UNASSIGNED_BRANCH_HANDLE
                    : null,

                label: edge.branch === "true" ? "True"
                    : edge.branch === "false" ? "False"
                    : isCondition ? "Unassigned" : undefined
            };

        })

    };

}
export const NODE_DRAG_TYPE = "application/x-flowforge-node";

export function isNodeType(value: string): value is WorkflowNodeType {
    return Object.hasOwn(NODE_LABELS, value);
}
