import { test } from "node:test";
import assert from "node:assert/strict";

import {
    ApiError,
    createApiClient,
    invalidApiResponse,
    isRecord
} from "../src/services/api.ts";


// Test helpers.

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


function decodeString(
    value: unknown
): string {

    if (typeof value !== "string") {
        throw invalidApiResponse();
    }

    return value;

}


async function expectApiError(
    pending: Promise<unknown>,
    expectedCode: string,
    expectedStatus: number | null
): Promise<void> {

    await assert.rejects(
        pending,
        (error: unknown) => {

            assert.ok(error instanceof ApiError);

            assert.equal(
                error.code,
                expectedCode
            );

            assert.equal(
                error.status,
                expectedStatus
            );

            return true;

        }
    );

}


// Simulates a slow request that supports cancellation.

const slowFetch: typeof fetch = async (
    _input,
    options
) => {

    return new Promise<Response>(
        (resolve, reject) => {

            const signal = options?.signal;

            if (signal?.aborted) {

                reject(signal.reason);

                return;

            }

            const timer = setTimeout(() => {

                resolve(
                    jsonResponse({
                        success: true,
                        data: "completed"
                    })
                );

            }, 1000);

            signal?.addEventListener(
                "abort",
                () => {

                    clearTimeout(timer);

                    reject(signal.reason);

                },
                { once: true }
            );

        }
    );

};


// TEST 1

test(
    "API client sends correctly configured authenticated requests",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            assert.equal(
                input,
                "/api/workflows"
            );

            assert.equal(
                options?.method,
                "POST"
            );

            const headers = new Headers(
                options?.headers
            );

            assert.equal(
                headers.get("Authorization"),
                "Bearer test-access-token"
            );

            assert.equal(
                headers.get("Content-Type"),
                "application/json"
            );

            assert.equal(
                headers.get("Accept"),
                "application/json"
            );

            assert.equal(
                options?.body,
                JSON.stringify({
                    name: "Test Workflow"
                })
            );

            assert.equal(
                options?.cache,
                "no-store"
            );

            assert.equal(
                options?.credentials,
                "omit"
            );

            assert.equal(
                options?.redirect,
                "error"
            );

            return jsonResponse(
                {
                    success: true,
                    data: "created"
                },
                201
            );

        };

        const client = createApiClient(mockFetch);

        const result = await client.requestData(
            "/api/workflows",
            decodeString,
            {
                method: "POST",
                token: "test-access-token",
                body: {
                    name: "Test Workflow"
                }
            }
        );

        assert.equal(result, "created");

    }
);


// TEST 2

test(
    "Public requests omit authorization and unnecessary content headers",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            assert.equal(input, "/api/health");

            assert.equal(options?.method, "GET");

            const headers = new Headers(
                options?.headers
            );

            assert.equal(
                headers.get("Authorization"),
                null
            );

            assert.equal(
                headers.get("Content-Type"),
                null
            );

            return jsonResponse({
                success: true,
                message: "FlowForge API is running"
            });

        };

        const client = createApiClient(mockFetch);

        const result = await client.requestJson(
            "/api/health",
            payload => {

                if (
                    !isRecord(payload) ||
                    payload.success !== true ||
                    typeof payload.message !== "string"
                ) {

                    throw invalidApiResponse();

                }

                return payload.message;

            }
        );

        assert.equal(
            result,
            "FlowForge API is running"
        );

    }
);


// TEST 3

test(
    "API client extracts structured validation errors",
    async () => {

        const client = createApiClient(
            async () => jsonResponse(
                {
                    success: false,
                    code: "VALIDATION_ERROR",
                    message: "Request validation failed",
                    errors: [
                        {
                            path: "email",
                            code: "invalid_format",
                            message: "Invalid email"
                        },
                        {
                            invalid: true
                        }
                    ]
                },
                400
            )
        );

        await assert.rejects(
            client.requestData(
                "/api/auth/register",
                decodeString
            ),
            (error: unknown) => {

                assert.ok(error instanceof ApiError);

                assert.equal(error.status, 400);

                assert.equal(
                    error.code,
                    "VALIDATION_ERROR"
                );

                assert.deepEqual(
                    error.issues,
                    [
                        {
                            path: "email",
                            code: "invalid_format",
                            message: "Invalid email"
                        }
                    ]
                );

                return true;

            }
        );

    }
);


// TEST 4

test(
    "API client preserves authentication error status and code",
    async () => {

        const client = createApiClient(
            async () => jsonResponse(
                {
                    success: false,
                    code: "UNAUTHORIZED",
                    message: "Authentication required"
                },
                401
            )
        );

        await expectApiError(
            client.requestData(
                "/api/auth/me",
                decodeString
            ),
            "UNAUTHORIZED",
            401
        );

    }
);


// TEST 5

test(
    "Non-JSON HTTP errors produce safe fallback errors",
    async () => {

        const client = createApiClient(
            async () => new Response(
                "<html>Private upstream error</html>",
                {
                    status: 502,
                    headers: {
                        "Content-Type": "text/html"
                    }
                }
            )
        );

        await assert.rejects(
            client.requestData(
                "/api/workflows",
                decodeString
            ),
            (error: unknown) => {

                assert.ok(error instanceof ApiError);

                assert.equal(error.status, 502);

                assert.equal(
                    error.code,
                    "HTTP_ERROR"
                );

                assert.equal(
                    error.message,
                    "Request failed (HTTP 502)."
                );

                return true;

            }
        );

    }
);


// TEST 6

test(
    "Malformed successful response bodies are rejected",
    async () => {

        const client = createApiClient(
            async () => new Response(
                '{"success":',
                { status: 200 }
            )
        );

        await expectApiError(
            client.requestData(
                "/api/workflows",
                decodeString
            ),
            "INVALID_RESPONSE",
            null
        );

    }
);


// TEST 7

test(
    "Invalid response envelopes and data types are rejected",
    async () => {

        for (const payload of [

            null,

            [],

            { success: false, data: "invalid" },

            { success: true },

            { success: true, data: 123 }

        ]) {

            const client = createApiClient(
                async () => jsonResponse(payload)
            );

            await expectApiError(
                client.requestData(
                    "/api/workflows",
                    decodeString
                ),
                "INVALID_RESPONSE",
                null
            );

        }

    }
);


// TEST 8

test(
    "No-content requests accept 204 and reject unexpected responses",
    async () => {

        const validClient = createApiClient(
            async () => new Response(
                null,
                { status: 204 }
            )
        );

        const result = await validClient.requestNoContent(
            "/api/workflows/test-id",
            { method: "DELETE" }
        );

        assert.equal(result, undefined);

        const invalidClient = createApiClient(
            async () => jsonResponse({
                success: true
            })
        );

        await expectApiError(
            invalidClient.requestNoContent(
                "/api/workflows/test-id",
                { method: "DELETE" }
            ),
            "INVALID_RESPONSE",
            null
        );

    }
);


// TEST 9

test(
    "Unsafe API paths are rejected before making network requests",
    async () => {

        let calls = 0;

        const client = createApiClient(
            async () => {

                calls++;

                return jsonResponse({
                    success: true,
                    data: "unexpected"
                });

            }
        );

        for (const path of [

            "https://example.com/api/workflows",

            "//example.com/api/workflows",

            "/api/../private",

            "/api/%2e%2e/private",

            "/api/\\private",

            "/api/workflows#fragment",

            "/private"

        ]) {

            await expectApiError(
                client.requestData(
                    path,
                    decodeString,
                    {
                        token: "test-access-token"
                    }
                ),
                "INVALID_API_PATH",
                null
            );

        }

        assert.equal(calls, 0);

    }
);


// TEST 10

test(
    "Network failures do not expose internal diagnostics",
    async () => {

        const client = createApiClient(
            async () => {

                throw new Error(
                    "Private network diagnostic"
                );

            }
        );

        await assert.rejects(
            client.requestData(
                "/api/workflows",
                decodeString
            ),
            (error: unknown) => {

                assert.ok(error instanceof ApiError);

                assert.equal(
                    error.code,
                    "NETWORK_ERROR"
                );

                assert.equal(
                    error.message,
                    "Unable to connect to FlowForge."
                );

                return true;

            }
        );

    }
);


// TEST 11

test(
    "Requests preserve cancellation initiated by the caller",
    async () => {

        const client = createApiClient(slowFetch);

        const controller = new AbortController();

        const pending = client.requestData(
            "/api/workflows",
            decodeString,
            {
                signal: controller.signal
            }
        );

        controller.abort();

        await assert.rejects(
            pending,
            (error: unknown) => {

                assert.equal(
                    error,
                    controller.signal.reason
                );

                return true;

            }
        );

    }
);


// TEST 12

test(
    "Slow requests produce a structured timeout error",
    async () => {

        const client = createApiClient(slowFetch);

        await expectApiError(
            client.requestData(
                "/api/workflows",
                decodeString,
                {
                    timeoutMs: 10
                }
            ),
            "REQUEST_TIMEOUT",
            null
        );

    }
);