import type { Client } from "pg";
import { prisma } from "../../config/database.js";
import { Prisma, NodeType } from "../../generated/prisma/client.js";
import { AppError } from "../../common/errors/AppError.js";
import { executableGraph } from "./execution.engine.js";
import type { ExecutionJournal, Json, RunOutcome } from "./execution.engine.js";

const unfinished = ["PENDING", "RUNNING"] as const;
const interrupted = { code: "EXECUTION_INTERRUPTED", message: "Execution interrupted before completion" };
const stored = (value: Json) => value === null ? Prisma.JsonNull : value;
const nodeTypes = {
    trigger: NodeType.TRIGGER, http: NodeType.HTTP, transform: NodeType.TRANSFORM,
    condition: NodeType.CONDITION, output: NodeType.OUTPUT
} as const;

export async function acceptRun(ownerId: string, workflowId: string, queued = false) {
    return prisma.$transaction(async tx => {
        // Serialize acceptance with PUT and soft deletion. Release the row lock
        // before any handler executes or external I/O begins.
        const rows = await tx.$queryRaw<{ definition: unknown }[]>`
            SELECT definition FROM workflows
            WHERE id = ${workflowId}::uuid AND owner_id = ${ownerId}::uuid
            AND deleted_at IS NULL FOR UPDATE
        `;
        if (!rows[0]) throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
        const graph = executableGraph(rows[0].definition);
        if (queued) {
            // Serialize admission across API processes even during a Redis outage.
            await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(107063039, 12)`;
            const outstanding = { status: { in: [...unfinished] }, outbox: { isNot: null } };
            const ownerCount = await tx.execution.count({ where: { ...outstanding, workflow: { ownerId } } });
            if (ownerCount || await tx.execution.count({ where: outstanding }) >= 1000) {
                throw new AppError(429, "EXECUTION_LIMIT", "Execution capacity reached. Check execution history.");
            }
        }
        const run = await tx.execution.create({
            data: {
                workflowId, workflowSnapshot: graph.snapshot,
                ...(queued ? { outbox: { create: {} } } : {}),
                nodeExecutions: { create: graph.snapshot.nodes.map(node => ({
                    nodeId: node.id, nodeType: nodeTypes[node.type]
                })) }
            },
            select: { id: true }
        });
        return { id: run.id, graph };
    });
}

export async function startRun(id: string) {
    await prisma.execution.update({ where: { id, status: "PENDING" },
        data: { status: "RUNNING", startedAt: new Date() } });
}

export function createJournal(id: string): ExecutionJournal {
    const starts = new Map<string, Date>();
    const terminal = async (nodeId: string, data: Prisma.NodeExecutionUpdateInput) => {
        const completedAt = new Date();
        const startedAt = starts.get(nodeId)!;
        await prisma.nodeExecution.update({
            where: { executionId_nodeId: { executionId: id, nodeId }, status: "RUNNING" },
            data: { ...data, completedAt, durationMs: Math.max(0, completedAt.getTime() - startedAt.getTime()) }
        });
    };
    return {
        async start(nodeId, input) {
            const startedAt = new Date();
            starts.set(nodeId, startedAt);
            await prisma.nodeExecution.update({
                where: { executionId_nodeId: { executionId: id, nodeId }, status: "PENDING" },
                data: { status: "RUNNING", startedAt, input: stored(input) }
            });
        },
        complete: (nodeId, output) => terminal(nodeId, { status: "COMPLETED", output: stored(output) }),
        fail: (nodeId, error) => terminal(nodeId, { status: "FAILED", error }),
        async skip(nodeIds) {
            const result = await prisma.nodeExecution.updateMany({
                where: { executionId: id, nodeId: { in: [...nodeIds] }, status: "PENDING" },
                data: { status: "SKIPPED", skipReason: "Branch not selected", completedAt: new Date() }
            });
            if (result.count !== nodeIds.length) throw new Error("Skipped node state mismatch");
        }
    };
}

export async function finishRun(id: string, outcome: RunOutcome) {
    await prisma.$transaction(async tx => {
        const completedAt = new Date();
        if (outcome.status === "FAILED") {
            await tx.nodeExecution.updateMany({ where: { executionId: id, status: "PENDING" },
                data: { status: "SKIPPED", skipReason: "Upstream node failed", completedAt } });
        } else if (await tx.nodeExecution.count({
            where: { executionId: id, status: { notIn: ["COMPLETED", "SKIPPED"] } }
        })) {
            throw new Error("Execution contains unfinished or failed nodes");
        }
        await tx.execution.update({ where: { id, status: "RUNNING" }, data: {
            status: outcome.status, completedAt,
            ...(outcome.status === "COMPLETED" ? { output: stored(outcome.output) } : { error: outcome.error })
        } });
    });
}

export async function finishInterrupted(id: string) {
    await prisma.$transaction(async tx => {
        const now = new Date();
        await tx.nodeExecution.updateMany({ where: { executionId: id, status: "RUNNING" },
            data: { status: "FAILED", error: interrupted, completedAt: now } });
        await tx.nodeExecution.updateMany({ where: { executionId: id, status: "PENDING" },
            data: { status: "SKIPPED", skipReason: "Execution interrupted", completedAt: now } });
        await tx.execution.updateMany({ where: { id, status: { in: [...unfinished] } },
            data: { status: "FAILED", error: interrupted, completedAt: now } });
    });
}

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
