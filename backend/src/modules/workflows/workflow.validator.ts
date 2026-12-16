import type {
    ErrorDetail
} from "../../common/errors/AppError.js";

import {
    draftWorkflowDefinitionSchema,
    workflowDefinitionSchema
} from "./workflow.schemas.js";

import type {
    WorkflowDefinition,
    WorkflowNode,
    WorkflowEdge
} from "./workflow.schemas.js";


// ==========================================
// VALIDATION RESULT
// ==========================================

export type WorkflowValidationResult =
    | {
        valid: true;
        definition: WorkflowDefinition;
    }
    | {
        valid: false;
        errors: ErrorDetail[];
    };


// ==========================================
// WORKFLOW VALIDATOR
// ==========================================

export function validateWorkflow(
    input: unknown
): WorkflowValidationResult {

    // 1. Verify basic definition integrity.

    const draftResult =
        draftWorkflowDefinitionSchema.safeParse(input);

    if (!draftResult.success) {

        return {
            valid: false,

            errors: draftResult.error.issues.map(
                (issue) => ({
                    code: "INVALID_DEFINITION",
                    message: issue.message,
                    path:
                        issue.path.map(String).join(".")
                        || "$"
                })
            )
        };

    }


    // 2. Verify complete node configurations.

    const parsed =
        workflowDefinitionSchema.safeParse(
            draftResult.data
        );

    if (!parsed.success) {

        return {
            valid: false,

            errors: parsed.error.issues.map(
                (issue) => ({
                    code: "INCOMPLETE_CONFIGURATION",
                    message: issue.message,
                    path:
                        issue.path.map(String).join(".")
                        || "$"
                })
            )
        };

    }

    const definition = parsed.data;

    const errors: ErrorDetail[] = [];


    // ======================================
    // 3. BUILD GRAPH DATA STRUCTURES
    // ======================================

    const nodeMap =
        new Map<string, WorkflowNode>();

    const adjacency =
        new Map<string, WorkflowEdge[]>();

    const inDegree =
        new Map<string, number>();

    for (const node of definition.nodes) {

        nodeMap.set(node.id, node);

        adjacency.set(node.id, []);

        inDegree.set(node.id, 0);

    }

    // Endpoints have already been checked
    // by the draft schema.

    for (const edge of definition.edges) {

        adjacency.get(edge.source)!.push(edge);

        inDegree.set(
            edge.target,
            inDegree.get(edge.target)! + 1
        );

    }


    // ======================================
    // 4. VALIDATE TRIGGER COUNT
    // ======================================

    const triggers = definition.nodes.filter(
        (node) => node.type === "trigger"
    );

    if (triggers.length !== 1) {

        errors.push({
            code: "INVALID_TRIGGER_COUNT",

            message:
                "A workflow must contain exactly one trigger"
        });

    }


    // ======================================
    // 5. VALIDATE NODE DEGREES AND BRANCHES
    // ======================================

    for (const node of definition.nodes) {

        const incoming =
            inDegree.get(node.id)!;

        const outgoing =
            adjacency.get(node.id)!;


        // Validate incoming edges.

        if (node.type === "trigger") {

            if (incoming !== 0) {

                errors.push({
                    code: "TRIGGER_HAS_INCOMING_EDGE",

                    message:
                        "Trigger cannot have incoming edges",

                    nodeId: node.id
                });

            }

        } else if (incoming !== 1) {

            errors.push({
                code: "INVALID_IN_DEGREE",

                message:
                    "Non-trigger node must have exactly one incoming edge",

                nodeId: node.id
            });

        }


        // Validate output nodes.

        if (node.type === "output") {

            if (outgoing.length !== 0) {

                errors.push({
                    code: "OUTPUT_HAS_OUTGOING_EDGE",

                    message:
                        "Output node cannot have outgoing edges",

                    nodeId: node.id
                });

            }

            continue;

        }


        // Validate condition nodes.

        if (node.type === "condition") {

            const trueEdges = outgoing.filter(
                (edge) => edge.branch === "true"
            );

            const falseEdges = outgoing.filter(
                (edge) => edge.branch === "false"
            );

            const distinctTargets = new Set(
                outgoing.map(
                    (edge) => edge.target
                )
            );

            if (
                outgoing.length !== 2 ||
                trueEdges.length !== 1 ||
                falseEdges.length !== 1 ||
                distinctTargets.size !== 2
            ) {

                errors.push({
                    code: "INVALID_CONDITION_BRANCHES",

                    message:
                        "Condition requires one true and one false edge with distinct targets",

                    nodeId: node.id
                });

            }

            continue;

        }


        // Trigger, HTTP and transform nodes
        // require one ordinary outgoing edge.

        if (outgoing.length !== 1) {

            errors.push({
                code: "INVALID_OUT_DEGREE",

                message:
                    "Node must have exactly one outgoing edge",

                nodeId: node.id
            });

        }

        if (
            outgoing.some(
                (edge) => edge.branch !== undefined
            )
        ) {

            errors.push({
                code: "UNEXPECTED_BRANCH_LABEL",

                message:
                    "Only condition nodes may use branch labels",

                nodeId: node.id
            });

        }

    }


    // ======================================
    // 6. VERIFY OUTPUT NODE EXISTS
    // ======================================

    const hasOutput = definition.nodes.some(
        (node) => node.type === "output"
    );

    if (!hasOutput) {

        errors.push({
            code: "MISSING_OUTPUT",

            message:
                "A workflow must contain an output node"
        });

    }


    // ======================================
    // 7. DETECT DIRECTED CYCLES
    // ======================================

    // WHITE: not visited
    // GRAY: currently being explored
    // BLACK: completely explored

    type VisitColor =
        "WHITE" | "GRAY" | "BLACK";

    const colors =
        new Map<string, VisitColor>();

    for (const node of definition.nodes) {

        colors.set(node.id, "WHITE");

    }

    function hasCycle(nodeId: string): boolean {

        const color = colors.get(nodeId);

        if (color === "GRAY") {
            return true;
        }

        if (color === "BLACK") {
            return false;
        }

        colors.set(nodeId, "GRAY");

        for (
            const edge of adjacency.get(nodeId)!
        ) {

            if (hasCycle(edge.target)) {
                return true;
            }

        }

        colors.set(nodeId, "BLACK");

        return false;

    }

    // Inspect every component, including
    // disconnected parts of the graph.

    for (const node of definition.nodes) {

        if (hasCycle(node.id)) {

            errors.push({
                code: "CYCLE_DETECTED",

                message:
                    "Workflow contains a directed cycle"
            });

            break;

        }

    }


    // ======================================
    // 8. VERIFY REACHABILITY
    // ======================================

    if (triggers.length === 1) {

        const visited = new Set<string>();

        const stack = [triggers[0]!.id];

        while (stack.length > 0) {

            const current = stack.pop()!;

            if (visited.has(current)) {
                continue;
            }

            visited.add(current);

            for (
                const edge of adjacency.get(current)!
            ) {

                if (!visited.has(edge.target)) {
                    stack.push(edge.target);
                }

            }

        }

        for (const nodeId of nodeMap.keys()) {

            if (!visited.has(nodeId)) {

                errors.push({
                    code: "UNREACHABLE_NODE",

                    message:
                        "Node cannot be reached from the trigger",

                    nodeId
                });

            }

        }

    }


    // ======================================
    // 9. RETURN FINAL RESULT
    // ======================================

    if (errors.length > 0) {

        return {
            valid: false,
            errors
        };

    }

    return {
        valid: true,
        definition
    };

}