
import { test, before, after } from "node:test";

import assert from "node:assert/strict";

import { createServer } from "node:http";
import { once } from "node:events";

import app from "../src/app.js";

const server = createServer(app);

let baseUrl: string;


// Start a temporary HTTP server

before(async () => {

    server.listen(0, "127.0.0.1");

    await once(server, "listening");

    const address = server.address();

    if (!address || typeof address === "string") {
        throw new Error("Unable to start test server");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;

});


// Stop the temporary server after testing

after(async () => {

    if (server.listening) {

        await new Promise<void>((resolve, reject) => {

            server.close(error => {

                if (error) {
                    reject(error);
                } else {
                    resolve();
                }

            });

        });
    }

});


// TEST 1: Health API

test("GET /api/health returns HTTP 200", async () => {

    const response = await fetch(
        `${baseUrl}/api/health`
    );

    assert.equal(response.status, 200);

    const data = await response.json();

    assert.deepEqual(data, {
        success: true,
        message: "FlowForge API is running"
    });

});


// TEST 2: Unknown API

test("Unknown endpoint returns HTTP 404", async () => {

    const response = await fetch(
        `${baseUrl}/api/unknown`
    );

    assert.equal(response.status, 404);

    const data = await response.json();

    assert.deepEqual(data, {
    success: false,
    code: "ROUTE_NOT_FOUND",
    message: "API endpoint not found"
});

});


// TEST 3: Invalid JSON request

test("Invalid JSON returns HTTP 400", async () => {

    const response = await fetch(
        `${baseUrl}/api/health`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: '{"name":}'
        }
    );

    assert.equal(response.status, 400);

    const data = await response.json();

    assert.deepEqual(data, {
    success: false,
    code: "INVALID_JSON",
    message: "Invalid JSON request body"
});

});


// TEST 4: Oversized request body

test("Oversized JSON returns HTTP 413", async () => {

    const response = await fetch(
        `${baseUrl}/api/health`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                data: "a".repeat(1024 * 1024)
            })
        }
    );

    assert.equal(response.status, 413);

    const data = await response.json();

    assert.deepEqual(data, {
    success: false,
    code: "PAYLOAD_TOO_LARGE",
    message: "Request body is too large"
});

});
