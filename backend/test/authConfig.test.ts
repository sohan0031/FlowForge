import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";

import {
    readAuthConfig,
    AUTH_POLICY
} from "../src/config/auth.config.js";


// TEST 1: VALID SIGNING KEY

test("Loads a valid 256-bit JWT signing key", () => {

    const secret =
        randomBytes(32).toString("hex");

    const config = readAuthConfig({
        JWT_SECRET: secret
    });

    assert.equal(
        config.signingKey.length,
        32
    );

    assert.equal(
        Buffer.from(config.signingKey).toString("hex"),
        secret
    );

});


// TEST 2: REQUIRED SIGNING KEY

test("Rejects missing or empty JWT signing keys", () => {

    assert.throws(
        () => readAuthConfig({}),
        /JWT_SECRET/
    );

    assert.throws(
        () => readAuthConfig({
            JWT_SECRET: ""
        }),
        /JWT_SECRET/
    );

});


// TEST 3: INVALID SIGNING KEYS

test("Rejects malformed JWT signing keys", () => {

    const invalidSecrets = [

        "short-secret",

        "YOUR_GENERATED_SECRET",

        "a".repeat(63),

        "a".repeat(65),

        "g".repeat(64),

        "a".repeat(64) + "\n",

        " " + "a".repeat(64)

    ];

    for (const secret of invalidSecrets) {

        assert.throws(
            () => readAuthConfig({
                JWT_SECRET: secret
            }),
            /JWT_SECRET/
        );

    }

});


// TEST 4: AUTHENTICATION POLICY

test("Applies the configured authentication policy", () => {

    const config = readAuthConfig({
        JWT_SECRET:
            randomBytes(32).toString("hex")
    });

    assert.equal(
        config.algorithm,
        "HS256"
    );

    assert.equal(
        config.issuer,
        "flowforge-api"
    );

    assert.equal(
        config.audience,
        "flowforge-client"
    );

    assert.equal(
        config.accessTokenTtlSeconds,
        1800
    );

    assert.equal(
        config.clockToleranceSeconds,
        5
    );

    assert.equal(
        Object.isFrozen(AUTH_POLICY),
        true
    );

});