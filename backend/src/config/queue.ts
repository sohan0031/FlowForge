import "./env.js";
import { z } from "zod";

export function executionMode() {
    return z.enum(["direct", "queued"]).default("direct").parse(process.env.EXECUTION_MODE);
}

export function workerConfig(source = process.env) {
    const concurrency = z.coerce.number().int().min(1).max(4).default(2).parse(source.WORKER_CONCURRENCY);
    const url = new URL(source.REDIS_URL ?? "redis://127.0.0.1:6379");
    if (!["redis:", "rediss:"].includes(url.protocol) || !/^\/?\d*$/.test(url.pathname) ||
        url.search || url.hash || !url.hostname || url.port === "0" ||
        !Number.isSafeInteger(Number(url.pathname.slice(1)))) throw new Error("Invalid Redis configuration");
    return {
        concurrency,
        connection: {
            host: url.hostname, port: Number(url.port || 6379), db: Number(url.pathname.slice(1)),
            username: decodeURIComponent(url.username) || undefined,
            password: decodeURIComponent(url.password) || undefined,
            ...(url.protocol === "rediss:" ? { tls: { servername: url.hostname } } : {}),
            connectTimeout: 3000
        }
    };
}
