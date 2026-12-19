import { z } from "zod";


export const WORKFLOW_LIMITS = {
    MAX_NODES: 100,
    MAX_EDGES: 200,
    MAX_NAME_LENGTH: 150,
    MAX_DESCRIPTION_LENGTH: 2000
} as const;

// PostgreSQL text and JSONB require well-formed Unicode.

export function isPersistableWorkflowText(
    value: string
): boolean {

    return !value.includes("\u0000") &&
        !/[\uD800-\uDFFF]/u.test(value);

}


const workflowTextSchema = z.string().refine(

    isPersistableWorkflowText,

    "Text contains invalid characters"

);


const graphIdSchema = z.string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/);


const positionSchema = z.strictObject({
    x: z.number().min(-1000000).max(1000000),
    y: z.number().min(-1000000).max(1000000)
});


const baseNodeShape = {
    id: graphIdSchema,
    label: workflowTextSchema.trim().min(1).max(100),
    position: positionSchema
};


const fieldNameSchema = z.string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z_][A-Za-z0-9_-]*$/)
    .refine(value =>
        !["__proto__", "prototype", "constructor"]
            .includes(value)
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


const triggerConfigSchema = z.strictObject({
    mode: z.literal("manual").optional()
});


const httpConfigSchema = z.strictObject({

    method: z.literal("GET").optional(),

    url: z.string()
        .max(2048)
        .regex(
            /^https:\/\/dummyjson\.com\/products\/[1-9]\d{0,5}$/
        )
        .optional(),

    headers: z.strictObject({
        accept: z.literal("application/json").optional()
    }).optional(),

    timeoutMs: z.number()
        .int()
        .min(100)
        .max(10000)
        .optional()

});


const transformConfigSchema = z.strictObject({

    operation: z.literal("select").optional(),

    fields: z.array(fieldNameSchema)
        .max(50)
        .refine(fields =>
            new Set(fields).size === fields.length
        )
        .optional()

});


const conditionConfigSchema = z.strictObject({

    field: fieldNameSchema.optional(),

    operator: comparisonOperatorSchema.optional(),

    value: z.union([

        workflowTextSchema.max(2000),

        z.number(),

        z.boolean(),

        z.null()

    ]).optional()

});


const outputConfigSchema = z.strictObject({

    message: workflowTextSchema
        .min(1)
        .max(2000)
        .optional()

});


// Draft nodes may contain incomplete configurations.

export const draftWorkflowNodeSchema =
    z.discriminatedUnion("type", [

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("trigger"),
            config: triggerConfigSchema
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("http"),
            config: httpConfigSchema
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("transform"),
            config: transformConfigSchema
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("condition"),
            config: conditionConfigSchema
        }),

        z.strictObject({
            ...baseNodeShape,
            type: z.literal("output"),
            config: outputConfigSchema
        })

    ]);


export const workflowEdgeSchema = z.strictObject({

    id: graphIdSchema,

    source: graphIdSchema,

    target: graphIdSchema,

    branch: branchSchema.optional()

});


// Validate structural graph integrity.

export const draftWorkflowDefinitionSchema =
    z.strictObject({

        nodes: z.array(draftWorkflowNodeSchema)
            .max(WORKFLOW_LIMITS.MAX_NODES),

        edges: z.array(workflowEdgeSchema)
            .max(WORKFLOW_LIMITS.MAX_EDGES)

    }).superRefine((definition, context) => {

        const nodeIds = new Set<string>();

        const edgeIds = new Set<string>();


        definition.nodes.forEach((node, index) => {

            if (nodeIds.has(node.id)) {

                context.addIssue({
                    code: "custom",
                    path: ["nodes", index, "id"],
                    message: "Duplicate node identifier"
                });

            }

            nodeIds.add(node.id);

        });


        definition.edges.forEach((edge, index) => {

            if (edgeIds.has(edge.id)) {

                context.addIssue({
                    code: "custom",
                    path: ["edges", index, "id"],
                    message: "Duplicate edge identifier"
                });

            }

            edgeIds.add(edge.id);


            if (!nodeIds.has(edge.source)) {

                context.addIssue({
                    code: "custom",
                    path: ["edges", index, "source"],
                    message: "Edge source does not exist"
                });

            }


            if (!nodeIds.has(edge.target)) {

                context.addIssue({
                    code: "custom",
                    path: ["edges", index, "target"],
                    message: "Edge target does not exist"
                });

            }

        });

    });


// Create and update workflow request schema.

export const saveWorkflowSchema = z.strictObject({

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

});

export const updateWorkflowSchema =
    saveWorkflowSchema.extend({

        expectedVersion: z.number()
            .int()
            .min(1)
            .max(2_147_483_646)

    });


// Backend workflow validation response.

export const workflowValidationIssueSchema = z.object({

    code: z.string(),

    message: z.string(),

    path: z.string().optional(),

    nodeId: z.string().optional()

});


export const workflowValidationResultSchema =
    z.object({

        valid: z.boolean(),

        errors: z.array(
            workflowValidationIssueSchema
        )

    }).refine(result =>
        result.valid === (result.errors.length === 0)
    );


// TypeScript types.

export type DraftWorkflowNode =
    z.infer<typeof draftWorkflowNodeSchema>;

export type WorkflowEdge =
    z.infer<typeof workflowEdgeSchema>;

export type DraftWorkflowDefinition =
    z.infer<typeof draftWorkflowDefinitionSchema>;

export type SaveWorkflowInput =
    z.infer<typeof saveWorkflowSchema>;

export type UpdateWorkflowInput =
    z.infer<typeof updateWorkflowSchema>;

export type WorkflowValidationIssue =
    z.infer<typeof workflowValidationIssueSchema>;

export type WorkflowValidationResult =
    z.infer<typeof workflowValidationResultSchema>;