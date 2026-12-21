import { log } from "./middleware/requestLogger.js";
import { monitorWorker } from "./operations.js";
import { productionConfig } from "./middleware/security.js";
import { startScheduler } from "./modules/triggers/trigger.repository.js";
import { prisma } from "./config/database.js";
import { workerConfig } from "./config/queue.js";
import { startWorker } from "./modules/executions/bull.queue.js";
import { writeFile } from "node:fs/promises";
import { processId } from "./middleware/requestLogger.js";

async function main() {
    if (process.env.NODE_ENV === "production") productionConfig();
    const config = workerConfig();
    await prisma.$queryRaw`SELECT 1`;
    if (process.env.WORKER_HEALTH_FILE) await writeFile(process.env.WORKER_HEALTH_FILE, processId, { mode: 0o600 });
    const worker = startWorker(config);
    const stopMonitor = monitorWorker(worker, config.concurrency);
    const stopScheduler = startScheduler();
    let closing = false;
    async function shutdown() {
        if (closing) return;
        closing = true;
        const deadline = setTimeout(() => process.exit(1), 45_000);
        deadline.unref();
        try {
            await Promise.all([stopScheduler(), stopMonitor().catch(() => log("heartbeat_cleanup_failed", {}, "error"))]);
            await worker.close();
            await prisma.$disconnect();
            clearTimeout(deadline);
        } catch {
            log("Worker shutdown failed", {}, "error");
            process.exitCode = 1;
        }
    }
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    log("Execution worker started", { concurrency: config.concurrency });
}

main().catch(async () => {
    log("Worker startup failed. Check database and queue configuration.", {}, "error");
    await prisma.$disconnect();
    process.exitCode = 1;
});
