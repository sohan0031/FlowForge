import { z } from "zod";

import {

    ApiError,

    invalidApiResponse

} from "../../services/api.ts";

import type {
    AuthStore
} from "../auth/auth.store.ts";

import {

    executionStatusSchema,

    executionPageSchema,

    executionDetailSchema,

    executionNodesSchema

} from "./execution.schemas.ts";

import type {

    ExecutionPage,

    ExecutionDetail,

    ExecutionNodes,

    ListExecutionOptions

} from "./execution.types.ts";


type ExecutionApiClient = Pick<
    AuthStore,
    "requestData"
>;


function sameId(
    first: string,
    second: string
): boolean {

    return first.toLowerCase() ===
        second.toLowerCase();

}


function validateResourceId(
    id: string,
    resource: "workflow" | "execution"
): string {

    const parsed = z.uuid().safeParse(id);

    if (!parsed.success) {

        throw new ApiError(

            `Invalid ${resource} identifier.`,

            null,

            resource === "workflow"
                ? "INVALID_WORKFLOW_ID"
                : "INVALID_EXECUTION_ID"

        );

    }

    return parsed.data;

}


export function buildExecutionListPath(

    workflowId: string,

    options: ListExecutionOptions = {}

): string {

    const id = validateResourceId(
        workflowId,
        "workflow"
    );

    const params = new URLSearchParams();


    if (options.limit !== undefined) {

        if (
            !Number.isInteger(options.limit) ||
            options.limit < 1 ||
            options.limit > 100
        ) {

            throw new ApiError(

                "Execution list limit must be between 1 and 100.",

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

        if (
            !executionStatusSchema.safeParse(
                options.status
            ).success
        ) {

            throw new ApiError(

                "Invalid execution status.",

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


    const path =
        `/api/workflows/${id}/executions`;

    const query = params.toString();

    return query
        ? `${path}?${query}`
        : path;

}


export function buildExecutionPath(
    executionId: string
): string {

    const id = validateResourceId(
        executionId,
        "execution"
    );

    return `/api/executions/${id}`;

}


export function decodeExecutionPage(

    value: unknown,

    workflowId: string

): ExecutionPage {

    const parsed =
        executionPageSchema.safeParse(value);

    if (!parsed.success) {

        throw invalidApiResponse();

    }

    const ids = new Set<string>();


    for (const execution of parsed.data.items) {

        const id = execution.id.toLowerCase();

        if (
            !sameId(
                execution.workflowId,
                workflowId
            ) ||
            ids.has(id)
        ) {

            throw invalidApiResponse();

        }

        ids.add(id);

    }

    return parsed.data;

}


export function decodeExecutionDetail(

    value: unknown,

    executionId: string

): ExecutionDetail {

    const parsed =
        executionDetailSchema.safeParse(value);

    if (
        !parsed.success ||
        !sameId(
            parsed.data.id,
            executionId
        )
    ) {

        throw invalidApiResponse();

    }

    return parsed.data;

}


export function decodeExecutionNodes(

    value: unknown,

    executionId: string

): ExecutionNodes {

    const parsed =
        executionNodesSchema.safeParse(value);

    if (!parsed.success) {

        throw invalidApiResponse();

    }

    const recordIds = new Set<string>();

    const nodeIds = new Set<string>();


    for (const node of parsed.data.items) {

        const recordId = node.id.toLowerCase();

        if (

            !sameId(
                node.executionId,
                executionId
            ) ||

            recordIds.has(recordId) ||

            nodeIds.has(node.nodeId)

        ) {

            throw invalidApiResponse();

        }

        recordIds.add(recordId);

        nodeIds.add(node.nodeId);

    }

    return parsed.data;

}


const acceptedRun = z.strictObject({
    executionId: z.uuid(), workflowId: z.uuid(), status: z.literal("PENDING")
});
export type RunResult = ExecutionDetail | { id: string; workflowId: string; status: "PENDING" };

export function createExecutionApi(
    client: ExecutionApiClient
) {

    async function list(

        workflowId: string,

        options: ListExecutionOptions = {},

        signal?: AbortSignal

    ): Promise<ExecutionPage> {

        return client.requestData(

            buildExecutionListPath(
                workflowId,
                options
            ),

            value => decodeExecutionPage(
                value,
                workflowId
            ),

            {
                method: "GET",
                signal
            }

        );

    }


    async function get(

        executionId: string,

        signal?: AbortSignal

    ): Promise<ExecutionDetail> {

        return client.requestData(

            buildExecutionPath(executionId),

            value => decodeExecutionDetail(
                value,
                executionId
            ),

            {
                method: "GET",
                signal
            }

        );

    }


    async function listNodes(

        executionId: string,

        signal?: AbortSignal

    ): Promise<ExecutionNodes> {

        return client.requestData(

            `${buildExecutionPath(executionId)}/nodes`,

            value => decodeExecutionNodes(
                value,
                executionId
            ),

            {
                method: "GET",
                signal
            }

        );

    }


    async function submit(workflowId: string, signal?: AbortSignal, parent?: string): Promise<RunResult> {
        const id = validateResourceId(workflowId, "workflow");
        const path = parent === undefined ? "/api/workflows/" + id + "/execute" : buildExecutionPath(parent) + "/retry";
        return client.requestData(path, value => {
            const accepted = acceptedRun.safeParse(value);
            if (accepted.success && sameId(accepted.data.workflowId, id)) {
                return { id: accepted.data.executionId, workflowId: id, status: accepted.data.status };
            }
            const parsed = executionDetailSchema.safeParse(value);
            if (!parsed.success || !sameId(parsed.data.workflowId, id) ||
                !["COMPLETED", "FAILED"].includes(parsed.data.status)) throw invalidApiResponse();
            return parsed.data;
        }, { method: "POST", body: {}, signal, timeoutMs: 45_000 });
    }

    return {

        execute: (workflowId: string, signal?: AbortSignal) => submit(workflowId, signal),
        retry: (parent: string, workflowId: string, signal?: AbortSignal) => submit(workflowId, signal, parent),
        list,

        get,

        listNodes

    };

}


export type ExecutionApi = ReturnType<
    typeof createExecutionApi
>;