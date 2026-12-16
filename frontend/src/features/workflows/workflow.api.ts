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

    WorkflowPage,

    WorkflowStatus,

    ListWorkflowOptions

} from "./workflow.types.ts";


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


    return {

        list

    };

}


export type WorkflowApi = ReturnType<
    typeof createWorkflowApi
>;