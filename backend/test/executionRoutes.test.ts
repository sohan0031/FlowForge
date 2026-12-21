import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import express from "express";

import type { RequestHandler } from "express";

import { AppError } from "../src/common/errors/AppError.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { notFound } from "../src/middleware/notFound.js";

import {
    createExecutionRouter
} from "../src/modules/executions/execution.routes.js";

import type {
    ExecutionRepository,
    ExecutionSummary,
    ExecutionDetail,
    NodeExecutionDetail
} from "../src/modules/executions/execution.repository.js";


// TEST ENVIRONMENT

if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL =
        "postgresql://test:test@127.0.0.1:5432/flowforge_test";
}

const { ExecutionService } = await import(
    "../src/modules/executions/execution.service.js"
);


// TEST CONSTANTS

const OWNER = "550e8400-e29b-41d4-a716-446655440001";
const OTHER = "550e8400-e29b-41d4-a716-446655440002";
const WORKFLOW = "550e8400-e29b-41d4-a716-446655440003";
const EXECUTION = "550e8400-e29b-41d4-a716-446655440004";
const MISSING = "550e8400-e29b-41d4-a716-446655440005";
const FAILURE = "550e8400-e29b-41d4-a716-446655440006";

const TIME = new Date("2026-01-01T10:00:00.000Z");

const HISTORY = `/api/workflows/${WORKFLOW}/executions`;
const DETAILS = `/api/executions/${EXECUTION}`;
const NODES = `${DETAILS}/nodes`;


// TEST FIXTURES

const summary: ExecutionSummary = {
    origin: "MANUAL", scheduledAt: null,
    id: EXECUTION,
    workflowId: WORKFLOW,
    status: "COMPLETED",
    createdAt: TIME,
    startedAt: TIME,
    completedAt: new Date(TIME.getTime() + 20)
};

const detail: ExecutionDetail = {
    ...summary,
    workflowSnapshot: {
        nodes: [
            { id: "n1" },
            { id: "n2" }
        ],
        edges: [
            { id: "e1", source: "n1", target: "n2" }
        ]
    },
    output: { message: "Hello FlowForge" },
    error: null,
    nodeExecutions: [
        { status: "COMPLETED" },
        { status: "COMPLETED" }
    ]
};

const nodeResult: NodeExecutionDetail = {
    id: "550e8400-e29b-41d4-a716-446655440007",
    executionId: EXECUTION,
    nodeId: "n1",
    nodeType: "TRIGGER",
    status: "COMPLETED",
    input: null,
    output: { triggered: true },
    error: null,
    skipReason: null,
    startedAt: TIME,
    completedAt: new Date(TIME.getTime() + 10),
    durationMs: 10
};


// REPOSITORY SUBSTITUTE

const repository: Pick<
    ExecutionRepository,
    "list" | "findById" | "findNodes"
> = {

    async list(ownerId, workflowId, options) {

        if (ownerId !== OWNER || workflowId !== WORKFLOW) {
            return null;
        }

        const matches =
            options.status === undefined ||
            options.status === summary.status;

        return {
            items: matches ? [summary] : [],
            nextCursor: null
        };

    },

    async findById(ownerId, executionId) {

        if (ownerId === OWNER && executionId === FAILURE) {
            throw new Error("Sensitive internal database error");
        }

        return ownerId === OWNER && executionId === EXECUTION
            ? detail
            : null;

    },

    async findNodes(ownerId, executionId) {

        return ownerId === OWNER && executionId === EXECUTION
            ? [nodeResult]
            : null;

    }

};


// TEST-ONLY AUTHENTICATION MIDDLEWARE

const authenticate: RequestHandler = (req, res, next) => {

    const authorization = req.get("authorization");

    if (authorization === "Bearer test-owner") {
        res.locals.authenticatedUserId = OWNER;
        next();
        return;
    }

    if (authorization === "Bearer test-other") {
        res.locals.authenticatedUserId = OTHER;
        next();
        return;
    }

    // Deliberately simulate missing server-side auth context.

    if (authorization === "Bearer missing-context") {
        next();
        return;
    }

    next(new AppError(
        401,
        "UNAUTHORIZED",
        "Authentication required"
    ));

};


// ISOLATED EXPRESS APPLICATION

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.use(
    "/api",
    createExecutionRouter(
        authenticate,
        new ExecutionService(repository)
    )
);

app.use(notFound);
app.use(errorHandler);

const server = createServer(app);

let baseUrl: string;


before(async () => {

    const listening = once(server, "listening");

    server.listen(0, "127.0.0.1");

    await listening;

    const address = server.address();

    assert.ok(address);
    assert.notEqual(typeof address, "string");

    if (typeof address === "string") {
        throw new Error("Unexpected server address");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;

});


after(async () => {

    await new Promise<void>((resolve, reject) => {
        server.close(error => {
            if (error) reject(error);
            else resolve();
        });
    });

});


async function get(
    path: string,
    token: string | null = "test-owner",
    extraHeaders: Record<string, string> = {}
) {

    const headers = new Headers(extraHeaders);

    if (token !== null) {
        headers.set("Authorization", `Bearer ${token}`);
    }

    return fetch(`${baseUrl}${path}`, { headers });

}


async function assertError(
    response: Response,
    status: number,
    code: string
) {

    assert.equal(response.status, status);

    const body = await response.json();

    assert.equal(body.success, false);
    assert.equal(body.code, code);

    return body;

}


// TEST 1: AUTHENTICATION REQUIRED

test("Protects all execution history endpoints", async () => {

    for (const path of [HISTORY, DETAILS, NODES]) {

        const response = await get(path, null);

        await assertError(response, 401, "UNAUTHORIZED");

        assert.equal(
            response.headers.get("cache-control"),
            "no-store"
        );

    }

});


// TEST 2: TRUSTED AUTHENTICATION CONTEXT

test("Rejects missing auth context and spoofed identity headers", async () => {

    const response = await get(
        DETAILS,
        "missing-context",
        { "x-user-id": OWNER }
    );

    await assertError(response, 401, "UNAUTHORIZED");

    const spoofed = await get(
        DETAILS,
        null,
        { "x-user-id": OWNER }
    );

    await assertError(spoofed, 401, "UNAUTHORIZED");

});


// TEST 3: EXECUTION HISTORY

test("Returns lightweight execution history with status filtering", async () => {

    const response = await get(HISTORY);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.items[0].id, EXECUTION);
    assert.equal(body.data.nextCursor, null);

    assert.equal(
        "workflowSnapshot" in body.data.items[0],
        false
    );

    assert.equal("output" in body.data.items[0], false);
    assert.equal("error" in body.data.items[0], false);

    const filtered = await get(
        `${HISTORY}?limit=10&status=FAILED`
    );

    assert.equal(filtered.status, 200);

    assert.deepEqual(await filtered.json(), {
        success: true,
        data: {
            items: [],
            nextCursor: null
        }
    });

});


// TEST 4: EXECUTION DETAILS

test("Returns execution details and historical progress", async () => {

    const response = await get(DETAILS);

    assert.equal(response.status, 200);

    assert.equal(
        response.headers.get("cache-control"),
        "no-store"
    );

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.id, EXECUTION);
    assert.equal(body.data.status, "COMPLETED");
    assert.equal(body.data.createdAt, TIME.toISOString());

    assert.deepEqual(body.data.output, {
        message: "Hello FlowForge"
    });

    assert.deepEqual(body.data.progress, {
        completedNodes: 2,
        failedNodes: 0,
        skippedNodes: 0,
        totalNodes: 2
    });

    assert.equal("workflowSnapshot" in body.data, false);
    assert.equal("nodeExecutions" in body.data, false);

});


// TEST 5: NODE RESULTS

test("Returns individual node execution results", async () => {

    const response = await get(NODES);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.items.length, 1);

    const node = body.data.items[0];

    assert.equal(node.nodeId, "n1");
    assert.equal(node.nodeType, "TRIGGER");
    assert.equal(node.status, "COMPLETED");
    assert.equal(node.durationMs, 10);

    assert.deepEqual(node.output, {
        triggered: true
    });

});


// TEST 6: RESOURCE ISOLATION

test("Returns consistent 404 errors for inaccessible resources", async () => {

    await assertError(
        await get(HISTORY, "test-other"),
        404,
        "WORKFLOW_NOT_FOUND"
    );

    for (const path of [DETAILS, NODES]) {

        await assertError(
            await get(path, "test-other"),
            404,
            "EXECUTION_NOT_FOUND"
        );

    }

    await assertError(
        await get(`/api/workflows/${MISSING}/executions`),
        404,
        "WORKFLOW_NOT_FOUND"
    );

    await assertError(
        await get(`/api/executions/${MISSING}`),
        404,
        "EXECUTION_NOT_FOUND"
    );

    await assertError(
        await get(`/api/executions/${MISSING}/nodes`),
        404,
        "EXECUTION_NOT_FOUND"
    );

});


// TEST 7: REQUEST VALIDATION

test("Rejects malformed identifiers, filters and cursors", async () => {

    const invalidPaths = [
        "/api/workflows/invalid-id/executions",
        "/api/executions/invalid-id",
        "/api/executions/invalid-id/nodes",
        `${HISTORY}?limit=0`,
        `${HISTORY}?limit=101`,
        `${HISTORY}?status=INVALID`,
        `${HISTORY}?limit=10&limit=20`,
        `${HISTORY}?ownerId=${OTHER}`
    ];

    for (const path of invalidPaths) {

        await assertError(
            await get(path),
            400,
            "VALIDATION_ERROR"
        );

    }

    await assertError(
        await get(`${HISTORY}?cursor=invalid!cursor`),
        400,
        "INVALID_CURSOR"
    );

});


// TEST 8: SAFE INTERNAL ERROR RESPONSES

test("Does not expose sensitive internal errors", async () => {

    const response = await get(
        `/api/executions/${FAILURE}`
    );

    const body = await assertError(
        response,
        500,
        "INTERNAL_SERVER_ERROR"
    );

    assert.equal(body.message, "Internal server error");

    assert.equal(
        JSON.stringify(body).includes(
            "Sensitive internal database error"
        ),
        false
    );

    assert.equal("stack" in body, false);

});