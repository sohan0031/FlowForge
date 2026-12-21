import { z } from "zod";
import { setTimeout as wait } from "node:timers/promises";
import { prisma } from "../../config/database.js";
import { Prisma, type Execution } from "../../generated/prisma/client.js";
import { RUN_LIMITS, type ExecutionJournal, type Json, type RunOutcome } from "./execution.engine.js";

type Tx = Prisma.TransactionClient;
const stored = (value: Json) => value === null ? Prisma.JsonNull : value;
export const transient = (code: string) => code === "HTTP_TIMEOUT" || code === "HTTP_TRANSIENT";
export const retryPolicy = () => ({
    maxAttempts: z.coerce.number().int().min(1).max(4).default(3).parse(process.env.EXECUTION_MAX_ATTEMPTS),
    backoffMs: z.coerce.number().int().min(50).max(1000).default(250).parse(process.env.EXECUTION_BACKOFF_MS)
});

export function backoff(base: number, attempt: number, random = Math.random()) {
    const cap = Math.min(4000, base * 2 ** (attempt - 1));
    return Math.floor(cap * (1 + random) / 2);
}

export const leaseMs = 9000;
const maxClaims = 3;
export const cursor = z.object({ last: z.string(), next: z.string().nullable() });
export const deadline = (run: Pick<Execution, "startedAt">) => run.startedAt!.getTime() + RUN_LIMITS.deadlineMs;

async function clock(tx: Tx) {
    const [row] = await tx.$queryRaw<{ ms: bigint }[]>`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms`;
    return new Date(Number(row!.ms));
}

// Serialize claims, journal commits and expiry checks on the same parent row.
async function lock(tx: Tx, id: string) {
    // The outbox is immutable in membership after acceptance. Read it with the locked row.
    type Locked = Pick<Execution, "status" | "generation" | "startedAt" | "leaseUntil"> & { outbox: boolean };
    const [row] = await tx.$queryRaw<Locked[]>`
        SELECT e.status::text AS status, e.generation, e.started_at AS "startedAt", e.lease_until AS "leaseUntil",
               EXISTS (SELECT 1 FROM execution_outbox o WHERE o.execution_id = e.id) AS outbox
        FROM executions e WHERE e.id = ${id}::uuid FOR UPDATE OF e`;
    return row;
}

export async function claim(id: string, queued: boolean) {
    return prisma.$transaction(async tx => {
        const row = await lock(tx, id);
        if (!row || row.status !== "PENDING" || Boolean(row.outbox) !== queued) return;
        const now = await clock(tx);
        const generation = row.generation + 1;
        return tx.execution.update({
            where: { id }, data: {
                status: "RUNNING", generation, startedAt: row.startedAt ?? now,
                leaseUntil: queued ? new Date(now.getTime() + leaseMs) : null,
                attempts: { create: { generation } }
            }
        });
    });
}

async function owned<T>(run: Execution, work: (tx: Tx, now: Date) => Promise<T>) {
    return prisma.$transaction(async tx => {
        const current = await lock(tx, run.id);
        const now = await clock(tx);
        if (!current || current.status !== "RUNNING" || current.generation !== run.generation ||
            (current.outbox && (!current.leaseUntil || current.leaseUntil <= now))) {
            throw new Error("Execution ownership lost");
        }
        const result = await work(tx, now);
        if (current.leaseUntil && current.leaseUntil <= await clock(tx)) throw new Error("Lease expired during commit");
        return result;
    });
}

export async function remainingBudget(run: Execution) {
    return deadline(run) - (await clock(prisma)).getTime();
}

export function renew(run: Execution) {
    return owned(run, async (tx, now) => {
        await tx.execution.update({ where: { id: run.id }, data: { leaseUntil: new Date(now.getTime() + leaseMs) } });
    });
}

async function terminal(tx: Tx, id: string, now: Date, outcome: RunOutcome) {
    const failed = outcome.status === "FAILED";
    if (failed) {
        await tx.nodeExecution.updateMany({ where: { executionId: id, status: "PENDING" },
            data: { status: "SKIPPED", skipReason: "Upstream node failed", completedAt: now } });
    } else if (await tx.nodeExecution.count({
        where: { executionId: id, status: { notIn: ["COMPLETED", "SKIPPED"] } }
    })) throw new Error("Unfinished nodes");
    await tx.executionAttempt.updateMany({ where: { executionId: id, endedAt: null },
        data: { endedAt: now, failure: failed ? outcome.error.code : null } });
    await tx.execution.update({ where: { id }, data: {
        completedAt: now, status: outcome.status, retryAt: null, leaseUntil: null,
        ...(failed ? { error: outcome.error } : { output: stored(outcome.output) })
    } });
}

export function invalidSnapshot(run: Execution) {
    return owned(run, (tx, now) => terminal(tx, run.id, now, { status: "FAILED",
        error: { code: "INVALID_WORKFLOW", nodeId: "", message: "Saved execution snapshot is invalid" } }));
}

export function createJournal(run: Execution, disconnected?: AbortSignal) {
    const { id: executionId, generation } = run;
    let due = run.retryAt;
    const key = (nodeId: string) => ({ executionId_nodeId: { executionId, nodeId } });
    async function closeNode(tx: Tx, nodeId: string, now: Date, failure?: string, delayMs?: number) {
        const result = await tx.executionAttempt.updateMany({
            where: { executionId, generation, nodeId, endedAt: null },
            data: { endedAt: now, failure, delayMs }
        });
        if (result.count !== 1) throw new Error("Missing active node attempt");
        const node = await tx.nodeExecution.findUniqueOrThrow({ where: key(nodeId), select: { startedAt: true } });
        return { completedAt: now, durationMs: Math.max(0, now.getTime() - node.startedAt!.getTime()) };
    }
    return {
        async start(nodeId, input) {
            if (due) {
                const remaining = due.getTime() - (await clock(prisma)).getTime();
                if (remaining > 0) await wait(remaining + 1, undefined, { signal: disconnected });
            }
            await owned(run, async (tx, now) => {
                disconnected?.throwIfAborted();
                if (due && due > now) throw new Error("Retry not due");
                if (due) await tx.execution.update({ where: { id: executionId }, data: { retryAt: null } });
                due = null;
                await tx.nodeExecution.update({ where: { ...key(nodeId), status: "PENDING" },
                    data: { status: "RUNNING", startedAt: now, input: stored(input) } });
                await tx.executionAttempt.create({ data: { executionId, generation, nodeId, startedAt: now } });
            });
        },
        async retry(nodeId, error, minimumDelay = 0) {
            if (!transient(error.code)) return false;
            return owned(run, async (tx, now) => {
                disconnected?.throwIfAborted();
                const attempt = await tx.executionAttempt.count({ where: { executionId, nodeId } });
                const delay = Math.max(minimumDelay, backoff(run.backoffMs, attempt));
                if (delay > 4000 || attempt >= run.maxAttempts || now.getTime() + delay >= deadline(run)) return false;
                due = new Date(now.getTime() + delay);
                await closeNode(tx, nodeId, now, error.code, delay);
                await tx.nodeExecution.update({ where: { ...key(nodeId), status: "RUNNING" },
                    data: { status: "PENDING", startedAt: null } });
                await tx.execution.update({ where: { id: executionId }, data: { retryAt: due } });
                return true;
            });
        },
        async checkpoint(nodeId, output, next, skipped) {
            await owned(run, async (tx, now) => {
                disconnected?.throwIfAborted();
                const timing = await closeNode(tx, nodeId, now);
                await tx.nodeExecution.update({ where: { ...key(nodeId), status: "RUNNING" },
                    data: { ...timing, status: "COMPLETED", output: stored(output) } });
                if (skipped.length) {
                    const result = await tx.nodeExecution.updateMany({
                        where: { executionId, nodeId: { in: skipped }, status: "PENDING" },
                        data: { status: "SKIPPED", completedAt: now, skipReason: "Branch not selected" }
                    });
                    if (result.count !== skipped.length) throw new Error("Skipped node state mismatch");
                }
                await tx.execution.update({ where: { id: executionId }, data: { checkpoint: { last: nodeId, next } } });
                if (!next) await terminal(tx, executionId, now, { status: "COMPLETED", output });
            });
        },
        async fail(nodeId, error) {
            await owned(run, async (tx, now) => {
                disconnected?.throwIfAborted();
                const timing = await closeNode(tx, nodeId, now, error.code);
                await tx.nodeExecution.update({ where: { ...key(nodeId), status: "RUNNING" },
                    data: { ...timing, status: "FAILED", error } });
                await terminal(tx, executionId, now, { status: "FAILED", error });
            });
        }
    } satisfies ExecutionJournal;
}

export async function resumePoint(run: Execution) {
    if (!run.checkpoint) return;
    const { last, next } = cursor.parse(run.checkpoint);
    if (!next) throw new Error("Terminal checkpoint");
    const previous = await prisma.nodeExecution.findFirstOrThrow({
        where: { executionId: run.id, nodeId: last, status: "COMPLETED" }, select: { output: true }
    });
    return { nodeId: next, input: previous.output as Json };
}

// Only queued claims with a known generation and no unacknowledged HTTP call can resume.
export async function interrupt(id: string, recover = false) {
    await prisma.$transaction(async tx => {
        const row = await lock(tx, id);
        if (!row || (row.status !== "RUNNING" && row.status !== "PENDING")) return;
        const now = await clock(tx);
        if (row.outbox && row.status === "RUNNING" && row.leaseUntil && row.leaseUntil > now) return;
        if (recover && (!row.outbox || row.status !== "RUNNING")) return;
        const active = await tx.nodeExecution.findFirst({ where: { executionId: id, status: "RUNNING" } });
        const uncertain = active?.nodeType === "HTTP";
        const expired = row.startedAt && now.getTime() >= deadline(row);
        const code = uncertain ? "EXTERNAL_OUTCOME_UNKNOWN" : expired ? "RUN_TIMEOUT" : "EXECUTION_INTERRUPTED";
        if (recover && row.generation > 0 && row.generation < maxClaims && !uncertain && !expired) {
            await tx.executionAttempt.updateMany({ where: { executionId: id, endedAt: null },
                data: { endedAt: now, failure: code } });
            if (active) await tx.nodeExecution.update({ where: { id: active.id }, data: { status: "PENDING", startedAt: null } });
            await tx.execution.update({ where: { id }, data: { status: "PENDING", leaseUntil: null,
                outbox: { update: { nextPublishAt: now, publishedAt: null } } } });
            return;
        }
        const error = { code, nodeId: active?.nodeId ?? "", message: uncertain
            ? "External outcome unknown. Inspect the remote result before taking further action."
            : expired ? "Execution deadline exceeded" : "Execution interrupted before completion" };
        if (active) await tx.nodeExecution.update({ where: { id: active.id }, data: { status: "FAILED", error, completedAt: now } });
        await terminal(tx, id, now, { status: "FAILED", error });
    });
}
