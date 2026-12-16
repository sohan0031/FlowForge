import { test } from "node:test";
import assert from "node:assert/strict";

import { createServer } from "node:http";
import { once } from "node:events";

import express from "express";

import {
    createAuthRateLimiters,
    AUTH_RATE_LIMIT_POLICY
} from "../src/middleware/authRateLimiter.js";

import type {
    AuthRateLimitConfig
} from "../src/middleware/authRateLimiter.js";

import {
    errorHandler
} from "../src/middleware/errorHandler.js";

import {
    notFound
} from "../src/middleware/notFound.js";


// ISOLATED RATE LIMITER APPLICATION

async function withTestServer(

    config: AuthRateLimitConfig,

    callback: (
        baseUrl: string
    ) => Promise<void>

): Promise<void> {

    const limiters =
        createAuthRateLimiters(config);

    const app = express();

    app.disable("x-powered-by");

    app.use((_req, res, next) => {
        res.setHeader(
            "Cache-Control",
            "no-store"
        );
        next();
    });

    app.post(
        "/register",
        limiters.globalLimiter,
        limiters.registrationLimiter,
        (_req, res) => {
            res.status(201).json({
                success: true
            });
        }
    );

    app.post(
        "/login",
        limiters.globalLimiter,
        limiters.loginLimiter,
        (_req, res) => {
            res.status(200).json({
                success: true
            });
        }
    );

    app.use(notFound);
    app.use(errorHandler);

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

            throw new Error(
                "Unexpected server address"
            );

        }

        await callback(
            `http://127.0.0.1:${address.port}`
        );

    } finally {

        if (server.listening) {

            await new Promise<void>(
                (resolve, reject) => {

                    server.close(error => {

                        if (error) reject(error);
                        else resolve();

                    });

                    server.closeAllConnections();

                }
            );

        }

    }

}


// HTTP REQUEST HELPER

async function post(
    baseUrl: string,
    path: string
): Promise<Response> {

    return fetch(`${baseUrl}${path}`, {
        method: "POST",
        signal: AbortSignal.timeout(5000)
    });

}


// RATE LIMIT ERROR ASSERTION

async function assertRateLimited(
    response: Response
): Promise<void> {

    assert.equal(response.status, 429);

    const retryAfter =
        response.headers.get("retry-after");

    assert.ok(retryAfter);

    assert.match(retryAfter, /^\d+$/);

    assert.ok(Number(retryAfter) > 0);

    assert.equal(
        response.headers.get("cache-control"),
        "no-store"
    );

    const body = await response.json();

    assert.equal(body.success, false);

    assert.equal(
        body.code,
        "RATE_LIMIT_EXCEEDED"
    );

}


// TEST 1: REGISTRATION AND LOGIN LIMITS

test("Enforces independent registration and login limits", async () => {

    await withTestServer({

        windowMs: 60000,

        registrationLimit: 2,

        loginLimit: 3,

        globalLimit: 100

    }, async baseUrl => {

        // Two successful registrations.

        for (let i = 0; i < 2; i++) {

            const response = await post(
                baseUrl, "/register"
            );

            assert.equal(response.status, 201);

            assert.ok(
                response.headers.get("ratelimit")
            );

            await response.json();

        }

        // Third registration must be blocked.

        await assertRateLimited(
            await post(baseUrl, "/register")
        );


        // Login has its own independent limit.

        for (let i = 0; i < 3; i++) {

            const response = await post(
                baseUrl, "/login"
            );

            assert.equal(response.status, 200);

            await response.json();

        }

        // Fourth login must be blocked.

        await assertRateLimited(
            await post(baseUrl, "/login")
        );

    });

});


// TEST 2: GLOBAL AUTHENTICATION LIMIT

test("Enforces a shared global limit across authentication endpoints", async () => {

    await withTestServer({

        windowMs: 60000,

        registrationLimit: 100,

        loginLimit: 100,

        globalLimit: 3

    }, async baseUrl => {

        const first = await post(
            baseUrl, "/register"
        );

        assert.equal(first.status, 201);
        await first.json();

        const second = await post(
            baseUrl, "/login"
        );

        assert.equal(second.status, 200);
        await second.json();

        const third = await post(
            baseUrl, "/login"
        );

        assert.equal(third.status, 200);
        await third.json();


        // Both endpoints are now blocked by
        // the shared global limiter.

        await assertRateLimited(
            await post(baseUrl, "/register")
        );

        await assertRateLimited(
            await post(baseUrl, "/login")
        );

    });

});


// TEST 3: CONFIGURATION VALIDATION

test("Rejects invalid authentication rate limit settings", () => {

    const valid: AuthRateLimitConfig = {
        windowMs: 60000,
        registrationLimit: 5,
        loginLimit: 15,
        globalLimit: 300
    };

    const invalidConfigs = [
        { ...valid, windowMs: 0 },
        { ...valid, windowMs: -1 },
        { ...valid, windowMs: 2147483648 },
        { ...valid, registrationLimit: 0 },
        { ...valid, loginLimit: 1.5 },
        { ...valid, globalLimit: -10 },
        { ...valid, globalLimit: Infinity },
        { ...valid, loginLimit: NaN }
    ];

    for (const config of invalidConfigs) {

        assert.throws(
            () => createAuthRateLimiters(config),
            /Invalid authentication rate limit configuration/
        );

    }

    assert.equal(
        AUTH_RATE_LIMIT_POLICY.windowMs,
        900000
    );

    assert.equal(
        AUTH_RATE_LIMIT_POLICY.registrationLimit,
        5
    );

    assert.equal(
        AUTH_RATE_LIMIT_POLICY.loginLimit,
        15
    );

    assert.equal(
        AUTH_RATE_LIMIT_POLICY.globalLimit,
        300
    );

    assert.equal(
        AUTH_RATE_LIMIT_POLICY.ipv6Subnet,
        56
    );

});