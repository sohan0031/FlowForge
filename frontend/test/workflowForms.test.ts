import { test } from "node:test";

import assert from "node:assert/strict";

import { ApiError } from "../src/services/api.ts";

import {
    validateWorkflowMetadata,
    normalizeWorkflowMetadata,
    getWorkflowFormFeedback
} from "../src/features/workflows/workflow.forms.ts";


test("Accepts valid workflow metadata", () => {

    const errors = validateWorkflowMetadata({

        name: "Product automation",

        description: "Fetch and process product data."

    });

    assert.deepEqual(errors, {});

});


test("Rejects empty and whitespace-only workflow names", () => {

    for (const name of ["", " ", "   "]) {

        const errors = validateWorkflowMetadata({

            name,

            description: ""

        });

        assert.ok(errors.name);

        assert.equal(errors.description, undefined);

    }

});


test("Accepts maximum permitted metadata lengths", () => {

    const errors = validateWorkflowMetadata({

        name: "a".repeat(150),

        description: "b".repeat(2000)

    });

    assert.deepEqual(errors, {});

});


test("Rejects metadata exceeding permitted lengths", () => {

    const errors = validateWorkflowMetadata({

        name: "a".repeat(151),

        description: "b".repeat(2001)

    });

    assert.ok(errors.name);

    assert.ok(errors.description);

});


test("Rejects null characters in workflow metadata", () => {

    const errors = validateWorkflowMetadata({

        name: "Demo\u0000Workflow",

        description: "Demo\u0000Description"

    });

    assert.ok(errors.name);

    assert.ok(errors.description);

});


test("Normalizes workflow metadata whitespace", () => {

    const result = normalizeWorkflowMetadata({

        name: "   Product automation   ",

        description: "   Fetch product data   "

    });

    assert.deepEqual(result, {

        name: "Product automation",

        description: "Fetch product data"

    });

});


test("Normalizes empty descriptions to null", () => {

    for (const description of ["", " ", "   "]) {

        const result = normalizeWorkflowMetadata({

            name: "Demo workflow",

            description

        });

        assert.deepEqual(result, {

            name: "Demo workflow",

            description: null

        });

    }

});


test("Maps backend validation issues to metadata fields", () => {

    const error = new ApiError(

        "Invalid workflow fields.",

        400,

        "VALIDATION_ERROR",

        [

            {
                path: "name",
                code: "too_small",
                message: "Workflow name is required."
            },

            {
                path: "description",
                code: "too_big",
                message: "Description is too long."
            }

        ]

    );

    const feedback = getWorkflowFormFeedback(error);

    assert.ok(feedback.fields.name);

    assert.ok(feedback.fields.description);

    assert.ok(feedback.message);

});


test("Handles unavailable workflows safely", () => {

    const error = new ApiError(

        "Workflow not found.",

        404,

        "WORKFLOW_NOT_FOUND"

    );

    const feedback = getWorkflowFormFeedback(error);

    assert.deepEqual(feedback.fields, {});

    assert.ok(feedback.message);

});


test("Handles uncertain network request outcomes", () => {

    for (
        const code of [
            "NETWORK_ERROR",
            "REQUEST_TIMEOUT"
        ]
    ) {

        const error = new ApiError(

            "Request failed.",

            null,

            code

        );

        const feedback = getWorkflowFormFeedback(error);

        assert.deepEqual(feedback.fields, {});

        assert.ok(feedback.message);

    }

});


test("Does not expose unexpected internal error details", () => {

    const internalMessage =
        "Unexpected internal database failure.";

    const feedback = getWorkflowFormFeedback(
        new Error(internalMessage)
    );

    assert.deepEqual(feedback.fields, {});

    assert.ok(feedback.message);

    assert.equal(
        feedback.message.includes(internalMessage),
        false
    );

});

test("Rejects malformed Unicode and accepts valid multilingual text", () => {

    for (
        const text of [
            "bad\u0000text",
            "\uD800",
            "\uDC00"
        ]
    ) {

        assert.ok(

            validateWorkflowMetadata({

                name: text,

                description: ""

            }).name

        );


        assert.ok(

            validateWorkflowMetadata({

                name: "Valid Workflow",

                description: text

            }).description

        );

    }


    const text = "नमस्कार \u{1F680}";


    assert.deepEqual(

        validateWorkflowMetadata({

            name: text,

            description: text

        }),

        {}

    );

});

test("Maps workflow version conflicts to safe reload feedback", () => {

    const feedback = getWorkflowFormFeedback(

        new ApiError(

            "Workflow has changed.",

            409,

            "WORKFLOW_VERSION_CONFLICT"

        )

    );

    assert.deepEqual(feedback.fields, {});

    assert.match(feedback.message, /reload/i);

    assert.match(
        feedback.message,
        /discard your unsaved edits/i
    );

});