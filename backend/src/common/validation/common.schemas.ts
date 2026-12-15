import { z } from "zod";


// Resource IDs stored as UUIDs in PostgreSQL.

export const resourceIdSchema = z.uuid();


// Used for routes containing /:id.

export const resourceIdParamsSchema =
    z.strictObject({
        id: resourceIdSchema
    });


// HTTP query parameters arrive as strings.

export const paginationLimitSchema = z
    .string()
    .regex(
        /^(?:[1-9]\d?|100)$/,
        "Limit must be an integer between 1 and 100"
    )
    .transform((value) => Number(value))
    .default(20);


// Reusable pagination query schema.

export const paginationQuerySchema =
    z.strictObject({

        limit: paginationLimitSchema,

        cursor: z
            .string()
            .min(1)
            .max(1024)
            .optional()

    });


// Infer TypeScript types from the schemas.

export type ResourceIdParams =
    z.infer<typeof resourceIdParamsSchema>;

export type PaginationQuery =
    z.infer<typeof paginationQuerySchema>;