import { z } from "zod";

import {
    paginationQuerySchema
} from "../../common/validation/common.schemas.js";


// ==========================================
// WORKFLOW LIMITS
// ==========================================

export const WORKFLOW_LIMITS = {
    MAX_NODES: 100,
    MAX_EDGES: 200,
    MAX_NAME_LENGTH: 150,
    MAX_DESCRIPTION_LENGTH: 2000
} as const;


// ==========================================
// COMMON SCHEMAS
// ==========================================
// PostgreSQL text and JSONB require well-formed Unicode.

function isPersistableWorkflowText(value: string): boolean {

    return !value.includes("\u0000") &&
        !/[\uD800-\uDFFF]/u.test(value);

}


const workflowTextSchema = z.string().refine(

    isPersistableWorkflowText,

    "Text contains invalid characters"

);

const graphIdSchema = z
    .string()
    .min(1)
    .max(100)
    .regex(
        /^[A-Za-z0-9_-]+$/,
        "Invalid graph identifier"
    );

const positionSchema = z.strictObject({
    x: z.number().min(-1000000).max(1000000),
    y: z.number().min(-1000000).max(1000000)
});

const baseNodeShape = {
    id: graphIdSchema,

    label: workflowTextSchema.trim().min(1).max(100),

    position: positionSchema
};


// Initially support top-level property names.

const fieldNameSchema = z
    .string()
    .min(1)
    .max(100)
    .regex(
        /^[A-Za-z_][A-Za-z0-9_-]*$/,
        "Invalid field name"
    )
    .refine(
        (value) =>
            !["__proto__", "prototype", "constructor"]
                .includes(value),

        "Reserved property name"
    );

export const branchSchema = z.enum([
    "true",
    "false"
]);

export const comparisonOperatorSchema = z.enum([
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte"
]);


// ==========================================
// TRIGGER CONFIGURATION
// ==========================================

const triggerConfigSchema = z.strictObject({
    mode: z.literal("manual")
});


// ==========================================
// HTTP CONFIGURATION
// ==========================================

// Default-deny initial demonstration policy.
// Only the approved read-only product endpoint
// is accepted by this schema.

const approvedHttpUrlSchema = z
    .string()
    .max(2048)
    .regex(
        /^https:\/\/dummyjson\.com\/products\/[1-9]\d{0,5}$/,
        "HTTP destination is not approved"
    );

const httpConfigSchema = z.strictObject({

    method: z.literal("GET"),

    url: approvedHttpUrlSchema,

    headers: z.strictObject({

        accept: z.literal("application/json")
            .optional()

    }).optional(),

    timeoutMs: z
        .number()
        .int()
        .min(100)
        .max(10000)

});


// ==========================================
// TRANSFORM CONFIGURATION
// ==========================================

const transformFieldsSchema = z
    .array(fieldNameSchema)
    .max(50)
    .refine(
        (fields) =>
            new Set(fields).size === fields.length,

        "Duplicate transform fields are not allowed"
    );

const draftTransformConfigSchema = z.strictObject({

    operation: z.literal("select").optional(),

    fields: transformFieldsSchema.optional()

});

const transformConfigSchema = z.strictObject({

    operation: z.literal("select"),

    fields: transformFieldsSchema.refine(
        (fields) => fields.length > 0,
        "Select at least one field"
    )

});


// ==========================================
// CONDITION CONFIGURATION
// ==========================================

const conditionValueSchema = z.union([
    workflowTextSchema.max(2000),
    z.number(),
    z.boolean(),
    z.null()
]);

const baseConditionConfigSchema = z.strictObject({

    field: fieldNameSchema,

    operator: comparisonOperatorSchema,

    value: conditionValueSchema

});

const conditionConfigSchema =
    baseConditionConfigSchema.refine(

        (config) => {

            const orderedOperators = [
                "gt", "gte", "lt", "lte"
            ];

            return (
                !orderedOperators.includes(
                    config.operator
                ) ||
                typeof config.value === "number"
            );

        },

        {
            path: ["value"],
            message:
                "Ordered comparisons require a numeric value"
        }

    );


// ==========================================
// OUTPUT CONFIGURATION
// ==========================================

const outputConfigSchema = z.strictObject({

    message: workflowTextSchema.min(1).max(2000)

});


// ==========================================
// EXECUTABLE NODE SCHEMAS
// ==========================================

export const triggerNodeSchema = z.strictObject({

    ...baseNodeShape,

    type: z.literal("trigger"),

    config: triggerConfigSchema

});

export const httpNodeSchema = z.strictObject({

    ...baseNodeShape,

    type: z.literal("http"),

    config: httpConfigSchema

});

export const transformNodeSchema = z.strictObject({

    ...baseNodeShape,

    type: z.literal("transform"),

    config: transformConfigSchema

});

export const conditionNodeSchema = z.strictObject({

    ...baseNodeShape,

    type: z.literal("condition"),

    config: conditionConfigSchema

});

export const outputNodeSchema = z.strictObject({

    ...baseNodeShape,

    type: z.literal("output"),

    config: outputConfigSchema

});

export const workflowNodeSchema =
    z.discriminatedUnion("type", [
        triggerNodeSchema,
        httpNodeSchema,
        transformNodeSchema,
        conditionNodeSchema,
        outputNodeSchema
    ]);


// ==========================================
// DRAFT NODE SCHEMAS
// ==========================================

// A draft may omit individual configuration fields.
// Any supplied fields must still satisfy their schemas.

export const draftWorkflowNodeSchema =
    z.discriminatedUnion("type", [

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("trigger"),
            config: triggerConfigSchema.partial()
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("http"),
            config: httpConfigSchema.partial()
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("transform"),
            config: draftTransformConfigSchema
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("condition"),
            config: baseConditionConfigSchema.partial()
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("output"),
            config: outputConfigSchema.partial()
        })

    ]);


// ==========================================
// EDGE SCHEMA
// ==========================================

export const workflowEdgeSchema = z.strictObject({

    id: graphIdSchema,

    source: graphIdSchema,

    target: graphIdSchema,

    branch: branchSchema.optional()

});


// ==========================================
// DRAFT WORKFLOW DEFINITION
// ==========================================

export const draftWorkflowDefinitionSchema =
    z.strictObject({

        nodes: z
            .array(draftWorkflowNodeSchema)
            .max(WORKFLOW_LIMITS.MAX_NODES),

        edges: z
            .array(workflowEdgeSchema)
            .max(WORKFLOW_LIMITS.MAX_EDGES)

    }).superRefine((definition, ctx) => {

        const nodeIds = new Set<string>();
        const edgeIds = new Set<string>();

        definition.nodes.forEach((node, index) => {

            if (nodeIds.has(node.id)) {

                ctx.addIssue({
                    code: "custom",
                    path: ["nodes", index, "id"],
                    message: "Duplicate node identifier"
                });

            }

            nodeIds.add(node.id);

        });

        definition.edges.forEach((edge, index) => {

            if (edgeIds.has(edge.id)) {

                ctx.addIssue({
                    code: "custom",
                    path: ["edges", index, "id"],
                    message: "Duplicate edge identifier"
                });

            }

            edgeIds.add(edge.id);

            if (!nodeIds.has(edge.source)) {

                ctx.addIssue({
                    code: "custom",
                    path: ["edges", index, "source"],
                    message: "Edge source does not exist"
                });

            }

            if (!nodeIds.has(edge.target)) {

                ctx.addIssue({
                    code: "custom",
                    path: ["edges", index, "target"],
                    message: "Edge target does not exist"
                });

            }

        });

    });


// ==========================================
// FULLY CONFIGURED WORKFLOW DEFINITION
// ==========================================

// This checks configuration completeness.
// Graph topology is checked by our validator.

export const workflowDefinitionSchema =
    z.strictObject({

        nodes: z
            .array(workflowNodeSchema)
            .min(1)
            .max(WORKFLOW_LIMITS.MAX_NODES),

        edges: z
            .array(workflowEdgeSchema)
            .max(WORKFLOW_LIMITS.MAX_EDGES)

    });


// ==========================================
// API REQUEST SCHEMAS
// ==========================================

const editableWorkflowShape = {

    name: workflowTextSchema
        .trim()
        .min(1)
        .max(WORKFLOW_LIMITS.MAX_NAME_LENGTH),

    description: workflowTextSchema
        .trim()
        .max(WORKFLOW_LIMITS.MAX_DESCRIPTION_LENGTH)
        .nullable()
        .optional(),

    definition: draftWorkflowDefinitionSchema

};

export const createWorkflowSchema =
    z.strictObject(editableWorkflowShape);

// PUT replaces the editable workflow fields.
// Name and definition remain required.

export const updateWorkflowSchema =
    z.strictObject({

        ...editableWorkflowShape,

        expectedVersion: z.number()
            .int()
            .min(1)
            .max(2_147_483_646)

    });

export const listWorkflowsQuerySchema =
    paginationQuerySchema.extend({

        status: z.enum([
            "DRAFT",
            "READY"
        ]).optional()

    });


// ==========================================
// INFERRED TYPESCRIPT TYPES
// ==========================================

export type Branch =
    z.infer<typeof branchSchema>;

export type ComparisonOperator =
    z.infer<typeof comparisonOperatorSchema>;

export type TriggerNode =
    z.infer<typeof triggerNodeSchema>;

export type HttpNode =
    z.infer<typeof httpNodeSchema>;

export type TransformNode =
    z.infer<typeof transformNodeSchema>;

export type ConditionNode =
    z.infer<typeof conditionNodeSchema>;

export type OutputNode =
    z.infer<typeof outputNodeSchema>;

export type WorkflowNode =
    z.infer<typeof workflowNodeSchema>;

export type DraftWorkflowNode =
    z.infer<typeof draftWorkflowNodeSchema>;

export type WorkflowEdge =
    z.infer<typeof workflowEdgeSchema>;

export type WorkflowDefinition =
    z.infer<typeof workflowDefinitionSchema>;

export type DraftWorkflowDefinition =
    z.infer<typeof draftWorkflowDefinitionSchema>;

export type CreateWorkflowInput =
    z.infer<typeof createWorkflowSchema>;

export type UpdateWorkflowInput =
    z.infer<typeof updateWorkflowSchema>;

export type ListWorkflowsQuery =
    z.infer<typeof listWorkflowsQuerySchema>;