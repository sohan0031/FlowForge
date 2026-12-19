import { AppError } from
    "../../common/errors/AppError.js";

import type {
    ErrorDetail
} from "../../common/errors/AppError.js";

import { parseRequest } from
    "../../common/validation/parseRequest.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import {
    createWorkflowSchema,
    updateWorkflowSchema,
    listWorkflowsQuerySchema
} from "./workflow.schemas.js";

import type {
    CreateWorkflowInput,
    UpdateWorkflowInput
} from "./workflow.schemas.js";

import {
    validateWorkflow
} from "./workflow.validator.js";

import {
    workflowRepository
} from "./workflow.repository.js";

import type {
    WorkflowRepository,
    WorkflowDetail,
    WorkflowSummary,
    SaveWorkflowData,
    ListWorkflowOptions
} from "./workflow.repository.js";

import {
    encodeWorkflowCursor,
    decodeWorkflowCursor
} from "./workflow.cursor.js";


// ==========================================
// SERVICE RESPONSE TYPES
// ==========================================

export interface WorkflowListResult {

    items: WorkflowSummary[];

    nextCursor: string | null;

}


export interface WorkflowValidationResponse {

    valid: boolean;

    errors: ErrorDetail[];

}


type WorkflowPersistence = Pick<
    WorkflowRepository,
    "create" |
    "findById" |
    "list" |
    "update" |
    "softDelete"
>;


// ==========================================
// SHARED SERVICE HELPERS
// ==========================================

function workflowNotFound(): AppError {

    return new AppError(
        404,
        "WORKFLOW_NOT_FOUND",
        "Workflow not found"
    );

}


function prepareWorkflowData(
    input: CreateWorkflowInput | UpdateWorkflowInput
): SaveWorkflowData {

    const validation = validateWorkflow(
        input.definition
    );

    return {

        name: input.name,

        description: input.description ?? null,

        definition: validation.valid
            ? validation.definition
            : input.definition,

        status: validation.valid
            ? "READY"
            : "DRAFT"

    };

}


// ==========================================
// WORKFLOW SERVICE
// ==========================================

export class WorkflowService {

    constructor(
        private readonly repository:
            WorkflowPersistence = workflowRepository
    ) {}


    // ======================================
    // CREATE WORKFLOW
    // ======================================

    async create(
        ownerId: string,
        input: unknown
    ): Promise<WorkflowDetail> {

        const request = parseRequest(
            createWorkflowSchema,
            input
        );

        const data = prepareWorkflowData(
            request
        );

        return this.repository.create(
            ownerId,
            data
        );

    }


    // ======================================
    // GET WORKFLOW
    // ======================================

    async findById(
        ownerId: string,
        workflowId: string
    ): Promise<WorkflowDetail> {

        const id = parseRequest(
            resourceIdSchema,
            workflowId
        );

        const workflow =
            await this.repository.findById(
                ownerId,
                id
            );

        if (!workflow) {

            throw workflowNotFound();

        }

        return workflow;

    }


    // ======================================
    // LIST WORKFLOWS
    // ======================================

    async list(
        ownerId: string,
        input: unknown
    ): Promise<WorkflowListResult> {

        const query = parseRequest(
            listWorkflowsQuerySchema,
            input
        );

        const options: ListWorkflowOptions = {

            limit: query.limit,

            ...(query.status !== undefined
                ? { status: query.status }
                : {})

        };

        if (query.cursor !== undefined) {

            options.cursor =
                decodeWorkflowCursor(
                    query.cursor,
                    ownerId,
                    query.status
                );

        }

        const page = await this.repository.list(
            ownerId,
            options
        );

        return {

            items: page.items,

            nextCursor: page.nextCursor
                ? encodeWorkflowCursor(
                    page.nextCursor,
                    ownerId,
                    query.status
                )
                : null

        };

    }


    // ======================================
    // UPDATE WORKFLOW
    // ======================================

    async update(
    ownerId: string,
    workflowId: string,
    input: unknown
): Promise<WorkflowDetail> {

    const id = parseRequest(
        resourceIdSchema,
        workflowId
    );

    const request = parseRequest(
        updateWorkflowSchema,
        input
    );

    const data = prepareWorkflowData(
        request
    );

    const workflow =
        await this.repository.update(
            ownerId,
            id,
            data,
            request.expectedVersion
        );

    if (!workflow) {

        const current =
            await this.repository.findById(
                ownerId,
                id
            );

        if (!current) {

            throw workflowNotFound();

        }

        throw new AppError(
            409,
            "WORKFLOW_VERSION_CONFLICT",
            "Workflow has changed. Reload it before saving again."
        );

    }

    return workflow;

}


    // ======================================
    // SOFT DELETE WORKFLOW
    // ======================================

    async softDelete(
        ownerId: string,
        workflowId: string
    ): Promise<void> {

        const id = parseRequest(
            resourceIdSchema,
            workflowId
        );

        const deleted =
            await this.repository.softDelete(
                ownerId,
                id
            );

        if (!deleted) {

            throw workflowNotFound();

        }

    }


    // ======================================
    // VALIDATE SAVED WORKFLOW
    // ======================================

    async validate(
        ownerId: string,
        workflowId: string
    ): Promise<WorkflowValidationResponse> {

        const workflow = await this.findById(
            ownerId,
            workflowId
        );

        const result = validateWorkflow(
            workflow.definition
        );

        if (result.valid) {

            return {
                valid: true,
                errors: []
            };

        }

        return {
            valid: false,
            errors: result.errors
        };

    }

}


// ==========================================
// SHARED APPLICATION SERVICE
// ==========================================

export const workflowService =
    new WorkflowService();