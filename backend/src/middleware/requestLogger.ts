import type { RequestHandler } from "express";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const scope = new AsyncLocalStorage<string>();
export const requestId = () => scope.getStore();
export const processId = randomUUID();

type Fields = { requestId?: string | null; executionId?: string; generation?: number; durationMs?: number;
    status?: string | number; method?: string; route?: string; concurrency?: number; port?: number };
export function log(event: string, fields: Fields = {}, level = "info") {
    console.log(JSON.stringify({ time: new Date().toISOString(), level, event, processId,
        requestId: requestId(), ...fields }));
}

const groups = ["auth", "workflows", "executions", "webhooks", "health", "ops"];
const bounds = [10, 50, 100, 250, 500, 1000, 2000, 5000];
const aggregates = new Map<string, { count: number; clientErrors: number; serverErrors: number; totalMs: number; buckets: number[] }>();
let inflight = 0, peak = 0;

export function apiMetrics() {
    return { inflight, peak, boundsMs: bounds, routes: Object.fromEntries(aggregates) };
}

export const requestLogger: RequestHandler = (req, res, next) => {
    const id = randomUUID();
    res.set("X-Request-Id", id);
    const method = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(req.method) ? req.method : "OTHER";
    const route = groups.find(g => req.path.split("/")[2] === g) ?? "other";
    const key = method + " " + route;
    const start = performance.now();
    peak = Math.max(peak, ++inflight);
    res.once("close", () => {
        inflight--;
        const durationMs = Math.round((performance.now() - start) * 100) / 100;
        const status = res.writableFinished ? res.statusCode : 499;
        const stats = aggregates.get(key) ?? { count: 0, totalMs: 0, clientErrors: 0, serverErrors: 0,
            buckets: Array<number>(bounds.length + 1).fill(0) };
        stats.count++;
        stats.totalMs += durationMs;
        if (status >= 500) stats.serverErrors++;
        else if (status >= 400) stats.clientErrors++;
        const bin = bounds.findIndex(ms => durationMs <= ms);
        const index = bin < 0 ? bounds.length : bin;
        stats.buckets[index] = stats.buckets[index]! + 1;
        aggregates.set(key, stats);
        log("http", { requestId: id, method, route, status, durationMs }, status >= 500 ? "error" : "info");
    });
    scope.run(id, next);
};
