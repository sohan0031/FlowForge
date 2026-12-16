import { test } from "node:test";
import assert from "node:assert/strict";

import { AppError } from
    "../src/common/errors/AppError.js";

import {
    hashPassword,
    verifyPassword,
    PASSWORD_POLICY
} from "../src/modules/auth/password.service.js";


const PASSWORD = "FlowForge-Test-Password@123";


// TEST 1: RANDOM SALTS AND HASH FORMAT

test("Generates unique salted password hashes", async () => {

    const first = await hashPassword(PASSWORD);
    const second = await hashPassword(PASSWORD);

    assert.notEqual(first, second);

    assert.notEqual(first, PASSWORD);

    assert.match(
        first,
        /^scrypt\$v1\$32768\$8\$3\$[a-f0-9]{32}\$[a-f0-9]{64}$/
    );

    assert.match(
        second,
        /^scrypt\$v1\$32768\$8\$3\$[a-f0-9]{32}\$[a-f0-9]{64}$/
    );

    assert.notEqual(
        first.split("$")[5],
        second.split("$")[5]
    );

});


// TEST 2: PASSWORD VERIFICATION

test("Accepts correct passwords and rejects incorrect passwords", async () => {

    const password = "  FlowForge@123-é  ";

    const hash = await hashPassword(password);

    assert.equal(
        await verifyPassword(password, hash),
        true
    );

    assert.equal(
        await verifyPassword("IncorrectPassword", hash),
        false
    );

    assert.equal(
        await verifyPassword(password.trim(), hash),
        false
    );

});


// TEST 3: INVALID AND DISABLED HASHES

test("Rejects missing disabled and malformed password hashes", async () => {

    const validHash = await hashPassword(PASSWORD);

    const invalidHashes = [
        null,
        undefined,
        "",
        "DISABLED_SEED_ACCOUNT",
        "DISABLED_TEST_ACCOUNT",
        "invalid-hash",
        validHash + "\n",
        validHash.replace("$32768$", "$65536$"),
        validHash.replace("scrypt$v1", "scrypt$v2")
    ];

    for (const hash of invalidHashes) {

        assert.equal(
            await verifyPassword(PASSWORD, hash),
            false
        );

    }

});


// TEST 4: INVALID PASSWORD INPUT

test("Rejects empty and oversized password inputs", async () => {

    const invalidPasswords = [
        "",
        "a".repeat(PASSWORD_POLICY.maxPasswordBytes + 1),
        "é".repeat(513)
    ];

    for (const password of invalidPasswords) {

        await assert.rejects(

            hashPassword(password),

            (error: unknown) =>
                error instanceof AppError &&
                error.statusCode === 400 &&
                error.code === "INVALID_PASSWORD"

        );

        assert.equal(
            await verifyPassword(password, null),
            false
        );

    }

});


// TEST 5: MAXIMUM PASSWORD BYTE LENGTH

test("Supports passwords at the configured UTF-8 byte limit", async () => {

    const password = "é".repeat(
        PASSWORD_POLICY.maxPasswordBytes / 2
    );

    const hash = await hashPassword(password);

    assert.equal(
        await verifyPassword(password, hash),
        true
    );

    assert.equal(
        await verifyPassword(password + "é", hash),
        false
    );

});


// TEST 6: HASHING CONCURRENCY LIMIT

test("Limits concurrent hashing and releases operation slots", async () => {

    const operations = Array.from(
        {
            length:
                PASSWORD_POLICY.maxConcurrentOperations
        },
        (_, index) =>
            hashPassword(`${PASSWORD}-${index}`)
    );

    const pending = Promise.allSettled(operations);

    try {

        await assert.rejects(

            hashPassword("AdditionalPassword@123"),

            (error: unknown) =>
                error instanceof AppError &&
                error.statusCode === 503 &&
                error.code === "AUTHENTICATION_BUSY"

        );

    } finally {

        const results = await pending;

        assert.ok(
            results.every(
                result => result.status === "fulfilled"
            )
        );

    }

    // Hashing must become available again.

    const hash = await hashPassword(PASSWORD);

    assert.equal(
        await verifyPassword(PASSWORD, hash),
        true
    );

});