import { test } from "node:test";
import assert from "node:assert/strict";

import {
    ApiError,
    createApiClient,
    invalidApiResponse
} from "../src/services/api.ts";

import {
    createAuthStore
} from "../src/features/auth/auth.store.ts";

import type {
    AuthApi
} from "../src/features/auth/auth.api.ts";

import type {
    LoginResponse,
    PublicUser
} from "../src/features/auth/auth.types.ts";


const USER_A: PublicUser = {
    id: "550e8400-e29b-41d4-a716-446655440001",
    name: "User A",
    email: "a@flowforge.example",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
};

const USER_B: PublicUser = {
    ...USER_A,
    id: "550e8400-e29b-41d4-a716-446655440002",
    name: "User B",
    email: "b@flowforge.example"
};

const LOGIN_A: LoginResponse = {
    accessToken: "header.payloadA.signature",
    tokenType: "Bearer",
    expiresIn: 1800,
    user: USER_A
};

const LOGIN_B: LoginResponse = {
    accessToken: "header.payloadB.signature",
    tokenType: "Bearer",
    expiresIn: 1800,
    user: USER_B
};

const CREDENTIALS_A = {
    email: USER_A.email,
    password: "example-password-a"
};

const CREDENTIALS_B = {
    email: USER_B.email,
    password: "example-password-b"
};


// Test helpers.

function jsonResponse(
    body: unknown,
    status = 200
): Response {

    return new Response(
        JSON.stringify(body),
        {
            status,
            headers: {
                "Content-Type": "application/json"
            }
        }
    );

}


function decodeString(
    value: unknown
): string {

    if (typeof value !== "string") {

        throw invalidApiResponse();

    }

    return value;

}


function deferred<T>() {

    let resolve!: (
        value: T | PromiseLike<T>
    ) => void;

    const promise = new Promise<T>(
        resolvePromise => {

            resolve = resolvePromise;

        }
    );

    return {
        promise,
        resolve
    };

}


function makeStore(
    options: {
        login?: AuthApi["login"];
        fetcher?: typeof fetch;
        now?: () => number;
    } = {}
) {

    return createAuthStore({

        auth: {

            login: options.login ??
                (async credentials => {

                    return credentials.email === USER_B.email

                        ? LOGIN_B

                        : LOGIN_A;

                })

        },

        client: createApiClient(

            options.fetcher ??

            (async () => jsonResponse({
                success: true,
                data: "ok"
            }))

        ),

        now: options.now

    });

}


// TEST 1

test(
    "Unauthenticated sessions cannot execute protected requests",
    async t => {

        let calls = 0;

        const store = makeStore({

            fetcher: async () => {

                calls++;

                return jsonResponse({
                    success: true,
                    data: "unexpected"
                });

            }

        });

        t.after(() => store.logout());

        assert.deepEqual(
            store.getSnapshot(),
            {
                user: null,
                isAuthenticated: false,
                expiresAt: null
            }
        );

        await assert.rejects(
            store.requestData(
                "/api/workflows",
                decodeString
            ),
            {
                name: "ApiError",
                code: "UNAUTHORIZED",
                status: 401
            }
        );

        assert.equal(calls, 0);

    }
);


// TEST 2

test(
    "Login and logout update subscribers without exposing the token",
    async t => {

        const store = makeStore({
            now: () => 1000
        });

        t.after(() => store.logout());

        let notifications = 0;

        const unsubscribe = store.subscribe(() => {

            notifications++;

        });

        const user = await store.login(
            CREDENTIALS_A
        );

        assert.deepEqual(user, USER_A);

        assert.deepEqual(
            store.getSnapshot(),
            {
                user: USER_A,
                isAuthenticated: true,
                expiresAt: 1801000
            }
        );

        assert.equal(
            "accessToken" in store.getSnapshot(),
            false
        );

        assert.equal(notifications, 1);

        store.logout();

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

        assert.equal(notifications, 2);

        unsubscribe();

        await store.login(CREDENTIALS_B);

        assert.equal(notifications, 2);

    }
);


// TEST 3

test(
    "Failed login does not establish an authenticated session",
    async t => {

        const store = makeStore({

            login: async () => {

                throw new ApiError(
                    "Invalid credentials",
                    401,
                    "INVALID_CREDENTIALS"
                );

            }

        });

        t.after(() => store.logout());

        await assert.rejects(
            store.login(CREDENTIALS_A),
            {
                name: "ApiError",
                code: "INVALID_CREDENTIALS"
            }
        );

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

    }
);


// TEST 4

test(
    "Authenticated requests automatically attach the active access token",
    async t => {

        let calls = 0;

        const store = makeStore({

            fetcher: async (input, options) => {

                calls++;

                const headers = new Headers(
                    options?.headers
                );

                assert.equal(
                    headers.get("Authorization"),
                    `Bearer ${LOGIN_A.accessToken}`
                );

                if (options?.method === "DELETE") {

                    assert.equal(
                        input,
                        "/api/workflows/test-id"
                    );

                    return new Response(
                        null,
                        { status: 204 }
                    );

                }

                assert.equal(
                    input,
                    "/api/workflows"
                );

                return jsonResponse({
                    success: true,
                    data: "workflow-result"
                });

            }

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        const result = await store.requestData(
            "/api/workflows",
            decodeString
        );

        assert.equal(result, "workflow-result");

        await store.requestNoContent(
            "/api/workflows/test-id",
            {
                method: "DELETE"
            }
        );

        assert.equal(calls, 2);

    }
);


// TEST 5

test(
    "HTTP 401 clears the session but HTTP 403 does not",
    async t => {

        let status = 403;

        const store = makeStore({

            fetcher: async () => jsonResponse(
                {
                    success: false,
                    code: status === 401
                        ? "UNAUTHORIZED"
                        : "FORBIDDEN",
                    message: "Request denied"
                },
                status
            )

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        await assert.rejects(
            store.requestData(
                "/api/workflows",
                decodeString
            ),
            {
                status: 403
            }
        );

        assert.equal(
            store.getSnapshot().isAuthenticated,
            true
        );

        status = 401;

        await assert.rejects(
            store.requestData(
                "/api/workflows",
                decodeString
            ),
            {
                status: 401
            }
        );

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

    }
);


// TEST 6

test(
    "Expired sessions are invalidated before sending requests",
    async t => {

        let currentTime = 1000;

        let calls = 0;

        const store = makeStore({

            now: () => currentTime,

            fetcher: async () => {

                calls++;

                return jsonResponse({
                    success: true,
                    data: "unexpected"
                });

            }

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        currentTime += 1800 * 1000;

        await assert.rejects(
            store.requestData(
                "/api/workflows",
                decodeString
            ),
            {
                code: "SESSION_EXPIRED",
                status: 401
            }
        );

        assert.equal(calls, 0);

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

        // Verify manual expiry checks as well.

        await store.login(CREDENTIALS_A);

        currentTime += 1800 * 1000;

        store.checkExpiry();

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

    }
);


// TEST 7

test(
    "Session expiry timer automatically signs out the user",
    {
        timeout: 5000
    },
    async t => {

        const store = makeStore({

            login: async () => ({
                ...LOGIN_A,
                expiresIn: 1
            })

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        assert.equal(
            store.getSnapshot().isAuthenticated,
            true
        );

        await new Promise<void>(resolve => {

            const unsubscribe = store.subscribe(() => {

                if (
                    !store.getSnapshot().isAuthenticated
                ) {

                    unsubscribe();

                    resolve();

                }

            });

        });

        assert.equal(
            store.getSnapshot().user,
            null
        );

    }
);


// TEST 8

test(
    "Logging out during login prevents a stale session from being established",
    async t => {

        const response = deferred<LoginResponse>();

        const store = makeStore({

            login: async () => response.promise

        });

        t.after(() => store.logout());

        const pending = store.login(
            CREDENTIALS_A
        );

        const rejection = assert.rejects(
            pending,
            {
                name: "AbortError"
            }
        );

        store.logout();

        response.resolve(LOGIN_A);

        await rejection;

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

    }
);


// TEST 9

test(
    "A newer login attempt supersedes an older login attempt",
    async t => {

        const firstResponse =
            deferred<LoginResponse>();

        const store = makeStore({

            login: async credentials => {

                if (credentials.email === USER_A.email) {

                    return firstResponse.promise;

                }

                return LOGIN_B;

            }

        });

        t.after(() => store.logout());

        const firstLogin = store.login(
            CREDENTIALS_A
        );

        const rejection = assert.rejects(
            firstLogin,
            {
                name: "AbortError"
            }
        );

        await store.login(CREDENTIALS_B);

        firstResponse.resolve(LOGIN_A);

        await rejection;

        assert.deepEqual(
            store.getSnapshot().user,
            USER_B
        );

    }
);


// TEST 10

test(
    "A stale unauthorized response cannot log out a replacement session",
    async t => {

        const response = deferred<Response>();

        const store = makeStore({

            fetcher: async () => response.promise

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        const pending = store.requestData(
            "/api/workflows",
            decodeString
        );

        const rejection = assert.rejects(
            pending,
            {
                name: "AbortError"
            }
        );

        await store.login(CREDENTIALS_B);

        response.resolve(
            jsonResponse(
                {
                    success: false,
                    code: "UNAUTHORIZED",
                    message: "Old session rejected"
                },
                401
            )
        );

        await rejection;

        assert.equal(
            store.getSnapshot().isAuthenticated,
            true
        );

        assert.deepEqual(
            store.getSnapshot().user,
            USER_B
        );

    }
);


// TEST 11

test(
    "Logout discards outstanding authenticated request results",
    async t => {

        const response = deferred<Response>();

        const store = makeStore({

            fetcher: async () => response.promise

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        const pending = store.requestData(
            "/api/workflows",
            decodeString
        );

        const rejection = assert.rejects(
            pending,
            {
                name: "AbortError"
            }
        );

        store.logout();

        response.resolve(
            jsonResponse({
                success: true,
                data: "stale-private-data"
            })
        );

        await rejection;

        assert.equal(
            store.getSnapshot().isAuthenticated,
            false
        );

    }
);


// TEST 12

test(
    "Cancelling an individual request does not sign out the user",
    async t => {

        const response = deferred<Response>();

        const store = makeStore({

            fetcher: async () => response.promise

        });

        t.after(() => store.logout());

        await store.login(CREDENTIALS_A);

        const controller = new AbortController();

        const pending = store.requestData(

            "/api/workflows",

            decodeString,

            {
                signal: controller.signal
            }

        );

        const rejection = assert.rejects(
            pending,
            {
                name: "AbortError"
            }
        );

        controller.abort();

        response.resolve(
            jsonResponse({
                success: true,
                data: "cancelled-result"
            })
        );

        await rejection;

        assert.equal(
            store.getSnapshot().isAuthenticated,
            true
        );

        assert.deepEqual(
            store.getSnapshot().user,
            USER_A
        );

    }
);
test("Restoration coalesces calls and ignores a late result after logout", async () => {
    const pending = deferred<LoginResponse>();
    let calls = 0;
    const store = createAuthStore({
        auth: { login: async () => LOGIN_A, refresh: async () => { calls++; return pending.promise; } },
        client: { requestData: async () => { throw new Error(); }, requestNoContent: async () => {} }
    });
    const a = store.restore();
    const b = store.restore();
    store.logout();
    pending.resolve(LOGIN_A);
    await Promise.all([a, b]);
    assert.equal(calls, 1);
    assert.equal(store.getSnapshot().isAuthenticated, false);
});

test("Restoration keeps tokens private and never swaps an active account", async () => {
    let response = LOGIN_A;
    const store = createAuthStore({
        auth: { login: async () => LOGIN_A, refresh: async () => response },
        client: { requestData: async () => { throw new Error(); }, requestNoContent: async () => {} }
    });
    await store.restore();
    assert.equal(store.getSnapshot().user?.id, USER_A.id);
    assert.equal(JSON.stringify(store.getSnapshot()).includes(LOGIN_A.accessToken), false);
    response = LOGIN_B;
    await store.restore();
    assert.equal(store.getSnapshot().isAuthenticated, false);
    store.dispose();
});
