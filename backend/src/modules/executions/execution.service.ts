import { AppError } from
    "../../common/errors/AppError.js";

import {
    parseRequest
} from "../../common/validation/parseRequest.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import {
    listExecutionsQuerySchema
} from "./execution.schemas.js";

import {
    decodeExecutionCursor,
    encodeExecutionCursor
} from "./execution.cursor.js";

import {
    executionRepository
} from "./execution.repository.js";

import type {

    ExecutionRepository,

    ExecutionDetail,

    ExecutionSummary,

    ListExecutionOptions,

    NodeExecutionDetail

} from "./execution.repository.js";


// ==========================================
// SERVICE RESPONSE TYPES
// ==========================================

export interface ExecutionListResult {

    items: ExecutionSummary[];

    nextCursor: string | null;

}


export interface ExecutionProgress {

    completedNodes: number;

    failedNodes: number;

    skippedNodes: number;

    totalNodes: number;

}


export type ExecutionDetailResponse = Omit<

    ExecutionDetail,

    "nodeExecutions" | "workflowSnapshot"

> & {

    progress: ExecutionProgress;

};


export interface ExecutionNodesResult {

    items: NodeExecutionDetail[];

}


// ==========================================
// SERVICE DEPENDENCY
// ==========================================

type ExecutionPersistence = Pick<

    ExecutionRepository,

    "list" | "findById" | "findNodes"

>;


// ==========================================
// ERROR HELPER
// ==========================================

function executionNotFound(): AppError {

    return new AppError(

        404,

        "EXECUTION_NOT_FOUND",

        "Execution not found"

    );

}


// ==========================================
// EXECUTION PROGRESS CALCULATION
// ==========================================

function calculateProgress(

    execution: ExecutionDetail

): ExecutionProgress {

    const snapshot = execution.workflowSnapshot;


    // Use the historical workflow snapshot rather
    // than the current editable workflow definition.

    if (

        snapshot === null ||

        typeof snapshot !== "object" ||

        Array.isArray(snapshot) ||

        !Array.isArray(snapshot.nodes)

    ) {

        throw new Error(
            "Stored execution snapshot has an invalid structure"
        );

    }


    const progress: ExecutionProgress = {

        completedNodes: 0,

        failedNodes: 0,

        skippedNodes: 0,

        totalNodes: snapshot.nodes.length

    };


    for (const node of execution.nodeExecutions) {

        switch (node.status) {

            case "COMPLETED":

                progress.completedNodes++;

                break;


            case "FAILED":

                progress.failedNodes++;

                break;


            case "SKIPPED":

                progress.skippedNodes++;

                break;

        }

    }


    return progress;

}


// ==========================================
// EXECUTION SERVICE
// ==========================================

export class ExecutionService {

    constructor(

        private readonly repository:
            ExecutionPersistence = executionRepository

    ) {}


    // ======================================
    // LIST WORKFLOW EXECUTIONS
    // ======================================

    async list(

        ownerId: string,

        workflowId: string,

        input: unknown

    ): Promise<ExecutionListResult> {

        const id = parseRequest(

            resourceIdSchema,

            workflowId

        );


        const query = parseRequest(

            listExecutionsQuerySchema,

            input

        );


        const options: ListExecutionOptions = {

            limit: query.limit,

            ...(query.status !== undefined

                ? { status: query.status }

                : {})

        };


        if (query.cursor !== undefined) {

            options.cursor = decodeExecutionCursor(

                query.cursor,

                ownerId,

                id,

                query.status

            );

        }


        const page = await this.repository.list(

            ownerId,

            id,

            options

        );


        if (!page) {

            throw new AppError(

                404,

                "WORKFLOW_NOT_FOUND",

                "Workflow not found"

            );

        }


        return {

            items: page.items,

            nextCursor: page.nextCursor

                ? encodeExecutionCursor(

                    page.nextCursor,

                    ownerId,

                    id,

                    query.status

                )

                : null

        };

    }


    // ======================================
    // GET EXECUTION DETAILS
    // ======================================

    async findById(

        ownerId: string,

        executionId: string

    ): Promise<ExecutionDetailResponse> {

        const id = parseRequest(

            resourceIdSchema,

            executionId

        );


        const execution =
            await this.repository.findById(

                ownerId,

                id

            );


        if (!execution) {

            throw executionNotFound();

        }


        const progress =
            calculateProgress(execution);


        // Explicit response fields.
        // Internal snapshot and status array are omitted.

        return {

            id: execution.id,

            workflowId: execution.workflowId,
            origin: execution.origin,
            scheduledAt: execution.scheduledAt,

            status: execution.status,

            createdAt: execution.createdAt,

            startedAt: execution.startedAt,

            completedAt: execution.completedAt,

            output: execution.output,

            error: execution.error,
            ...(execution.reliability ? { reliability: execution.reliability } : {}),

            progress

        };

    }


    // ======================================
    // GET NODE EXECUTION RESULTS
    // ======================================

    async findNodes(

        ownerId: string,

        executionId: string

    ): Promise<ExecutionNodesResult> {

        const id = parseRequest(

            resourceIdSchema,

            executionId

        );


        const items =
            await this.repository.findNodes(

                ownerId,

                id

            );


        if (items === null) {

            throw executionNotFound();

        }


        return {
            items
        };

    }

}


// ==========================================
// SHARED APPLICATION SERVICE
// ==========================================

export const executionService =
    new ExecutionService();