import { productionConfig } from "./middleware/security.js";
import { startScheduler } from "./modules/triggers/trigger.repository.js";
import { prisma } from "./config/database.js";
import { workerConfig } from "./config/queue.js";
import { startWorker } from "./modules/executions/bull.queue.js";

async function main() {
    if (process.env.NODE_ENV === "production") productionConfig();
    const config = workerConfig();
    await prisma.$queryRaw`SELECT 1`;
    const worker = startWorker(config);
    const stopScheduler = startScheduler();
    let closing = false;
    async function shutdown() {
        if (closing) return;
        closing = true;
        const deadline = setTimeout(() => process.exit(1), 45_000);
        deadline.unref();
        try {
            await Promise.all([stopScheduler(), worker.close()]);
            await prisma.$disconnect();
            clearTimeout(deadline);
        } catch {
            console.error("Worker shutdown failed");
            process.exitCode = 1;
        }
    }
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    console.log("Execution worker started", { concurrency: config.concurrency });
}

main().catch(async () => {
    console.error("Worker startup failed. Check database and queue configuration.");
    await prisma.$disconnect();
    process.exitCode = 1;
});
