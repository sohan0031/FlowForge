import { test } from "node:test";

import assert from "node:assert/strict";

import {
    createApiClient
} from "../src/services/api.ts";

import {
    createWorkflowApi
} from "../src/features/workflows/workflow.api.ts";

import type {
    WorkflowSummary,
    WorkflowStatus
} from "../src/features/workflows/workflow.types.ts";


const WORKFLOW: WorkflowSummary = {

    id: "550e8400-e29b-41d4-a716-446655440001",

    name: "Test Workflow",

    description: "Workflow integration test",

    status: "READY",

    createdAt: "2026-01-01T10:00:00.000Z",

    updatedAt: "2026-01-02T10:00:00.000Z"

};


function jsonResponse(

    body: unknown,

    status = 200

): Response {

    return new Response(

        JSON.stringify(body),

        {
            status,

            headers: {
                "Content-Type": "application/json"
            }
        }

    );

}


// TEST 1

test(
    "Workflow API submits pagination and status filters correctly",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            const url = new URL(

                String(input),

                "https://flowforge.invalid"

            );

            assert.equal(
                url.pathname,
                "/api/workflows"
            );

            assert.equal(
                options?.method,
                "GET"
            );

            assert.equal(
                url.searchParams.get("limit"),
                "5"
            );

            assert.equal(
                url.searchParams.get("status"),
                "READY"
            );

            assert.equal(
                url.searchParams.get("cursor"),
                "cursor+value/123"
            );

            return jsonResponse({

                success: true,

                data: {

                    items: [WORKFLOW],

                    nextCursor: "next-cursor"

                }

            });

        };


        const api = createWorkflowApi(
            createApiClient(mockFetch)
        );

        const result = await api.list({

            limit: 5,

            status: "READY",

            cursor: "cursor+value/123"

        });

        assert.deepEqual(

            result,

            {
                items: [WORKFLOW],
                nextCursor: "next-cursor"
            }

        );

    }
);


// TEST 2

test(
    "Workflow API correctly handles an empty workflow page",
    async () => {

        const api = createWorkflowApi(

            createApiClient(
                async input => {

                    assert.equal(
                        input,
                        "/api/workflows"
                    );

                    return jsonResponse({
                        success: true,
                        data: {
                            items: [],
                            nextCursor: null
                        }
                    });

                }
            )

        );

        const result = await api.list();

        assert.deepEqual(

            result,

            {
                items: [],
                nextCursor: null
            }

        );

    }
);


// TEST 3

test(
    "Invalid workflow queries are rejected before sending requests",
    async () => {

        let calls = 0;

        const api = createWorkflowApi(

            createApiClient(
                async () => {

                    calls++;

                    return jsonResponse({
                        success: true,
                        data: {
                            items: [],
                            nextCursor: null
                        }
                    });

                }
            )

        );


        for (const options of [

            { limit: 0 },

            { limit: 101 },

            { limit: 1.5 },

            { cursor: "" },

            { cursor: "a".repeat(1025) },

            { status: "INVALID" as WorkflowStatus }

        ]) {

            await assert.rejects(

                api.list(options),

                {
                    name: "ApiError",
                    code: "INVALID_QUERY"
                }

            );

        }

        assert.equal(calls, 0);

    }
);


// TEST 4

test(
    "Malformed workflow summaries are rejected",
    async () => {

        for (const item of [

            {
                ...WORKFLOW,
                id: "invalid-id"
            },

            {
                ...WORKFLOW,
                name: ""
            },

            {
                ...WORKFLOW,
                description: 123
            },

            {
                ...WORKFLOW,
                status: "UNKNOWN"
            },

            {
                ...WORKFLOW,
                updatedAt: "invalid-date"
            }

        ]) {

            const api = createWorkflowApi(

                createApiClient(
                    async () => jsonResponse({

                        success: true,

                        data: {

                            items: [item],

                            nextCursor: null

                        }

                    })
                )

            );

            await assert.rejects(

                api.list(),

                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }

            );

        }

    }
);


// TEST 5

test(
    "Invalid pagination responses and duplicate workflow records are rejected",
    async () => {

        for (const page of [

            {
                items: null,
                nextCursor: null
            },

            {
                items: [],
                nextCursor: ""
            },

            {
                items: []
            },

            {
                items: [WORKFLOW, WORKFLOW],
                nextCursor: null
            }

        ]) {

            const api = createWorkflowApi(

                createApiClient(
                    async () => jsonResponse({

                        success: true,

                        data: page

                    })
                )

            );

            await assert.rejects(

                api.list(),

                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }

            );

        }

    }
);


// TEST 6

test(
    "Workflow API preserves backend authorization errors",
    async () => {

        const api = createWorkflowApi(

            createApiClient(
                async () => jsonResponse(

                    {
                        success: false,
                        code: "UNAUTHORIZED",
                        message: "Authentication required"
                    },

                    401

                )
            )

        );

        await assert.rejects(

            api.list(),

            {
                name: "ApiError",
                code: "UNAUTHORIZED",
                status: 401
            }

        );

    }
);