import { AppError } from "../../common/errors/AppError.js";
import { prisma } from "../../config/database.js";

import type {
    Prisma
} from "../../generated/prisma/client.js";

import type {
    DraftWorkflowDefinition
} from "./workflow.schemas.js";


// ==========================================
// REPOSITORY INPUT TYPES
// ==========================================

export type WorkflowStatus = "DRAFT" | "READY";


export interface SaveWorkflowData {

    name: string;

    description: string | null;

    definition: DraftWorkflowDefinition;

    status: WorkflowStatus;

}


export interface WorkflowCursor {

    updatedAt: Date;

    id: string;

}


export interface ListWorkflowOptions {

    limit: number;

    status?: WorkflowStatus;

    cursor?: WorkflowCursor;

}


// ==========================================
// DATABASE FIELD SELECTION
// ==========================================

// Lightweight representation for dashboard lists.

const workflowSummarySelect = {

    id: true,

    name: true,

    description: true,

    status: true,

    createdAt: true,

    updatedAt: true

} as const satisfies Prisma.WorkflowSelect;


// Complete representation for the workflow editor.

const workflowDetailSelect = {

    ...workflowSummarySelect,

    ownerId: true,
    definition: true,
    version: true

} as const satisfies Prisma.WorkflowSelect;


// ==========================================
// REPOSITORY OUTPUT TYPES
// ==========================================

export type WorkflowSummary =
    Prisma.WorkflowGetPayload<{
        select: typeof workflowSummarySelect;
    }>;


export type WorkflowDetail =
    Prisma.WorkflowGetPayload<{
        select: typeof workflowDetailSelect;
    }>;


export interface WorkflowPage {

    items: WorkflowSummary[];

    nextCursor: WorkflowCursor | null;

}


// ==========================================
// WORKFLOW REPOSITORY
// ==========================================

export class WorkflowRepository {

    constructor(

        private readonly db:
            Pick<Prisma.TransactionClient, "workflow">
            = prisma

    ) {}


    // ======================================
    // CREATE WORKFLOW
    // ======================================

    async create(
        ownerId: string,
        data: SaveWorkflowData
    ): Promise<WorkflowDetail> {

        if (this.db === prisma) {
            return prisma.$transaction(async tx => {
                await tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerId}::uuid FOR UPDATE`;
                if (await tx.workflow.count({ where: { ownerId, deletedAt: null } }) >= 100)
                    throw new AppError(429, "WORKFLOW_LIMIT", "Archive a workflow before creating another");
                return tx.workflow.create({ data: { ...data, ownerId }, select: workflowDetailSelect });
            });
        }
        return this.db.workflow.create({

            data: {

                ownerId,

                name: data.name,

                description: data.description,

                definition: data.definition,

                status: data.status

            },

            select: workflowDetailSelect

        });

    }


    // ======================================
    // FIND WORKFLOW BY ID AND OWNER
    // ======================================

    async findById(
        ownerId: string,
        workflowId: string
    ): Promise<WorkflowDetail | null> {

        return this.db.workflow.findFirst({

            where: {

                id: workflowId,

                ownerId,

                deletedAt: null

            },

            select: workflowDetailSelect

        });

    }


    // ======================================
    // LIST WORKFLOWS
    // ======================================

    async list(
        ownerId: string,
        options: ListWorkflowOptions
    ): Promise<WorkflowPage> {

        const {
            limit,
            status,
            cursor
        } = options;


        // Defensive check for internal callers.

        if (
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > 100
        ) {

            throw new RangeError(
                "Workflow list limit must be between 1 and 100"
            );

        }


        const where: Prisma.WorkflowWhereInput = {

            ownerId,

            deletedAt: null

        };


        // Apply optional workflow status filter.

        if (status !== undefined) {

            where.status = status;

        }


        // Apply keyset pagination.

        if (cursor !== undefined) {

            where.OR = [

                {
                    updatedAt: {
                        lt: cursor.updatedAt
                    }
                },

                {
                    updatedAt: cursor.updatedAt,

                    id: {
                        lt: cursor.id
                    }
                }

            ];

        }


        const records = await this.db.workflow.findMany({

            where,

            orderBy: [
                { updatedAt: "desc" },
                { id: "desc" }
            ],

            take: limit + 1,

            select: workflowSummarySelect

        });


        // Check whether another page exists.

        const hasMore = records.length > limit;


        const items = records.slice(0, limit);


        const lastItem = items[items.length - 1];


        const nextCursor =
            hasMore && lastItem

                ? {
                    updatedAt: lastItem.updatedAt,
                    id: lastItem.id
                }

                : null;


        return {

            items,

            nextCursor

        };

    }


    // ======================================
    // UPDATE WORKFLOW
    // ======================================

    async update(
    ownerId: string,
    workflowId: string,
    data: SaveWorkflowData,
    expectedVersion: number
): Promise<WorkflowDetail | null> {

    const records =
        await this.db.workflow.updateManyAndReturn({

            where: {

                id: workflowId,
                ownerId,
                deletedAt: null,
                version: expectedVersion

            },

            data: {

                name: data.name,
                description: data.description,
                definition: data.definition,
                status: data.status,

                version: {
                    increment: 1
                }

            },

            select: workflowDetailSelect

        });

    return records[0] ?? null;

}


    // ======================================
    // SOFT DELETE WORKFLOW
    // ======================================

    async softDelete(
        ownerId: string,
        workflowId: string
    ): Promise<boolean> {

        const result =
            await this.db.workflow.updateMany({

                where: {

                    id: workflowId,

                    ownerId,

                    deletedAt: null

                },

                data: {

                    deletedAt: new Date()

                }

            });


        return result.count === 1;

    }

}


// ==========================================
// SHARED APPLICATION REPOSITORY
// ==========================================

export const workflowRepository =
    new WorkflowRepository();