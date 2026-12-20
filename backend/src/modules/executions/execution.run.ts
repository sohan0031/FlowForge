import { AppError } from "../../common/errors/AppError.js";
import { executionService } from "./execution.service.js";
import { executeGraph, RUN_LIMITS } from "./execution.engine.js";
import type { HttpHandler } from "./execution.engine.js";
import { createHttpHandler } from "./execution.http.js";
import { acceptRun, startRun, createJournal, finishRun, finishInterrupted } from "./execution.run.repository.js";

export { reconcileInterruptedExecutions } from "./execution.run.repository.js";

const activeOwners = new Set<string>();

export class DirectExecutionService {
    constructor(private readonly http: HttpHandler = createHttpHandler()) {}

    async execute(ownerId: string, workflowId: string) {
        if (activeOwners.has(ownerId) || activeOwners.size >= RUN_LIMITS.concurrent) {
            throw new AppError(429, "EXECUTION_LIMIT", "Execution capacity reached. Try again after the active run finishes.");
        }
        activeOwners.add(ownerId);
        let executionId: string | undefined;
        try {
            const { id, graph } = await acceptRun(ownerId, workflowId);
            executionId = id;
            await startRun(id);
            const outcome = await executeGraph(graph, {
                executionId: id, signal: AbortSignal.timeout(RUN_LIMITS.deadlineMs)
            }, this.http, createJournal(id));
            await finishRun(id, outcome);
            return await executionService.findById(ownerId, id);
        } catch (error) {
            if (executionId) {
                try { await finishInterrupted(executionId); }
                catch { console.error("Execution reconciliation failed; restart reconciliation required"); }
            }
            throw error;
        } finally {
            activeOwners.delete(ownerId);
        }
    }
}

export const directExecutionService = new DirectExecutionService();
