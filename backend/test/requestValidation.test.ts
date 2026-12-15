import { test } from "node:test";
import assert from "node:assert/strict";

import { AppError } from
    "../src/common/errors/AppError.js";

import { parseRequest } from
    "../src/common/validation/parseRequest.js";

import {
    resourceIdParamsSchema,
    paginationQuerySchema
} from "../src/common/validation/common.schemas.js";


function isValidationError(
    error: unknown
): boolean {

    return (
        error instanceof AppError &&
        error.statusCode === 400 &&
        error.code === "VALIDATION_ERROR" &&
        (error.errors?.length ?? 0) > 0
    );

}


// TEST 1: Default pagination limit.

test("Uses default pagination limit", () => {

    const result = parseRequest(
        paginationQuerySchema,
        {}
    );

    assert.equal(result.limit, 20);
    assert.equal(result.cursor, undefined);

});


// TEST 2: Numeric transformation.

test("Transforms a valid limit into a number", () => {

    const result = parseRequest(
        paginationQuerySchema,
        {
            limit: "25",
            cursor: "example-cursor"
        }
    );

    assert.equal(result.limit, 25);
    assert.equal(result.cursor, "example-cursor");

});


// TEST 3: Reject invalid limits.

test("Rejects invalid pagination limits", () => {

    const invalidLimits = [
        "0",
        "-5",
        "101",
        "1.5",
        "abc",
        "",
        "1e2",
        ["10", "20"],
        25
    ];

    for (const limit of invalidLimits) {

        assert.throws(
            () => parseRequest(
                paginationQuerySchema,
                { limit }
            ),

            isValidationError
        );

    }

});


// TEST 4: Resource ID validation.

test("Validates resource UUID parameters", () => {

    const id =
        "550e8400-e29b-41d4-a716-446655440000";

    const result = parseRequest(
        resourceIdParamsSchema,
        { id }
    );

    assert.equal(result.id, id);

    assert.throws(
        () => parseRequest(
            resourceIdParamsSchema,
            { id: "invalid-uuid" }
        ),

        isValidationError
    );

});


// TEST 5: Reject unknown parameters.

test("Rejects unsupported query parameters", () => {

    assert.throws(
        () => parseRequest(
            paginationQuerySchema,
            {
                limit: "20",
                ownerId: "untrusted-owner"
            }
        ),

        isValidationError
    );

});