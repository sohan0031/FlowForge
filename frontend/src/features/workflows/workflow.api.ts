import type { ZodType } from "zod";

import {
    ApiError,
    isRecord,
    invalidApiResponse
} from "../../services/api.ts";

import type {
    AuthStore
} from "../auth/auth.store.ts";

import type {
    WorkflowSummary,
    WorkflowDetail,
    WorkflowPage,
    WorkflowStatus,
    ListWorkflowOptions,
    SaveWorkflowInput,
    UpdateWorkflowInput,
    WorkflowValidationResult
} from "./workflow.types.ts";

import {
    draftWorkflowDefinitionSchema,
    saveWorkflowSchema,
    updateWorkflowSchema,
    workflowValidationResultSchema
} from "./workflow.definition.ts";


const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


// Workflow status validation.

export function isWorkflowStatus(
    value: unknown
): value is WorkflowStatus {

    return value === "DRAFT" || value === "READY";

}


// Validate and project workflow summaries.

export function decodeWorkflowSummary(
    value: unknown
): WorkflowSummary {

    if (
        !isRecord(value) ||

        typeof value.id !== "string" ||
        !UUID_PATTERN.test(value.id) ||

        typeof value.name !== "string" ||
        value.name.length === 0 ||

        (
            value.description !== null &&
            typeof value.description !== "string"
        ) ||

        !isWorkflowStatus(value.status) ||

        typeof value.createdAt !== "string" ||
        Number.isNaN(Date.parse(value.createdAt)) ||

        typeof value.updatedAt !== "string" ||
        Number.isNaN(Date.parse(value.updatedAt))
    ) {

        throw invalidApiResponse();

    }


    return {

        id: value.id,

        name: value.name,

        description: value.description,

        status: value.status,

        createdAt: value.createdAt,

        updatedAt: value.updatedAt

    };

}


// Validate paginated workflow responses.

export function decodeWorkflowPage(
    value: unknown
): WorkflowPage {

    if (
        !isRecord(value) ||

        !Array.isArray(value.items) ||

        value.items.length > 100 ||

        (
            value.nextCursor !== null &&

            (
                typeof value.nextCursor !== "string" ||

                value.nextCursor.length === 0 ||

                value.nextCursor.length > 1024
            )
        )
    ) {

        throw invalidApiResponse();

    }


    const items = value.items.map(
        decodeWorkflowSummary
    );

    const uniqueIds = new Set(

        items.map(item => item.id)

    );

    if (uniqueIds.size !== items.length) {

        throw invalidApiResponse();

    }


    return {

        items,

        nextCursor: value.nextCursor

    };

}


// Build a validated workflow-list query.

export function buildWorkflowListPath(
    options: ListWorkflowOptions = {}
): string {

    const params = new URLSearchParams();


    if (options.limit !== undefined) {

        if (
            !Number.isInteger(options.limit) ||

            options.limit < 1 ||

            options.limit > 100
        ) {

            throw new ApiError(
                "Workflow list limit must be between 1 and 100.",
                null,
                "INVALID_QUERY"
            );

        }

        params.set(
            "limit",
            String(options.limit)
        );

    }


    if (options.status !== undefined) {

        if (!isWorkflowStatus(options.status)) {

            throw new ApiError(
                "Invalid workflow status.",
                null,
                "INVALID_QUERY"
            );

        }

        params.set(
            "status",
            options.status
        );

    }


    if (options.cursor !== undefined) {

        if (
            typeof options.cursor !== "string" ||

            options.cursor.length === 0 ||

            options.cursor.length > 1024
        ) {

            throw new ApiError(
                "Invalid pagination cursor.",
                null,
                "INVALID_QUERY"
            );

        }

        params.set(
            "cursor",
            options.cursor
        );

    }


    const query = params.toString();

    return query

        ? `/api/workflows?${query}`

        : "/api/workflows";

}


// Authenticated workflow API factory.

// Validate complete workflow details.

export function decodeWorkflowDetail(
    value: unknown
): WorkflowDetail {

    if (
        !isRecord(value) ||

        typeof value.ownerId !== "string" ||

        !UUID_PATTERN.test(value.ownerId) ||

        typeof value.version !== "number" ||

        !Number.isInteger(value.version) ||

        value.version < 1 ||

        value.version > 2_147_483_647
    ) {

        throw invalidApiResponse();

    }


    const summary = decodeWorkflowSummary(value);

    const parsed =
        draftWorkflowDefinitionSchema.safeParse(
            value.definition
        );

    if (!parsed.success) {

        throw invalidApiResponse();

    }


    return {

        ...summary,

        ownerId: value.ownerId,

        version: value.version,

        definition: parsed.data

    };

}


// Ensure the response belongs to the requested workflow.

function decodeExpectedWorkflow(
    value: unknown,
    id: string
): WorkflowDetail {

    const workflow = decodeWorkflowDetail(value);

    if (
        workflow.id.toLowerCase() !== id.toLowerCase()
    ) {

        throw invalidApiResponse();

    }

    return workflow;

}


// Validate graph validation responses.

export function decodeWorkflowValidationResult(
    value: unknown
): WorkflowValidationResult {

    const parsed =
        workflowValidationResultSchema.safeParse(
            value
        );

    if (!parsed.success) {

        throw invalidApiResponse();

    }

    return parsed.data;

}


// Build an individual workflow API path.

function buildWorkflowPath(
    id: string
): string {

    if (
        typeof id !== "string" ||

        !UUID_PATTERN.test(id)
    ) {

        throw new ApiError(

            "Invalid workflow identifier.",

            null,

            "INVALID_WORKFLOW_ID"

        );

    }

    return `/api/workflows/${id}`;

}


// Validate create and update request bodies.

function parseWorkflowInput<T>(
    schema: ZodType<T>,
    input: unknown
): T {

    const parsed = schema.safeParse(input);

    if (!parsed.success) {

        throw new ApiError(

            "Invalid workflow fields.",

            null,

            "VALIDATION_ERROR",

            parsed.error.issues.map(issue => ({

                path:
                    issue.path.map(String).join(".") || "$",

                code: issue.code,

                message: issue.message

            }))

        );

    }

    return parsed.data;

}

type WorkflowApiClient = Pick<

    AuthStore,

    "requestData" | "requestNoContent"

>;


export function createWorkflowApi(
    client: WorkflowApiClient
) {

    async function list(

        options: ListWorkflowOptions = {},

        signal?: AbortSignal

    ): Promise<WorkflowPage> {

        return client.requestData(

            buildWorkflowListPath(options),

            decodeWorkflowPage,

            {
                method: "GET",
                signal
            }

        );

    }


    // Retrieve a complete workflow.

async function get(

    id: string,

    signal?: AbortSignal

): Promise<WorkflowDetail> {

    return client.requestData(

        buildWorkflowPath(id),

        value => decodeExpectedWorkflow(value, id),

        {
            method: "GET",
            signal
        }

    );

}


// Create a workflow.

async function create(

    input: SaveWorkflowInput,

    signal?: AbortSignal

): Promise<WorkflowDetail> {

    return client.requestData(

        "/api/workflows",

        decodeWorkflowDetail,

        {
            method: "POST",
            body: parseWorkflowInput(
    saveWorkflowSchema,
    input
),
            signal
        }

    );

}


// Update the complete editable workflow.

async function update(

    id: string,

    input: UpdateWorkflowInput,

    signal?: AbortSignal

): Promise<WorkflowDetail> {

    const path = buildWorkflowPath(id);

    const body = parseWorkflowInput(
        updateWorkflowSchema,
        input
    );


    return client.requestData(

        path,

        value => {

            const workflow =
                decodeExpectedWorkflow(value, id);

            if (
                workflow.version !== body.expectedVersion + 1
            ) {

                throw invalidApiResponse();

            }

            return workflow;

        },

        {

            method: "PUT",

            body,

            signal

        }

    );

}


// Delete a workflow.

async function remove(

    id: string,

    signal?: AbortSignal

): Promise<void> {

    return client.requestNoContent(

        buildWorkflowPath(id),

        {
            method: "DELETE",
            signal
        }

    );

}


// Request backend execution-readiness validation.

async function validate(

    id: string,

    signal?: AbortSignal

): Promise<WorkflowValidationResult> {

    return client.requestData(

        `${buildWorkflowPath(id)}/validate`,

        decodeWorkflowValidationResult,

        {
            method: "POST",
            signal
        }

    );

}


return {

    list,

    get,

    create,

    update,

    remove,

    validate

};

}


export type WorkflowApi = ReturnType<
    typeof createWorkflowApi
>;