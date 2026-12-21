import { z } from "zod";


export const executionStatusSchema = z.enum([
    "PENDING",
    "RUNNING",
    "COMPLETED",
    "FAILED"
]);


export const nodeExecutionStatusSchema = z.enum([
    "PENDING",
    "RUNNING",
    "COMPLETED",
    "FAILED",
    "SKIPPED"
]);


export const executionNodeTypeSchema = z.enum([
    "TRIGGER",
    "HTTP",
    "TRANSFORM",
    "CONDITION",
    "OUTPUT"
]);


const timestampSchema = z.iso.datetime();

const nullableTimestampSchema =
    timestampSchema.nullable();


export const executionSummarySchema = z.object({

    id: z.uuid(),

    workflowId: z.uuid(),
    origin: z.enum(["MANUAL", "SCHEDULED", "WEBHOOK"]).optional(),
    scheduledAt: nullableTimestampSchema.optional(),

    status: executionStatusSchema,

    createdAt: timestampSchema,

    startedAt: nullableTimestampSchema,

    completedAt: nullableTimestampSchema

});


export const executionPageSchema = z.object({

    items: z.array(executionSummarySchema).max(100),

    nextCursor: z.string().min(1).max(1024).nullable()

});


export const executionProgressSchema = z.object({

    completedNodes: z.number().int().nonnegative(),

    failedNodes: z.number().int().nonnegative(),

    skippedNodes: z.number().int().nonnegative(),

    totalNodes: z.number().int().nonnegative()

}).refine(

    progress =>

        progress.completedNodes +

        progress.failedNodes +

        progress.skippedNodes

        <= progress.totalNodes,

    {
        message: "Invalid execution progress."
    }

);


export const executionDetailSchema =
    executionSummarySchema.extend({

        output: z.json(),

        error: z.json(),

        reliability: z.object({
            generation: z.number().int().nonnegative(),
            maxAttempts: z.number().int().positive(),
            retryAt: nullableTimestampSchema,
            retryId: z.uuid().nullable(),
            retryOf: z.uuid().nullable(),
            canRetry: z.boolean(),
            attempts: z.array(z.object({
                generation: z.number().int().positive(),
                nodeId: z.string().nullable(),
                startedAt: timestampSchema, endedAt: nullableTimestampSchema,
                delayMs: z.number().int().nonnegative().nullable(),
                failure: z.string().nullable()
            })).max(420)
        }).optional(),

        progress: executionProgressSchema

    });


export const nodeExecutionDetailSchema = z.object({

    id: z.uuid(),

    executionId: z.uuid(),

    nodeId: z.string().min(1),

    nodeType: executionNodeTypeSchema,

    status: nodeExecutionStatusSchema,

    input: z.json(),

    output: z.json(),

    error: z.json(),

    skipReason: z.string().nullable(),

    startedAt: nullableTimestampSchema,

    completedAt: nullableTimestampSchema,

    durationMs: z.number().int().nonnegative().nullable()

});


export const executionNodesSchema = z.object({

    items: z.array(nodeExecutionDetailSchema)

});