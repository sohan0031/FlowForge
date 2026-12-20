import { test } from "node:test";
import assert from "node:assert/strict";

import {
    createApiClient
} from "../src/services/api.ts";

import {
    createWorkflowApi
} from "../src/features/workflows/workflow.api.ts";

import type {
    WorkflowDetail,
    DraftWorkflowDefinition,
    SaveWorkflowInput,
    UpdateWorkflowInput
} from "../src/features/workflows/workflow.types.ts";

import { saveWorkflowSchema } from
    "../src/features/workflows/workflow.definition.ts";


const WORKFLOW_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const OWNER_ID =
    "550e8400-e29b-41d4-a716-446655440002";

const PATH = `/api/workflows/${WORKFLOW_ID}`;


const DEFINITION: DraftWorkflowDefinition = {

    nodes: [

        {
            id: "n1",
            type: "trigger",
            label: "Start",
            position: { x: 0, y: 0 },
            config: { mode: "manual" }
        },

        {
            id: "n2",
            type: "http",
            label: "Fetch product",
            position: { x: 200, y: 0 },
            config: {
                method: "GET",
                url: "https://dummyjson.com/products/1",
                timeoutMs: 5000
            }
        },

        {
            id: "n3",
            type: "transform",
            label: "Select price",
            position: { x: 400, y: 0 },
            config: {
                operation: "select",
                fields: ["price"]
            }
        },

        {
            id: "n4",
            type: "condition",
            label: "Check price",
            position: { x: 600, y: 0 },
            config: {
                field: "price",
                operator: "gt",
                value: 100
            }
        },

        {
            id: "n5",
            type: "output",
            label: "High price",
            position: { x: 800, y: -100 },
            config: {
                message: "Product price is high"
            }
        },

        {
            id: "n6",
            type: "output",
            label: "Low price",
            position: { x: 800, y: 100 },
            config: {
                message: "Product price is low"
            }
        }

    ],

    edges: [

        { id: "e1", source: "n1", target: "n2" },

        { id: "e2", source: "n2", target: "n3" },

        { id: "e3", source: "n3", target: "n4" },

        {
            id: "e4",
            source: "n4",
            target: "n5",
            branch: "true"
        },

        {
            id: "e5",
            source: "n4",
            target: "n6",
            branch: "false"
        }

    ]

};


const READY_WORKFLOW: WorkflowDetail = {

    id: WORKFLOW_ID,

    ownerId: OWNER_ID,

    name: "Product Monitor",

    description: "Monitor product prices",

    status: "READY",

    definition: DEFINITION,

    createdAt: "2026-01-01T10:00:00.000Z",

    updatedAt: "2026-01-01T10:00:00.000Z",
    version: 1

};


const DRAFT_WORKFLOW: WorkflowDetail = {

    ...READY_WORKFLOW,

    name: "Draft Workflow",

    description: null,

    status: "DRAFT",

    definition: {

        nodes: [],

        edges: []

    }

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


function successResponse(
    data: unknown,
    status = 200
): Response {

    return jsonResponse(
        {
            success: true,
            data
        },
        status
    );

}


// TEST 1

test(
    "Create submits valid draft workflow data",
    async () => {

        const api = createWorkflowApi(

            createApiClient(async (input, options) => {

                assert.equal(input, "/api/workflows");

                assert.equal(options?.method, "POST");

                assert.deepEqual(

                    JSON.parse(String(options?.body)),

                    {
                        name: "Draft Workflow",
                        description: null,
                        definition: {
                            nodes: [],
                            edges: []
                        }
                    }

                );

                return successResponse(
                    DRAFT_WORKFLOW,
                    201
                );

            })

        );


        const result = await api.create({

            name: " Draft Workflow ",

            description: null,

            definition: {
                nodes: [],
                edges: []
            }

        });

        assert.deepEqual(result, DRAFT_WORKFLOW);

    }
);


// TEST 2

test(
    "Get retrieves complete workflow details",
    async () => {

        const api = createWorkflowApi(

            createApiClient(async (input, options) => {

                assert.equal(input, PATH);

                assert.equal(options?.method, "GET");

                return successResponse(
                    READY_WORKFLOW
                );

            })

        );

        const result = await api.get(WORKFLOW_ID);

        assert.deepEqual(
            result,
            READY_WORKFLOW
        );

        assert.equal(
            result.definition.nodes.length,
            6
        );

        assert.equal(
            result.definition.edges.length,
            5
        );

    }
);


// TEST 3

test(
    "Incomplete node configurations remain valid drafts",
    async () => {

        const incompleteWorkflow: WorkflowDetail = {

            ...DRAFT_WORKFLOW,

            definition: {

                nodes: [

                    {
                        id: "n1",
                        type: "http",
                        label: "Incomplete HTTP node",
                        position: { x: 0, y: 0 },
                        config: {
                            method: "GET"
                        }
                    }

                ],

                edges: []

            }

        };


        const api = createWorkflowApi(

            createApiClient(async () =>

                successResponse(incompleteWorkflow)

            )

        );

        assert.deepEqual(

            await api.get(WORKFLOW_ID),

            incompleteWorkflow

        );

    }
);


// TEST 4

test(
    "Updating metadata preserves the complete workflow graph",
    async () => {

        const updated = {

            ...READY_WORKFLOW,

            name: "Updated Product Monitor",

            version: 2

        };

        const api = createWorkflowApi(

            createApiClient(async (input, options) => {

                assert.equal(input, PATH);

                assert.equal(options?.method, "PUT");

                assert.deepEqual(

                    JSON.parse(String(options?.body)),

                    {

                        name: updated.name,

                        description: updated.description,

                        definition: DEFINITION,

                        expectedVersion: READY_WORKFLOW.version

                    }

                );

                return successResponse(updated);

            })

        );


        const result = await api.update(

            WORKFLOW_ID,

            {

                name: updated.name,

                description: updated.description,

                definition: DEFINITION,

                expectedVersion: READY_WORKFLOW.version

            }

        );

        assert.deepEqual(result, updated);

        assert.deepEqual(
            result.definition,
            DEFINITION
        );

    }
);

// TEST 5

test(
    "Remove sends a DELETE request and accepts HTTP 204",
    async () => {

        const api = createWorkflowApi(

            createApiClient(async (input, options) => {

                assert.equal(input, PATH);

                assert.equal(options?.method, "DELETE");

                return new Response(
                    null,
                    { status: 204 }
                );

            })

        );

        const result = await api.remove(
            WORKFLOW_ID
        );

        assert.equal(result, undefined);

    }
);


// TEST 6

test(
    "Validation supports ready and incomplete workflows",
    async () => {

        const results = [

            {
                valid: true,
                errors: []
            },

            {
                valid: false,
                errors: [

                    {
                        code: "INVALID_TRIGGER_COUNT",
                        message:
                            "A workflow must contain exactly one trigger"
                    },

                    {
                        code: "INCOMPLETE_CONFIGURATION",
                        message: "Missing configuration",
                        path: "nodes.0.config.url"
                    },

                    {
                        code: "INVALID_OUT_DEGREE",
                        message: "Invalid outgoing edges",
                        nodeId: "n2"
                    }

                ]
            }

        ];


        for (const expected of results) {

            const api = createWorkflowApi(

                createApiClient(async (input, options) => {

                    assert.equal(
                        input,
                        `${PATH}/validate`
                    );

                    assert.equal(
                        options?.method,
                        "POST"
                    );

                    return successResponse(expected);

                })

            );

            assert.deepEqual(

                await api.validate(WORKFLOW_ID),

                expected

            );

        }

    }
);


// TEST 7

test(
    "Malformed workflow details and inconsistent resource IDs are rejected",
    async () => {

        const responses = [

            {
                ...READY_WORKFLOW,
                id: OWNER_ID
            },

            {
                ...READY_WORKFLOW,
                ownerId: "invalid-owner"
            },

            {
                ...READY_WORKFLOW,
                definition: null
            },

            {
                ...READY_WORKFLOW,
                definition: {

                    nodes: [

                        DEFINITION.nodes[0],

                        DEFINITION.nodes[0]

                    ],

                    edges: []

                }
            },

            {
                ...READY_WORKFLOW,
                definition: {

                    nodes: DEFINITION.nodes,

                    edges: [
                        {
                            id: "invalid-edge",
                            source: "missing-node",
                            target: "n2"
                        }
                    ]

                }
            }

        ];


        for (const response of responses) {

            const api = createWorkflowApi(

                createApiClient(async () =>

                    successResponse(response)

                )

            );

            await assert.rejects(

                api.get(WORKFLOW_ID),

                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }

            );

        }

    }
);


// TEST 8

test(
    "Invalid input and unsafe workflow identifiers are rejected before network access",
    async () => {

        let calls = 0;

        const api = createWorkflowApi(

            createApiClient(async () => {

                calls++;

                return successResponse(
                    READY_WORKFLOW
                );

            })

        );


        const validInput: SaveWorkflowInput = {

            name: "Valid Workflow",

            description: null,

            definition: {
                nodes: [],
                edges: []
            }

        };


        const invalidInputs = [

            {
                ...validInput,
                name: " "
            },

            {
                ...validInput,
                name: "a".repeat(151)
            },

            {
                ...validInput,
                description: "a".repeat(2001)
            },

            {
                ...validInput,
                ownerId: OWNER_ID
            },

            {
                ...validInput,
                definition: {

                    nodes: [

                        {
                            id: "n1",
                            type: "http" as const,
                            label: "Unsafe HTTP node",
                            position: { x: 0, y: 0 },
                            config: {
                                url: "http://127.0.0.1:8080"
                            }
                        }

                    ],

                    edges: []

                }
            }

        ];


        for (const input of invalidInputs) {

            await assert.rejects(

                api.create(input),

                {
                    name: "ApiError",
                    code: "VALIDATION_ERROR"
                }

            );

        }


        const invalidIdError = {

            name: "ApiError",

            code: "INVALID_WORKFLOW_ID"

        };


        await assert.rejects(
            api.get("../auth/me"),
            invalidIdError
        );

        await assert.rejects(
            api.update("invalid-id", {
    ...validInput,
    expectedVersion: 1
}),
            invalidIdError
        );

        await assert.rejects(
            api.remove("invalid-id"),
            invalidIdError
        );

        await assert.rejects(
            api.validate("invalid-id"),
            invalidIdError
        );

        assert.equal(calls, 0);

    }
);


// TEST 9

test(
    "Malformed validation results are rejected",
    async () => {

        for (const result of [

            {
                valid: false,
                errors: []
            },

            {
                valid: true,
                errors: [
                    {
                        code: "UNEXPECTED_ERROR",
                        message: "Unexpected error"
                    }
                ]
            },

            {
                valid: false,
                errors: [
                    {
                        code: "INVALID_NODE"
                    }
                ]
            }

        ]) {

            const api = createWorkflowApi(

                createApiClient(async () =>

                    successResponse(result)

                )

            );

            await assert.rejects(

                api.validate(WORKFLOW_ID),

                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }

            );

        }

    }
);


// TEST 10

test(
    "CRUD operations preserve backend resource authorization errors",
    async () => {

        const api = createWorkflowApi(

            createApiClient(async () =>

                jsonResponse(

                    {
                        success: false,
                        code: "WORKFLOW_NOT_FOUND",
                        message: "Workflow not found"
                    },

                    404

                )

            )

        );


        const expectedError = {

            name: "ApiError",

            status: 404,

            code: "WORKFLOW_NOT_FOUND"

        };


        await assert.rejects(
            api.get(WORKFLOW_ID),
            expectedError
        );

        await assert.rejects(

    api.update(WORKFLOW_ID, {

        name: READY_WORKFLOW.name,

        description: READY_WORKFLOW.description,

        definition: DEFINITION,

        expectedVersion: 1

    }),

    expectedError

);

        await assert.rejects(
            api.remove(WORKFLOW_ID),
            expectedError
        );

        await assert.rejects(
            api.validate(WORKFLOW_ID),
            expectedError
        );

    }
);

function workflowTextInputs(
    text: string
): SaveWorkflowInput[] {

    const original: SaveWorkflowInput = {

        name: "Inventory Monitor",

        description: "Example",

        definition: DEFINITION

    };


    const withLabel = structuredClone(DEFINITION);

    withLabel.nodes[0]!.label = text;


    const withMessage = structuredClone(DEFINITION);

    const output = withMessage.nodes.find(
        node => node.type === "output"
    );

    assert.ok(output);

    output.config.message = text;


    const withCondition = structuredClone(DEFINITION);

    const condition = withCondition.nodes.find(
        node => node.type === "condition"
    );

    assert.ok(condition);

    condition.config.operator = "eq";

    condition.config.value = text;


    return [

        { ...original, name: text },

        { ...original, description: text },

        { ...original, definition: withLabel },

        { ...original, definition: withMessage },

        { ...original, definition: withCondition }

    ];

}


test("Rejects invalid workflow text before network requests", async () => {

    let calls = 0;


    const api = createWorkflowApi(

        createApiClient(async () => {

            calls++;

            return successResponse(READY_WORKFLOW);

        })

    );


    for (
        const text of [
            "bad\u0000text",
            "\uD800",
            "\uDC00"
        ]
    ) {

        for (const input of workflowTextInputs(text)) {

            assert.equal(
                saveWorkflowSchema.safeParse(input).success,
                false
            );


            await assert.rejects(

                api.create(input),

                {
                    name: "ApiError",
                    code: "VALIDATION_ERROR"
                }

            );


            await assert.rejects(

    api.update(WORKFLOW_ID, {
        ...input,
        expectedVersion: 1
    }),

    {
        name: "ApiError",
        code: "VALIDATION_ERROR"
    }

);

        }

    }


    assert.equal(calls, 0);

});


test("Accepts valid multilingual text and emoji in workflow fields", () => {

    for (
        const input of workflowTextInputs(
            "नमस्कार \u{1F680}"
        )
    ) {

        assert.deepEqual(

            saveWorkflowSchema.parse(input),

            input

        );

    }

});

const VERSIONED_UPDATE: UpdateWorkflowInput = {

    name: READY_WORKFLOW.name,

    description: READY_WORKFLOW.description,

    definition: DEFINITION,

    expectedVersion: 1

};


test("Rejects missing or invalid versions in workflow details", async () => {

    for (const version of [

        undefined,
        null,
        0,
        -1,
        1.5,
        "1",
        2_147_483_648

    ]) {

        const api = createWorkflowApi(

            createApiClient(async () =>

                successResponse({
                    ...READY_WORKFLOW,
                    version
                })

            )

        );

        await assert.rejects(
            api.get(WORKFLOW_ID),
            {
                name: "ApiError",
                code: "INVALID_RESPONSE"
            }
        );

    }

});


test("Rejects invalid update versions before network access", async () => {

    let calls = 0;

    const api = createWorkflowApi(

        createApiClient(async () => {

            calls++;

            return successResponse(READY_WORKFLOW);

        })

    );

    for (const expectedVersion of [

        undefined,
        null,
        0,
        -1,
        1.5,
        "1",
        2_147_483_647

    ]) {

        const input = {

            ...VERSIONED_UPDATE,

            expectedVersion

        } as unknown as UpdateWorkflowInput;

        await assert.rejects(
            api.update(WORKFLOW_ID, input),
            {
                name: "ApiError",
                code: "VALIDATION_ERROR"
            }
        );

    }

    await assert.rejects(
        api.create(VERSIONED_UPDATE),
        {
            name: "ApiError",
            code: "VALIDATION_ERROR"
        }
    );

    assert.equal(calls, 0);

});


test("Preserves version conflict errors without retrying updates", async () => {

    let calls = 0;

    const api = createWorkflowApi(

        createApiClient(async () => {

            calls++;

            return jsonResponse({

                success: false,

                code: "WORKFLOW_VERSION_CONFLICT",

                message: "Workflow has changed."

            }, 409);

        })

    );

    await assert.rejects(
        api.update(WORKFLOW_ID, VERSIONED_UPDATE),
        {
            name: "ApiError",
            status: 409,
            code: "WORKFLOW_VERSION_CONFLICT"
        }
    );

    assert.equal(calls, 1);

});


test("Rejects update responses with unexpected versions", async () => {

    for (const version of [1, 3]) {

        const api = createWorkflowApi(

            createApiClient(async () =>

                successResponse({
                    ...READY_WORKFLOW,
                    version
                })

            )

        );

        await assert.rejects(
            api.update(WORKFLOW_ID, VERSIONED_UPDATE),
            {
                name: "ApiError",
                code: "INVALID_RESPONSE"
            }
        );

    }

});

test("Editor round trip preserves fractional coordinates, typed conditions and branch IDs", async () => {
    const graph = structuredClone(DEFINITION);
    graph.nodes[0].position = { x: -20.125, y: 103.75 };
    const condition = graph.nodes[3];
    assert.equal(condition.type, "condition");
    condition.config = { field: "available", operator: "eq", value: false };

    let stored = READY_WORKFLOW;
    const api = createWorkflowApi(createApiClient(async (path, options) => {
        assert.equal(path, PATH);
        if (options?.method === "PUT") {
            const body = JSON.parse(String(options.body));
            assert.equal(body.expectedVersion, stored.version);
            stored = { ...stored, definition: body.definition, version: stored.version + 1 };
        }
        return successResponse(stored);
    }));
    const saved = await api.update(WORKFLOW_ID, {
        name: stored.name, description: stored.description, definition: graph, expectedVersion: 1
    });
    assert.equal(saved.version, 2);
    assert.deepEqual((await api.get(WORKFLOW_ID)).definition, graph);
});
