import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { AppError } from
    "../src/common/errors/AppError.js";

import {
    assertAcceptablePassword
} from "../src/modules/auth/passwordPolicy.service.js";


const context = {
    name: "FlowForge Test User",
    email: "flowforge-test-user@example.com"
};


function isWeakPassword(error: unknown): boolean {

    return error instanceof AppError &&
        error.statusCode === 400 &&
        error.code === "WEAK_PASSWORD";

}


// TEST 1: APPLICATION-SPECIFIC PASSWORDS

test("Rejects application-specific and predictable passwords", () => {

    const weakPasswords = [
        "flowforgepassword",
        "flowforgepassword123",
        "flowforge123456789",
        "passwordpassword",
        "123456789012345",
        "qwertyuiopasdfgh"
    ];

    for (const password of weakPasswords) {

        assert.throws(
            () => assertAcceptablePassword(
                password, context
            ),
            isWeakPassword
        );

    }

});


// TEST 2: COMMON PASSWORD DATASET

test("Screens passwords against the local dataset", () => {

    const dataset = readFileSync(
        new URL(
            "../resources/passwords/common-passwords.txt",
            import.meta.url
        ),
        "utf8"
    );

    const entries = dataset
        .split(/\r?\n/)
        .map(line => line.trim().toLowerCase())
        .filter(line => line.length > 0);

    assert.ok(entries.length >= 90000);

    const candidate = entries.find(
        password =>
            Array.from(password).length >= 15 &&
            new Set(Array.from(password)).size > 1 &&
            !password.includes("flowforge") &&
            ![
                "passwordpassword",
                "123456789012345",
                "12345678901234567890",
                "qwertyuiopasdfgh"
            ].includes(password)
    );

    assert.ok(candidate);

    assert.throws(
        () => assertAcceptablePassword(
            candidate, context
        ),
        isWeakPassword
    );

});


// TEST 3: USER-SPECIFIC PASSWORDS

test("Rejects passwords derived directly from user identity", () => {

    const weakPasswords = [
        context.name,
        context.name.replace(/\s+/g, ""),
        context.email,
        context.email.split("@")[0]!,
        context.name.toUpperCase()
    ];

    for (const password of weakPasswords) {

        assert.throws(
            () => assertAcceptablePassword(
                password, context
            ),
            isWeakPassword
        );

    }

});


// TEST 4: REPEATED CHARACTERS AND NORMALIZATION

test("Rejects repeated characters and normalized weak passwords", () => {

    const weakPasswords = [
        "a".repeat(15),
        "1".repeat(20),
        "é".repeat(20),
        "🔐".repeat(15),
        " ".repeat(20),
        "  FLOWFORGEPASSWORD123  ",
        "  PASSWORDPASSWORD  "
    ];

    for (const password of weakPasswords) {

        assert.throws(
            () => assertAcceptablePassword(
                password, context
            ),
            isWeakPassword
        );

    }

});


// TEST 5: ACCEPTABLE PASSWORDS

test("Accepts unpredictable passwords without substring restrictions", () => {

    const acceptablePasswords = [
        "aB3!cD4?eF5#gH6",
        "Cobalt!River-81-Moon",
        "  Violet-72-Paper-Cloud  ",
        "Unique-password@Blue739!",
        "éñ".repeat(256),
        "Mountain-🔐-River-786"
    ];

    for (const password of acceptablePasswords) {

        assert.doesNotThrow(
            () => assertAcceptablePassword(
                password, context
            )
        );

    }

});