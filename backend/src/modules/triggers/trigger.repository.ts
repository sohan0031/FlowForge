import { log } from "../../middleware/requestLogger.js";
import { prisma } from "../../config/database.js";
import { AppError } from "../../common/errors/AppError.js";
import type { Automation, Prisma } from "../../generated/prisma/client.js";
import { acceptAutomatic } from "../executions/execution.run.repository.js";
import { executableGraph } from "../executions/execution.engine.js";
import { denied, issueKey, nextOccurrence, verifyHook, type Change } from "./trigger.service.js";

type Tx = Prisma.TransactionClient;
const missing = () => new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
const conflict = () => new AppError(409, "TRIGGER_CONFLICT", "Trigger changed. Refresh before editing.");

function view(row: Automation | null) {
    return { version: row?.version ?? 0, webhookEnabled: !!row?.hookSalt,
        schedule: row?.expression ? { expression: row.expression, zone: row.zone!, nextAt: row.nextAt } : null };
}

export async function settings(id: string, ownerId: string) {
    const flow = await prisma.workflow.findFirst({ where: { id, ownerId, deletedAt: null },
        select: { automation: true } });
    if (!flow) throw missing();
    return view(flow.automation);
}

// Every trigger mutation and admission takes the workflow lock first, just like PUT/DELETE.
async function locked(tx: Tx, id: string, owner?: string) {
    const [flow] = await tx.$queryRaw<{ owner: string; ready: boolean; definition: unknown }[]>`
        SELECT owner_id AS owner, status = 'READY' AS ready, definition FROM workflows
        WHERE id = ${id}::uuid AND deleted_at IS NULL
        AND (${owner ?? null}::uuid IS NULL OR owner_id = ${owner ?? null}::uuid) FOR UPDATE`;
    if (!flow) throw missing();
    const row = await tx.automation.findUnique({ where: { workflowId: id } });
    return { ...flow, row };
}

export function configure(id: string, owner: string, change: Change, now?: Date) {
    return prisma.$transaction(async tx => {
        const { row, ready, definition } = await locked(tx, id, owner);
        if ((row?.version ?? 0) !== change.version) throw conflict();
        const enabling = change.action === "enable" || change.action === "rotate" ||
            (change.action === "schedule" && change.enabled);
        if (enabling) {
            if (!ready) throw new AppError(422, "NOT_READY", "Save a ready workflow first");
            executableGraph(definition);
        }
        const update: Partial<Pick<Automation, "hookSalt" | "expression" | "zone" | "nextAt">> = {};
        let secret: string | undefined;
        if (change.action === "enable" || change.action === "rotate") {
            if (!!row?.hookSalt !== (change.action === "rotate")) throw conflict();
            const issued = issueKey(id);
            update.hookSalt = issued.salt;
            secret = issued.secret;
        } else if (change.action === "revoke") update.hookSalt = null;
        else if (change.action === "schedule") {
            update.expression = change.expression;
            update.zone = change.zone;
            update.nextAt = change.enabled ? nextOccurrence(change.expression, change.zone, now ?? new Date()) : null;
        } else {
            update.nextAt = null;
            if (change.action === "remove") update.expression = update.zone = null;
        }
        const result = await tx.automation.upsert({ where: { workflowId: id },
            create: { workflowId: id, ...update }, update: { ...update, version: { increment: 1 } } });
        return { ...view(result), ...(secret ? { secret } : {}) };
    });
}

export async function receive(id: string, raw: Buffer, timestamp: string, event: string, signature: string) {
    const current = await prisma.automation.findUnique({ where: { workflowId: id },
        select: { hookSalt: true } });
    if (!current?.hookSalt) throw denied();
    verifyHook(id, current.hookSalt, raw, timestamp, event, signature);
    return prisma.$transaction(async tx => {
        const flow = await locked(tx, id);
        if (flow.row?.hookSalt !== current.hookSalt || Math.abs(Date.now() - Number(timestamp) * 1000) > 300000)
            throw denied();
        if (!flow.ready) throw new AppError(422, "NOT_READY", "Workflow unavailable");
        return acceptAutomatic(tx, flow.owner, id, { origin: "WEBHOOK", event });
    });
}

export async function sweepSchedules(now = new Date(), stopping = () => false) {
    let after: string | undefined;
    let count = 0;
    do {
        const due = await prisma.automation.findMany({
            where: { ...(after ? { workflowId: { gt: after } } : {}), nextAt: { lte: now }, workflow: { deletedAt: null } },
            select: { workflowId: true, nextAt: true, version: true },
            orderBy: { workflowId: "asc" }, take: 50
        });
        after = due.length === 50 ? due.at(-1)!.workflowId : undefined;
        for (const candidate of due) {
            if (stopping()) return count;
            const id = candidate.workflowId;
            try {
                const accepted = await prisma.$transaction(async tx => {
                    const { row, ready, owner } = await locked(tx, id);
                    if (!row?.nextAt || row.version !== candidate.version ||
                        row.nextAt.getTime() !== candidate.nextAt!.getTime() || row.nextAt > now) return false;
                    const nextAt = nextOccurrence(row.expression!, row.zone!, now);
                    await tx.automation.update({ where: { workflowId: id }, data: { nextAt } });
                    if (!ready || now.getTime() - row.nextAt.getTime() >= 300000) return false;
                    // A configuration edit must not allow two scheduled runs less than five minutes apart.
                    const recent = await tx.execution.findFirst({
                        where: { workflowId: id, origin: "SCHEDULED",
                            scheduledAt: { gt: new Date(row.nextAt.getTime() - 300000) } },
                        select: { id: true }
                    });
                    if (recent) return false;
                    await acceptAutomatic(tx, owner, id, { origin: "SCHEDULED", at: row.nextAt });
                    return true;
                });
                if (accepted) count++;
            } catch (error) {
                // Capacity rolls the transaction back. The next tick can admit it within the grace period.
                if (!(error instanceof AppError && [404, 429].includes(error.statusCode)))
                    log("Schedule admission failed", {}, "error");
            }
        }
    } while (after && !stopping());
    return count;
}

export function startScheduler() {
    let stopping = false;
    let timer: NodeJS.Timeout;
    async function tick() {
        try { await sweepSchedules(new Date(), () => stopping); }
        catch { log("Schedule scan unavailable", {}, "error"); }
        if (!stopping) timer = setTimeout(() => { running = tick(); }, 10000);
    }
    let running = tick();
    return async () => { stopping = true; clearTimeout(timer); await running; };
}
