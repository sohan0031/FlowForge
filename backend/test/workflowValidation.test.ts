import { test } from "node:test";

import assert from "node:assert/strict";

import {
    createWorkflowSchema,
    updateWorkflowSchema,
    draftWorkflowDefinitionSchema
} from "../src/modules/workflows/workflow.schemas.js";

import type {
    DraftWorkflowDefinition
} from "../src/modules/workflows/workflow.schemas.js";

import {
    validateWorkflow
} from "../src/modules/workflows/workflow.validator.js";


// ==========================================
// REUSABLE TEST FIXTURES
// ==========================================

function linearWorkflow(): DraftWorkflowDefinition {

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


function conditionalWorkflow(): DraftWorkflowDefinition {

    return {

        nodes: [
            {
                id: "n1",
                type: "trigger",
                label: "Start",
                position: { x: 0, y: 0 },
                config: {
                    mode: "manual"
                }
            },
            {
                id: "n2",
                type: "condition",
                label: "Check Stock",
                position: { x: 200, y: 0 },
                config: {
                    field: "stock",
                    operator: "lt",
                    value: 10
                }
            },
            {
                id: "n3",
                type: "output",
                label: "Low Stock",
                position: { x: 400, y: -100 },
                config: {
                    message: "Low stock alert"
                }
            },
            {
                id: "n4",
                type: "output",
                label: "Stock OK",
                position: { x: 400, y: 100 },
                config: {
                    message: "Sufficient stock"
                }
            }
        ],

        edges: [
            {
                id: "e1",
                source: "n1",
                target: "n2"
            },
            {
                id: "e2",
                source: "n2",
                target: "n3",
                branch: "true"
            },
            {
                id: "e3",
                source: "n2",
                target: "n4",
                branch: "false"
            }
        ]

    };

}


function assertInvalid(
    definition: unknown,
    expectedCode: string
): void {

    const result = validateWorkflow(definition);

    if (result.valid) {

        assert.fail(
            "Expected an invalid workflow"
        );

    }

    assert.ok(

        result.errors.some(
            (error) => error.code === expectedCode
        ),

        `Expected error code: ${expectedCode}`

    );

}


// TEST 1: Valid linear workflow.

test("Accepts a valid linear workflow", () => {

    const result =
        validateWorkflow(linearWorkflow());

    assert.equal(result.valid, true);

});


// TEST 2: Valid conditional workflow.

test("Accepts valid true and false branches", () => {

    const result =
        validateWorkflow(conditionalWorkflow());

    assert.equal(result.valid, true);

});


// TEST 3: Draft versus executable workflow.

test("Accepts empty drafts but rejects execution", () => {

    const definition = {
        nodes: [],
        edges: []
    };

    assert.equal(

        draftWorkflowDefinitionSchema
            .safeParse(definition).success,

        true

    );

    assert.equal(
        validateWorkflow(definition).valid,
        false
    );

});


// TEST 4: Incomplete node configuration.

test("Allows incomplete draft configurations", () => {

    const definition = linearWorkflow();

    definition.nodes[1]!.config = {};

    assert.equal(

        draftWorkflowDefinitionSchema
            .safeParse(definition).success,

        true

    );

    assertInvalid(
        definition,
        "INCOMPLETE_CONFIGURATION"
    );

});


// TEST 5: Duplicate identifiers and invalid references.

test("Rejects invalid graph identifiers and references", () => {

    const duplicateNode = linearWorkflow();

    duplicateNode.nodes[1]!.id = "n1";

    assertInvalid(
        duplicateNode,
        "INVALID_DEFINITION"
    );


    const missingTarget = linearWorkflow();

    missingTarget.edges[0]!.target = "missing";

    assertInvalid(
        missingTarget,
        "INVALID_DEFINITION"
    );


    const duplicateEdge = linearWorkflow();

    duplicateEdge.edges.push({
        ...duplicateEdge.edges[0]!
    });

    assertInvalid(
        duplicateEdge,
        "INVALID_DEFINITION"
    );

});


// TEST 6: Directed cycles.

test("Rejects directed cycles", () => {

    const definition = linearWorkflow();

    definition.edges.push({
        id: "e2",
        source: "n2",
        target: "n1"
    });

    assertInvalid(
        definition,
        "CYCLE_DETECTED"
    );

});


// TEST 7: Unreachable nodes.

test("Rejects disconnected workflow nodes", () => {

    const definition = linearWorkflow();

    definition.nodes.push({
        id: "n3",
        type: "output",
        label: "Disconnected",
        position: { x: 500, y: 500 },
        config: {
            message: "Disconnected output"
        }
    });

    assertInvalid(
        definition,
        "UNREACHABLE_NODE"
    );

});


// TEST 8: Invalid condition branches.

test("Rejects invalid condition branches", () => {

    const definition = conditionalWorkflow();

    definition.edges[2]!.branch = "true";

    assertInvalid(
        definition,
        "INVALID_CONDITION_BRANCHES"
    );

});


// TEST 9: Invalid node degrees and join.

test("Rejects unsupported graph degree patterns", () => {

    const definition = conditionalWorkflow();

    definition.edges.push({
        id: "e4",
        source: "n3",
        target: "n4"
    });

    assertInvalid(
        definition,
        "INVALID_IN_DEGREE"
    );

    assertInvalid(
        definition,
        "OUTPUT_HAS_OUTGOING_EDGE"
    );


    const labeledEdge = linearWorkflow();

    labeledEdge.edges[0]!.branch = "true";

    assertInvalid(
        labeledEdge,
        "UNEXPECTED_BRANCH_LABEL"
    );

});


// TEST 10: HTTP configuration security.

test("Enforces the initial HTTP destination policy", () => {

    const definition = linearWorkflow();

    definition.nodes.splice(1, 0, {

        id: "http1",
        type: "http",
        label: "Fetch Product",
        position: { x: 200, y: 100 },
        config: {
            method: "GET",
            url: "https://dummyjson.com/products/1",
            timeoutMs: 5000
        }

    });

    definition.edges[0]!.target = "http1";

    definition.edges.push({
        id: "e2",
        source: "http1",
        target: "n2"
    });

    assert.equal(
        validateWorkflow(definition).valid,
        true
    );

    const httpNode = definition.nodes.find(
        (node) => node.type === "http"
    );

    assert.ok(httpNode);

    const rejectedUrls = [
        "http://localhost:5000",
        "http://127.0.0.1",
        "https://dummyjson.com.example.com/products/1"
    ];

    for (const url of rejectedUrls) {

        httpNode.config.url = url;

        assertInvalid(
            definition,
            "INVALID_DEFINITION"
        );

    }

});


// TEST 11: Workflow request contracts.

test("Validates create and update request contracts", () => {

    const input = {
        name: "  Inventory Monitor  ",
        definition: {
            nodes: [],
            edges: []
        }
    };

    const result =
        createWorkflowSchema.parse(input);

    assert.equal(
        result.name,
        "Inventory Monitor"
    );

    assert.equal(

        createWorkflowSchema.safeParse({
            ...input,
            ownerId: "untrusted-user"
        }).success,

        false

    );

    assert.equal(

        createWorkflowSchema.safeParse({
            ...input,
            status: "READY"
        }).success,

        false

    );

    assert.equal(

        updateWorkflowSchema.safeParse({
            name: "Incomplete PUT request"
        }).success,

        false

    );

});

test("Validates database-compatible text in every editable workflow field", () => {

    const cases = [
        ["bad\u0000text", false],
        ["\uD800", false],
        ["\uDC00", false],
        ["नमस्कार \u{1F680}", true]
    ] as const;

    for (const [text, expected] of cases) {

        const original = {

            name: "Inventory Monitor",

            description: "Example",

            definition: conditionalWorkflow()

        };


        const withLabel = conditionalWorkflow();

        withLabel.nodes[0]!.label = text;


        const withMessage = conditionalWorkflow();

        const output = withMessage.nodes.find(
            node => node.type === "output"
        );

        assert.ok(output);

        output.config.message = text;


        const withCondition = conditionalWorkflow();

        const condition = withCondition.nodes.find(
            node => node.type === "condition"
        );

        assert.ok(condition);

        condition.config.operator = "eq";

        condition.config.value = text;


        const inputs = [

            { ...original, name: text },

            { ...original, description: text },

            { ...original, definition: withLabel },

            { ...original, definition: withMessage },

            { ...original, definition: withCondition }

        ];


        for (const input of inputs) {

            assert.equal(
                createWorkflowSchema.safeParse(input).success,
                expected
            );

            assert.equal(
                updateWorkflowSchema.safeParse({
    ...input,
    expectedVersion: 1
}).success,
                expected
            );

        }


        for (
            const graph of [
                withLabel,
                withMessage,
                withCondition
            ]
        ) {

            assert.equal(
                validateWorkflow(graph).valid,
                expected
            );

        }

    }

});

test("Requires a valid incrementable version for workflow updates", () => {

    const input = {
        name: "Versioned Workflow",
        definition: { nodes: [], edges: [] }
    };

    assert.equal(
        updateWorkflowSchema.safeParse(input).success,
        false
    );

    for (const expectedVersion of [
        null, 0, -1, 1.5, "1", 2_147_483_647
    ]) {

        assert.equal(
            updateWorkflowSchema.safeParse({
                ...input,
                expectedVersion
            }).success,
            false
        );

    }

    for (const expectedVersion of [1, 2_147_483_646]) {

        assert.equal(
            updateWorkflowSchema.safeParse({
                ...input,
                expectedVersion
            }).success,
            true
        );

    }

    assert.equal(
        createWorkflowSchema.safeParse({
            ...input,
            expectedVersion: 1
        }).success,
        false
    );

});