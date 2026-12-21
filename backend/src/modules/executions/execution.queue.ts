import { log } from "../../middleware/requestLogger.js";
import { z } from "zod";
import { prisma } from "../../config/database.js";
import { executableGraph, type HttpHandler } from "./execution.engine.js";
import { createHttpHandler } from "./execution.http.js";
import { runClaimedGraph } from "./execution.run.js";
import { claim, interrupt, invalidSnapshot, leaseMs, renew } from "./execution.durable.js";

export interface ExecutionQueue {
    publish(executionId: string, generation?: number): Promise<void>;
}

// A successful Redis write can be lost before claim. Re-offer pending work
// periodically with the same BullMQ ID, including after publisher restart.
export async function publishPending(queue: ExecutionQueue) {
    const rows = await prisma.executionOutbox.findMany({
        where: { nextPublishAt: { lte: new Date() }, execution: { status: "PENDING" } },
        include: { execution: { select: { generation: true, requestId: true } } },
        orderBy: [{ nextPublishAt: "asc" }, { executionId: "asc" }], take: 50
    });
    for (const row of rows) {
        await queue.publish(row.executionId, row.execution.generation);
        log("job_published", { executionId: row.executionId, requestId: row.execution.requestId });
        const now = new Date();
        await prisma.executionOutbox.updateMany({
            where: { executionId: row.executionId, nextPublishAt: row.nextPublishAt },
            data: { publishedAt: now, nextPublishAt: new Date(now.getTime() + 30_000) }
        });
    }
}

export async function consumeExecution(executionId: string, http: HttpHandler = createHttpHandler()) {
    const id = z.uuid().parse(executionId).toLowerCase();
    const run = await claim(id, true);
    if (!run) return;
    const controller = new AbortController();
    let renewing = false;
    const heartbeat = setInterval(async () => {
        if (renewing) return;
        renewing = true;
        try { await renew(run); }
        catch { controller.abort(); }
        finally { renewing = false; }
    }, leaseMs / 3);
    try {
        let graph;
        try { graph = executableGraph(run.workflowSnapshot); }
        catch { await invalidSnapshot(run); return; }
        await runClaimedGraph(run, graph, http, controller.signal);
    } catch (error) {
        log("delivery_interrupted", { executionId: id, requestId: run.requestId, generation: run.generation }, "error");
        throw error;
    } finally {
        // Persistence errors leave recovery to the fenced expiry sweep.
        clearInterval(heartbeat);
    }
}

export async function reconcileWorkerRuns() {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT e.id FROM executions e JOIN execution_outbox o ON e.id = o.execution_id
        WHERE e.status = 'RUNNING' AND (lease_until IS NULL OR lease_until <= clock_timestamp())
        ORDER BY e.id LIMIT 50`;
    for (const { id } of rows) await interrupt(id, true);
}
