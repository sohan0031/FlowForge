import { Queue, Worker } from "bullmq";
import type { workerConfig } from "../../config/queue.js";
import { consumeExecution, publishPending, reconcileWorkerRuns, type ExecutionQueue } from "./execution.queue.js";

type Config = ReturnType<typeof workerConfig>;
const queueName = "flowforge-executions";

export function createPublisher(config: Config, prefix: string) {
    function connect() {
        const queue = new Queue(queueName, {
            prefix, connection: { ...config.connection, maxRetriesPerRequest: 1, commandTimeout: 4000,
                retryStrategy: () => null }
        });
        queue.on("error", () => console.error("Redis publisher connection error"));
        return queue;
    }
    let queue: ReturnType<typeof connect> | undefined;
    async function close() {
        const current = queue;
        queue = undefined;
        await current?.close();
    }
    return {
        async publish(executionId: string, generation = 0) {
            queue ??= connect();
            try {
                await queue.add("execute", { executionId }, {
                    jobId: generation ? executionId + "-" + generation : executionId, attempts: 1, removeOnComplete: true, removeOnFail: true
                });
            } catch (error) {
                await close();
                throw error;
            }
        },
        close
    } satisfies ExecutionQueue & { close(): Promise<void> };
}

export function startWorker(config: Config, prefix = "flowforge", consume = consumeExecution) {
    const publisher = createPublisher(config, prefix);
    const worker = new Worker<{ executionId: string }>(queueName, async job => {
        if (job.name !== "execute" || (job.id !== job.data.executionId &&
            ![1, 2].some(n => job.id === job.data.executionId + "-" + n))) throw new Error("Invalid execution job");
        await consume(job.data.executionId);
    }, {
        prefix, concurrency: config.concurrency, connection: { ...config.connection, maxRetriesPerRequest: null },
        maxStalledCount: 0
    });
    worker.on("error", () => console.error("Redis worker connection error"));
    worker.on("failed", () => console.error("Execution delivery failed"));
    let stopping = false;
    let timer: NodeJS.Timeout;
    let sweep: Promise<void>;
    async function cycle() {
        try {
            await reconcileWorkerRuns();
            if (!stopping) await publishPending(publisher);
        } catch {
            if (!stopping) console.error("Execution dispatch unavailable. Pending work retained.");
        } finally {
            if (!stopping) timer = setTimeout(() => { sweep = cycle(); }, 1500);
        }
    }
    sweep = cycle();
    return {
        async close() {
            stopping = true;
            clearTimeout(timer);
            await Promise.all([worker.close(), sweep]);
            await publisher.close();
        }
    };
}
