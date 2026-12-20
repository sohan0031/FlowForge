import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";

// Isolated test configuration.
// No real database operations are expected.
process.env.NODE_ENV = "test";

process.env.DATABASE_URL =
    "postgresql://test:test@127.0.0.1:1/flowforge_test";

process.env.JWT_SECRET =
    randomBytes(32).toString("hex");

const { createProductionApp } = await import(
    "../src/productionApp.js"
);

const { readAuthConfig } = await import(
    "../src/config/auth.config.js"
);

const { TokenService } = await import(
    "../src/modules/auth/token.service.js"
);

const { prisma } = await import(
    "../src/config/database.js"
);

const USER_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const WORKFLOW_ID =
    "550e8400-e29b-41d4-a716-446655440002";

const EXECUTION_ID =
    "550e8400-e29b-41d4-a716-446655440003";

const app = createProductionApp();

const server = createServer(app);

let baseUrl: string;
let validToken: string;

const protectedRoutes = [

    ["GET", "/api/auth/me"],

    ["POST", "/api/workflows"],

    ["GET", "/api/workflows"],
    ["POST", `/api/workflows/${WORKFLOW_ID}/execute`],

    ["GET", `/api/workflows/${WORKFLOW_ID}`],

    ["PUT", `/api/workflows/${WORKFLOW_ID}`],

    ["DELETE", `/api/workflows/${WORKFLOW_ID}`],

    [
        "POST",
        `/api/workflows/${WORKFLOW_ID}/validate`
    ],

    [
        "GET",
        `/api/workflows/${WORKFLOW_ID}/executions`
    ],

    [
        "GET",
        `/api/executions/${EXECUTION_ID}`
    ],

    [
        "GET",
        `/api/executions/${EXECUTION_ID}/nodes`
    ]

] as const;


before(async () => {

    const tokenService = new TokenService(
        readAuthConfig()
    );

    const issuedToken =
        await tokenService.issueAccessToken(USER_ID);

    validToken = issuedToken.accessToken;

    const listening = once(server, "listening");

    server.listen(0, "127.0.0.1");

    await listening;

    const address = server.address();

    assert.ok(
        address && typeof address !== "string"
    );

    baseUrl = `http://127.0.0.1:${address.port}`;

});


after(async () => {

    try {

        if (server.listening) {

            await new Promise<void>(
                (resolve, reject) => {

                    server.close(error => {

                        if (error) {
                            reject(error);
                        } else {
                            resolve();
                        }

                    });

                }
            );

        }

    } finally {

        await prisma.$disconnect();

    }

});


async function request(
    method: string,
    path: string,
    options: {
        token?: string;
        body?: unknown;
        headers?: Record<string, string>;
    } = {}
): Promise<Response> {

    return fetch(`${baseUrl}${path}`, {

        method,

        headers: {

            ...options.headers,

            ...(options.token !== undefined
                ? {
                    Authorization:
                        `Bearer ${options.token}`
                }
                : {}),

            ...(options.body !== undefined
                ? {
                    "Content-Type": "application/json"
                }
                : {})

        },

        ...(options.body !== undefined
            ? { body: JSON.stringify(options.body) }
            : {}),

        signal: AbortSignal.timeout(5000)

    });

}


async function expectError(
    response: Response,
    expectedStatus: number,
    expectedCode: string
): Promise<void> {

    assert.equal(
        response.status,
        expectedStatus
    );

    const payload = await response.json();

    assert.equal(payload.success, false);

    assert.equal(payload.code, expectedCode);

    assert.equal(
        typeof payload.message,
        "string"
    );

}


// TEST 1

test(
    "Production application exposes the public health endpoint",
    async () => {

        const response = await request(
            "GET",
            "/api/health"
        );

        assert.equal(response.status, 200);

        assert.equal(
            response.headers.get("x-powered-by"),
            null
        );

        assert.deepEqual(
            await response.json(),
            {
                success: true,
                message: "FlowForge API is running"
            }
        );

    }
);


// TEST 2

test(
    "Registration and login routes are publicly accessible and validate input",
    async () => {

        for (const path of [
            "/api/auth/register",
            "/api/auth/login"
        ]) {

            const response = await request(
                "POST",
                path,
                { body: {} }
            );

            assert.equal(
                response.headers.get("cache-control"),
                "no-store"
            );

            await expectError(
                response,
                400,
                "VALIDATION_ERROR"
            );

        }

    }
);


// TEST 3

test(
    "All ten protected endpoints require authentication",
    async () => {

        for (const [method, path] of protectedRoutes) {

            const response = await request(
                method,
                path
            );

            assert.equal(
                response.status,
                401,
                `${method} ${path} must require authentication`
            );

            assert.equal(
                response.headers.get("cache-control"),
                "no-store"
            );

            await expectError(
                response,
                401,
                "UNAUTHORIZED"
            );

        }

    }
);


// TEST 4

test(
    "Production application rejects spoofed user identities",
    async () => {

        const response = await request(
            "GET",
            "/api/workflows",
            {
                headers: {
                    "X-User-Id": USER_ID,
                    "X-Owner-Id": USER_ID
                }
            }
        );

        await expectError(
            response,
            401,
            "UNAUTHORIZED"
        );

    }
);


// TEST 5

test(
    "Production application rejects tokens signed with an untrusted key",
    async () => {

        const foreignConfig = readAuthConfig({

            ...process.env,

            JWT_SECRET:
                randomBytes(32).toString("hex")

        });

        const foreignTokenService =
            new TokenService(foreignConfig);

        const foreignToken =
            await foreignTokenService.issueAccessToken(
                USER_ID
            );

        for (const path of [

            "/api/auth/me",

            "/api/workflows",

            `/api/executions/${EXECUTION_ID}`

        ]) {

            const response = await request(
                "GET",
                path,
                {
                    token: foreignToken.accessToken
                }
            );

            await expectError(
                response,
                401,
                "UNAUTHORIZED"
            );

        }

    }
);


// TEST 6

test(
    "Valid JWTs reach workflow and execution request validation",
    async () => {

        const paths = [

            "/api/workflows/invalid-id",

            "/api/workflows?limit=101",

            "/api/workflows/invalid-id/executions",

            "/api/executions/invalid-id",

            "/api/executions/invalid-id/nodes"

        ];

        for (const path of paths) {

            const response = await request(
                "GET",
                path,
                {
                    token: validToken
                }
            );

            await expectError(
                response,
                400,
                "VALIDATION_ERROR"
            );

        }

    }
);


// TEST 7

test(
    "Production application preserves centralized error handling",
    async () => {

        const missingRoute = await request(
            "GET",
            "/api/unknown"
        );

        await expectError(
            missingRoute,
            404,
            "ROUTE_NOT_FOUND"
        );

        const invalidJson = await fetch(
            `${baseUrl}/api/auth/register`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: '{"name":}',

                signal: AbortSignal.timeout(5000)
            }
        );

        await expectError(
            invalidJson,
            400,
            "INVALID_JSON"
        );

    }
);


// TEST 8

test(
    "Production application refuses invalid JWT configuration",
    () => {

        const previousSecret =
            process.env.JWT_SECRET;

        try {

            process.env.JWT_SECRET = "invalid-secret";

            assert.throws(() => {
                createProductionApp();
            });

        } finally {

            if (previousSecret === undefined) {

                delete process.env.JWT_SECRET;

            } else {

                process.env.JWT_SECRET =
                    previousSecret;

            }

        }

    }
);