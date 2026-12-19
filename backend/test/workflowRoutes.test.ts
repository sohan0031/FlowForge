import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import express from "express";
import type { RequestHandler } from "express";
import { AppError } from "../src/common/errors/AppError.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { notFound } from "../src/middleware/notFound.js";
import { createWorkflowRouter } from "../src/modules/workflows/workflow.routes.js";
import type {
    WorkflowRepository, WorkflowDetail, WorkflowSummary,
    ListWorkflowOptions
} from "../src/modules/workflows/workflow.repository.js";
import type { DraftWorkflowDefinition } from "../src/modules/workflows/workflow.schemas.js";

// The real service imports the shared Prisma client, but the injected
// repository below prevents any database operations in this suite.
process.env.DATABASE_URL ??=
    "postgresql://test:test@127.0.0.1:5432/flowforge_test";
const { WorkflowService } = await import(
    "../src/modules/workflows/workflow.service.js"
);

const OWNER_A = "550e8400-e29b-41d4-a716-446655440001";
const OWNER_B = "550e8400-e29b-41d4-a716-446655440002";
const WORKFLOW_ID = "550e8400-e29b-41d4-a716-446655440003";
const OTHER_ID = "550e8400-e29b-41d4-a716-446655440004";
const MISSING_ID = "550e8400-e29b-41d4-a716-446655440005";
const TIME = new Date("2026-01-01T10:00:00.000Z");
const PATH = "/api/workflows";

const readyDefinition: DraftWorkflowDefinition = {
    nodes: [
        { id: "n1", type: "trigger", label: "Start", position: { x: 0, y: 0 }, config: { mode: "manual" } },
        { id: "n2", type: "output", label: "Output", position: { x: 200, y: 0 }, config: { message: "Hello FlowForge" } }
    ],
    edges: [{ id: "e1", source: "n1", target: "n2" }]
};
const readyInput = { name: "Inventory Monitor", definition: readyDefinition };
const draftInput = { name: "Draft Workflow", definition: { nodes: [], edges: [] } };

function fixture(id: string, ownerId: string): WorkflowDetail {
    return {
        id, ownerId, name: "Existing Workflow", description: null,
        definition: structuredClone(readyDefinition), status: "READY",version: 1,
        createdAt: new Date(TIME), updatedAt: new Date(TIME)
    };
}

const rows = new Map<string, WorkflowDetail>();
let calls = 0;
let failRead = false;
let lastList: { ownerId: string; options: ListWorkflowOptions } | undefined;

function owned(ownerId: string, id: string): WorkflowDetail | null {
    const row = rows.get(id);
    return row?.ownerId === ownerId ? row : null;
}

// Test-only substitute for the repository. PostgreSQL behavior is covered
// separately by workflowRepository.test.ts; this suite checks HTTP wiring.
const repository: Pick<WorkflowRepository, "create" | "findById" | "list" | "update" | "softDelete"> = {
    async create(ownerId, data) {
        calls++;
        const row = { ...fixture(randomUUID(), ownerId), ...data };
        rows.set(row.id, row);
        return row;
    },
    async findById(ownerId, id) {
        calls++;
        if (failRead) throw new Error("private database diagnostic");
        return owned(ownerId, id);
    },
    async list(ownerId, options) {
        calls++;
        lastList = { ownerId, options };
        const items: WorkflowSummary[] = [...rows.values()]
            .filter(row => row.ownerId === ownerId && (!options.status || row.status === options.status))
            .slice(0, options.limit)
            .map(({ id, name, description, status, createdAt, updatedAt }) =>
                ({ id, name, description, status, createdAt, updatedAt }));
        return { items, nextCursor: null };
    },
    async update(ownerId, id, data, expectedVersion) {

    calls++;

    const row = owned(ownerId, id);

    if (!row || row.version !== expectedVersion) {
        return null;
    }

    const updated = {
        ...row,
        ...data,
        version: row.version + 1
    };

    rows.set(id, updated);

    return updated;

},
    async softDelete(ownerId, id) {
        calls++;
        // Simulate visibility after soft deletion; real retention is tested in the DB suite.
        return owned(ownerId, id) ? rows.delete(id) : false;
    }
};

// TEST ONLY: fixed credential-to-identity mapping. Never mount this middleware
// in the normal application, and never treat client-supplied owner IDs as identities.
const authenticate: RequestHandler = (req, res, next) => {
    const authorization = req.get("authorization");
    if (authorization === "Bearer test-owner-a") {
        res.locals.authenticatedUserId = OWNER_A;
    } else if (authorization === "Bearer test-owner-b") {
        res.locals.authenticatedUserId = OWNER_B;
    } else if (authorization !== "Bearer test-missing-context") {
        next(new AppError(401, "UNAUTHORIZED", "Authentication required"));
        return;
    }
    next();
};

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(PATH, createWorkflowRouter(authenticate, new WorkflowService(repository)));
app.use(notFound);
app.use(errorHandler);
const server = createServer(app);
let baseUrl: string;

before(async () => {
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    baseUrl = `http://127.0.0.1:${address.port}`;
});
beforeEach(() => {
    rows.clear();
    rows.set(WORKFLOW_ID, fixture(WORKFLOW_ID, OWNER_A));
    rows.set(OTHER_ID, fixture(OTHER_ID, OWNER_B));
    calls = 0;
    failRead = false;
    lastList = undefined;
});
after(async () => {
    if (server.listening) {
        await new Promise<void>((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
});

function request(method: string, path = PATH, token: string | null = "test-owner-a", body?: unknown) {
    return fetch(baseUrl + path, {
        method,
        headers: {
            ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
            ...(body === undefined ? {} : { "Content-Type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(5000)
    });
}
async function expectError(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    const payload = await response.json();
    assert.equal(payload.success, false);
    assert.equal(payload.code, code);
    assert.equal(typeof payload.message, "string");
    return payload;
}

test("All six workflow endpoints require authentication", async () => {
    const routes = [
        ["POST", PATH], ["GET", PATH], ["GET", `${PATH}/${WORKFLOW_ID}`],
        ["PUT", `${PATH}/${WORKFLOW_ID}`], ["DELETE", `${PATH}/${WORKFLOW_ID}`],
        ["POST", `${PATH}/${WORKFLOW_ID}/validate`]
    ] as const;
    for (const [method, path] of routes) {
        const response = await request(method, path, null);
        assert.equal(response.headers.get("cache-control"), "no-store");
        await expectError(response, 401, "UNAUTHORIZED");
    }
    assert.equal(calls, 0);
});

test("Rejects requests when authentication fails to establish a trusted identity", async () => {
    await expectError(await request("GET", PATH, "test-missing-context"), 401, "UNAUTHORIZED");
    const response = await fetch(baseUrl + PATH, {
        headers: { "X-User-Id": OWNER_A }, signal: AbortSignal.timeout(5000)
    });
    await expectError(response, 401, "UNAUTHORIZED");
    assert.equal(calls, 0);
});

test("POST creates a READY workflow and sets Location and no-store headers", async () => {
    const response = await request("POST", PATH, "test-owner-a", readyInput);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.ownerId, OWNER_A);
    assert.equal(body.data.status, "READY");
    assert.deepEqual(body.data.definition, readyDefinition);
    assert.equal(response.headers.get("location"), `${PATH}/${body.data.id}`);
    assert.ok(rows.has(body.data.id));
});

test("POST creates an incomplete workflow as DRAFT", async () => {
    const response = await request("POST", PATH, "test-owner-a", draftInput);
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.status, "DRAFT");
    assert.equal(body.data.description, null);
});

test("GET list validates query parameters and returns owned summaries", async () => {
    const response = await request("GET", `${PATH}?limit=1&status=READY`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.items[0].id, WORKFLOW_ID);
    assert.equal("definition" in body.data.items[0], false);
    assert.equal(body.data.nextCursor, null);
    assert.deepEqual(lastList, { ownerId: OWNER_A, options: { limit: 1, status: "READY" } });
});

test("GET returns owned workflow details", async () => {
    const response = await request("GET", `${PATH}/${WORKFLOW_ID}`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body, { success: true, data: JSON.parse(JSON.stringify(fixture(WORKFLOW_ID, OWNER_A))) });
});

test("Cross-owner access and missing resources receive consistent 404 responses", async () => {
    const path = `${PATH}/${WORKFLOW_ID}`;
    const requests = [
        request("GET", path, "test-owner-b"),
        request("PUT", path, "test-owner-b", {
    ...draftInput,
    expectedVersion: 1
}),
        request("DELETE", path, "test-owner-b"),
        request("POST", `${path}/validate`, "test-owner-b"),
        request("GET", `${PATH}/${MISSING_ID}`)
    ];
    for (const pending of requests) {
        const body = await expectError(await pending, 404, "WORKFLOW_NOT_FOUND");
        assert.equal(body.message, "Workflow not found");
    }
    assert.deepEqual(rows.get(WORKFLOW_ID), fixture(WORKFLOW_ID, OWNER_A));
});

test("PUT replaces editable fields and recalculates readiness", async () => {
    const response = await request(
    "PUT",
    `${PATH}/${WORKFLOW_ID}`,
    "test-owner-a",
    {
        ...draftInput,
        expectedVersion: 1
    }
);
    
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.id, WORKFLOW_ID);
    assert.equal(body.data.name, draftInput.name);
    assert.equal(body.data.status, "DRAFT");
    assert.deepEqual(body.data.definition, draftInput.definition);
    assert.equal(body.data.version, 2);
});

test("POST validate reports both ready and incomplete graphs without mutating them", async () => {
    const response = await request("POST", `${PATH}/${WORKFLOW_ID}/validate`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: { valid: true, errors: [] } });
    const row = rows.get(WORKFLOW_ID)!;
    rows.set(WORKFLOW_ID, { ...row, definition: draftInput.definition, status: "DRAFT" });
    const beforeValidation = structuredClone(rows.get(WORKFLOW_ID));
    const invalid = await request("POST", `${PATH}/${WORKFLOW_ID}/validate`);
    assert.equal(invalid.status, 200);
    const body = await invalid.json();
    assert.equal(body.success, true);
    assert.equal(body.data.valid, false);
    assert.ok(body.data.errors.length > 0);
    assert.deepEqual(rows.get(WORKFLOW_ID), beforeValidation);
});

test("DELETE returns an empty 204 response and hides the deleted resource", async () => {
    const path = `${PATH}/${WORKFLOW_ID}`;
    const response = await request("DELETE", path);
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
    await expectError(await request("GET", path), 404, "WORKFLOW_NOT_FOUND");
    await expectError(await request("DELETE", path), 404, "WORKFLOW_NOT_FOUND");
});

test("Invalid bodies, IDs and queries are rejected before repository access", async () => {
    const requests = [
        request("POST", PATH, "test-owner-a", { ...readyInput, ownerId: OWNER_B }),
        request("POST", PATH, "test-owner-a", { ...readyInput, status: "READY" }),
        request("PUT", `${PATH}/${WORKFLOW_ID}`, "test-owner-a", { name: "Missing definition", expectedVersion: 1 }),
        request("GET", `${PATH}/invalid-id`),
        request("GET", `${PATH}?limit=101`),
        request("GET", `${PATH}?ownerId=${OWNER_B}`)
    ];
    for (const pending of requests) {
        const body = await expectError(await pending, 400, "VALIDATION_ERROR");
        assert.ok(Array.isArray(body.errors) && body.errors.length > 0);
    }
    await expectError(await request("GET", `${PATH}?cursor=invalid!cursor`), 400, "INVALID_CURSOR");
    assert.equal(calls, 0);
});

test("Malformed JSON is handled by the centralized error handler", async () => {
    const response = await fetch(baseUrl + PATH, {
        method: "POST", headers: { Authorization: "Bearer test-owner-a", "Content-Type": "application/json" },
        body: '{"name":}', signal: AbortSignal.timeout(5000)
    });
    await expectError(response, 400, "INVALID_JSON");
    assert.equal(calls, 0);
});

test("Unexpected asynchronous failures return a safe 500 response", async () => {
    failRead = true;
    const body = await expectError(await request("GET", `${PATH}/${WORKFLOW_ID}`), 500, "INTERNAL_SERVER_ERROR");
    assert.deepEqual(body, { success: false, code: "INTERNAL_SERVER_ERROR", message: "Internal server error" });
});

test("PUT rejects a stale version without overwriting the latest workflow", async () => {

    const path = `${PATH}/${WORKFLOW_ID}`;

    const saved = await request(
        "PUT",
        path,
        "test-owner-a",
        {
            ...draftInput,
            expectedVersion: 1
        }
    );

    assert.equal(saved.status, 200);

    const latest = await saved.json();

    assert.equal(latest.data.version, 2);


    await expectError(
        await request(
            "PUT",
            path,
            "test-owner-a",
            {
                ...readyInput,
                expectedVersion: 1
            }
        ),
        409,
        "WORKFLOW_VERSION_CONFLICT"
    );


    const fetched = await request("GET", path);

    assert.equal(fetched.status, 200);

    assert.deepEqual(
        await fetched.json(),
        latest
    );


    await expectError(
        await request(
            "PUT",
            path,
            "test-owner-a",
            readyInput
        ),
        400,
        "VALIDATION_ERROR"
    );

});
