import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";

import express from "express";

import { createAuthRouter } from
    "../src/modules/auth/auth.routes.js";

import { TokenService } from
    "../src/modules/auth/token.service.js";

import { createAuthenticate } from
    "../src/middleware/authenticate.js";

import { createAuthRateLimiters } from
    "../src/middleware/authRateLimiter.js";

import { errorHandler } from
    "../src/middleware/errorHandler.js";

import { notFound } from
    "../src/middleware/notFound.js";

import type {
    AuthRateLimitConfig
} from "../src/middleware/authRateLimiter.js";

import type {
    UserPersistence,
    PasswordOperations
} from "../src/modules/auth/auth.service.js";

import type {
    AuthenticationUser
} from "../src/modules/users/user.repository.js";


// TEST ENVIRONMENT

if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL =
        "postgresql://test:test@127.0.0.1:5432/flowforge_test";
}

const { AuthService } = await import(
    "../src/modules/auth/auth.service.js"
);

const { DuplicateEmailError } = await import(
    "../src/modules/users/user.repository.js"
);


// TEST CONSTANTS

const USER_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const EMAIL = "test@flowforge.example";

const PASSWORD = "Cobalt!River-81-Moon";

const HASH = "TEST_PASSWORD_HASH";

const TIME = new Date("2026-01-01T10:00:00.000Z");

const REGISTER = "/api/auth/register";
const LOGIN = "/api/auth/login";
const ME = "/api/auth/me";

const registerInput = {
    name: "New FlowForge User",
    email: "new@flowforge.example",
    password: PASSWORD
};

const loginInput = {
    email: EMAIL,
    password: PASSWORD
};


// ISOLATED APPLICATION FACTORY

function createTestApplication(
    config: AuthRateLimitConfig
) {

    const users = new Map<string, AuthenticationUser>();

    users.set(EMAIL, {
        id: USER_ID,
        name: "FlowForge User",
        email: EMAIL,
        passwordHash: HASH,
        createdAt: TIME,
        updatedAt: TIME
    });

    const stats = {
        hashed: 0,
        created: 0,
        issued: 0
    };


    // TEST-ONLY REPOSITORY

    const repository: UserPersistence = {

        async create(data) {

            stats.created++;

            if (users.has(data.email)) {
                throw new DuplicateEmailError();
            }

            const user: AuthenticationUser = {
                id: randomUUID(),
                ...data,
                createdAt: TIME,
                updatedAt: TIME
            };

            users.set(data.email, user);

            return user;

        },

        async findByEmailForAuthentication(email) {

            if (email === "failure@flowforge.example") {
                throw new Error(
                    "Sensitive internal database error"
                );
            }

            return users.get(email) ?? null;

        },

        async findById(id) {

            return Array.from(users.values())
                .find(user => user.id === id) ?? null;

        }

    };


    // TEST-ONLY PASSWORD OPERATIONS

    const passwords: PasswordOperations = {

        async hashPassword() {

            stats.hashed++;

            return HASH;

        },

        async verifyPassword(password, storedHash) {

            return password === PASSWORD &&
                storedHash === HASH;

        }

    };


    // REAL AUTHENTICATION COMPONENTS

    const service = new AuthService(
        repository,
        passwords
    );

    const tokens = new TokenService({
        signingKey: randomBytes(32),
        algorithm: "HS256",
        issuer: "flowforge-api",
        audience: "flowforge-client",
        accessTokenTtlSeconds: 1800,
        clockToleranceSeconds: 5
    });

    const limiters = createAuthRateLimiters(config);

    const app = express();

    app.disable("x-powered-by");

    app.use(express.json({ limit: "1mb" }));

    app.use(
        "/api/auth",
        createAuthRouter({

            service,

            tokens: {
                async issueAccessToken(userId) {

                    stats.issued++;

                    return tokens.issueAccessToken(
                        userId
                    );

                }
            },

            authenticate: createAuthenticate(tokens),

            ...limiters

        })
    );

    app.use(notFound);
    app.use(errorHandler);

    return { app, tokens, stats };

}


// ISOLATED HTTP SERVER

type TestContext = {
    baseUrl: string;
    tokens: TokenService;
    stats: {
        hashed: number;
        created: number;
        issued: number;
    };
};

async function withServer(

    callback: (context: TestContext) => Promise<void>,

    config: AuthRateLimitConfig = {
        windowMs: 60000,
        registrationLimit: 20,
        loginLimit: 20,
        globalLimit: 100
    }

): Promise<void> {

    const { app, tokens, stats } =
        createTestApplication(config);

    const server = createServer(app);

    try {

        const listening = once(
            server, "listening"
        );

        server.listen(0, "127.0.0.1");

        await listening;

        const address = server.address();

        assert.ok(address);

        if (typeof address === "string") {
            throw new Error("Unexpected server address");
        }

        await callback({
            baseUrl: `http://127.0.0.1:${address.port}`,
            tokens,
            stats
        });

    } finally {

        if (server.listening) {

            await new Promise<void>((resolve, reject) => {

                server.close(error => {
                    if (error) reject(error);
                    else resolve();
                });

                server.closeAllConnections();

            });

        }

    }

}


// HTTP HELPERS

function post(
    baseUrl: string,
    path: string,
    body: unknown
): Promise<Response> {

    return fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000)
    });

}

function getProfile(
    baseUrl: string,
    token?: string
): Promise<Response> {

    const headers = new Headers();

    if (token) {
        headers.set(
            "Authorization",
            `Bearer ${token}`
        );
    }

    // Client-supplied identity must never be trusted.

    headers.set("x-user-id", USER_ID);

    return fetch(`${baseUrl}${ME}`, {
        headers,
        signal: AbortSignal.timeout(5000)
    });

}

async function assertError(
    response: Response,
    status: number,
    code: string
) {

    assert.equal(response.status, status);

    assert.equal(
        response.headers.get("cache-control"),
        "no-store"
    );

    const body = await response.json();

    assert.equal(body.success, false);
    assert.equal(body.code, code);
    assert.equal("data" in body, false);

    return body;

}


// TEST 1: REGISTRATION

test("Registers users without exposing private authentication fields", async () => {

    await withServer(async ({ baseUrl, stats }) => {

        const response = await post(
            baseUrl,
            REGISTER,
            {
                ...registerInput,
                name: "  New FlowForge User  ",
                email: "  NEW@FLOWFORGE.EXAMPLE  "
            }
        );

        assert.equal(response.status, 201);

        assert.equal(
            response.headers.get("cache-control"),
            "no-store"
        );

        const body = await response.json();

        assert.equal(body.success, true);
        assert.ok(body.data.id);

        assert.equal(
            body.data.name,
            "New FlowForge User"
        );

        assert.equal(
            body.data.email,
            registerInput.email
        );

        assert.equal("passwordHash" in body.data, false);
        assert.equal("password" in body.data, false);
        assert.equal("accessToken" in body.data, false);

        assert.equal(stats.hashed, 1);
        assert.equal(stats.created, 1);
        assert.equal(stats.issued, 0);

        // Newly registered users must be able to log in.

        const login = await post(
            baseUrl,
            LOGIN,
            {
                email: registerInput.email,
                password: PASSWORD
            }
        );

        assert.equal(login.status, 200);

        const loginBody = await login.json();

        assert.equal(
            loginBody.data.user.id,
            body.data.id
        );

    });

});


// TEST 2: LOGIN AND AUTHENTICATED PROFILE

test("Issues valid JWTs after login and retrieves authenticated profiles", async () => {

    await withServer(async ({ baseUrl, tokens, stats }) => {

        const response = await post(
            baseUrl, LOGIN, loginInput
        );

        assert.equal(response.status, 200);

        assert.equal(
            response.headers.get("cache-control"),
            "no-store"
        );

        const body = await response.json();

        assert.equal(body.success, true);
        assert.equal(body.data.tokenType, "Bearer");
        assert.equal(body.data.expiresIn, 1800);
        assert.equal(body.data.user.id, USER_ID);

        assert.equal(
            "passwordHash" in body.data.user,
            false
        );

        assert.equal(
            await tokens.verifyAccessToken(
                body.data.accessToken
            ),
            USER_ID
        );

        assert.equal(stats.issued, 1);

        const profile = await getProfile(
            baseUrl,
            body.data.accessToken
        );

        assert.equal(profile.status, 200);

        assert.equal(
            profile.headers.get("cache-control"),
            "no-store"
        );

        assert.deepEqual(await profile.json(), {
            success: true,
            data: body.data.user
        });

    });

});


// TEST 3: INVALID CREDENTIALS

test("Returns identical errors for wrong passwords and missing accounts", async () => {

    await withServer(async ({ baseUrl, stats }) => {

        const wrong = await assertError(

            await post(baseUrl, LOGIN, {
                email: EMAIL,
                password: "IncorrectPassword"
            }),

            401,

            "INVALID_CREDENTIALS"

        );

        const missing = await assertError(

            await post(baseUrl, LOGIN, {
                email: "missing@flowforge.example",
                password: PASSWORD
            }),

            401,

            "INVALID_CREDENTIALS"

        );

        assert.deepEqual(wrong, missing);

        assert.equal(stats.issued, 0);

    });

});


// TEST 4: DUPLICATE REGISTRATION

test("Rejects duplicate normalized email addresses", async () => {

    await withServer(async ({ baseUrl }) => {

        await assertError(

            await post(baseUrl, REGISTER, {
                ...registerInput,
                email: `  ${EMAIL.toUpperCase()}  `
            }),

            409,

            "EMAIL_ALREADY_REGISTERED"

        );

    });

});


// TEST 5: REQUEST VALIDATION AND PASSWORD POLICY

test("Rejects invalid registration and weak passwords before hashing", async () => {

    await withServer(async ({ baseUrl, stats }) => {

        await assertError(

            await post(baseUrl, REGISTER, {
                ...registerInput,
                email: "invalid-email"
            }),

            400,

            "VALIDATION_ERROR"

        );

        await assertError(

            await post(baseUrl, REGISTER, {
                ...registerInput,
                role: "ADMIN"
            }),

            400,

            "VALIDATION_ERROR"

        );

        await assertError(

            await post(baseUrl, REGISTER, {
                ...registerInput,
                password: "passwordpassword"
            }),

            400,

            "WEAK_PASSWORD"

        );

        await assertError(

            await post(baseUrl, LOGIN, {
                ...loginInput,
                password: ""
            }),

            400,

            "VALIDATION_ERROR"

        );

        assert.equal(stats.hashed, 0);
        assert.equal(stats.created, 0);
        assert.equal(stats.issued, 0);

    });

});


// TEST 6: UNAUTHORIZED PROFILE ACCESS

test("Rejects missing credentials invalid tokens and spoofed identities", async () => {

    await withServer(async ({ baseUrl }) => {

        for (const token of [
            undefined,
            "invalid-token",
            "a.b.c"
        ]) {

            const response = await getProfile(
                baseUrl, token
            );

            assert.equal(
                response.headers.get("www-authenticate"),
                "Bearer"
            );

            await assertError(
                response,
                401,
                "UNAUTHORIZED"
            );

        }

    });

});


// TEST 7: NONEXISTENT AUTHENTICATED USER

test("Rejects profile access for nonexistent users with valid tokens", async () => {

    await withServer(async ({ baseUrl, tokens }) => {

        const issued = await tokens.issueAccessToken(
            randomUUID()
        );

        await assertError(

            await getProfile(
                baseUrl,
                issued.accessToken
            ),

            401,

            "UNAUTHORIZED"

        );

    });

});


// TEST 8: AUTHENTICATION RATE LIMITS

test("Enforces authentication rate limits without blocking profile access", async () => {

    await withServer(async ({ baseUrl, stats }) => {

        const registered = await post(
            baseUrl,
            REGISTER,
            registerInput
        );

        assert.equal(registered.status, 201);
        await registered.json();

        const registrationBlocked = await post(
            baseUrl,
            REGISTER,
            {
                ...registerInput,
                email: "another@flowforge.example"
            }
        );

        assert.ok(
            registrationBlocked.headers.get("retry-after")
        );

        await assertError(
            registrationBlocked,
            429,
            "RATE_LIMIT_EXCEEDED"
        );

        const loggedIn = await post(
            baseUrl,
            LOGIN,
            loginInput
        );

        assert.equal(loggedIn.status, 200);

        const body = await loggedIn.json();

        // Failed login attempts also consume the quota.

        await assertError(

            await post(baseUrl, LOGIN, {
                ...loginInput,
                password: "IncorrectPassword"
            }),

            401,

            "INVALID_CREDENTIALS"

        );

        const loginBlocked = await post(
            baseUrl,
            LOGIN,
            loginInput
        );

        assert.ok(
            loginBlocked.headers.get("retry-after")
        );

        await assertError(
            loginBlocked,
            429,
            "RATE_LIMIT_EXCEEDED"
        );

        assert.equal(stats.hashed, 1);
        assert.equal(stats.created, 1);
        assert.equal(stats.issued, 1);

        const profile = await getProfile(
            baseUrl,
            body.data.accessToken
        );

        assert.equal(profile.status, 200);
        await profile.json();

    }, {
        windowMs: 60000,
        registrationLimit: 1,
        loginLimit: 2,
        globalLimit: 100
    });

});


// TEST 9: INTERNAL ERROR SANITIZATION

test("Does not expose sensitive internal authentication errors", async () => {

    await withServer(async ({ baseUrl, stats }) => {

        const body = await assertError(

            await post(baseUrl, LOGIN, {
                email: "failure@flowforge.example",
                password: PASSWORD
            }),

            500,

            "INTERNAL_SERVER_ERROR"

        );

        assert.equal(
            JSON.stringify(body).includes(
                "Sensitive internal database error"
            ),
            false
        );

        assert.equal("stack" in body, false);

        assert.equal(stats.issued, 0);

    });

});