import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";

import { AppError } from "../src/common/errors/AppError.js";

import {
    encodeExecutionCursor,
    decodeExecutionCursor
} from "../src/modules/executions/execution.cursor.js";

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

const OWNER_ID = "550e8400-e29b-41d4-a716-446655440001";
const OTHER_OWNER = "550e8400-e29b-41d4-a716-446655440002";
const WORKFLOW_ID = "550e8400-e29b-41d4-a716-446655440003";
const EXECUTION_ID = "550e8400-e29b-41d4-a716-446655440004";
const OTHER_WORKFLOW = "550e8400-e29b-41d4-a716-446655440005";

const TIMESTAMP = new Date("2026-01-01T10:00:00.000Z");


// TEST FIXTURES

const summary: ExecutionSummary = {
    origin: "MANUAL", scheduledAt: null,
    id: EXECUTION_ID,
    workflowId: WORKFLOW_ID,
    status: "FAILED",
    createdAt: TIMESTAMP,
    startedAt: TIMESTAMP,
    completedAt: new Date(TIMESTAMP.getTime() + 100)
};

const detail: ExecutionDetail = {
    ...summary,
    workflowSnapshot: {
        nodes: [
            { id: "n1" },
            { id: "n2" },
            { id: "n3" },
            { id: "n4" }
        ],
        edges: []
    },
    output: null,
    error: {
        code: "NODE_EXECUTION_FAILED",
        message: "Test failure"
    },
    nodeExecutions: [
        { status: "COMPLETED" },
        { status: "COMPLETED" },
        { status: "FAILED" },
        { status: "SKIPPED" }
    ]
};

const nodeResult: NodeExecutionDetail = {
    id: "550e8400-e29b-41d4-a716-446655440006",
    executionId: EXECUTION_ID,
    nodeId: "n1",
    nodeType: "TRIGGER",
    status: "COMPLETED",
    input: null,
    output: { triggered: true },
    error: null,
    skipReason: null,
    startedAt: TIMESTAMP,
    completedAt: new Date(TIMESTAMP.getTime() + 10),
    durationMs: 10
};

const cursorPosition = {
    createdAt: TIMESTAMP,
    id: EXECUTION_ID
};


// REPOSITORY TEST DOUBLE

type Persistence = Pick<
    ExecutionRepository,
    "list" | "findById" | "findNodes"
>;

function createRepository(
    overrides: Partial<Persistence> = {}
) {
    const defaults: Persistence = {
        async list() {
            return {
                items: [],
                nextCursor: null
            };
        },
        async findById() {
            return null;
        },
        async findNodes() {
            return null;
        }
    };

    return {
        list: mock.fn(overrides.list ?? defaults.list),
        findById: mock.fn(
            overrides.findById ?? defaults.findById
        ),
        findNodes: mock.fn(
            overrides.findNodes ?? defaults.findNodes
        )
    };
}

function matchesError(
    statusCode: number,
    code: string
) {
    return (error: unknown): boolean =>
        error instanceof AppError &&
        error.statusCode === statusCode &&
        error.code === code;
}


// TEST 1: DEFAULT PAGINATION

test("Applies default execution pagination", async () => {
    const repository = createRepository();
    const service = new ExecutionService(repository);

    const result = await service.list(
        OWNER_ID, WORKFLOW_ID, {}
    );

    assert.deepEqual(result, {
        items: [],
        nextCursor: null
    });

    assert.deepEqual(
        repository.list.mock.calls[0]?.arguments,
        [OWNER_ID, WORKFLOW_ID, { limit: 20 }]
    );
});


// TEST 2: CURSOR ROUND TRIP

test("Encodes and decodes execution pagination cursors", async () => {
    const repository = createRepository({
        async list(_ownerId, _workflowId, options) {
            return options.cursor
                ? { items: [], nextCursor: null }
                : {
                    items: [summary],
                    nextCursor: cursorPosition
                };
        }
    });

    const service = new ExecutionService(repository);

    const first = await service.list(
        OWNER_ID,
        WORKFLOW_ID,
        { limit: "1", status: "FAILED" }
    );

    assert.deepEqual(first.items, [summary]);
    assert.ok(first.nextCursor);

    assert.deepEqual(
        decodeExecutionCursor(
            first.nextCursor,
            OWNER_ID,
            WORKFLOW_ID,
            "FAILED"
        ),
        cursorPosition
    );

    const second = await service.list(
        OWNER_ID,
        WORKFLOW_ID,
        {
            limit: "1",
            status: "FAILED",
            cursor: first.nextCursor
        }
    );

    assert.deepEqual(
        repository.list.mock.calls[1]?.arguments,
        [
            OWNER_ID,
            WORKFLOW_ID,
            {
                limit: 1,
                status: "FAILED",
                cursor: cursorPosition
            }
        ]
    );

    assert.deepEqual(second, {
        items: [],
        nextCursor: null
    });
});


// TEST 3: INVALID INPUTS

test("Rejects invalid execution queries and identifiers", async () => {
    const repository = createRepository();
    const service = new ExecutionService(repository);

    const expected = matchesError(
        400, "VALIDATION_ERROR"
    );

    const invalidQueries = [
        { limit: "0" },
        { limit: "101" },
        { limit: "1.5" },
        { limit: ["10", "20"] },
        { status: "INVALID" },
        { cursor: "" },
        { cursor: "x".repeat(1025) },
        { ownerId: OTHER_OWNER },
        { offset: "20" }
    ];

    for (const query of invalidQueries) {
        await assert.rejects(
            service.list(OWNER_ID, WORKFLOW_ID, query),
            expected
        );
    }

    await assert.rejects(
        service.list(OWNER_ID, "invalid-id", {}),
        expected
    );

    await assert.rejects(
        service.findById(OWNER_ID, "invalid-id"),
        expected
    );

    await assert.rejects(
        service.findNodes(OWNER_ID, "invalid-id"),
        expected
    );

    assert.equal(repository.list.mock.callCount(), 0);
    assert.equal(repository.findById.mock.callCount(), 0);
    assert.equal(repository.findNodes.mock.callCount(), 0);
});


// TEST 4: MALFORMED CURSORS

test("Rejects malformed execution pagination cursors", async () => {
    const repository = createRepository();
    const service = new ExecutionService(repository);

    const payload = {
        version: 1,
        scope: "executions",
        ownerId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        status: null,
        createdAt: TIMESTAMP.toISOString(),
        id: EXECUTION_ID
    };

    const encode = (value: unknown) =>
        Buffer.from(
            JSON.stringify(value), "utf8"
        ).toString("base64url");

    const malformed = [
        "invalid!cursor",
        Buffer.from("not-json").toString("base64url"),
        encode({}),
        encode({ ...payload, version: 2 }),
        encode({ ...payload, scope: "workflows" }),
        encode({ ...payload, id: "invalid-id" }),
        encode({ ...payload, createdAt: "invalid-date" }),
        encode({
            ...payload,
            createdAt: "2026-02-30T10:00:00.000Z"
        }),
        encode({ ...payload, extra: true }),
        encode(payload) + "="
    ];

    for (const cursor of malformed) {
        await assert.rejects(
            service.list(
                OWNER_ID, WORKFLOW_ID, { cursor }
            ),
            matchesError(400, "INVALID_CURSOR")
        );
    }

    assert.equal(repository.list.mock.callCount(), 0);
});


// TEST 5: CURSOR SCOPE ISOLATION

test("Rejects cursors belonging to another pagination scope", async () => {
    const repository = createRepository();
    const service = new ExecutionService(repository);

    const cursor = encodeExecutionCursor(
        cursorPosition,
        OWNER_ID,
        WORKFLOW_ID,
        "FAILED"
    );

    const expected = matchesError(
        400, "INVALID_CURSOR"
    );

    await assert.rejects(
        service.list(
            OTHER_OWNER,
            WORKFLOW_ID,
            { status: "FAILED", cursor }
        ),
        expected
    );

    await assert.rejects(
        service.list(
            OWNER_ID,
            OTHER_WORKFLOW,
            { status: "FAILED", cursor }
        ),
        expected
    );

    await assert.rejects(
        service.list(
            OWNER_ID,
            WORKFLOW_ID,
            { status: "COMPLETED", cursor }
        ),
        expected
    );

    await assert.rejects(
        service.list(
            OWNER_ID, WORKFLOW_ID, { cursor }
        ),
        expected
    );

    assert.equal(repository.list.mock.callCount(), 0);
});


// TEST 6: WORKFLOW NOT FOUND

test("Returns 404 for inaccessible workflow history", async () => {
    const repository = createRepository({
        async list() {
            return null;
        }
    });

    const service = new ExecutionService(repository);

    await assert.rejects(
        service.list(OWNER_ID, WORKFLOW_ID, {}),
        matchesError(404, "WORKFLOW_NOT_FOUND")
    );
});


// TEST 7: EXECUTION DETAILS AND PROGRESS

test("Returns execution details with historical progress", async () => {
    const repository = createRepository({
        async findById() {
            return detail;
        }
    });

    const service = new ExecutionService(repository);

    const result = await service.findById(
        OWNER_ID, EXECUTION_ID
    );

    assert.deepEqual(result, {
        ...summary,
        output: detail.output,
        error: detail.error,
        progress: {
            completedNodes: 2,
            failedNodes: 1,
            skippedNodes: 1,
            totalNodes: 4
        }
    });

    assert.equal("workflowSnapshot" in result, false);
    assert.equal("nodeExecutions" in result, false);

    assert.deepEqual(
        repository.findById.mock.calls[0]?.arguments,
        [OWNER_ID, EXECUTION_ID]
    );
});


// TEST 8: INCOMPLETE EXECUTION PROGRESS

test("Calculates progress for unfinished executions", async () => {
    const repository = createRepository({
        async findById() {
            return {
                ...detail,
                status: "RUNNING",
                completedAt: null,
                error: null,
                nodeExecutions: [
                    { status: "COMPLETED" },
                    { status: "RUNNING" },
                    { status: "PENDING" }
                ]
            };
        }
    });

    const service = new ExecutionService(repository);

    const result = await service.findById(
        OWNER_ID, EXECUTION_ID
    );

    assert.deepEqual(result.progress, {
        completedNodes: 1,
        failedNodes: 0,
        skippedNodes: 0,
        totalNodes: 4
    });
});


// TEST 9: INVALID STORED SNAPSHOT

test("Rejects corrupted historical workflow snapshots", async () => {
    const repository = createRepository({
        async findById() {
            return {
                ...detail,
                workflowSnapshot: {
                    nodes: "invalid"
                }
            };
        }
    });

    const service = new ExecutionService(repository);

    await assert.rejects(
        service.findById(OWNER_ID, EXECUTION_ID),
        {
            message:
                "Stored execution snapshot has an invalid structure"
        }
    );
});


// TEST 10: NODE EXECUTION RESULTS

test("Returns owned node results including empty results", async () => {
    const repository = createRepository({
        async findNodes() {
            return [nodeResult];
        }
    });

    const service = new ExecutionService(repository);

    const result = await service.findNodes(
        OWNER_ID, EXECUTION_ID
    );

    assert.deepEqual(result, {
        items: [nodeResult]
    });

    assert.deepEqual(
        repository.findNodes.mock.calls[0]?.arguments,
        [OWNER_ID, EXECUTION_ID]
    );

    const emptyRepository = createRepository({
        async findNodes() {
            return [];
        }
    });

    const emptyService =
        new ExecutionService(emptyRepository);

    assert.deepEqual(
        await emptyService.findNodes(
            OWNER_ID, EXECUTION_ID
        ),
        { items: [] }
    );
});


// TEST 11: EXECUTION NOT FOUND

test("Returns consistent 404 errors for inaccessible executions", async () => {
    const repository = createRepository();
    const service = new ExecutionService(repository);

    const expected = matchesError(
        404, "EXECUTION_NOT_FOUND"
    );

    await assert.rejects(
        service.findById(OTHER_OWNER, EXECUTION_ID),
        expected
    );

    await assert.rejects(
        service.findNodes(OTHER_OWNER, EXECUTION_ID),
        expected
    );

    assert.deepEqual(
        repository.findById.mock.calls[0]?.arguments,
        [OTHER_OWNER, EXECUTION_ID]
    );

    assert.deepEqual(
        repository.findNodes.mock.calls[0]?.arguments,
        [OTHER_OWNER, EXECUTION_ID]
    );
});