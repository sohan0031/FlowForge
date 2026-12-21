import { createHash, randomUUID } from "node:crypto";
import { requestId } from "../../middleware/requestLogger.js";
import { claim, cursor, interrupt, retryPolicy, transient } from "./execution.durable.js";
import type { Client } from "pg";
import { prisma } from "../../config/database.js";
import { Prisma, NodeType } from "../../generated/prisma/client.js";
import { AppError } from "../../common/errors/AppError.js";
import { executableGraph } from "./execution.engine.js";

const unfinished = ["PENDING", "RUNNING"] as const;
const nodeTypes = {
    trigger: NodeType.TRIGGER, http: NodeType.HTTP, transform: NodeType.TRANSFORM,
    condition: NodeType.CONDITION, output: NodeType.OUTPUT
} as const;


export interface Submission { key?: string; retryOf?: string }

export async function retryWorkflow(ownerId: string, id: string) {
    const parent = await prisma.execution.findFirst({
        where: { id, workflow: { ownerId, deletedAt: null } }, select: { workflowId: true }
    });
    if (!parent) throw new AppError(404, "EXECUTION_NOT_FOUND", "Execution not found");
    return parent.workflowId;
}

export function acceptRun(ownerId: string, workflowId: string, queued = false, options: Submission = {}) {
    return prisma.$transaction(tx => insertRun(tx, ownerId, workflowId, queued, options));
}

type Automatic = { origin: "WEBHOOK"; event: string } | { origin: "SCHEDULED"; at: Date };
export function acceptAutomatic(tx: Prisma.TransactionClient, ownerId: string, workflowId: string, source: Automatic) {
    return insertRun(tx, ownerId, workflowId, true, {}, source);
}

async function insertRun(tx: Prisma.TransactionClient, ownerId: string, workflowId: string,
    queued: boolean, options: Submission, source?: Automatic) {
    const { retryOf, key } = options;
    const identity = source ? [workflowId, source.origin, source.origin === "WEBHOOK" ? source.event : source.at.toISOString()]
        : key ? [ownerId, retryOf ? "retry" : "execute", key] : null;
    const requestHash = identity ? createHash("sha256").update(JSON.stringify(identity)).digest("hex") : null;
    const rows = await tx.$queryRaw<{ definition: unknown; version: number }[]>`
        SELECT definition, version FROM workflows
        WHERE id = ${workflowId}::uuid AND owner_id = ${ownerId}::uuid
        AND deleted_at IS NULL FOR UPDATE
    `;
    const saved = rows[0];
    if (!saved) throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
    if (requestHash) {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${requestHash}, 13))`;
        const existing = await tx.execution.findUnique({ where: { requestHash }, include: { outbox: true } });
        if (existing) {
            if (source) throw new AppError(409, "DUPLICATE_EVENT", "Event already accepted");
            if (existing.workflowId !== workflowId || existing.retryOf !== (retryOf ?? null) ||
                (!retryOf && existing.revision !== saved.version) || Boolean(existing.outbox) !== queued) {
                throw new AppError(409, "KEY_CONFLICT", "Idempotency key belongs to another request");
            }
            if (!queued && !existing.completedAt) throw new AppError(409, "RUN_ACTIVE", "Execution in progress");
            return { id: existing.id, graph: executableGraph(existing.workflowSnapshot), replay: true };
        }
    }
    const parent = retryOf ? await tx.execution.findFirst({
        where: { id: retryOf, workflowId, status: "FAILED", retryOf: null }, include: { nodeExecutions: true }
    }) : null;
    const rejectRetry = () => new AppError(409, "RETRY_INELIGIBLE", "Retry unavailable. Check execution history.");
    if (retryOf) {
        const error = parent?.error as { code?: string; nodeId?: string } | null;
        if (!parent || !error || !transient(error.code ?? "") || !parent.checkpoint ||
            cursor.parse(parent.checkpoint).next !== error.nodeId ||
            !parent.nodeExecutions.some(n => n.nodeId === error.nodeId && n.nodeType === "HTTP" && n.status === "FAILED") ||
            await tx.execution.findUnique({ where: { retryOf } })) throw rejectRetry();
    }
    const graph = executableGraph(parent ? parent.workflowSnapshot : saved.definition);
    // Automatic runs are queued even on direct APIs. Keep one admission budget across both.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(107063039, 12)`;
    const outstanding = { status: { in: [...unfinished] } };
    const ownerCount = await tx.execution.count({ where: { ...outstanding, workflow: { ownerId } } });
    if (ownerCount || (queued && await tx.execution.count({
        where: { ...outstanding, outbox: { isNot: null } }
    }) >= 1000)) {
        throw new AppError(429, "EXECUTION_LIMIT", "Execution capacity reached. Check execution history.");
    }
    const run = await tx.execution.create({
        data: {
            workflowId, workflowSnapshot: graph.snapshot, revision: parent?.revision ?? saved.version,
            requestId: requestId() ?? randomUUID(),
            origin: source?.origin ?? "MANUAL", scheduledAt: source?.origin === "SCHEDULED" ? source.at : null,
            requestHash, retryOf, ...retryPolicy(),
            ...(parent?.checkpoint ? { checkpoint: parent.checkpoint } : {}),
            ...(queued ? { outbox: { create: {} } } : {}),
            nodeExecutions: { create: graph.snapshot.nodes.map(node => {
                const base = { nodeId: node.id, nodeType: nodeTypes[node.type] };
                const prior = parent?.nodeExecutions.find(n => n.nodeId === node.id);
                if (prior?.status === "COMPLETED") return { ...base, status: prior.status,
                    input: prior.input ?? Prisma.JsonNull, output: prior.output ?? Prisma.JsonNull,
                    startedAt: prior.startedAt, completedAt: prior.completedAt, durationMs: prior.durationMs };
                if (prior?.status === "SKIPPED" && prior.skipReason === "Branch not selected")
                    return { ...base, status: prior.status, skipReason: prior.skipReason, completedAt: prior.completedAt };
                return base;
            }) }
        }, select: { id: true }
    });
    return { id: run.id, graph, replay: false };
}

export const startRun = (id: string) => claim(id, false);
export const finishInterrupted = (id: string) => interrupt(id);

// A dedicated connection holds this session lock for the API lifetime.
export async function acquireDirectExecutionLock(client: Client): Promise<void> {
    const { rows } = await client.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(107063039, 10) AS acquired"
    );
    if (!rows[0]?.acquired) throw new Error("Another direct execution API is active");
}

// The direct MVP runs as a single API process. Called before listening.
export async function reconcileInterruptedExecutions() {
    const rows = await prisma.execution.findMany({
        where: { status: { in: [...unfinished] }, outbox: null }, select: { id: true }
    });
    for (const row of rows) await finishInterrupted(row.id);
}
