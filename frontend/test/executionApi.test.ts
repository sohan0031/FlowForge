import { test } from "node:test";

import assert from "node:assert/strict";

import { ApiError } from "../src/services/api.ts";

import {

    buildExecutionListPath,

    buildExecutionPath,

    decodeExecutionPage,

    decodeExecutionDetail,

    decodeExecutionNodes,

    createExecutionApi

} from "../src/features/executions/execution.api.ts";

import type {

    ExecutionStatus,

    ListExecutionOptions

} from "../src/features/executions/execution.types.ts";


const WORKFLOW_ID =
    "11111111-1111-4111-8111-111111111111";

const EXECUTION_ID =
    "22222222-2222-4222-8222-222222222222";

const NODE_RECORD_ID =
    "33333333-3333-4333-8333-333333333333";

const OTHER_ID =
    "44444444-4444-4444-8444-444444444444";

const CREATED_AT = "2026-12-17T10:00:00.000Z";

const STARTED_AT = "2026-12-17T10:00:01.000Z";

const COMPLETED_AT = "2026-12-17T10:00:02.000Z";


const executionSummary = {

    id: EXECUTION_ID,

    workflowId: WORKFLOW_ID,

    status: "COMPLETED",

    createdAt: CREATED_AT,

    startedAt: STARTED_AT,

    completedAt: COMPLETED_AT

};


const executionDetail = {

    ...executionSummary,

    output: {
        message: "Execution completed."
    },

    error: null,

    progress: {

        completedNodes: 1,

        failedNodes: 0,

        skippedNodes: 0,

        totalNodes: 1

    }

};


const nodeExecution = {

    id: NODE_RECORD_ID,

    executionId: EXECUTION_ID,

    nodeId: "node_1",

    nodeType: "TRIGGER",

    status: "COMPLETED",

    input: null,

    output: {
        triggered: true
    },

    error: null,

    skipReason: null,

    startedAt: STARTED_AT,

    completedAt: COMPLETED_AT,

    durationMs: 1000

};


interface RecordedRequest {

    path: string;

    method: string | undefined;

    signal: AbortSignal | undefined;

}


function createMockApi(response: unknown) {

    const requests: RecordedRequest[] = [];

    const client: Parameters<
        typeof createExecutionApi
    >[0] = {

        async requestData(
            path,
            decoder,
            options
        ) {

            requests.push({

                path,

                method: options?.method,

                signal: options?.signal

            });

            return decoder(response);

        }

    };

    return {

        api: createExecutionApi(client),

        requests

    };

}


// Query and path validation.

test("Builds execution list paths", () => {

    assert.equal(

        buildExecutionListPath(WORKFLOW_ID),

        `/api/workflows/${WORKFLOW_ID}/executions`

    );

    assert.equal(

        buildExecutionListPath(
            WORKFLOW_ID,
            {
                limit: 20,
                status: "COMPLETED",
                cursor: "opaque+/="
            }
        ),

        `/api/workflows/${WORKFLOW_ID}/executions` +
        "?limit=20&status=COMPLETED&cursor=opaque%2B%2F%3D"

    );

});


test("Builds individual execution paths", () => {

    assert.equal(

        buildExecutionPath(EXECUTION_ID),

        `/api/executions/${EXECUTION_ID}`

    );

});


test("Rejects invalid resource identifiers", () => {

    for (
        const id of [
            "",
            "invalid-id",
            "../auth/me",
            `${EXECUTION_ID}?limit=100`
        ]
    ) {

        assert.throws(

            () => buildExecutionPath(id),

            ApiError

        );

        assert.throws(

            () => buildExecutionListPath(id),

            ApiError

        );

    }

});


test("Rejects invalid execution list options", () => {

    const invalidOptions: ListExecutionOptions[] = [

        { limit: 0 },

        { limit: 101 },

        { limit: 1.5 },

        { limit: Number.NaN },

        { status: "UNKNOWN" as ExecutionStatus },

        { cursor: "" },

        { cursor: "a".repeat(1025) }

    ];

    for (const options of invalidOptions) {

        assert.throws(

            () => buildExecutionListPath(
                WORKFLOW_ID,
                options
            ),

            ApiError

        );

    }

});


// Execution page validation.

test("Decodes execution pages and empty results", () => {

    const page = {

        items: [executionSummary],

        nextCursor: "next-page"

    };

    assert.deepEqual(

        decodeExecutionPage(page, WORKFLOW_ID),

        page

    );

    assert.deepEqual(

        decodeExecutionPage(
            {
                items: [],
                nextCursor: null
            },
            WORKFLOW_ID
        ),

        {
            items: [],
            nextCursor: null
        }

    );

});


test("Rejects malformed execution pages", () => {

    const invalidPages = [

        null,

        {},

        { items: [], nextCursor: "" },

        { items: [], nextCursor: 100 },

        {
            items: [
                {
                    ...executionSummary,
                    status: "UNKNOWN"
                }
            ],
            nextCursor: null
        },

        {
            items: [
                {
                    ...executionSummary,
                    createdAt: "invalid-date"
                }
            ],
            nextCursor: null
        }

    ];

    for (const page of invalidPages) {

        assert.throws(

            () => decodeExecutionPage(
                page,
                WORKFLOW_ID
            ),

            ApiError

        );

    }

});


test("Rejects executions belonging to different workflows", () => {

    assert.throws(

        () => decodeExecutionPage(

            {
                items: [
                    {
                        ...executionSummary,
                        workflowId: OTHER_ID
                    }
                ],
                nextCursor: null
            },

            WORKFLOW_ID

        ),

        ApiError

    );

});


test("Rejects duplicate execution identifiers", () => {

    assert.throws(

        () => decodeExecutionPage(

            {
                items: [
                    executionSummary,
                    executionSummary
                ],
                nextCursor: null
            },

            WORKFLOW_ID

        ),

        ApiError

    );

});


// Execution detail validation.

test("Decodes complete execution details", () => {

    assert.deepEqual(

        decodeExecutionDetail(
            executionDetail,
            EXECUTION_ID
        ),

        executionDetail

    );

});


test("Rejects invalid execution progress", () => {

    const invalidProgress = [

        {
            completedNodes: 2,
            failedNodes: 0,
            skippedNodes: 0,
            totalNodes: 1
        },

        {
            completedNodes: -1,
            failedNodes: 0,
            skippedNodes: 0,
            totalNodes: 1
        },

        {
            completedNodes: 0.5,
            failedNodes: 0,
            skippedNodes: 0,
            totalNodes: 1
        }

    ];

    for (const progress of invalidProgress) {

        assert.throws(

            () => decodeExecutionDetail(

                {
                    ...executionDetail,
                    progress
                },

                EXECUTION_ID

            ),

            ApiError

        );

    }

});


test("Rejects execution details with unexpected identifiers", () => {

    assert.throws(

        () => decodeExecutionDetail(
            executionDetail,
            OTHER_ID
        ),

        ApiError

    );

});


// Node execution validation.

test("Decodes node results and empty node collections", () => {

    assert.deepEqual(

        decodeExecutionNodes(

            { items: [nodeExecution] },

            EXECUTION_ID

        ),

        { items: [nodeExecution] }

    );

    assert.deepEqual(

        decodeExecutionNodes(

            { items: [] },

            EXECUTION_ID

        ),

        { items: [] }

    );

});


test("Rejects malformed node execution results", () => {

    const invalidNodes = [

        {
            ...nodeExecution,
            status: "UNKNOWN"
        },

        {
            ...nodeExecution,
            nodeType: "UNKNOWN"
        },

        {
            ...nodeExecution,
            durationMs: -1
        },

        {
            ...nodeExecution,
            executionId: OTHER_ID
        }

    ];

    for (const node of invalidNodes) {

        assert.throws(

            () => decodeExecutionNodes(

                { items: [node] },

                EXECUTION_ID

            ),

            ApiError

        );

    }

});


test("Rejects duplicate node execution records", () => {

    assert.throws(

        () => decodeExecutionNodes(

            {
                items: [
                    nodeExecution,
                    nodeExecution
                ]
            },

            EXECUTION_ID

        ),

        ApiError

    );

    assert.throws(

        () => decodeExecutionNodes(

            {
                items: [
                    nodeExecution,
                    {
                        ...nodeExecution,
                        id: OTHER_ID
                    }
                ]
            },

            EXECUTION_ID

        ),

        ApiError

    );

});


// API integration.

test("Lists executions using the authenticated API client", async () => {

    const response = {

        items: [executionSummary],

        nextCursor: null

    };

    const { api, requests } =
        createMockApi(response);

    const controller = new AbortController();

    const result = await api.list(

        WORKFLOW_ID,

        {
            limit: 20,
            status: "COMPLETED"
        },

        controller.signal

    );

    assert.deepEqual(result, response);

    assert.deepEqual(requests, [

        {
            path:
                `/api/workflows/${WORKFLOW_ID}/executions` +
                "?limit=20&status=COMPLETED",

            method: "GET",

            signal: controller.signal
        }

    ]);

});


test("Retrieves execution details using the API client", async () => {

    const { api, requests } =
        createMockApi(executionDetail);

    const controller = new AbortController();

    const result = await api.get(
        EXECUTION_ID,
        controller.signal
    );

    assert.deepEqual(result, executionDetail);

    assert.deepEqual(requests, [

        {
            path: `/api/executions/${EXECUTION_ID}`,

            method: "GET",

            signal: controller.signal
        }

    ]);

});


test("Retrieves individual node execution results", async () => {

    const response = {

        items: [nodeExecution]

    };

    const { api, requests } =
        createMockApi(response);

    const controller = new AbortController();

    const result = await api.listNodes(
        EXECUTION_ID,
        controller.signal
    );

    assert.deepEqual(result, response);

    assert.deepEqual(requests, [

        {
            path: `/api/executions/${EXECUTION_ID}/nodes`,

            method: "GET",

            signal: controller.signal
        }

    ]);

});


test("Rejects malformed responses from the API client", async () => {

    const { api } = createMockApi({

        unexpected: true

    });

    await assert.rejects(

        () => api.get(EXECUTION_ID),

        ApiError

    );

});


test("Rejects invalid identifiers before making requests", async () => {

    const { api, requests } =
        createMockApi({});

    await assert.rejects(

        () => api.get("../auth/me"),

        ApiError

    );

    await assert.rejects(

        () => api.list("invalid-workflow"),

        ApiError

    );

    await assert.rejects(

        () => api.listNodes("invalid-execution"),

        ApiError

    );

    assert.equal(requests.length, 0);

});
test("Manual execution posts to the owned workflow path and validates terminal response", async () => {
    const { api, requests } = createMockApi(executionDetail);
    const controller = new AbortController();
    assert.deepEqual(await api.execute(WORKFLOW_ID, controller.signal), executionDetail);
    assert.deepEqual(requests, [{ path: "/api/workflows/" + WORKFLOW_ID + "/execute", method: "POST", signal: controller.signal }]);
    for (const response of [{ ...executionDetail, workflowId: OTHER_ID },
        { ...executionDetail, status: "RUNNING" }]) {
        await assert.rejects(createMockApi(response).api.execute(WORKFLOW_ID), { code: "INVALID_RESPONSE" });
    }
});

test("Queued acceptance requires a matching workflow and a pending execution identifier", async () => {
    const data = { executionId: EXECUTION_ID, workflowId: WORKFLOW_ID, status: "PENDING" };
    assert.deepEqual(await createMockApi(data).api.execute(WORKFLOW_ID),
        { id: EXECUTION_ID, workflowId: WORKFLOW_ID, status: "PENDING" });
    for (const response of [{ ...data, workflowId: OTHER_ID }, { ...data, executionId: "invalid" },
        { ...data, status: "RUNNING" }]) {
        await assert.rejects(createMockApi(response).api.execute(WORKFLOW_ID), { code: "INVALID_RESPONSE" });
    }
});

test("Retries post to the failed execution and validate the resulting workflow", async () => {
    const data = { executionId: OTHER_ID, workflowId: WORKFLOW_ID, status: "PENDING" };
    const { api, requests } = createMockApi(data);
    assert.equal((await api.retry(EXECUTION_ID, WORKFLOW_ID)).id, OTHER_ID);
    assert.equal(requests[0]?.path, "/api/executions/" + EXECUTION_ID + "/retry");
    assert.equal(requests[0]?.method, "POST");
    await assert.rejects(api.retry(EXECUTION_ID, OTHER_ID), { code: "INVALID_RESPONSE" });
});
