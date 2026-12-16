import { test } from "node:test";

import assert from "node:assert/strict";

import {
    getPostLoginPath
} from "../src/features/auth/auth.redirect.ts";


// TEST 1

test(
    "Safe protected destinations are preserved after login",
    () => {

        for (const path of [

            "/dashboard",

            "/workflows",

            "/executions",

            "/workflows/test-id",

            "/workflows?status=READY",

            "/executions/test-id?tab=details#results"

        ]) {

            assert.equal(

                getPostLoginPath({
                    from: path
                }),

                path

            );

        }

    }
);


// TEST 2

test(
    "External destinations and unsafe paths are rejected",
    () => {

        for (const path of [

            "https://example.com",

            "//example.com",

            "javascript:alert(1)",

            "/\\example.com",

            "../workflows",

            "workflows"

        ]) {

            assert.equal(

                getPostLoginPath({
                    from: path
                }),

                "/dashboard"

            );

        }

    }
);


// TEST 3

test(
    "Invalid destinations cannot create authentication redirect loops",
    () => {

        for (const path of [

            "/login",

            "/register",

            "/api/auth/me",

            "/workflows/../login",

            "/unknown"

        ]) {

            assert.equal(

                getPostLoginPath({
                    from: path
                }),

                "/dashboard"

            );

        }

    }
);


// TEST 4

test(
    "Missing or malformed navigation state returns the dashboard",
    () => {

        for (const state of [

            null,

            undefined,

            [],

            123,

            {},

            { from: null },

            { from: 123 }

        ]) {

            assert.equal(

                getPostLoginPath(state),

                "/dashboard"

            );

        }

    }
);