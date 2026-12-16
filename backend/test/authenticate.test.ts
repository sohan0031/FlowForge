import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, request } from "node:http";
import { once } from "node:events";

import express from "express";

import {
    createAuthenticate
} from "../src/middleware/authenticate.js";

import {
    TokenService
} from "../src/modules/auth/token.service.js";

import {
    errorHandler
} from "../src/middleware/errorHandler.js";

import {
    notFound
} from "../src/middleware/notFound.js";

import type {
    AuthConfig
} from "../src/config/auth.config.js";


// TEST CONSTANTS

const USER_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const OTHER_USER =
    "550e8400-e29b-41d4-a716-446655440002";

const config: AuthConfig = {
    signingKey: randomBytes(32),
    algorithm: "HS256",
    issuer: "flowforge-api",
    audience: "flowforge-client",
    accessTokenTtlSeconds: 1800,
    clockToleranceSeconds: 5
};

const tokens = new TokenService(config);


// ISOLATED EXPRESS APPLICATION

const app = express();

app.disable("x-powered-by");


// Simulate a preexisting identity.
// Authentication must never trust this value.

app.use((_req, res, next) => {

    res.locals.authenticatedUserId = OTHER_USER;

    next();

});


app.get(
    "/protected",
    createAuthenticate(tokens),
    (_req, res) => {

        res.status(200).json({
            success: true,
            userId: res.locals.authenticatedUserId
        });

    }
);


// Simulate an invalid identity returned
// by an injected verifier.

app.get(
    "/invalid-subject",
    createAuthenticate({
        async verifyAccessToken() {
            return "invalid-user-id";
        }
    }),
    (_req, res) => {
        res.sendStatus(200);
    }
);


// Simulate an unexpected internal failure.

app.get(
    "/failure",
    createAuthenticate({
        async verifyAccessToken() {
            throw new Error(
                "Sensitive internal verification error"
            );
        }
    }),
    (_req, res) => {
        res.sendStatus(200);
    }
);


app.use(notFound);
app.use(errorHandler);


// HTTP SERVER

const server = createServer(app);

let baseUrl: string;
let port: number;
let accessToken: string;


before(async () => {

    const issued =
        await tokens.issueAccessToken(USER_ID);

    accessToken = issued.accessToken;

    const listening = once(server, "listening");

    server.listen(0, "127.0.0.1");

    await listening;

    const address = server.address();

    assert.ok(address);

    if (typeof address === "string") {

        throw new Error("Unexpected server address");

    }

    port = address.port;

    baseUrl = `http://127.0.0.1:${port}`;

});


after(async () => {

    if (!server.listening) return;

    await new Promise<void>((resolve, reject) => {

        server.close(error => {

            if (error) reject(error);
            else resolve();

        });

        server.closeAllConnections();

    });

});


// RESPONSE ASSERTION HELPER

async function assertUnauthorized(
    response: Response
): Promise<void> {

    assert.equal(response.status, 401);

    assert.equal(
        response.headers.get("www-authenticate"),
        "Bearer"
    );

    const body = await response.json();

    assert.equal(body.success, false);
    assert.equal(body.code, "UNAUTHORIZED");

}


// TEST 1: VALID AUTHENTICATION

test("Authenticates valid tokens and replaces preexisting identities", async () => {

    for (const scheme of ["Bearer", "bearer"]) {

        const response = await fetch(
            `${baseUrl}/protected`,
            {
                headers: {
                    Authorization:
                        `${scheme} ${accessToken}`,
                    "x-user-id": OTHER_USER
                }
            }
        );

        assert.equal(response.status, 200);

        assert.deepEqual(await response.json(), {
            success: true,
            userId: USER_ID
        });

    }

});


// TEST 2: MISSING AND MALFORMED AUTHORIZATION

test("Rejects missing credentials malformed headers and spoofed identities", async () => {

    const missing = await fetch(
        `${baseUrl}/protected`,
        {
            headers: {
                "x-user-id": USER_ID
            }
        }
    );

    await assertUnauthorized(missing);

    const invalidHeaders = [
        "Bearer",
        "Bearer invalid-token",
        `Basic ${accessToken}`,
        `Bearer  ${accessToken}`,
        `Bearer ${accessToken}, ${accessToken}`,
        `Bearer ${"a".repeat(2050)}`
    ];

    for (const authorization of invalidHeaders) {

        const response = await fetch(
            `${baseUrl}/protected`,
            {
                headers: {
                    Authorization: authorization
                }
            }
        );

        await assertUnauthorized(response);

    }

});


// TEST 3: INVALID TOKEN SIGNATURE

test("Rejects tokens signed with an untrusted key", async () => {

    const otherTokens = new TokenService({
        ...config,
        signingKey: randomBytes(32)
    });

    const issued =
        await otherTokens.issueAccessToken(USER_ID);

    const response = await fetch(
        `${baseUrl}/protected`,
        {
            headers: {
                Authorization:
                    `Bearer ${issued.accessToken}`
            }
        }
    );

    await assertUnauthorized(response);

});


// TEST 4: DUPLICATE AUTHORIZATION HEADERS

test("Rejects duplicate authorization headers", async () => {

    const result = await new Promise<{
        status: number | undefined;
        challenge: string | string[] | undefined;
        body: string;
    }>((resolve, reject) => {

        const outgoing = request(
            {
                hostname: "127.0.0.1",
                port,
                path: "/protected",
                method: "GET",
                headers: [
    "Host",
    `127.0.0.1:${port}`,
    "Authorization",
    `Bearer ${accessToken}`,
    "Authorization",
    `Bearer ${accessToken}`
]
            },
            response => {

                let body = "";

                response.setEncoding("utf8");

                response.on("data", chunk => {
                    body += chunk;
                });

                response.on("end", () => {

                    resolve({
                        status: response.statusCode,
                        challenge:
                            response.headers[
                                "www-authenticate"
                            ],
                        body
                    });

                });

                response.on("error", reject);

            }
        );

        outgoing.on("error", reject);

        outgoing.end();

    });

    assert.equal(result.status, 401);
    assert.equal(result.challenge, "Bearer");

    const body = JSON.parse(result.body);

    assert.equal(body.success, false);
    assert.equal(body.code, "UNAUTHORIZED");

});


// TEST 5: INVALID VERIFIED IDENTITY

test("Rejects malformed identities returned by a verifier", async () => {

    const response = await fetch(
        `${baseUrl}/invalid-subject`,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        }
    );

    await assertUnauthorized(response);

});


// TEST 6: UNEXPECTED INTERNAL ERRORS

test("Sanitizes unexpected authentication failures", async () => {

    const response = await fetch(
        `${baseUrl}/failure`,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        }
    );

    assert.equal(response.status, 500);

    const body = await response.json();

    assert.equal(body.success, false);

    assert.equal(
        body.code,
        "INTERNAL_SERVER_ERROR"
    );

    assert.equal(
        JSON.stringify(body).includes(
            "Sensitive internal verification error"
        ),
        false
    );

    assert.equal("stack" in body, false);

});