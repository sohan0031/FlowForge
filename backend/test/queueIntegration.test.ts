import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { prisma } from "../src/config/database.js";
import { env } from "../src/config/env.js";
import { reconcileInterruptedExecutions } from "../src/modules/executions/execution.run.js";
import { createProductionApp } from "../src/productionApp.js";
import { TokenService } from "../src/modules/auth/token.service.js";
import { readAuthConfig } from "../src/config/auth.config.js";
import { createServer as tcpServer, connect } from "node:net";
import { branchGraph } from "./fixtures/branchGraph.js";

import { workerConfig } from "../src/config/queue.js";
import { startWorker, createPublisher } from "../src/modules/executions/bull.queue.js";
import { consumeExecution, publishPending, reconcileWorkerRuns } from "../src/modules/executions/execution.queue.js";
import { acceptRun, finishInterrupted, startRun } from "../src/modules/executions/execution.run.repository.js";
import { setTimeout as delay } from "node:timers/promises";

const config = workerConfig();
const prefix = "test-" + randomUUID();
const definition = branchGraph();
const owners: string[] = [];
before(async () => {
    assert.ok(process.env.REDIS_URL);
    assert.equal(config.connection.host, "127.0.0.1");
    const url = new URL(process.env.DATABASE_URL ?? "");
    assert.equal(env.NODE_ENV, "development");
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    assert.equal(url.pathname, "/flowforge");
    // Require separate explicit test-cluster identity; never reconcile personal records.
    const expected = process.env.FLOWFORGE_TEST_DATA_DIRECTORY;
    assert.ok(expected, "Confirm isolated test data directory before running queue tests");
    const rows = await prisma.$queryRaw<{ data_directory: string }[]>`SHOW data_directory`;
    assert.equal(rows[0]?.data_directory.replaceAll("\\", "/").toLowerCase(), expected.replaceAll("\\", "/").toLowerCase());
});
after(async () => {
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
async function make(graph = definition) {
    const owner = await prisma.user.create({ data: { name: "Fixture", email: randomUUID() + "@example.test", passwordHash: "disabled" } });
    owners.push(owner.id);
    return prisma.workflow.create({ data: { ownerId: owner.id, name: "Queue fixture", definition: graph } });
}

async function until(predicate: () => Promise<boolean>) {
    const deadline = Date.now() + 12000;
    while (!await predicate()) {
        assert.ok(Date.now() < deadline, "Timed out waiting for worker");
        await delay(30);
    }
}
const read = (id: string) => prisma.execution.findUniqueOrThrow({ where: { id }, include: { outbox: true, nodeExecutions: true } });

test("Outbox insertion failure rolls back the entire acceptance", async () => {
    const workflow = await make();
    await prisma.$executeRaw`ALTER TABLE execution_outbox ADD CONSTRAINT test_atomic CHECK (false) NOT VALID`;
    try {
        await assert.rejects(acceptRun(workflow.ownerId, workflow.id, true), /test_atomic/);
        assert.equal(await prisma.execution.count({ where: { workflowId: workflow.id } }), 0);
    } finally {
        await prisma.$executeRaw`ALTER TABLE execution_outbox DROP CONSTRAINT test_atomic`;
    }
});

test("Queued POST enforces ownership and records snapshot, nodes and history before 202", async () => {
    const workflow = await make();
    const tokens = new TokenService(readAuthConfig());
    const token = (await tokens.issueAccessToken(workflow.ownerId)).accessToken;
    const other = (await tokens.issueAccessToken(randomUUID())).accessToken;
    const server = createServer(createProductionApp(undefined, "queued"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port + "/api/workflows/" + workflow.id;
    try {
        const call = (auth: string) => fetch(url + "/execute", { method: "POST", headers: { Authorization: "Bearer " + auth } });
        assert.equal((await call(other)).status, 404);
        const response = await call(token);
        assert.equal(response.status, 202);
        const result = await response.json();
        const { executionId } = result.data;
        assert.deepEqual(result.data, { executionId, workflowId: workflow.id, status: "PENDING" });
        assert.equal((await call(token)).status, 429);
        await reconcileInterruptedExecutions();
        const row = await read(executionId);
        assert.equal(row.status, "PENDING");
        assert.equal(row.outbox?.executionId, executionId);
        assert.deepEqual(row.workflowSnapshot, definition);
        assert.equal(row.nodeExecutions.length, 6);
        await finishInterrupted(executionId);
        const history = await fetch(url + "/executions", { headers: { Authorization: "Bearer " + token } });
        assert.equal((await history.json()).data.items[0].id, executionId);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("Redis outage retains pending work, duplicate publication and concurrent consumers execute once", async () => {
    const workflow = await make();
    const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
    await prisma.workflow.update({ where: { id: workflow.id }, data: { definition: { nodes: [], edges: [] } } });
    const offline = createPublisher({ ...config, connection: { ...config.connection, port: 1 } }, prefix);
    try { await assert.rejects(publishPending(offline)); }
    finally { await offline.close(); }
    assert.equal((await read(id)).outbox?.publishedAt, null);
    const publisher = createPublisher(config, prefix);
    try {
        await publisher.publish(id); // Simulate interruption before publication acknowledgement.
        await Promise.all([publishPending(publisher), publishPending(publisher)]);
        assert.ok((await read(id)).outbox?.publishedAt);
    } finally { await publisher.close(); }
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const http = async () => { calls++; await gate; return { id: 1, stock: 3 }; };
    const worker = startWorker(config, prefix, job => consumeExecution(job, http));
    let closing: Promise<void> | undefined;
    try {
        await until(async () => calls === 1);
        await Promise.all([consumeExecution(id, http), reconcileWorkerRuns(), reconcileInterruptedExecutions()]);
        assert.equal((await read(id)).status, "RUNNING");
        let closed = false;
        closing = worker.close().then(() => { closed = true; });
        await delay(100);
        assert.equal(closed, false);
    } finally { release(); await (closing ?? worker.close()); }
    await consumeExecution(id, http);
    await finishInterrupted(id);
    const run = await read(id);
    assert.equal(calls, 1);
    assert.equal(run.status, "COMPLETED");
    assert.deepEqual(run.output, { message: "Restock", data: { id: 1, stock: 3 } });
    assert.equal(run.nodeExecutions.find(n => n.nodeId === "high")?.status, "SKIPPED");
});

test("Orphaned running jobs fail without replay", async () => {
    const workflow = await make();
    const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
    await prisma.execution.update({ where: { id }, data: { status: "RUNNING", startedAt: new Date() } });
    await reconcileWorkerRuns();
    await consumeExecution(id, async () => assert.fail("replayed"));
    assert.equal((await read(id)).status, "FAILED");
});

test("Concurrency is bounded across distinct owners and pending jobs are re-offered after Redis loss", async () => {
    assert.throws(() => workerConfig({ WORKER_CONCURRENCY: "5" }));
    const ids: string[] = [];
    for (let n = 0; n < 3; n++) {
        const workflow = await make();
        const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
        await prisma.executionOutbox.update({ where: { executionId: id }, data: { publishedAt: new Date() } });
        ids.push(id);
    }
    let active = 0, peak = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const worker = startWorker({ ...config, concurrency: 2 }, prefix, job => consumeExecution(job, async () => {
        peak = Math.max(peak, ++active);
        await gate;
        active--;
        return { id: 1, stock: 20 };
    }));
    try {
        await until(async () => active === 2);
        await delay(100);
        release();
        await until(async () => await prisma.execution.count({ where: { id: { in: ids }, status: "COMPLETED" } }) === 3);
        assert.equal(peak, 2);
    } finally { release(); await worker.close(); }
});

test("A worker started during a Redis outage publishes after reconnection without restarting", async () => {
    const workflow = await make();
    const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
    let offline = true;
    let rejected = 0;
    const proxy = tcpServer(socket => {
        if (offline) {
            rejected++;
            socket.destroy();
            return;
        }
        const upstream = connect(config.connection.port, config.connection.host);
        socket.on("error", () => upstream.destroy());
        upstream.on("error", () => socket.destroy());
        socket.on("close", () => upstream.destroy());
        upstream.on("close", () => socket.destroy());
        socket.pipe(upstream).pipe(socket);
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const address = proxy.address();
    assert.ok(address && typeof address !== "string");
    const worker = startWorker({ ...config, connection: { ...config.connection, port: address.port } },
        prefix, job => consumeExecution(job, async () => ({ id: 1, stock: 3 })));
    try {
        await until(async () => rejected >= 3);
        assert.equal((await read(id)).status, "PENDING");
        offline = false;
        await until(async () => (await read(id)).status === "COMPLETED");
    } finally {
        offline = false;
        await worker.close();
        proxy.close();
    }
});

test("Worker ignores direct runs and concurrent deliveries preserve terminal failures", async () => {
    const workflow = await make();
    const direct = await acceptRun(workflow.ownerId, workflow.id);
    let calls = 0;
    const http = async () => { calls++; return { id: 1 }; };
    await consumeExecution(direct.id, http);
    assert.equal((await read(direct.id)).status, "PENDING");
    await startRun(direct.id);
    await reconcileWorkerRuns();
    assert.equal((await read(direct.id)).status, "RUNNING");
    await finishInterrupted(direct.id);
    const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
    await Promise.all([consumeExecution(id, http), consumeExecution(id, http)]);
    const failure = await read(id);
    assert.equal(failure.status, "FAILED");
    assert.equal(failure.nodeExecutions.find(node => node.nodeId === "select")?.status, "FAILED");
    await consumeExecution(id, http);
    assert.equal(calls, 1);
    assert.deepEqual((await read(id)).error, failure.error);
});
