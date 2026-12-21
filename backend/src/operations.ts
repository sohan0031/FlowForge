import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "./config/database.js";
import { apiMetrics, processId, log } from "./middleware/requestLogger.js";
import { AppError } from "./common/errors/AppError.js";
import type { startWorker } from "./modules/executions/bull.queue.js";

export function monitorWorker(worker: ReturnType<typeof startWorker>, slots: number) {
    let stopped = false;
    let timer: NodeJS.Timeout;
    async function beat() {
        try {
            const sample = await worker.sample();
            const data = { ...sample, slots, seen: new Date(), rss: Math.round(process.memoryUsage().rss / 1048576) };
            await prisma.workerPulse.upsert({ where: { id: processId }, create: { id: processId, ...data }, update: data });
            await prisma.workerPulse.deleteMany({ where: { seen: { lt: new Date(Date.now() - 86400000) } } });
        } catch { log("heartbeat_failed", {}, "error"); }
        if (!stopped) timer = setTimeout(() => { current = beat(); }, 5000);
    }
    let current = beat();
    return async () => {
        stopped = true;
        clearTimeout(timer);
        await current;
        await prisma.workerPulse.deleteMany({ where: { id: processId } });
    };
}

export function alerts(queued: boolean, online: number, age: number, waiting: number, active: number, slots: number) {
    const result: string[] = [];
    if (!online && (queued || age > 0)) result.push("worker_or_redis_unavailable");
    if (age >= 60) result.push("old_pending_work");
    if (waiting > 0 && active >= slots) result.push("worker_saturation");
    if (waiting >= 800) result.push("queue_pressure");
    return result;
}

export async function health(queued: boolean) {
    const [pulses, oldest] = await Promise.all([
        prisma.workerPulse.findMany({ where: { seen: { gt: new Date(Date.now() - 20000) } }, orderBy: { seen: "desc" } }),
        prisma.execution.findFirst({ where: { status: "PENDING", outbox: { isNot: null } },
            orderBy: { createdAt: "asc" }, select: { createdAt: true } })
    ]);
    const live = pulses.filter(p => p.online);
    const slots = live.reduce((n, p) => n + p.slots, 0);
    const waiting = live[0]?.waiting ?? 0, active = live[0]?.active ?? 0;
    const age = oldest ? Math.max(0, (Date.now() - oldest.createdAt.getTime()) / 1000) : 0;
    return { ready: !queued || live.length > 0, database: true, redisObserved: !!live.length,
        workers: { reporting: pulses.length, online: live.length, slots,
            rssMiB: live.reduce((n, p) => n + p.rss, 0), processed: live.reduce((n, p) => n + p.processed, 0),
            failures: live.reduce((n, p) => n + p.failures, 0) },
        queue: { waiting, active, oldestPendingSeconds: age },
        alerts: alerts(queued, live.length, age, waiting, active, slots) };
}

export function operations(queued: boolean) {
    const router = Router();
    router.use((req, _res, next) => {
        if (process.env.NODE_ENV === "production" &&
            !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? ""))
            throw new AppError(404, "NOT_FOUND", "Resource not found");
        const token = process.env.OPS_TOKEN;
        const provided = req.get("authorization") ?? "";
        if (!token || new Set(token).size < 8 || !/^[a-f0-9]{64}$/i.test(token) || [process.env.JWT_SECRET, process.env.WEBHOOK_MASTER_KEY,
            process.env.RESET_PROVIDER_KEY].some(key => key?.toLowerCase() === token.toLowerCase()) || !/^Bearer [a-f0-9]{64}$/i.test(provided) ||
            !timingSafeEqual(Buffer.from(provided), Buffer.from("Bearer " + token)))
            throw new AppError(404, "NOT_FOUND", "Resource not found");
        next();
    });
    router.get(["/ready", "/metrics"], async (req, res) => {
        try {
            const status = await health(queued);
            if (req.path.toLowerCase().replace(/\/+$/, "") === "/ready") {
                res.status(status.ready ? 200 : 503).json(status);
                return;
            }
            const [runs, retries, db] = await Promise.all([
                prisma.execution.groupBy({ by: ["status", "origin"], _count: true }),
                prisma.executionAttempt.count({ where: { delayMs: { not: null } } }),
                prisma.$queryRaw`SELECT numbackends, deadlocks::float, blks_read::float, blks_hit::float
                    FROM pg_stat_database WHERE datname = current_database()`
            ]);
            res.json({ ...status, api: apiMetrics(), runs, retries, db,
                uptimeSeconds: process.uptime(), rssBytes: process.memoryUsage().rss });
        } catch {
            res.status(503).json({ ready: false, database: false });
        }
    });
    return router;
}
