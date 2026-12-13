
export interface HealthResponse {
    success: boolean;
    message: string;
}

export async function getBackendHealth(
    signal: AbortSignal
): Promise<HealthResponse> {

    const response = await fetch("/api/health", {
        method: "GET",
        signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(5000)
        ]),
        cache: "no-store"
    });

    if (!response.ok) {
        throw new Error(`HTTP Error: ${response.status}`);
    }

    const data: unknown = await response.json();

    if (
        typeof data !== "object" ||
        data === null ||
        !("success" in data) ||
        data.success !== true ||
        !("message" in data) ||
        typeof data.message !== "string"
    ) {
        throw new Error("Invalid backend response");
    }

    return {
        success: data.success,
        message: data.message
    };
}
