import { isRecord } from "../../services/api.ts";

const DEFAULT_DESTINATION = "/dashboard";

const VALID_ORIGIN = "https://flowforge.invalid";

const PROTECTED_PATHS = [
    "/dashboard",
    "/workflows",
    "/executions"
];


// Restore an intended destination after successful login.

export function getPostLoginPath(
    state: unknown
): string {

    if (
        !isRecord(state) ||
        typeof state.from !== "string"
    ) {

        return DEFAULT_DESTINATION;

    }

    const candidate = state.from;

    if (
        !candidate.startsWith("/") ||
        candidate.startsWith("//") ||
        candidate.includes("\\")
    ) {

        return DEFAULT_DESTINATION;

    }

    let url: URL;

    try {

        url = new URL(
            candidate,
            VALID_ORIGIN
        );

    } catch {

        return DEFAULT_DESTINATION;

    }

    if (url.origin !== VALID_ORIGIN) {

        return DEFAULT_DESTINATION;

    }

    const allowed = PROTECTED_PATHS.some(
        path =>

            url.pathname === path ||

            url.pathname.startsWith(`${path}/`)

    );

    if (!allowed) {

        return DEFAULT_DESTINATION;

    }

    return `${url.pathname}${url.search}${url.hash}`;

}