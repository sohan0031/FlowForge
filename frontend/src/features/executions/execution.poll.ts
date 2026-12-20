import { ApiError } from "../../services/api.ts";

export function activeStatus(status: string) {
    return status === "PENDING" || status === "RUNNING";
}

// Schedule after each settled request. One controller owns both timer and fetch.
export function executionPoll(signal: AbortSignal, load: () => Promise<void>) {
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let active = false;
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    function schedule(delay: number) {
        clearTimeout(timer);
        if (!signal.aborted) timer = setTimeout(() => void load(), delay);
    }
    return {
        update(ongoing: boolean) {
            active = ongoing;
            failures = 0;
            if (active) schedule(2000);
        },
        retry(error: unknown) {
            if (!active || (error instanceof ApiError && [401, 403, 404].includes(error.status ?? 0))) return;
            failures++;
            schedule(Math.min(30000, 2000 * 2 ** failures));
        }
    };
}
