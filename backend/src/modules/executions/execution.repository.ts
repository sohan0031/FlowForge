import { transient } from "./execution.durable.js";
import { prisma } from
    "../../config/database.js";

import type {
    Prisma
} from "../../generated/prisma/client.js";

import type {
    ExecutionStatus
} from "./execution.schemas.js";

import type {
    ExecutionCursor
} from "./execution.cursor.js";


// ==========================================
// REPOSITORY INPUT TYPES
// ==========================================

export interface ListExecutionOptions {

    limit: number;

    status?: ExecutionStatus;

    cursor?: ExecutionCursor;

}


// ==========================================
// DATABASE FIELD SELECTION
// ==========================================

const executionSummarySelect = {

    id: true,

    workflowId: true,
    origin: true,
    scheduledAt: true,

    status: true,

    createdAt: true,

    startedAt: true,

    completedAt: true

} as const satisfies Prisma.ExecutionSelect;


const executionDetailSelect = {

    ...executionSummarySelect,

    workflowSnapshot: true,

    output: true,

    error: true,

    nodeExecutions: {
        select: {
            status: true
        }
    }

} as const satisfies Prisma.ExecutionSelect;


const nodeExecutionSelect = {

    id: true,

    executionId: true,

    nodeId: true,

    nodeType: true,

    status: true,

    input: true,

    output: true,

    error: true,

    skipReason: true,

    startedAt: true,

    completedAt: true,

    durationMs: true

} as const satisfies Prisma.NodeExecutionSelect;


// ==========================================
// REPOSITORY OUTPUT TYPES
// ==========================================

export type ExecutionSummary =
    Prisma.ExecutionGetPayload<{
        select: typeof executionSummarySelect;
    }>;


interface Reliability {
    generation: number;
    retryAt: Date | null;
    retryOf: string | null;
    retryId: string | null;
    canRetry: boolean;
    maxAttempts: number;
    attempts: {
        nodeId: string | null; generation: number; startedAt: Date; endedAt: Date | null;
        failure: string | null; delayMs: number | null;
    }[];
}

export type ExecutionDetail =
    Prisma.ExecutionGetPayload<{
        select: typeof executionDetailSelect;
    }> & { reliability?: Reliability };


export type NodeExecutionDetail =
    Prisma.NodeExecutionGetPayload<{
        select: typeof nodeExecutionSelect;
    }>;


export interface ExecutionPage {

    items: ExecutionSummary[];

    nextCursor: ExecutionCursor | null;

}


// ==========================================
// EXECUTION REPOSITORY
// ==========================================

export class ExecutionRepository {

    constructor(

        private readonly db:
            Pick<
                Prisma.TransactionClient,
                "workflow" | "execution"
            > = prisma

    ) {}


    // ======================================
    // LIST WORKFLOW EXECUTIONS
    // ======================================

    async list(

        ownerId: string,

        workflowId: string,

        options: ListExecutionOptions

    ): Promise<ExecutionPage | null> {

        const {

            limit,

            status,

            cursor

        } = options;


        if (

            !Number.isInteger(limit) ||

            limit < 1 ||

            limit > 100

        ) {

            throw new RangeError(
                "Execution list limit must be between 1 and 100"
            );

        }


        // Historical access intentionally includes
        // soft-deleted workflows.

        const workflow =
            await this.db.workflow.findFirst({

                where: {

                    id: workflowId,

                    ownerId

                },

                select: {
                    id: true
                }

            });


        if (!workflow) {

            return null;

        }


        // Enforce ownership in the actual history query.

        const where: Prisma.ExecutionWhereInput = {

            workflowId,

            workflow: {
                is: {
                    ownerId
                }
            }

        };


        if (status !== undefined) {

            where.status = status;

        }


        if (cursor !== undefined) {

            where.OR = [

                {

                    createdAt: {
                        lt: cursor.createdAt
                    }

                },

                {

                    createdAt: cursor.createdAt,

                    id: {
                        lt: cursor.id
                    }

                }

            ];

        }


        const records =
            await this.db.execution.findMany({

                where,

                orderBy: [

                    { createdAt: "desc" },

                    { id: "desc" }

                ],

                take: limit + 1,

                select: executionSummarySelect

            });


        const items = records.slice(
            0,
            limit
        );


        const last =
            items[items.length - 1];


        return {

            items,

            nextCursor:

                records.length > limit && last

                    ? {

                        createdAt: last.createdAt,

                        id: last.id

                    }

                    : null

        };

    }


    // ======================================
    // GET EXECUTION DETAILS
    // ======================================

    async findById(

        ownerId: string,

        executionId: string

    ): Promise<ExecutionDetail | null> {

        const result = await this.db.execution.findFirst({

            where: {

                id: executionId,

                workflow: {
                    is: {
                        ownerId
                    }
                }

            },

            select: {
                ...executionDetailSelect, generation: true, retryAt: true, retryOf: true, maxAttempts: true,
                checkpoint: true, workflow: { select: { deletedAt: true } },
                attempts: { orderBy: { id: "asc" }, select: { generation: true, nodeId: true,
                    startedAt: true, endedAt: true, failure: true, delayMs: true } }
            }
        });
        if (!result) return null;
        const { generation, retryAt, retryOf, maxAttempts, checkpoint, workflow, attempts, ...detail } = result;
        const failure = detail.error as { code?: string } | null;
        const eligible = detail.status === "FAILED" && !retryOf && !!checkpoint && transient(failure?.code ?? "");
        const retry = eligible ? await this.db.execution.findFirst({
            where: { retryOf: executionId, workflow: { ownerId } }, select: { id: true }
        }) : null;
        return { ...detail, reliability: { generation, retryAt, retryOf, maxAttempts, attempts,
            retryId: retry?.id ?? null, canRetry: eligible && !retry && !workflow.deletedAt } };

    }


    // ======================================
    // GET NODE EXECUTION RESULTS
    // ======================================

    async findNodes(

        ownerId: string,

        executionId: string

    ): Promise<NodeExecutionDetail[] | null> {

        const execution =
            await this.db.execution.findFirst({

                where: {

                    id: executionId,

                    workflow: {
                        is: {
                            ownerId
                        }
                    }

                },

                select: {

                    nodeExecutions: {

                        select: nodeExecutionSelect,

                        orderBy: {
                            nodeId: "asc"
                        }

                    }

                }

            });


        // null: inaccessible or missing execution.
        // []: owned execution without node results.

        return execution?.nodeExecutions ?? null;

    }

}


// ==========================================
// SHARED APPLICATION REPOSITORY
// ==========================================

export const executionRepository =
    new ExecutionRepository();