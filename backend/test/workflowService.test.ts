import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";

import { AppError } from
    "../src/common/errors/AppError.js";

import {
    encodeWorkflowCursor,
    decodeWorkflowCursor
} from "../src/modules/workflows/workflow.cursor.js";

import type {
    WorkflowRepository,
    WorkflowDetail,
    WorkflowSummary,
    SaveWorkflowData
} from "../src/modules/workflows/workflow.repository.js";

import type {
    DraftWorkflowDefinition
} from "../src/modules/workflows/workflow.schemas.js";


// ==========================================
// TEST ENVIRONMENT
// ==========================================

// The service imports the shared Prisma client.
// Provide a placeholder URL if no URL is configured.
// The injected repository prevents database queries.

if (!process.env.DATABASE_URL) {

    process.env.DATABASE_URL =
        "postgresql://test:test@127.0.0.1:5432/flowforge_test";

}

const { WorkflowService } = await import(
    "../src/modules/workflows/workflow.service.js"
);


// ==========================================
// TEST CONSTANTS
// ==========================================

const OWNER_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const OTHER_OWNER_ID =
    "550e8400-e29b-41d4-a716-446655440002";

const WORKFLOW_ID =
    "550e8400-e29b-41d4-a716-446655440003";

const TIMESTAMP =
    new Date("2026-01-01T10:00:00.000Z");


// ==========================================
// TEST FIXTURES
// ==========================================

function readyDefinition(): DraftWorkflowDefinition {

    return {

        nodes: [
            {
                id: "n1",
                type: "trigger",
                label: "Start",
                position: { x: 100, y: 100 },
                config: {
                    mode: "manual"
                }
            },
            {
                id: "n2",
                type: "output",
                label: "Output",
                position: { x: 300, y: 100 },
                config: {
                    message: "Hello FlowForge"
                }
            }
        ],

        edges: [
            {
                id: "e1",
                source: "n1",
                target: "n2"
            }
        ]

    };

}


function draftDefinition(): DraftWorkflowDefinition {

    return {
        nodes: [],
        edges: []
    };

}


function readyInput() {

    return {
        name: "Inventory Monitor",
        description: "Monitor inventory",
        definition: readyDefinition()
    };

}


function draftInput() {

    return {
        name: "Draft Workflow",
        definition: draftDefinition()
    };

}


function makeDetail(

    ownerId: string = OWNER_ID,

    data: SaveWorkflowData = {
        name: "Inventory Monitor",
        description: "Monitor inventory",
        definition: readyDefinition(),
        status: "READY"
    },

    workflowId: string = WORKFLOW_ID,
version: number = 1

): WorkflowDetail {

    return {

        id: workflowId,

        ownerId,

        name: data.name,

        description: data.description,

        definition: data.definition,

        status: data.status,

        version,

        createdAt: new Date(TIMESTAMP),

        updatedAt: new Date(TIMESTAMP)

    };

}


function makeSummary(): WorkflowSummary {

    const workflow = makeDetail();

    return {

        id: workflow.id,

        name: workflow.name,

        description: workflow.description,

        status: workflow.status,

        createdAt: workflow.createdAt,

        updatedAt: workflow.updatedAt

    };

}


// ==========================================
// REPOSITORY TEST DOUBLE
// ==========================================

type WorkflowPersistence = Pick<
    WorkflowRepository,
    "create" |
    "findById" |
    "list" |
    "update" |
    "softDelete"
>;


function createRepository(
    overrides: Partial<WorkflowPersistence> = {}
) {

    const defaults: WorkflowPersistence = {

        async create(ownerId, data) {

            return makeDetail(ownerId, data);

        },

        async findById() {

            return null;

        },

        async list() {

            return {
                items: [],
                nextCursor: null
            };

        },

        async update() {

            return null;

        },

        async softDelete() {

            return false;

        }

    };


    return {

        create: mock.fn(
            overrides.create ?? defaults.create
        ),

        findById: mock.fn(
            overrides.findById ?? defaults.findById
        ),

        list: mock.fn(
            overrides.list ?? defaults.list
        ),

        update: mock.fn(
            overrides.update ?? defaults.update
        ),

        softDelete: mock.fn(
            overrides.softDelete ?? defaults.softDelete
        )

    };

}


// ==========================================
// ERROR ASSERTION HELPER
// ==========================================

function matchesAppError(
    statusCode: number,
    code: string
) {

    return (error: unknown): boolean => {

        return (

            error instanceof AppError &&

            error.statusCode === statusCode &&

            error.code === code

        );

    };

}


// ==========================================
// TEST 1: CREATE READY WORKFLOW
// ==========================================

test("Creates a READY workflow from a valid definition", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const result = await service.create(
        OWNER_ID,
        {
            name: "  Inventory Monitor  ",
            description: "  Monitor inventory  ",
            definition: readyDefinition()
        }
    );

    assert.equal(result.ownerId, OWNER_ID);

    assert.equal(result.name, "Inventory Monitor");

    assert.equal(
        result.description,
        "Monitor inventory"
    );

    assert.equal(result.status, "READY");

    assert.deepEqual(
        result.definition,
        readyDefinition()
    );

    assert.equal(
        repository.create.mock.callCount(),
        1
    );

    assert.deepEqual(

        repository.create.mock.calls[0]?.arguments,

        [
            OWNER_ID,
            {
                name: "Inventory Monitor",
                description: "Monitor inventory",
                definition: readyDefinition(),
                status: "READY"
            }
        ]

    );

});


// ==========================================
// TEST 2: CREATE DRAFT WORKFLOW
// ==========================================

test("Creates a DRAFT workflow from an incomplete definition", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const result = await service.create(
        OWNER_ID,
        draftInput()
    );

    assert.equal(result.status, "DRAFT");

    assert.equal(result.description, null);

    assert.deepEqual(
        result.definition,
        draftDefinition()
    );

    assert.deepEqual(

        repository.create.mock.calls[0]?.arguments,

        [
            OWNER_ID,
            {
                name: "Draft Workflow",
                description: null,
                definition: draftDefinition(),
                status: "DRAFT"
            }
        ]

    );

});


// ==========================================
// TEST 3: INVALID CREATION REQUESTS
// ==========================================

test("Rejects invalid creation requests before persistence", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const invalidRequests = [

        {
            ...readyInput(),
            name: ""
        },

        {
            ...readyInput(),
            name: "x".repeat(151)
        },

        {
            ...readyInput(),
            status: "READY"
        },

        {
            ...readyInput(),
            ownerId: OTHER_OWNER_ID
        },

        {
            name: "Missing Definition"
        },

        {
            name: "Invalid Graph",
            definition: {
                nodes: [],
                edges: [
                    {
                        id: "e1",
                        source: "missing1",
                        target: "missing2"
                    }
                ]
            }
        }

    ];

    for (const input of invalidRequests) {

        await assert.rejects(

            service.create(OWNER_ID, input),

            matchesAppError(
                400,
                "VALIDATION_ERROR"
            )

        );

    }

    assert.equal(
        repository.create.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 4: RETRIEVE OWNED WORKFLOW
// ==========================================

test("Retrieves a workflow using its owner and resource ID", async () => {

    const expected = makeDetail();

    const repository = createRepository({

        async findById() {
            return expected;
        }

    });

    const service = new WorkflowService(repository);

    const result = await service.findById(
        OWNER_ID,
        WORKFLOW_ID
    );

    assert.deepEqual(result, expected);

    assert.deepEqual(

        repository.findById.mock.calls[0]?.arguments,

        [
            OWNER_ID,
            WORKFLOW_ID
        ]

    );

});


// ==========================================
// TEST 5: INVALID RESOURCE IDS
// ==========================================

test("Rejects malformed workflow IDs before repository access", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const invalidId = "invalid-workflow-id";

    const expectedError = matchesAppError(
        400,
        "VALIDATION_ERROR"
    );

    await assert.rejects(

        service.findById(
            OWNER_ID,
            invalidId
        ),

        expectedError

    );

    await assert.rejects(

        service.update(
            OWNER_ID,
            invalidId,
            { ...readyInput(), expectedVersion: 1 }
        ),

        expectedError

    );

    await assert.rejects(

        service.softDelete(
            OWNER_ID,
            invalidId
        ),

        expectedError

    );

    await assert.rejects(

        service.validate(
            OWNER_ID,
            invalidId
        ),

        expectedError

    );

    assert.equal(
        repository.findById.mock.callCount(),
        0
    );

    assert.equal(
        repository.update.mock.callCount(),
        0
    );

    assert.equal(
        repository.softDelete.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 6: RESOURCE NOT FOUND
// ==========================================

test("Returns consistent not-found errors for inaccessible workflows", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const expectedError = matchesAppError(
        404,
        "WORKFLOW_NOT_FOUND"
    );

    await assert.rejects(

        service.findById(
            OTHER_OWNER_ID,
            WORKFLOW_ID
        ),

        expectedError

    );

    await assert.rejects(

        service.update(
            OTHER_OWNER_ID,
            WORKFLOW_ID,
            { ...readyInput(), expectedVersion: 1 }
        ),

        expectedError

    );

    await assert.rejects(

        service.softDelete(
            OTHER_OWNER_ID,
            WORKFLOW_ID
        ),

        expectedError

    );

    await assert.rejects(

        service.validate(
            OTHER_OWNER_ID,
            WORKFLOW_ID
        ),

        expectedError

    );

});


// ==========================================
// TEST 7: AUTOMATIC STATUS RECALCULATION
// ==========================================

test("Recalculates workflow readiness during updates", async () => {

    const repository = createRepository({

        async update(ownerId, workflowId, data, expectedVersion) {

            return makeDetail(
                ownerId,
                data,
                workflowId,
                expectedVersion + 1
            );

        }

    });

    const service = new WorkflowService(repository);

    const ready = await service.update(
        OWNER_ID,
        WORKFLOW_ID,
        {
            ...readyInput(),
            expectedVersion: 1
        }
    );

    assert.equal(ready.version, 2);
    assert.equal(ready.status, "READY");


    const draft = await service.update(
        OWNER_ID,
        WORKFLOW_ID,
        {
            ...draftInput(),
            expectedVersion: ready.version
        }
    );

    assert.equal(draft.version, 3);
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.description, null);


    const restored = await service.update(
        OWNER_ID,
        WORKFLOW_ID,
        {
            ...readyInput(),
            expectedVersion: draft.version
        }
    );

    assert.equal(restored.version, 4);
    assert.equal(restored.status, "READY");

    assert.equal(
        repository.update.mock.callCount(),
        3
    );

    const savedStatuses =
        repository.update.mock.calls.map(
            call => call.arguments[2].status
        );

    assert.deepEqual(
        savedStatuses,
        ["READY", "DRAFT", "READY"]
    );

});


// ==========================================
// TEST 8: INVALID UPDATE REQUESTS
// ==========================================

test("Rejects invalid PUT requests before persistence", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const invalidRequests = [
    {
        name: "Missing Definition",
        expectedVersion: 1
    },
    {
        definition: readyDefinition(),
        expectedVersion: 1
    },
    {
        ...readyInput(),
        expectedVersion: 1,
        ownerId: OTHER_OWNER_ID
    },
    {
        ...readyInput(),
        expectedVersion: 1,
        status: "DRAFT"
    },
    {
        ...readyInput(),
        expectedVersion: 1,
        deletedAt: null
    }
];

    for (const input of invalidRequests) {

        await assert.rejects(

            service.update(
                OWNER_ID,
                WORKFLOW_ID,
                input
            ),

            matchesAppError(
                400,
                "VALIDATION_ERROR"
            )

        );

    }

    assert.equal(
        repository.update.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 9: SOFT DELETE
// ==========================================

test("Delegates soft deletion using the trusted owner ID", async () => {

    const repository = createRepository({

        async softDelete() {
            return true;
        }

    });

    const service = new WorkflowService(repository);

    const result = await service.softDelete(
        OWNER_ID,
        WORKFLOW_ID
    );

    assert.equal(
        result,
        undefined
    );

    assert.deepEqual(

        repository.softDelete.mock.calls[0]?.arguments,

        [
            OWNER_ID,
            WORKFLOW_ID
        ]

    );

    assert.equal(
        repository.softDelete.mock.callCount(),
        1
    );

});


// ==========================================
// TEST 10: SAVED WORKFLOW VALIDATION
// ==========================================

test("Validates saved definitions without modifying stored workflows", async () => {

    const readyRepository = createRepository({

        async findById() {

            return makeDetail();

        }

    });

    const readyService =
        new WorkflowService(readyRepository);

    const readyResult = await readyService.validate(
        OWNER_ID,
        WORKFLOW_ID
    );

    assert.deepEqual(

        readyResult,

        {
            valid: true,
            errors: []
        }

    );


    const draftRepository = createRepository({

        async findById() {

            return makeDetail(

                OWNER_ID,

                {
                    name: "Incomplete Workflow",
                    description: null,
                    definition: draftDefinition(),
                    status: "DRAFT"
                }

            );

        }

    });

    const draftService =
        new WorkflowService(draftRepository);

    const draftResult = await draftService.validate(
        OWNER_ID,
        WORKFLOW_ID
    );

    assert.equal(
        draftResult.valid,
        false
    );

    assert.ok(
        draftResult.errors.length > 0
    );

    assert.equal(
        readyRepository.update.mock.callCount(),
        0
    );

    assert.equal(
        draftRepository.update.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 11: DEFAULT PAGINATION
// ==========================================

test("Applies default pagination without a cursor", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const result = await service.list(
        OWNER_ID,
        {}
    );

    assert.deepEqual(

        result,

        {
            items: [],
            nextCursor: null
        }

    );

    assert.deepEqual(

        repository.list.mock.calls[0]?.arguments,

        [
            OWNER_ID,
            {
                limit: 20
            }
        ]

    );

});


// ==========================================
// TEST 12: CURSOR PAGINATION ROUND TRIP
// ==========================================

test("Encodes and decodes owner-scoped pagination cursors", async () => {

    const summary = makeSummary();

    const expectedCursor = {

        updatedAt: TIMESTAMP,

        id: WORKFLOW_ID

    };

    const repository = createRepository({

        async list(_ownerId, options) {

            if (options.cursor) {

                return {
                    items: [],
                    nextCursor: null
                };

            }

            return {

                items: [summary],

                nextCursor: expectedCursor

            };

        }

    });

    const service = new WorkflowService(repository);

    const firstPage = await service.list(

        OWNER_ID,

        {
            limit: "1",
            status: "READY"
        }

    );

    assert.deepEqual(
        firstPage.items,
        [summary]
    );

    assert.ok(firstPage.nextCursor);

    assert.equal(
        typeof firstPage.nextCursor,
        "string"
    );


    const decoded = decodeWorkflowCursor(

        firstPage.nextCursor,

        OWNER_ID,

        "READY"

    );

    assert.deepEqual(
        decoded,
        expectedCursor
    );


    const secondPage = await service.list(

        OWNER_ID,

        {
            limit: "1",
            status: "READY",
            cursor: firstPage.nextCursor
        }

    );

    assert.deepEqual(

        repository.list.mock.calls[1]?.arguments,

        [
            OWNER_ID,
            {
                limit: 1,
                status: "READY",
                cursor: expectedCursor
            }
        ]

    );

    assert.deepEqual(

        secondPage,

        {
            items: [],
            nextCursor: null
        }

    );

});


// ==========================================
// TEST 13: MALFORMED CURSORS
// ==========================================

test("Rejects malformed cursor encodings and payloads", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const validPayload = {

        version: 1,

        scope: "workflows",

        ownerId: OWNER_ID,

        status: null,

        updatedAt: TIMESTAMP.toISOString(),

        id: WORKFLOW_ID

    };

    function encodePayload(
        payload: unknown
    ): string {

        return Buffer

            .from(
                JSON.stringify(payload),
                "utf8"
            )

            .toString("base64url");

    }


    const malformedCursors = [

        "invalid!cursor",

        Buffer.from(
            "not-json",
            "utf8"
        ).toString("base64url"),

        encodePayload({}),

        encodePayload({
            ...validPayload,
            version: 2
        }),

        encodePayload({
            ...validPayload,
            scope: "executions"
        }),

        encodePayload({
            ...validPayload,
            updatedAt: "invalid-date"
        }),

        encodePayload({
            ...validPayload,
            updatedAt: "2026-02-30T10:00:00.000Z"
        }),

        encodePayload({
            ...validPayload,
            id: "invalid-uuid"
        }),

        encodePayload({
            ...validPayload,
            unexpectedField: true
        }),

        encodePayload(validPayload) + "="

    ];


    for (const cursor of malformedCursors) {

        await assert.rejects(

            service.list(
                OWNER_ID,
                { cursor }
            ),

            matchesAppError(
                400,
                "INVALID_CURSOR"
            )

        );

    }

    assert.equal(
        repository.list.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 14: CURSOR SCOPE ISOLATION
// ==========================================

test("Rejects cursors from another owner or status filter", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const cursor = encodeWorkflowCursor(

        {
            updatedAt: TIMESTAMP,
            id: WORKFLOW_ID
        },

        OWNER_ID,

        "READY"

    );

    const expectedError = matchesAppError(
        400,
        "INVALID_CURSOR"
    );


    // Different authenticated owner.

    await assert.rejects(

        service.list(

            OTHER_OWNER_ID,

            {
                status: "READY",
                cursor
            }

        ),

        expectedError

    );


    // Different status filter.

    await assert.rejects(

        service.list(

            OWNER_ID,

            {
                status: "DRAFT",
                cursor
            }

        ),

        expectedError

    );


    // Missing original status filter.

    await assert.rejects(

        service.list(

            OWNER_ID,

            { cursor }

        ),

        expectedError

    );

    assert.equal(
        repository.list.mock.callCount(),
        0
    );

});


// ==========================================
// TEST 15: INVALID LIST REQUESTS
// ==========================================

test("Rejects invalid list queries before repository access", async () => {

    const repository = createRepository();

    const service = new WorkflowService(repository);

    const invalidQueries = [

        { limit: "0" },

        { limit: "101" },

        { limit: "1.5" },

        { limit: ["10", "20"] },

        { status: "INVALID" },

        { cursor: "" },

        { cursor: "x".repeat(1025) },

        { ownerId: OTHER_OWNER_ID },

        { offset: "20" }

    ];


    for (const query of invalidQueries) {

        await assert.rejects(

            service.list(
                OWNER_ID,
                query
            ),

            matchesAppError(
                400,
                "VALIDATION_ERROR"
            )

        );

    }

    assert.equal(
        repository.list.mock.callCount(),
        0
    );

});

test("Returns a version conflict when an owned workflow fails the atomic update", async () => {

    const repository = createRepository({

        async findById() {
            return makeDetail(
                OWNER_ID,
                undefined,
                WORKFLOW_ID,
                2
            );
        }

    });

    const service = new WorkflowService(repository);

    await assert.rejects(
        service.update(
            OWNER_ID,
            WORKFLOW_ID,
            {
                ...readyInput(),
                expectedVersion: 1
            }
        ),
        matchesAppError(
            409,
            "WORKFLOW_VERSION_CONFLICT"
        )
    );

    assert.equal(
        repository.update.mock.callCount(),
        1
    );

    assert.equal(
        repository.update.mock.calls[0]?.arguments[3],
        1
    );

    assert.deepEqual(
        repository.findById.mock.calls[0]?.arguments,
        [OWNER_ID, WORKFLOW_ID]
    );

});