import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { cpus, totalmem, platform, release } from "node:os";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/config/database.js";
import { workerConfig } from "../src/config/queue.js";
import { readAuthConfig } from "../src/config/auth.config.js";
import { createProductionApp } from "../src/productionApp.js";
import { monitorWorker } from "../src/operations.js";
import { apiMetrics } from "../src/middleware/requestLogger.js";
import { begin } from "../src/modules/auth/session.repository.js";
import { TokenService } from "../src/modules/auth/token.service.js";
import { startWorker } from "../src/modules/executions/bull.queue.js";
import { consumeExecution } from "../src/modules/executions/execution.queue.js";
import { createHttpHandler } from "../src/modules/executions/execution.http.js";
import { branchGraph } from "./fixtures/branchGraph.js";

const owners: string[] = [];
const samples = new Map<string, number[]>();
let errors = 0;
function record(label: string, ms: number) {
    const values = samples.get(label) ?? [];
    values.push(ms);
    samples.set(label, values);
}
function distribution(values: number[]) {
    const sorted = values.slice().sort((a, b) => a - b);
    const percentile = (fraction: number) => +sorted[Math.ceil(fraction * sorted.length) - 1]!.toFixed(2);
    return { n: values.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: percentile(1) };
}

function capacityGraph() {
    const nodes = [
        { id: "trigger", label: "Start", type: "trigger", config: { mode: "manual" } },
        { id: "http", label: "Fixture", type: "http", config: {
            url: "https://dummyjson.com/products/1", method: "GET", timeoutMs: 1000 } },
        ...Array.from({ length: 97 }, (_, n) => ({ id: "n" + n, type: "transform", label: "Project",
            config: { operation: "select", fields: ["id", "stock"] } })),
        { id: "out", label: "End", type: "output", config: { message: "Done" } }
    ].map(node => ({ ...node, position: { x: 0, y: 0 } }));
    const edges = nodes.slice(1).map((node, n) => ({ id: "e" + n, source: nodes[n]!.id, target: node.id }));
    return { nodes, edges };
}

async function main() {
    const url = new URL(process.env.DATABASE_URL!);
    assert.equal(process.env.NODE_ENV, "development");
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.pathname, "/flowforge");
    assert.ok(process.env.REDIS_URL);
    const config = workerConfig();
    assert.equal(config.connection.host, "127.0.0.1");
    const [db] = await prisma.$queryRaw<{ dir: string; version: string }[]>`
        SELECT current_setting('data_directory') AS dir, current_setting('server_version') AS version`;
    assert.ok(process.env.FLOWFORGE_TEST_DATA_DIRECTORY);
    assert.equal(db!.dir, process.env.FLOWFORGE_TEST_DATA_DIRECTORY);
    assert.equal(await prisma.execution.count({ where: { status: { in: ["PENDING", "RUNNING"] } } }), 0);
    const tokens = new TokenService(readAuthConfig());
    const users: string[] = [];
    const graph = branchGraph();
    for (let i = 0; i < 50; i++) {
        const user = await prisma.user.create({ data: { name: "Benchmark", email: randomUUID() + "@example.test",
            passwordHash: "disabled" } });
        owners.push(user.id);
        const grant = await begin(user);
        users.push((await tokens.issueAccessToken(user.id, grant.family)).accessToken);
        await prisma.workflow.createMany({ data: Array.from({ length: 10 }, (_, n) => ({
            ownerId: user.id, name: "Initial " + n, definition: graph, status: "READY" as const })) });
    }
    const server = createServer(createProductionApp(undefined, "queued"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = "http://127.0.0.1:" + addr.port + "/api/workflows";
    async function request(token: string, label: string, path: string, method = "GET", body?: object) {
        const start = performance.now();
        try {
            const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
                headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                ...(body ? { body: JSON.stringify(body) } : {}) });
            const result = response.status === 204 ? null : await response.json();
            if (!response.ok) throw new Error("Benchmark HTTP failure " + response.status);
            return result?.data;
        } catch (cause) { errors++; throw cause; }
        finally { record(label, performance.now() - start); }
    }
    const eventLoop = monitorEventLoopDelay({ resolution: 10 });
    eventLoop.enable();
    const cpu = process.cpuUsage();
    const start = performance.now();
    try {
        const body = { name: "Benchmark workflow", definition: graph };
        const journeys = await Promise.allSettled(users.map(async token => {
            for (let i = 0; i < 4; i++) {
                const created = await request(token, "create", "", "POST", body);
                const path = "/" + created.id;
                await request(token, "read", path);
                await request(token, "update", path, "PUT", { ...body, name: "Changed", expectedVersion: created.version });
                await request(token, "dashboardApi", "?limit=5");
                await request(token, "delete", path, "DELETE");
            }
        }));
        const crudMs = Math.round(performance.now() - start);
        const failed = journeys.find(r => r.status === "rejected");
        if (failed) throw failed.reason;
        const crud = distribution(["create","read","update","delete"].flatMap(k => samples.get(k)!));
        const plan = await prisma.$queryRaw`EXPLAIN (ANALYZE, BUFFERS)
            SELECT id,name,description,status,created_at,updated_at,version FROM workflows
            WHERE owner_id = ${owners[0]}::uuid AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 6`;
        console.log("PLAN", JSON.stringify(plan));
        const capacity = { name: "Capacity", definition: capacityGraph() };
        const admissions = await Promise.allSettled(users.slice(0, 4).map(async token => {
            const saved = await request(token, "save100", "", "POST", capacity);
            const accepted = await request(token, "accept100", "/" + saved.id + "/execute", "POST", {});
            return accepted.executionId as string;
        }));
        const jobs = admissions.map(result => {
            if (result.status === "rejected") throw result.reason;
            return result.value;
        });
        const fixture = createHttpHandler({ async resolve() { return ["8.8.8.8"]; },
            async get() { return { status: 200, contentType: "application/json", body: Buffer.from('{"id":1,"stock":5}') }; } });
        let active = 0, peak = 0;
        const worker = startWorker({ ...config, concurrency: 2 }, "bench-" + randomUUID(), async id => {
            peak = Math.max(peak, ++active);
            const at = performance.now();
            try { await consumeExecution(id, fixture); }
            finally { active--; record("process100", performance.now() - at); }
        });
        const stop = monitorWorker(worker, 2);
        let maxWaiting = 0;
        try {
            const deadline = Date.now() + 90000;
            while (true) {
                const state = await worker.sample();
                maxWaiting = Math.max(maxWaiting, state.waiting);
                if (state.processed + state.failures >= jobs.length) break;
                assert.ok(Date.now() < deadline, "Graph benchmark timed out");
                await sleep(100);
            }
            assert.equal(await prisma.nodeExecution.count({ where: { executionId: { in: jobs }, status: "COMPLETED" } }), 400);
            assert.equal(await prisma.execution.count({ where: { id: { in: jobs }, status: "COMPLETED" } }), 4);
        } finally { try { await stop(); } finally { await worker.close(); } }
        const usage = process.cpuUsage(cpu);
        console.log("RESULT", JSON.stringify({ system: [platform(), release(), process.version, db!.version,
            cpus()[0]?.model, cpus().length, Math.round(totalmem() / 1048576)], users: users.length,
            durationMs: Math.round(performance.now() - start), crudMs, errors, crud, peak, maxWaiting,
            peakRequests: apiMetrics().peak, cpuMs: Math.round((usage.user + usage.system) / 1000),
            eventLoopP95Ms: +(eventLoop.percentile(95) / 1e6).toFixed(2), rssMiB: Math.round(process.memoryUsage().rss / 1048576),
            timings: Object.fromEntries([...samples].map(([label, values]) => [label, distribution(values)])) }));
    } finally {
        eventLoop.disable();
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
}

main().catch(() => {
    console.error("Benchmark failed", { errors, samples: Object.fromEntries([...samples].map(([k,v]) => [k,v.length])) });
    process.exitCode = 1;
}).finally(async () => {
    if (owners.length) {
        const where = { workflow: { ownerId: { in: owners } } };
        await prisma.executionOutbox.deleteMany({ where: { execution: where } });
        await prisma.nodeExecution.deleteMany({ where: { execution: where } });
        await prisma.execution.deleteMany({ where });
        await prisma.workflow.deleteMany({ where: { ownerId: { in: owners } } });
        await prisma.user.deleteMany({ where: { id: { in: owners } } });
    }
    await prisma.$disconnect();
});
