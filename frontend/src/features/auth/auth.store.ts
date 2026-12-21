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

    auth: Pick<AuthApi, "login"> & Partial<Pick<AuthApi, "refresh" | "logout">>;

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

    function dispose(): void {

        refreshing = undefined;
        const attempt = pendingLogin;

        pendingLogin = null;

        attempt?.abort();

        clearActiveSession();

    }


    // Check expiry when the application is resumed.

    // Browser locks serialize cookie rotation across tabs. No token enters web storage.
    function serialized<T>(operation: () => Promise<T>): Promise<T> {
        return typeof navigator !== "undefined" && navigator.locks
            ? navigator.locks.request("flowforge-session", operation) : operation();
    }
    let refreshing: Promise<void> | undefined;
    function logout(): void {
        dispose();
        if (dependencies.auth.logout) {
            void serialized(() => dependencies.auth.logout!()).catch(() => {
                window.dispatchEvent(new Event("flowforge-logout-failed"));
            });
        }
    }

    function arm(current: ActiveSession) {
        if (expiryTimer) clearTimeout(expiryTimer);
        const remaining = current.session.expiresAt - now();
        expiryTimer = setTimeout(() => {
            if (active !== current) return;
            if (dependencies.auth.refresh) void restore();
            else clearActiveSession();
        }, Math.max(0, remaining - (dependencies.auth.refresh ? Math.min(60000, remaining / 4) : 0)));
    }

    function restore(): Promise<void> {
        if (refreshing) return refreshing;
        const refresh = dependencies.auth.refresh;
        if (!refresh || pendingLogin) return Promise.resolve();
        const previous = active;
        const attempt = new AbortController();
        pendingLogin = attempt;
        const startedAt = now();
        const work = serialized(() => refresh(attempt.signal)).then(response => {
            if (pendingLogin !== attempt || active !== previous) return;
            if (previous && previous.session.user.id !== response.user.id) {
                clearActiveSession();
                return;
            }
            const session = { accessToken: response.accessToken, user: response.user,
                expiresAt: startedAt + response.expiresIn * 1000 };
            if (session.expiresAt <= now()) { clearActiveSession(); return; }
            const current = previous ?? { session, controller: new AbortController() };
            current.session = session;
            active = current;
            arm(current);
            publish(session);
        }).catch(() => {
            if (pendingLogin === attempt) clearActiveSession();
        }).finally(() => {
            if (pendingLogin === attempt) pendingLogin = null;
            if (refreshing === work) refreshing = undefined;
        });
        refreshing = work;
        return work;
    }

    function checkExpiry(): void {

        if (
            active &&
            now() >= active.session.expiresAt
        ) {

            if (dependencies.auth.refresh) void restore();
            else clearActiveSession();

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
                await serialized(() => dependencies.auth.login(credentials, signal));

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

            arm(current);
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

        if (active && now() >= active.session.expiresAt && dependencies.auth.refresh) await restore();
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

        const sentToken = current.session.accessToken;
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
                active === current && current.session.accessToken === sentToken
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

        dispose, restore,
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