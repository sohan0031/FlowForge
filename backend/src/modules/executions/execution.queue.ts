import { Client } from "pg";
import { z } from "zod";
import { prisma } from "../../config/database.js";
import { executableGraph, type HttpHandler } from "./execution.engine.js";
import { createHttpHandler } from "./execution.http.js";
import { runClaimedGraph } from "./execution.run.js";
import { finishInterrupted } from "./execution.run.repository.js";

export interface ExecutionQueue {
    publish(executionId: string): Promise<void>;
}

// A successful Redis write can be lost before claim. Re-offer pending work
// periodically with the same BullMQ ID, including after publisher restart.
export async function publishPending(queue: ExecutionQueue) {
    const rows = await prisma.executionOutbox.findMany({
        where: { nextPublishAt: { lte: new Date() }, execution: { status: "PENDING" } },
        orderBy: [{ nextPublishAt: "asc" }, { executionId: "asc" }], take: 50
    });
    for (const row of rows) {
        await queue.publish(row.executionId);
        const now = new Date();
        await prisma.executionOutbox.updateMany({
            where: { executionId: row.executionId, nextPublishAt: row.nextPublishAt },
            data: { publishedAt: now, nextPublishAt: new Date(now.getTime() + 30_000) }
        });
    }
}

// A session lock distinguishes a healthy worker from an orphan without holding
// a transaction across HTTP. Losing the lock cancels the engine. Never reclaim RUNNING.
async function withRunLock(id: string, work: (signal: AbortSignal) => Promise<void>) {
    const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    const controller = new AbortController();
    client.on("error", () => controller.abort());
    client.on("end", () => controller.abort());
    try {
        await client.connect();
        const { rows } = await client.query<{ acquired: boolean }>(
            "SELECT pg_try_advisory_lock(hashtextextended($1, 12)) AS acquired", [id]);
        if (rows[0]?.acquired) await work(controller.signal);
    } finally {
        await client.end();
    }
}

export async function consumeExecution(executionId: string, http: HttpHandler = createHttpHandler()) {
    const id = z.uuid().parse(executionId).toLowerCase();
    await withRunLock(id, async signal => {
        signal.throwIfAborted();
        const [run] = await prisma.execution.updateManyAndReturn({
            where: { id, status: "PENDING", outbox: { isNot: null } },
            data: { status: "RUNNING", startedAt: new Date() },
            select: { workflowSnapshot: true }
        });
        if (!run) return;
        try {
            await runClaimedGraph(id, executableGraph(run.workflowSnapshot), http, signal);
        } catch (error) {
            await finishInterrupted(id);
            throw error;
        }
    });
}

export async function reconcileWorkerRuns() {
    const rows = await prisma.execution.findMany({
        where: { status: "RUNNING", outbox: { isNot: null } },
        select: { id: true }
    });
    for (const { id } of rows) {
        await withRunLock(id, async () => {
            const run = await prisma.execution.findUnique({ where: { id }, select: { status: true } });
            if (run?.status === "RUNNING") await finishInterrupted(id);
        });
    }
}
