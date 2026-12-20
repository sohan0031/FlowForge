import type { ConditionNode, WorkflowDefinition } from "../../src/modules/workflows/workflow.schemas.js";

export function branchGraph(config: ConditionNode["config"] = { field: "stock", operator: "lt", value: 10 }): WorkflowDefinition {
    const position = { x: 0, y: 0 };
    return {
        nodes: [
            { id: "high", type: "output", label: "High", position, config: { message: "Stock OK" } },
            { id: "condition", type: "condition", label: "Check stock", position, config },
            { id: "start", type: "trigger", label: "Start", position, config: { mode: "manual" } },
            { id: "low", type: "output", label: "Low", position, config: { message: "Restock" } },
            { id: "select", type: "transform", label: "Select", position, config: { operation: "select", fields: ["id", "stock"] } },
            { id: "http", type: "http", label: "HTTP", position,
                config: { method: "GET", url: "https://dummyjson.com/products/1", timeoutMs: 1000 } }
        ],
        edges: [
            { id: "false", source: "condition", target: "high", branch: "false" },
            { id: "c", source: "select", target: "condition" },
            { id: "a", source: "start", target: "http" },
            { id: "true", source: "condition", target: "low", branch: "true" },
            { id: "b", source: "http", target: "select" }
        ]
    };
}
