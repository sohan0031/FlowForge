import type { z } from "zod";

import type {

    executionStatusSchema,

    nodeExecutionStatusSchema,

    executionNodeTypeSchema,

    executionSummarySchema,

    executionPageSchema,

    executionProgressSchema,

    executionDetailSchema,

    nodeExecutionDetailSchema,

    executionNodesSchema

} from "./execution.schemas.ts";


export type ExecutionStatus = z.infer<
    typeof executionStatusSchema
>;


export type NodeExecutionStatus = z.infer<
    typeof nodeExecutionStatusSchema
>;


export type ExecutionNodeType = z.infer<
    typeof executionNodeTypeSchema
>;


export type ExecutionSummary = z.infer<
    typeof executionSummarySchema
>;


export type ExecutionPage = z.infer<
    typeof executionPageSchema
>;


export type ExecutionProgress = z.infer<
    typeof executionProgressSchema
>;


export type ExecutionDetail = z.infer<
    typeof executionDetailSchema
>;


export type NodeExecutionDetail = z.infer<
    typeof nodeExecutionDetailSchema
>;


export type ExecutionNodes = z.infer<
    typeof executionNodesSchema
>;


export interface ListExecutionOptions {

    limit?: number;

    status?: ExecutionStatus;

    cursor?: string;

}