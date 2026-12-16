import { test } from "node:test";
import assert from "node:assert/strict";

import {
    ApiError,
    createApiClient
} from "../src/services/api.ts";

import {
    createAuthApi
} from "../src/features/auth/auth.api.ts";


const USER = {

    id: "550e8400-e29b-41d4-a716-446655440001",

    name: "Test User",

    email: "test@flowforge.example",

    createdAt: "2026-01-01T10:00:00.000Z",

    updatedAt: "2026-01-01T10:00:00.000Z"

};

const TOKEN = "testHeader.testPayload.testSignature";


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


// TEST 1

test(
    "Registration submits credentials and returns public user data",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            assert.equal(
                input,
                "/api/auth/register"
            );

            assert.equal(options?.method, "POST");

            assert.deepEqual(
                JSON.parse(String(options?.body)),
                {
                    name: USER.name,
                    email: USER.email,
                    password: " example-password-123 "
                }
            );

            return jsonResponse(
                {
                    success: true,
                    data: {
                        ...USER,

                        // An unexpected field must not
                        // enter client-side user state.
                        passwordHash: "unexpected-field"
                    }
                },
                201
            );

        };

        const api = createAuthApi(
            createApiClient(mockFetch)
        );

        const user = await api.register({
            name: USER.name,
            email: USER.email,
            password: " example-password-123 "
        });

        assert.deepEqual(user, USER);

        assert.equal(
            "passwordHash" in user,
            false
        );

    }
);


// TEST 2

test(
    "Login returns a validated access token and user profile",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            assert.equal(
                input,
                "/api/auth/login"
            );

            assert.equal(options?.method, "POST");

            assert.deepEqual(
                JSON.parse(String(options?.body)),
                {
                    email: USER.email,
                    password: "example-password-123"
                }
            );

            return jsonResponse({
                success: true,
                data: {
                    accessToken: TOKEN,
                    tokenType: "Bearer",
                    expiresIn: 1800,
                    user: USER
                }
            });

        };

        const api = createAuthApi(
            createApiClient(mockFetch)
        );

        const result = await api.login({
            email: USER.email,
            password: "example-password-123"
        });

        assert.equal(result.accessToken, TOKEN);

        assert.equal(result.tokenType, "Bearer");

        assert.equal(result.expiresIn, 1800);

        assert.deepEqual(result.user, USER);

    }
);


// TEST 3

test(
    "Current-user requests attach the Bearer access token",
    async () => {

        const mockFetch: typeof fetch = async (
            input,
            options
        ) => {

            assert.equal(
                input,
                "/api/auth/me"
            );

            assert.equal(options?.method, "GET");

            const headers = new Headers(
                options?.headers
            );

            assert.equal(
                headers.get("Authorization"),
                `Bearer ${TOKEN}`
            );

            return jsonResponse({
                success: true,
                data: USER
            });

        };

        const api = createAuthApi(
            createApiClient(mockFetch)
        );

        const result = await api.getCurrentUser(TOKEN);

        assert.deepEqual(result, USER);

    }
);


// TEST 4

test(
    "Malformed public user profiles are rejected",
    async () => {

        for (const user of [

            null,

            {
                ...USER,
                id: "invalid-id"
            },

            {
                ...USER,
                email: null
            },

            {
                ...USER,
                createdAt: "invalid-date"
            }

        ]) {

            const api = createAuthApi(
                createApiClient(
                    async () => jsonResponse({
                        success: true,
                        data: user
                    })
                )
            );

            await assert.rejects(
                api.getCurrentUser(TOKEN),
                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }
            );

        }

    }
);


// TEST 5

test(
    "Malformed login responses are rejected",
    async () => {

        const validLogin = {
            accessToken: TOKEN,
            tokenType: "Bearer",
            expiresIn: 1800,
            user: USER
        };

        for (const response of [

            {
                ...validLogin,
                accessToken: "invalid-token"
            },

            {
                ...validLogin,
                tokenType: "Basic"
            },

            {
                ...validLogin,
                expiresIn: -1
            },

            {
                ...validLogin,
                expiresIn: 1.5
            },

            {
                ...validLogin,
                user: null
            }

        ]) {

            const api = createAuthApi(
                createApiClient(
                    async () => jsonResponse({
                        success: true,
                        data: response
                    })
                )
            );

            await assert.rejects(
                api.login({
                    email: USER.email,
                    password: "example-password-123"
                }),
                {
                    name: "ApiError",
                    code: "INVALID_RESPONSE"
                }
            );

        }

    }
);


// TEST 6

test(
    "Authentication failures preserve backend error codes",
    async () => {

        const api = createAuthApi(
            createApiClient(
                async () => jsonResponse(
                    {
                        success: false,
                        code: "INVALID_CREDENTIALS",
                        message: "Invalid email or password"
                    },
                    401
                )
            )
        );

        await assert.rejects(
            api.login({
                email: USER.email,
                password: "wrong-password"
            }),

            (error: unknown) => {

                assert.ok(error instanceof ApiError);

                assert.equal(error.status, 401);

                assert.equal(
                    error.code,
                    "INVALID_CREDENTIALS"
                );

                return true;

            }

        );

    }
);