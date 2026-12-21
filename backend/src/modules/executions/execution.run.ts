import { log } from "../../middleware/requestLogger.js";
import { AppError } from "../../common/errors/AppError.js";
import { executionService } from "./execution.service.js";
import { executeGraph, RUN_LIMITS } from "./execution.engine.js";
import type { HttpHandler } from "./execution.engine.js";
import { createHttpHandler } from "./execution.http.js";
import { acceptRun, startRun, type Submission, finishInterrupted } from "./execution.run.repository.js";

export { reconcileInterruptedExecutions } from "./execution.run.repository.js";

import type { Execution } from "../../generated/prisma/client.js";
import { createJournal, remainingBudget, resumePoint } from "./execution.durable.js";

const activeOwners = new Set<string>();

export async function runClaimedGraph(run: Execution, graph: Parameters<typeof executeGraph>[0],
    http: HttpHandler, disconnected?: AbortSignal) {
    const started = performance.now();
    const fields = { requestId: run.requestId, executionId: run.id, generation: run.generation };
    log("execution_started", fields);
    const resume = await resumePoint(run);
    const remaining = await remainingBudget(run);
    const budget = remaining <= 0 ? AbortSignal.abort() : AbortSignal.timeout(remaining);
    const signal = disconnected ? AbortSignal.any([budget, disconnected]) : budget;
    const outcome = await executeGraph(graph, { executionId: run.id, signal }, http, createJournal(run, disconnected), resume);
    log("execution_finished", { ...fields, status: outcome.status, durationMs: Math.round(performance.now() - started) });
}

export class DirectExecutionService {
    constructor(private readonly http: HttpHandler = createHttpHandler()) {}

    async execute(ownerId: string, workflowId: string, options?: Submission) {
        if (activeOwners.has(ownerId) || activeOwners.size >= RUN_LIMITS.concurrent) {
            throw new AppError(429, "EXECUTION_LIMIT", "Execution capacity reached. Try again after the active run finishes.");
        }
        activeOwners.add(ownerId);
        let executionId: string | undefined;
        try {
            const { id, graph, replay } = await acceptRun(ownerId, workflowId, false, options);
            if (replay) return await executionService.findById(ownerId, id);
            executionId = id;
            const run = await startRun(id);
            if (!run) throw new Error("Cannot claim execution");
            await runClaimedGraph(run, graph, this.http);
            return await executionService.findById(ownerId, id);
        } catch (error) {
            if (executionId) {
                try { await finishInterrupted(executionId); }
                catch { log("Execution reconciliation failed; restart reconciliation required", {}, "error"); }
            }
            throw error;
        } finally {
            activeOwners.delete(ownerId);
        }
    }
}

export const directExecutionService = new DirectExecutionService();
