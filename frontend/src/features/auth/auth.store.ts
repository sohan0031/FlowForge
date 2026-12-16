import {
    ApiError,
    apiClient
} from "../../services/api.ts";

import type {
    ApiRequestOptions
} from "../../services/api.ts";

import { authApi } from "./auth.api.ts";

import type { AuthApi } from "./auth.api.ts";

import type {
    AuthSession,
    LoginCredentials,
    PublicUser
} from "./auth.types.ts";


export interface AuthSnapshot {
    readonly user: PublicUser | null;
    readonly isAuthenticated: boolean;
    readonly expiresAt: number | null;
}

export type AuthenticatedRequestOptions =
    Omit<ApiRequestOptions, "token">;

interface AuthStoreDependencies {

    auth: Pick<AuthApi, "login">;

    client: Pick<
        typeof apiClient,
        "requestData" | "requestNoContent"
    >;

    now?: () => number;
}

interface ActiveSession {
    session: AuthSession;
    controller: AbortController;
}


export function createAuthStore(
    dependencies: AuthStoreDependencies = {
        auth: authApi,
        client: apiClient
    }
) {

    const now = dependencies.now ?? Date.now;

    const listeners =
        new Set<() => void>();

    let snapshot: AuthSnapshot = {
        user: null,
        isAuthenticated: false,
        expiresAt: null
    };

    let active: ActiveSession | null = null;

    let pendingLogin: AbortController | null = null;

    let expiryTimer:
        ReturnType<typeof setTimeout> | undefined;


    // Notify React subscribers.

    function publish(
        session: AuthSession | null
    ): void {

        snapshot = {

            user: session?.user ?? null,

            isAuthenticated: session !== null,

            expiresAt: session?.expiresAt ?? null

        };

        for (const listener of listeners) {

            listener();

        }

    }


    function subscribe(
        listener: () => void
    ): () => void {

        listeners.add(listener);

        return () => {

            listeners.delete(listener);

        };

    }


    function getSnapshot(): AuthSnapshot {

        return snapshot;

    }


    // Release the current session resources.

    function stopActiveSession(): void {

        const previous = active;

        active = null;

        if (expiryTimer !== undefined) {

            clearTimeout(expiryTimer);

            expiryTimer = undefined;

        }

        previous?.controller.abort();

    }


    function clearActiveSession(): void {

        stopActiveSession();

        if (snapshot.isAuthenticated) {

            publish(null);

        }

    }


    // Explicit user logout.

    function logout(): void {

        const attempt = pendingLogin;

        pendingLogin = null;

        attempt?.abort();

        clearActiveSession();

    }


    // Check expiry when the application is resumed.

    function checkExpiry(): void {

        if (
            active &&
            now() >= active.session.expiresAt
        ) {

            clearActiveSession();

        }

    }


    // Establish an authenticated session.

    async function login(
        credentials: LoginCredentials,
        callerSignal?: AbortSignal
    ): Promise<PublicUser> {

        pendingLogin?.abort();

        const attempt = new AbortController();

        pendingLogin = attempt;

        const signal = callerSignal

            ? AbortSignal.any([
                callerSignal,
                attempt.signal
            ])

            : attempt.signal;

        const startedAt = now();

        try {

            signal.throwIfAborted();

            const response =
                await dependencies.auth.login(
                    credentials,
                    signal
                );

            signal.throwIfAborted();

            if (pendingLogin !== attempt) {

                throw new DOMException(
                    "Login attempt was replaced.",
                    "AbortError"
                );

            }

            const expiresAt =
                startedAt + response.expiresIn * 1000;

            if (expiresAt <= now()) {

                throw new ApiError(
                    "The authentication session has expired.",
                    401,
                    "SESSION_EXPIRED"
                );

            }

            const session: AuthSession = {

                accessToken: response.accessToken,

                expiresAt,

                user: response.user

            };

            // Prevent requests from the previous account
            // from continuing into the new session.

            stopActiveSession();

            const current: ActiveSession = {

                session,

                controller: new AbortController()

            };

            active = current;

            expiryTimer = setTimeout(

                () => {

                    if (active === current) {

                        clearActiveSession();

                    }

                },

                Math.max(
                    0,
                    expiresAt - now()
                )

            );

            publish(session);

            return session.user;

        } finally {

            if (pendingLogin === attempt) {

                pendingLogin = null;

            }

        }

    }


    // Execute an operation inside the current session.

    async function runAuthorized<T>(
        operation: (
            token: string,
            signal: AbortSignal
        ) => Promise<T>,

        callerSignal?: AbortSignal

    ): Promise<T> {

        const current = active;

        if (!current) {

            throw new ApiError(
                "Please sign in to continue.",
                401,
                "UNAUTHORIZED"
            );

        }

        if (now() >= current.session.expiresAt) {

            clearActiveSession();

            throw new ApiError(
                "Your session has expired. Please sign in again.",
                401,
                "SESSION_EXPIRED"
            );

        }

        const signal = callerSignal

            ? AbortSignal.any([
                callerSignal,
                current.controller.signal
            ])

            : current.controller.signal;

        let result: T;

        try {

            signal.throwIfAborted();

            result = await operation(

                current.session.accessToken,

                signal

            );

            signal.throwIfAborted();

        } catch (error) {

            if (signal.aborted) {

                throw signal.reason;

            }

            // Only invalidate the session belonging
            // to the rejected request.

            if (
                error instanceof ApiError &&
                error.status === 401 &&
                active === current
            ) {

                clearActiveSession();

            }

            throw error;

        }


        // Reject results belonging to an old session.

        if (active !== current) {

            throw new DOMException(
                "Authentication session changed.",
                "AbortError"
            );

        }

        if (now() >= current.session.expiresAt) {

            clearActiveSession();

            throw new ApiError(
                "Your session has expired.",
                401,
                "SESSION_EXPIRED"
            );

        }

        return result;

    }


    // Authenticated JSON requests.

    async function requestData<T>(
        path: string,

        decoder: (value: unknown) => T,

        options: AuthenticatedRequestOptions = {}

    ): Promise<T> {

        return runAuthorized(

            (token, signal) =>

                dependencies.client.requestData(

                    path,

                    decoder,

                    {
                        ...options,
                        token,
                        signal
                    }

                ),

            options.signal

        );

    }


    // Authenticated HTTP 204 requests.

    async function requestNoContent(
        path: string,

        options: AuthenticatedRequestOptions = {}

    ): Promise<void> {

        return runAuthorized(

            (token, signal) =>

                dependencies.client.requestNoContent(

                    path,

                    {
                        ...options,
                        token,
                        signal
                    }

                ),

            options.signal

        );

    }


    return {

        subscribe,

        getSnapshot,

        login,

        logout,

        checkExpiry,

        requestData,

        requestNoContent

    };

}


export type AuthStore = ReturnType<
    typeof createAuthStore
>;