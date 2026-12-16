import { test } from "node:test";

import assert from "node:assert/strict";

import {
    ApiError
} from "../src/services/api.ts";

import {

    validateLogin,

    validateRegistration,

    getAuthFormFeedback

} from "../src/features/auth/auth.forms.ts";


const VALID_LOGIN = {

    email: "user@flowforge.example",

    password: "Unique-test-password-123!"

};

const VALID_REGISTRATION = {

    ...VALID_LOGIN,

    name: "Test User"

};


// TEST 1

test(
    "Valid login credentials pass validation",
    () => {

        assert.deepEqual(
            validateLogin(VALID_LOGIN),
            {}
        );

        assert.deepEqual(
            validateLogin({
                ...VALID_LOGIN,
                email: " user@flowforge.example "
            }),
            {}
        );

    }
);


// TEST 2

test(
    "Login requires both an email address and password",
    () => {

        const errors = validateLogin({

            email: " ",

            password: ""

        });

        assert.ok(errors.email);

        assert.ok(errors.password);

    }
);


// TEST 3

test(
    "Malformed and oversized email addresses are rejected",
    () => {

        for (const email of [

            "invalid-email",

            "user@",

            "@example.com",

            "user name@example.com",

            `${"a".repeat(250)}@example.com`

        ]) {

            const errors = validateLogin({

                ...VALID_LOGIN,

                email

            });

            assert.ok(
                errors.email,
                `Expected an error for ${email}`
            );

        }

    }
);


// TEST 4

test(
    "Login validation preserves existing password compatibility",
    () => {

        // Registration length requirements must not
        // be unnecessarily applied during login.

        const credentials = {

            email: VALID_LOGIN.email,

            password: " a "

        };

        assert.deepEqual(
            validateLogin(credentials),
            {}
        );

        assert.equal(
            credentials.password,
            " a "
        );

    }
);


// TEST 5

test(
    "Password size limits are measured in UTF-8 bytes",
    () => {

        const maximumPassword =
            "é".repeat(512);

        const oversizedPassword =
            "é".repeat(513);

        assert.deepEqual(
            validateLogin({

                ...VALID_LOGIN,

                password: maximumPassword

            }),
            {}
        );

        const errors = validateLogin({

            ...VALID_LOGIN,

            password: oversizedPassword

        });

        assert.ok(errors.password);

    }
);


// TEST 6

test(
    "Malformed Unicode passwords are rejected without altering valid passwords",
    () => {

        const malformed = validateLogin({

            ...VALID_LOGIN,

            password: "\uD800"

        });

        assert.ok(malformed.password);

        assert.deepEqual(
            validateLogin({

                ...VALID_LOGIN,

                password: "\uFEFFvalid-password"

            }),
            {}
        );

    }
);


// TEST 7

test(
    "Registration validates names and required fields",
    () => {

        assert.deepEqual(
            validateRegistration(
                VALID_REGISTRATION
            ),
            {}
        );

        for (const name of [

            "",

            "   ",

            "a".repeat(101),

            "Invalid\0Name"

        ]) {

            const errors = validateRegistration({

                ...VALID_REGISTRATION,

                name

            });

            assert.ok(errors.name);

        }

        const empty = validateRegistration({

            name: "",

            email: "",

            password: ""

        });

        assert.ok(empty.name);

        assert.ok(empty.email);

        assert.ok(empty.password);

    }
);


// TEST 8

test(
    "Registration enforces the Unicode password length requirement",
    () => {

        const shortPassword =
            "😀".repeat(14);

        const minimumPassword =
            "😀".repeat(15);

        assert.ok(
            validateRegistration({

                ...VALID_REGISTRATION,

                password: shortPassword

            }).password
        );

        assert.deepEqual(
            validateRegistration({

                ...VALID_REGISTRATION,

                password: minimumPassword

            }),
            {}
        );

    }
);


// TEST 9

test(
    "Backend validation errors map to supported form fields",
    () => {

        const error = new ApiError(

            "Request validation failed",

            400,

            "VALIDATION_ERROR",

            [

                {
                    path: "email",
                    code: "invalid_format",
                    message: "Invalid email"
                },

                {
                    path: "email",
                    code: "duplicate_issue",
                    message: "Second email issue"
                },

                {
                    path: "password",
                    code: "too_small",
                    message: "Password is too short"
                },

                {
                    path: "unknown",
                    code: "invalid",
                    message: "Unsupported field"
                }

            ]

        );

        const feedback =
            getAuthFormFeedback(error);

        assert.equal(

            feedback.message,

            "Please check the highlighted fields."

        );

        assert.deepEqual(

            feedback.fields,

            {
                email: "Invalid email",
                password: "Password is too short"
            }

        );

    }
);


// TEST 10

test(
    "Duplicate account and weak password errors map to the correct fields",
    () => {

        const duplicate = getAuthFormFeedback(

            new ApiError(

                "Email already registered",

                409,

                "EMAIL_ALREADY_REGISTERED"

            )

        );

        assert.ok(duplicate.fields.email);

        const weakPassword = getAuthFormFeedback(

            new ApiError(

                "Choose a less common password.",

                400,

                "WEAK_PASSWORD"

            )

        );

        assert.equal(

            weakPassword.fields.password,

            "Choose a less common password."

        );

    }
);


// TEST 11

test(
    "Authentication and connectivity failures receive appropriate feedback",
    () => {

        const invalidCredentials =
            getAuthFormFeedback(

                new ApiError(

                    "Backend authentication failure",

                    401,

                    "INVALID_CREDENTIALS"

                )

            );

        assert.equal(

            invalidCredentials.message,

            "Invalid email or password."

        );

        for (const [code, expected] of [

            [
                "RATE_LIMIT_EXCEEDED",
                "Too many attempts. Please try again later."
            ],

            [
                "REQUEST_TIMEOUT",
                "The request timed out. Please try again."
            ],

            [
                "NETWORK_ERROR",
                "Unable to connect to FlowForge."
            ]

        ]) {

            const feedback = getAuthFormFeedback(

                new ApiError(
                    "Internal diagnostic",
                    null,
                    code
                )

            );

            assert.equal(
                feedback.message,
                expected
            );

        }

    }
);


// TEST 12

test(
    "Unexpected failures do not expose private diagnostics",
    () => {

        const feedback = getAuthFormFeedback(

            new ApiError(

                "Private server diagnostic",

                500,

                "INTERNAL_SERVER_ERROR"

            )

        );

        assert.equal(

            feedback.message,

            "Unable to complete the request. Please try again."

        );

        const unknown = getAuthFormFeedback(

            new Error("Private internal error")

        );

        assert.equal(

            unknown.message,

            "Something went wrong. Please try again."

        );

        const busy = getAuthFormFeedback(

            new ApiError(

                "Hashing capacity exceeded",

                503,

                "SERVICE_UNAVAILABLE"

            )

        );

        assert.equal(

            busy.message,

            "Authentication is temporarily busy. Please try again."

        );

    }
);