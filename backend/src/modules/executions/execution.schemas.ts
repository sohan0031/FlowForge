import { z } from "zod";

import {
    paginationQuerySchema
} from "../../common/validation/common.schemas.js";


export const executionStatusSchema = z.enum([
    "PENDING",
    "RUNNING",
    "COMPLETED",
    "FAILED"
]);


export const listExecutionsQuerySchema =
    paginationQuerySchema.extend({

        status: executionStatusSchema.optional()

    });


export type ExecutionStatus =
    z.infer<typeof executionStatusSchema>;


export type ListExecutionsQuery =
    z.infer<typeof listExecutionsQuerySchema>;