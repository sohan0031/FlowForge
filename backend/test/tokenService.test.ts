import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
    SignJWT,
    decodeJwt,
    decodeProtectedHeader
} from "jose";

import type { JWTPayload } from "jose";

import { AppError } from
    "../src/common/errors/AppError.js";

import type { AuthConfig } from
    "../src/config/auth.config.js";

import {
    TokenService,
    MAX_ACCESS_TOKEN_LENGTH
} from "../src/modules/auth/token.service.js";


// TEST CONFIGURATION

const USER_ID =
    "550e8400-e29b-41d4-a716-446655440001";

const config: AuthConfig = {
    signingKey: randomBytes(32),
    algorithm: "HS256",
    issuer: "flowforge-api",
    audience: "flowforge-client",
    accessTokenTtlSeconds: 1800,
    clockToleranceSeconds: 5
};

const service = new TokenService(config);


// ERROR ASSERTION HELPER

function isUnauthorized(error: unknown): boolean {

    return error instanceof AppError &&
        error.statusCode === 401 &&
        error.code === "UNAUTHORIZED";

}


// TOKEN FIXTURE GENERATOR

async function makeToken(
    overrides: JWTPayload = {},
    omittedClaims: string[] = [],
    options: {
        algorithm?: string;
        type?: string;
        key?: Uint8Array;
    } = {}
): Promise<string> {

    const now = Math.floor(Date.now() / 1000);

    const payload: JWTPayload = {
        sub: USER_ID,
        iss: config.issuer,
        aud: config.audience,
        iat: now,
        exp: now + config.accessTokenTtlSeconds,
        token_use: "access",
        ...overrides
    };

    for (const claim of omittedClaims) {
        delete payload[claim];
    }

    return new SignJWT(payload)
        .setProtectedHeader({
            alg: options.algorithm ?? "HS256",
            typ: options.type ?? "JWT"
        })
        .sign(options.key ?? config.signingKey);

}


// TEST 1: SUCCESSFUL TOKEN ISSUANCE

test("Issues and verifies valid access tokens", async () => {

    const result =
        await service.issueAccessToken(USER_ID);

    assert.equal(result.tokenType, "Bearer");
    assert.equal(result.expiresIn, 1800);

    assert.equal(
        await service.verifyAccessToken(
            result.accessToken
        ),
        USER_ID
    );

    const header =
        decodeProtectedHeader(result.accessToken);

    const payload =
        decodeJwt(result.accessToken);

    assert.equal(header.alg, "HS256");
    assert.equal(header.typ, "JWT");

    assert.equal(payload.sub, USER_ID);
    assert.equal(payload.iss, config.issuer);
    assert.equal(payload.aud, config.audience);
    assert.equal(payload.token_use, "access");

    assert.equal(
        Number(payload.exp) - Number(payload.iat),
        1800
    );

    assert.equal("password" in payload, false);
    assert.equal("passwordHash" in payload, false);
    assert.equal("email" in payload, false);

    await assert.rejects(
        service.issueAccessToken("invalid-user-id")
    );

});


// TEST 2: INVALID TOKEN FORMAT

test("Rejects empty malformed and oversized tokens", async () => {

    const invalidTokens = [
        "",
        "invalid-token",
        "header.payload",
        "header.payload.signature.extra",
        "header.payload.",
        "a.b.c\n",
        "a.b.c ",
        "a".repeat(MAX_ACCESS_TOKEN_LENGTH + 1)
    ];

    for (const token of invalidTokens) {

        await assert.rejects(
            service.verifyAccessToken(token),
            isUnauthorized
        );

    }

});


// TEST 3: INVALID SIGNATURES

test("Rejects tampered tokens and incorrect signing keys", async () => {

    const { accessToken } =
        await service.issueAccessToken(USER_ID);

    const parts = accessToken.split(".");

    const signature = parts[2];

    assert.ok(signature);

    const replacement =
        signature[0] === "A" ? "B" : "A";

    parts[2] =
        replacement + signature.slice(1);

    await assert.rejects(
        service.verifyAccessToken(parts.join(".")),
        isUnauthorized
    );

    const wrongKeyService = new TokenService({
        ...config,
        signingKey: randomBytes(32)
    });

    await assert.rejects(
        wrongKeyService.verifyAccessToken(accessToken),
        isUnauthorized
    );

});


// TEST 4: ALGORITHM AND TOKEN TYPE

test("Rejects unauthorized algorithms and token types", async () => {

    // Use the same sufficiently long key on both sides
    // to isolate algorithm validation.

    const key = randomBytes(64);

    const restrictedService = new TokenService({
        ...config,
        signingKey: key
    });

    const wrongAlgorithm = await makeToken(
        {},
        [],
        {
            algorithm: "HS384",
            key
        }
    );

    await assert.rejects(
        restrictedService.verifyAccessToken(
            wrongAlgorithm
        ),
        isUnauthorized
    );

    const wrongType = await makeToken(
        {},
        [],
        { type: "refresh+jwt" }
    );

    await assert.rejects(
        service.verifyAccessToken(wrongType),
        isUnauthorized
    );

});


// TEST 5: ISSUER AUDIENCE AND PURPOSE

test("Rejects incorrect issuer audience and token purpose", async () => {

    const invalidClaims: JWTPayload[] = [
        { iss: "another-api" },
        { aud: "another-client" },
        { token_use: "refresh" },
        { token_use: null }
    ];

    for (const claims of invalidClaims) {

        const token = await makeToken(claims);

        await assert.rejects(
            service.verifyAccessToken(token),
            isUnauthorized
        );

    }

});


// TEST 6: REQUIRED CLAIMS

test("Rejects tokens with missing mandatory claims", async () => {

    const requiredClaims = [
        "sub",
        "iss",
        "aud",
        "iat",
        "exp",
        "token_use"
    ];

    for (const claim of requiredClaims) {

        const token = await makeToken(
            {},
            [claim]
        );

        await assert.rejects(
            service.verifyAccessToken(token),
            isUnauthorized
        );

    }

});


// TEST 7: INVALID SUBJECT AND LIFETIME

test("Rejects invalid subjects and unauthorized token lifetimes", async () => {

    const now = Math.floor(Date.now() / 1000);

    const invalidClaims: JWTPayload[] = [
        { sub: "invalid-user-id" },
        { sub: "" },
        {
            iat: now,
            exp: now + 3600
        },
        {
            iat: now,
            exp: now + 600
        },
        {
            iat: now + 0.5,
            exp: now + 1800.5
        }
    ];

    for (const claims of invalidClaims) {

        const token = await makeToken(claims);

        await assert.rejects(
            service.verifyAccessToken(token),
            isUnauthorized
        );

    }

});


// TEST 8: TEMPORAL CLAIM VALIDATION

test("Rejects expired future-issued and not-yet-valid tokens", async () => {

    const now = Math.floor(Date.now() / 1000);

    const invalidClaims: JWTPayload[] = [
        {
            iat: now - 1860,
            exp: now - 60
        },
        {
            iat: now + 60,
            exp: now + 1860
        },
        {
            nbf: now + 60
        }
    ];

    for (const claims of invalidClaims) {

        const token = await makeToken(claims);

        await assert.rejects(
            service.verifyAccessToken(token),
            isUnauthorized
        );

    }

});