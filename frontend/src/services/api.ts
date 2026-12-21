export interface ValidationIssue {
    path: string;
    code: string;
    message: string;
}

export interface HealthResponse {
    success: true;
    message: string;
}

export interface ApiRequestOptions {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    token?: string;
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
}

type Decoder<T> = (value: unknown) => T;

const DEFAULT_TIMEOUT_MS = 15000;

const API_BASE = "https://flowforge.invalid";


// Structured frontend API error.

export class ApiError extends Error {

    readonly status: number | null;
    readonly code: string;
    readonly issues: readonly ValidationIssue[];

    constructor(
        message: string,
        status: number | null,
        code: string,
        issues: readonly ValidationIssue[] = []
    ) {

        super(message);

        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.issues = issues;

    }

}


// Runtime validation helpers.

export function isRecord(
    value: unknown
): value is Record<string, unknown> {

    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );

}


export function invalidApiResponse(): ApiError {

    return new ApiError(
        "The server returned an unexpected response.",
        null,
        "INVALID_RESPONSE"
    );

}


function decodeValidationIssues(
    value: unknown
): ValidationIssue[] {

    if (!Array.isArray(value)) {
        return [];
    }

    const issues: ValidationIssue[] = [];

    for (const item of value) {

        if (
            isRecord(item) &&
            typeof item.path === "string" &&
            typeof item.code === "string" &&
            typeof item.message === "string"
        ) {

            issues.push({
                path: item.path,
                code: item.code,
                message: item.message
            });

        }

    }

    return issues;

}


// Restrict requests to the application's own API.

function normalizeApiPath(path: string): string {

    if (
        !path.startsWith("/api/") ||
        path.includes("\\")
    ) {

        throw new ApiError(
            "Invalid API request path.",
            null,
            "INVALID_API_PATH"
        );

    }

    const url = new URL(path, API_BASE);

    if (
        url.origin !== API_BASE ||
        !url.pathname.startsWith("/api/") ||
        url.hash !== ""
    ) {

        throw new ApiError(
            "Invalid API request path.",
            null,
            "INVALID_API_PATH"
        );

    }

    return `${url.pathname}${url.search}`;

}


// Convert unsuccessful HTTP responses into structured errors.

async function decodeHttpError(
    response: Response
): Promise<ApiError> {

    let payload: unknown;

    try {

        payload = await response.json();

    } catch (error) {

        if (!(error instanceof SyntaxError)) {
            throw error;
        }

    }

    if (
        isRecord(payload) &&
        payload.success === false &&
        typeof payload.code === "string" &&
        typeof payload.message === "string"
    ) {

        return new ApiError(
            payload.message,
            response.status,
            payload.code,
            decodeValidationIssues(payload.errors)
        );

    }

    return new ApiError(
        `Request failed (HTTP ${response.status}).`,
        response.status,
        "HTTP_ERROR"
    );

}


// Read and validate JSON responses.

async function readJson(
    response: Response
): Promise<unknown> {

    try {

        return await response.json();

    } catch (error) {

        if (error instanceof SyntaxError) {
            throw invalidApiResponse();
        }

        throw error;

    }

}


function decodeValue<T>(
    value: unknown,
    decoder: Decoder<T>
): T {

    try {

        return decoder(value);

    } catch {

        throw invalidApiResponse();

    }

}


// Reusable API client.

export function createApiClient(
    fetcher: typeof fetch = globalThis.fetch.bind(globalThis)
) {

    async function execute<T>(
        path: string,
        options: ApiRequestOptions,
        consume: (response: Response) => Promise<T>
    ): Promise<T> {

        const url = normalizeApiPath(path);

        const timeout = AbortSignal.timeout(
            options.timeoutMs ?? DEFAULT_TIMEOUT_MS
        );

        const signal = options.signal
            ? AbortSignal.any([
                options.signal,
                timeout
            ])
            : timeout;

        const session = /^\/api\/auth\/(login|refresh|logout|reset-password)$/.test(path);
        const headers = new Headers({
            Accept: "application/json"
        });

        if (session) headers.set("X-FlowForge-Client", "web");
        if (options.token !== undefined) {

            headers.set(
                "Authorization",
                `Bearer ${options.token}`
            );

        }

        if (options.body !== undefined) {

            headers.set(
                "Content-Type",
                "application/json"
            );

        }

        try {

            const response = await fetcher(url, {

                method: options.method ?? "GET",

                headers,

                ...(options.body !== undefined
                    ? {
                        body: JSON.stringify(options.body)
                    }
                    : {}),

                signal,

                cache: "no-store",

                credentials: session ? "same-origin" : "omit",

                redirect: "error"

            });

            if (!response.ok) {

                throw await decodeHttpError(response);

            }

            return await consume(response);

        } catch (error) {

            // Preserve caller-initiated cancellation.

            if (options.signal?.aborted) {

                throw options.signal.reason;

            }

            // Distinguish request timeouts.

            if (timeout.aborted) {

                throw new ApiError(
                    "The request timed out. Please try again.",
                    null,
                    "REQUEST_TIMEOUT"
                );

            }

            if (error instanceof ApiError) {
                throw error;
            }

            // Do not expose internal network diagnostics.

            throw new ApiError(
                "Unable to connect to FlowForge.",
                null,
                "NETWORK_ERROR"
            );

        }

    }


    async function requestJson<T>(
        path: string,
        decoder: Decoder<T>,
        options: ApiRequestOptions = {}
    ): Promise<T> {

        return execute(
            path,
            options,
            async response => {

                const payload = await readJson(response);

                return decodeValue(
                    payload,
                    decoder
                );

            }
        );

    }


    async function requestData<T>(
        path: string,
        decoder: Decoder<T>,
        options: ApiRequestOptions = {}
    ): Promise<T> {

        return requestJson(
            path,
            payload => {

                if (
                    !isRecord(payload) ||
                    payload.success !== true ||
                    !("data" in payload)
                ) {

                    throw invalidApiResponse();

                }

                return decodeValue(
                    payload.data,
                    decoder
                );

            },
            options
        );

    }


    async function requestNoContent(
        path: string,
        options: ApiRequestOptions = {}
    ): Promise<void> {

        return execute(
            path,
            options,
            async response => {

                if (response.status !== 204) {

                    throw invalidApiResponse();

                }

            }
        );

    }


    return {
        requestJson,
        requestData,
        requestNoContent
    };

}


// Shared client instance.

export const apiClient = createApiClient();


// Existing backend health endpoint.
// Maintains compatibility with BackendStatus.tsx.

export async function getBackendHealth(
    signal: AbortSignal
): Promise<HealthResponse> {

    return apiClient.requestJson(

        "/api/health",

        payload => {

            if (
                !isRecord(payload) ||
                payload.success !== true ||
                typeof payload.message !== "string"
            ) {

                throw invalidApiResponse();

            }

            return {
                success: true,
                message: payload.message
            };

        },

        {
            signal,
            timeoutMs: 5000
        }

    );

}