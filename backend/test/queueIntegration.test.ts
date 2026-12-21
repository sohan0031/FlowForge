import { createHmac, randomBytes } from "node:crypto";
import { configure, sweepSchedules, settings } from "../src/modules/triggers/trigger.repository.js";
import { changeSchema, nextOccurrence } from "../src/modules/triggers/trigger.service.js";
import { DirectExecutionService } from "../src/modules/executions/execution.run.js";
import { spawn } from "node:child_process";
import { backoff, claim, createJournal, renew } from "../src/modules/executions/execution.durable.js";
import { NodeFailure } from "../src/modules/executions/execution.engine.js";
import { createHttpHandler } from "../src/modules/executions/execution.http.js";
import { executionService } from "../src/modules/executions/execution.service.js";
import { test, before, beforeEach, afterEach, after } from "node:test";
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
let prefix: string;
const definition = branchGraph();
const owners: string[] = [];
before(async () => {
    process.env.WEBHOOK_MASTER_KEY = randomBytes(32).toString("hex");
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
// The publisher scans the database-wide outbox. Each serial case must own
// its own namespace and remove its fixtures before the next worker starts.
beforeEach(async () => {
    prefix = "test-" + randomUUID();
    const outstanding = await prisma.execution.count({ where: { status: { in: ["PENDING", "RUNNING"] } } });
    assert.equal(outstanding, 0, "Queue test requires no outstanding executions from other fixtures");
});
afterEach(async () => {
    if (owners.length) {
        const where = { workflow: { ownerId: { in: owners } } };
        await prisma.executionOutbox.deleteMany({ where: { execution: where } });
        await prisma.nodeExecution.deleteMany({ where: { execution: where } });
        await prisma.execution.deleteMany({ where });
        await prisma.workflow.deleteMany({ where: { ownerId: { in: owners } } });
        await prisma.user.deleteMany({ where: { id: { in: owners } } });
        owners.length = 0;
    }
});
after(async () => { await prisma.$disconnect(); });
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

async function waitForWebhookCompletion(id: string) {
    const deadline = Date.now() + 12000;
    for (;;) {
        const row = await read(id);
        if (row.status === "COMPLETED") return;
        const diagnostic = { status: row.status, generation: row.generation,
            published: !!row.outbox?.publishedAt, error: (row.error as { code?: string } | null)?.code };
        assert.notEqual(row.status, "FAILED", JSON.stringify(diagnostic));
        assert.ok(Date.now() < deadline, "Webhook execution timed out: " + JSON.stringify(diagnostic));
        await delay(30);
    }
}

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
        await new Promise<void>((resolve, reject) => proxy.close(error => error ? reject(error) : resolve()));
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


const expire = (id: string) => prisma.execution.update({ where: { id }, data: { leaseUntil: new Date(0) } });
async function pending() {
    const workflow = await make();
    const { id } = await acceptRun(workflow.ownerId, workflow.id, true);
    await prisma.execution.update({ where: { id }, data: { maxAttempts: 3, backoffMs: 50 } });
    return { workflow, id };
}

test("Exponential equal jitter stays bounded and caps at four seconds", () => {
    assert.deepEqual([1, 2, 3].map(n => backoff(250, n, 0)), [125, 250, 500]);
    assert.deepEqual([1, 2, 3].map(n => backoff(250, n, 0.5)), [187, 375, 750]);
    assert.equal(backoff(1000, 12, 1), 4000);
});

test("Temporary HTTP status retries succeed, permanent errors fail once", async () => {
    for (const status of [503, 403]) {
        const { id, workflow } = await pending();
        let calls = 0;
        const http = createHttpHandler({
            async resolve() { return ["8.8.8.8"]; },
            async get() { return { status: calls++ === 0 ? status : 200, contentType: "application/json",
                body: Buffer.from('{"id":1,"stock":3}') }; }
        });
        await consumeExecution(id, http);
        const detail = await executionService.findById(workflow.ownerId, id);
        assert.equal(detail.status, status === 503 ? "COMPLETED" : "FAILED");
        assert.equal(calls, status === 503 ? 2 : 1);
        const attempts = detail.reliability!.attempts.filter(a => a.nodeId === "http");
        assert.equal(attempts.length, calls);
        assert.equal(attempts[0]?.failure, status === 503 ? "HTTP_TRANSIENT" : "HTTP_STATUS");
        assert.equal(detail.reliability?.canRetry, false);
        await assert.rejects(acceptRun(workflow.ownerId, workflow.id, true, { retryOf: id }), { statusCode: 409 });
    }
});

test("Expired owner cannot commit after a second claim, renewal prevents premature recovery", async () => {
    const { id } = await pending();
    const claims = await Promise.all([claim(id, true), claim(id, true)]);
    assert.equal(claims.filter(Boolean).length, 1);
    const first = claims.find(Boolean)!;
    await renew(first);
    assert.ok((await read(id)).leaseUntil! >= first.leaseUntil!);
    await reconcileWorkerRuns();
    assert.equal((await read(id)).status, "RUNNING");
    const stale = createJournal(first);
    await stale.start("start", null);
    await expire(id);
    await assert.rejects(renew(first), /ownership/);
    await assert.rejects(stale.checkpoint("start", null, "http", []), /ownership/);
    await Promise.all([reconcileWorkerRuns(), reconcileWorkerRuns()]);
    const second = (await claim(id, true))!;
    assert.equal(second.generation, 2);
    await assert.rejects(stale.fail("start", { nodeId: "start", code: "FAILED", message: "late" }), /ownership/);
    await expire(id);
    await reconcileWorkerRuns();
    const third = (await claim(id, true))!;
    assert.equal(third.generation, 3);
    await expire(id);
    await reconcileWorkerRuns();
    assert.equal((await read(id)).status, "FAILED");
});

test("Crash after branch commit resumes persisted path through Redis without replaying completed nodes", async () => {
    const { id, workflow } = await pending();
    const first = (await claim(id, true))!;
    const journal = createJournal(first);
    const product = { id: 1, stock: 4 };
    await journal.start("start", null);
    await journal.checkpoint("start", null, "http", []);
    await journal.start("http", null);
    await journal.checkpoint("http", product, "select", []);
    await journal.start("select", product);
    await journal.checkpoint("select", product, "condition", []);
    await journal.start("condition", product);
    await assert.rejects(journal.checkpoint("condition", product, "low", ["absent"]));
    assert.deepEqual((await read(id)).checkpoint, { last: "select", next: "condition" });
    await journal.checkpoint("condition", product, "low", ["high"]);
    const previous = (await read(id)).nodeExecutions.find(n => n.nodeId === "http");
    await prisma.workflow.update({ where: { id: workflow.id }, data: { definition: { nodes: [], edges: [] } } });
    await expire(id);
    await reconcileWorkerRuns();
    const pub = createPublisher(config, prefix);
    try { await Promise.all([pub.publish(id, 1), pub.publish(id)]); }
    finally { await pub.close(); }
    let calls = 0;
    const worker = startWorker(config, prefix, job => consumeExecution(job, async () => { calls++; return product; }));
    try { await until(async () => (await read(id)).status === "COMPLETED"); }
    finally { await worker.close(); }
    const row = await read(id);
    assert.equal(calls, 0);
    assert.equal(row.generation, 2);
    assert.deepEqual(row.startedAt, first.startedAt);
    assert.deepEqual(row.output, { data: product, message: "Restock" });
    assert.deepEqual(row.nodeExecutions.find(n => n.nodeId === "http"), previous);
    assert.equal(row.nodeExecutions.find(n => n.nodeId === "high")?.status, "SKIPPED");
});

test("Interrupted external operation is uncertain, fenced and never replayed", async () => {
    const { id, workflow } = await pending();
    let calls = 0;
    await assert.rejects(consumeExecution(id, async () => {
        calls++;
        await expire(id);
        await reconcileWorkerRuns();
        return { id: 1, stock: 2 };
    }), /ownership/);
    await consumeExecution(id, async () => { calls++; return null; });
    const detail = await executionService.findById(workflow.ownerId, id);
    assert.equal(calls, 1);
    assert.equal(detail.status, "FAILED");
    assert.equal(detail.reliability?.canRetry, false);
    assert.equal(detail.reliability?.attempts.at(-1)?.failure, "EXTERNAL_OUTCOME_UNKNOWN");
    await assert.rejects(acceptRun(workflow.ownerId, workflow.id, true, { retryOf: id }), { statusCode: 409 });
});

test("Crash during backoff preserves attempt budget and does not extend deadline", async () => {
    const { id } = await pending();
    const first = (await claim(id, true))!;
    const journal = createJournal(first);
    await journal.start("start", null);
    await journal.checkpoint("start", null, "http", []);
    await journal.start("http", null);
    assert.equal(await journal.retry("http", { code: "HTTP_TRANSIENT", message: "Busy", nodeId: "http" }), true);
    await expire(id);
    await reconcileWorkerRuns();
    let calls = 0;
    await consumeExecution(id, async () => { calls++; throw new NodeFailure("HTTP_TIMEOUT", "Timed out"); });
    assert.equal(calls, 2);
    assert.equal((await read(id)).status, "FAILED");
    const other = await pending();
    await claim(other.id, true);
    await prisma.execution.update({ where: { id: other.id }, data: { startedAt: new Date(Date.now() - 31000) } });
    await expire(other.id);
    await reconcileWorkerRuns();
    assert.equal((await read(other.id)).status, "FAILED");
});

test("Scoped keys deduplicate submissions and reject revision conflicts", async () => {
    const workflow = await make();
    const options = { key: "request-42" };
    const submit = () => acceptRun(workflow.ownerId, workflow.id, true, options);
    const [one, two] = await Promise.all([submit(), submit()]);
    assert.equal(one.id, two.id);
    await prisma.workflow.update({ where: { id: workflow.id }, data: { version: { increment: 1 } } });
    await assert.rejects(submit(), { statusCode: 409 });
    const other = await make();
    const independent = await acceptRun(other.ownerId, other.id, true, options);
    assert.notEqual(independent.id, one.id);
    await finishInterrupted(one.id);
    await finishInterrupted(independent.id);
});

test("Retry exhaustion permits exactly one owner-authorized child with the original snapshot", async () => {
    const { id, workflow } = await pending();
    let calls = 0;
    await consumeExecution(id, async () => { calls++; throw new NodeFailure("HTTP_TIMEOUT", "Timed out"); });
    assert.equal(calls, 3);
    const detail = await executionService.findById(workflow.ownerId, id);
    assert.equal(detail.reliability?.canRetry, true);
    await prisma.workflow.update({ where: { id: workflow.id }, data: { definition: { nodes: [], edges: [] } } });
    const tokens = new TokenService(readAuthConfig());
    const owner = (await tokens.issueAccessToken(workflow.ownerId)).accessToken;
    const other = (await tokens.issueAccessToken(randomUUID())).accessToken;
    const server = createServer(createProductionApp(undefined, "queued"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port + "/api/executions/" + id + "/retry";
    const call = (token: string) => fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token } });
    try {
        assert.equal((await call(other)).status, 404);
        const responses = await Promise.all([call(owner), call(owner)]);
        assert.deepEqual(responses.map(r => r.status).sort(), [202, 409]);
        const child = (await responses.find(r => r.status === 202)!.json()).data.executionId;
        await consumeExecution(child, async () => ({ id: 1, stock: 3 }));
        const result = await executionService.findById(workflow.ownerId, child);
        assert.equal(result.status, "COMPLETED");
        assert.equal(result.reliability?.retryOf, id);
        assert.equal(result.reliability?.attempts.some(a => a.nodeId === "start"), false);
        assert.equal((await read(id)).status, "FAILED");
        assert.equal((await executionService.findById(workflow.ownerId, id)).reliability?.retryId, child);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("A worker process exits after committing the trigger and a fresh worker resumes the same run", async () => {
    const { id } = await pending();
    const namespace = "crash-" + randomUUID();
    const script = [
        'import { startWorker } from "./src/modules/executions/bull.queue.ts";',
        'import { workerConfig } from "./src/config/queue.ts";',
        'import { claim, createJournal } from "./src/modules/executions/execution.durable.ts";',
        'setTimeout(() => process.exit(2), 12000);',
        'startWorker(workerConfig(), process.argv[1], async id => {',
        '    if (id !== process.argv[2]) return;',
        '    const journal = createJournal(await claim(id, true));',
        '    await journal.start("start", null);',
        '    await journal.checkpoint("start", null, "http", []);',
        '    process.exit(17);',
        '});'
    ].join("\n");
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script, namespace, id],
        { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    const [exit] = await once(child, "exit");
    assert.equal(exit, 17);
    const before = await read(id);
    assert.deepEqual(before.checkpoint, { last: "start", next: "http" });
    assert.ok(Math.abs(before.startedAt!.getTime() - Date.now()) < 15000);
    await expire(id);
    const worker = startWorker(config, namespace, job => consumeExecution(job, async () => ({ id: 1, stock: 5 })));
    try { await until(async () => (await read(id)).status === "COMPLETED"); }
    finally { await worker.close(); }
    const result = await read(id);
    assert.equal(result.generation, 2);
    assert.equal(await prisma.executionAttempt.count({ where: { executionId: id, nodeId: "start" } }), 1);
});

test("Invalid persisted graph is terminal without a recovery loop", async () => {
    const { id } = await pending();
    await prisma.execution.update({ where: { id }, data: { workflowSnapshot: { nodes: [], edges: [] } } });
    await consumeExecution(id, async () => assert.fail("unexpected HTTP"));
    await reconcileWorkerRuns();
    const result = await read(id);
    assert.equal(result.status, "FAILED");
    assert.equal(result.generation, 1);
    assert.equal((result.error as { code: string }).code, "INVALID_WORKFLOW");
});

test("Direct terminal responses and manual retries replay only the matching idempotency key", async () => {
    const workflow = await make();
    let failing = true;
    let calls = 0;
    const service = new DirectExecutionService(async () => {
        calls++;
        if (failing) throw new NodeFailure("HTTP_TRANSIENT", "Temporary failure");
        return { id: 1, stock: 3 };
    });
    const execute = () => service.execute(workflow.ownerId, workflow.id, { key: "same-key" });
    const original = await execute();
    assert.equal(original.status, "FAILED");
    assert.equal((await execute()).id, original.id);
    assert.equal(calls, original.reliability?.maxAttempts);
    failing = false;
    const retry = () => service.execute(workflow.ownerId, workflow.id, { key: "same-key", retryOf: original.id });
    const child = await retry();
    assert.equal(child.status, "COMPLETED");
    assert.notEqual(child.id, original.id);
    assert.equal((await retry()).id, child.id);
    assert.equal(calls, original.reliability!.maxAttempts + 1);
});

async function automaticFixture() {
    const workflow = await make();
    return prisma.workflow.update({ where: { id: workflow.id }, data: { status: "READY" } });
}

async function apiFixture() {
    const flow = await automaticFixture();
    const tokens = new TokenService(readAuthConfig());
    const token = (await tokens.issueAccessToken(flow.ownerId)).accessToken;
    const other = (await tokens.issueAccessToken(randomUUID())).accessToken;
    const server = createServer(createProductionApp());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port + "/api";
    const manage = (body?: object, auth = token) => fetch(base + "/workflows/" + flow.id + "/triggers", {
        method: body ? "PUT" : "GET", headers: { Authorization: "Bearer " + auth, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
    });
    const hook = (secret: string, event: string, raw = '{ "private": "omit-test-value" }',
        time = Math.floor(Date.now() / 1000), send = raw, type = "application/json") =>
        fetch(base + "/webhooks/" + flow.id, { method: "POST", body: send, headers: {
            "Content-Type": type, "X-FlowForge-Timestamp": String(time), "X-FlowForge-Event": event,
            "X-FlowForge-Signature": "sha256=" + createHmac("sha256", secret).update(time + "." + event + "." + raw).digest("hex")
        } });
    return { flow, manage, hook, other, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

test("Verified raw webhook acceptance is private, concurrent replay-safe and runs through Redis", async () => {
    const { flow, manage, hook, other, close } = await apiFixture();
    try {
        const body = { action: "enable", version: 0 };
        assert.equal((await manage(body, other)).status, 404);
        assert.equal((await manage(undefined, other)).status, 404);
        const response = await manage(body);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const { secret } = (await response.json()).data;
        assert.equal(secret.length, 43);
        const ordinary = (await (await manage()).json()).data;
        assert.deepEqual(ordinary, { version: 1, webhookEnabled: true, schedule: null });
        const results = await Promise.all(Array.from({ length: 6 }, () => hook(secret, "event-1")));
        assert.deepEqual(results.map(r => r.status).sort(), [202, 409, 409, 409, 409, 409]);
        const id = (await results.find(r => r.status === 202)!.json()).data.executionId;
        assert.ok((await read(id)).outbox);
        const worker = startWorker(config, prefix, job => consumeExecution(job, async () => ({ id: 1, stock: 3 })));
        try { await waitForWebhookCompletion(id); }
        finally { await worker.close(); }
        const detail = await executionService.findById(flow.ownerId, id);
        assert.equal(detail.origin, "WEBHOOK");
        assert.equal(detail.progress.completedNodes, 5);
        const stored = JSON.stringify([detail, await read(id), await prisma.automation.findUnique({ where: { workflowId: flow.id } })]);
        for (const value of [secret, "omit-test-value", "event-1"]) assert.ok(!stored.includes(value));
        assert.equal((await hook(secret, "event-1")).status, 409);
        assert.equal(await prisma.execution.count({ where: { workflowId: flow.id } }), 1);
    } finally { await close(); }
});

test("Webhook rejects byte changes, stale timestamps, bad bodies, oversized requests and bursts", async () => {
    const { flow, manage, hook, close } = await apiFixture();
    try {
        const key = (await (await manage({ action: "enable", version: 0 })).json()).data.secret;
        assert.equal((await hook("wrong", "id")).status, 401);
        assert.equal((await hook(key, "id", "{}", undefined, "{ }")).status, 401);
        for (const offset of [-301, 302]) assert.equal((await hook(key, "id", "{}", Math.floor(Date.now()/1000) + offset)).status, 401);
        for (const raw of ["[]", "{", "null"]) assert.equal((await hook(key, "id", raw)).status, 400);
        assert.equal((await hook(key, "id", "{}", undefined, "{}", "text/plain")).status, 415);
        assert.equal((await hook(key, "id", "x".repeat(16385))).status, 413);
        let last = 0;
        for (let i = 0; i < 25 && last !== 429; i++) last = (await hook("wrong", "id")).status;
        assert.equal(last, 429);
        assert.equal(await prisma.execution.count({ where: { workflowId: flow.id } }), 0);
    } finally { await close(); }
});

test("Key rotation and revocation are versioned, disabled, draft and deleted workflows cannot admit", async () => {
    const { flow, manage, hook, close } = await apiFixture();
    try {
        const issue = async (action: string, version: number) => (await (await manage({ action, version })).json()).data.secret;
        const old = await issue("enable", 0);
        const current = await issue("rotate", 1);
        assert.notEqual(current, old);
        assert.equal((await hook(old, "old")).status, 401);
        assert.equal((await manage({ action: "revoke", version: 1 })).status, 409);
        assert.equal((await manage({ action: "revoke", version: 2 })).status, 200);
        assert.equal((await hook(current, "off")).status, 401);
        const next = await issue("enable", 3);
        await prisma.workflow.update({ where: { id: flow.id }, data: { status: "DRAFT" } });
        assert.equal((await hook(next, "draft")).status, 422);
        await prisma.workflow.update({ where: { id: flow.id }, data: { status: "READY", deletedAt: new Date() } });
        assert.equal((await hook(next, "gone")).status, 404);
        assert.equal((await manage()).status, 404);
        assert.equal(await prisma.execution.count({ where: { workflowId: flow.id } }), 0);
    } finally { await close(); }
});

test("Cron validation bounds frequency and handles IANA gaps, folds and fractional offsets", () => {
    const valid = (expression: string, zone = "UTC") => changeSchema.safeParse({
        action: "schedule", enabled: true, version: 0, expression, zone
    }).success;
    for (const invalid of ["* * * * *", "*/2 * * * *", "61 * * * *", "0 25 * * *", "0 9 * * 6-1"])
        assert.equal(valid(invalid), false);
    assert.equal(valid("0 9 * * 1-5", "Bad/Zone"), false);
    assert.equal(valid("*/5 * * * *", "Asia/Kathmandu"), true);
    const ny = "America/New_York";
    const next = (expr: string, after: string, zone = ny) => nextOccurrence(expr, zone, new Date(after)).toISOString();
    assert.equal(next("30 2 * * *", "2026-03-08T06:00Z"), "2026-03-09T06:30:00.000Z");
    assert.equal(next("30 1 * * *", "2026-11-01T05:00Z"), "2026-11-01T05:30:00.000Z");
    assert.equal(next("30 1 * * *", "2026-11-01T05:30Z"), "2026-11-01T06:30:00.000Z");
    assert.equal(next("0 9 * * 1-5", "2026-12-18T04:00Z", "Asia/Kathmandu"), "2026-12-21T03:15:00.000Z");
});

const schedule = { action: "schedule", enabled: true, expression: "*/5 * * * *", zone: "UTC", version: 0 } as const;
const beforeTick = new Date("2026-12-21T08:59:00Z");
const tick = new Date("2026-12-21T09:00:00Z");

test("Competing schedulers commit one UTC occurrence and preserve its identity through recovery", async () => {
    const { id, ownerId } = await automaticFixture();
    const first = await configure(id, ownerId, schedule, beforeTick);
    assert.deepEqual(first.schedule?.nextAt, tick);
    assert.equal(await sweepSchedules(beforeTick), 0);
    const counts = await Promise.all([sweepSchedules(tick), sweepSchedules(tick)]);
    assert.deepEqual(counts.sort(), [0, 1]);
    assert.equal(await sweepSchedules(tick), 0);
    const run = await prisma.execution.findFirstOrThrow({ where: { workflowId: id } });
    assert.equal(run.origin, "SCHEDULED");
    assert.deepEqual(run.scheduledAt, tick);
    await claim(run.id, true);
    await expire(run.id);
    await reconcileWorkerRuns();
    await Promise.all([consumeExecution(run.id, async () => ({ id: 1, stock: 5 })),
        consumeExecution(run.id, async () => ({ id: 1, stock: 5 }))]);
    const detail = await executionService.findById(ownerId, run.id);
    assert.equal(detail.status, "COMPLETED");
    assert.deepEqual(detail.scheduledAt, tick);
    assert.equal(await prisma.execution.count({ where: { workflowId: id } }), 1);
    await configure(id, ownerId, { action: "pause", version: 1 });
});

test("Scheduler restart skips stale occurrences, changes, pauses, removes and ignores deleted workflows", async () => {
    const { id, ownerId } = await automaticFixture();
    await assert.rejects(configure(id, randomUUID(), schedule, beforeTick), { statusCode: 404 });
    await configure(id, ownerId, schedule, beforeTick);
    const late = new Date("2026-12-21T09:47Z");
    assert.equal(await sweepSchedules(late), 0);
    assert.deepEqual((await settings(id, ownerId)).schedule?.nextAt, new Date("2026-12-21T09:50Z"));
    await configure(id, ownerId, { ...schedule, expression: "0 11 * * *", version: 1 }, late);
    assert.equal(await sweepSchedules(new Date("2026-12-21T09:50Z")), 0);
    await configure(id, ownerId, { action: "pause", version: 2 });
    assert.equal(await sweepSchedules(new Date("2026-12-21T11:00Z")), 0);
    await configure(id, ownerId, { action: "remove", version: 3 });
    assert.equal((await settings(id, ownerId)).schedule, null);
    await configure(id, ownerId, { ...schedule, version: 4 }, beforeTick);
    await prisma.workflow.update({ where: { id }, data: { deletedAt: new Date() } });
    assert.equal(await sweepSchedules(tick), 0);
    assert.equal(await prisma.execution.count({ where: { workflowId: id } }), 0);
});

test("Capacity rollback keeps the original due time until a worker can admit the occurrence", async () => {
    const { id, ownerId } = await automaticFixture();
    await configure(id, ownerId, schedule, beforeTick);
    const manual = await acceptRun(ownerId, id, true);
    assert.equal((await read(manual.id)).origin, "MANUAL");
    assert.equal(await sweepSchedules(tick), 0);
    assert.deepEqual((await settings(id, ownerId)).schedule?.nextAt, tick);
    await finishInterrupted(manual.id);
    assert.equal(await sweepSchedules(new Date("2026-12-21T09:04Z")), 1);
    const scheduled = await prisma.execution.findFirstOrThrow({ where: { workflowId: id, origin: "SCHEDULED" } });
    assert.deepEqual(scheduled.scheduledAt, tick);
    await finishInterrupted(scheduled.id);
    await configure(id, ownerId, { action: "remove", version: 1 });
});

test("An in-flight scheduler rechecks a pause committed while waiting for the workflow lock", async () => {
    const { id, ownerId } = await automaticFixture();
    await configure(id, ownerId, schedule, beforeTick);
    let sweep!: Promise<number>;
    await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM workflows WHERE id = ${id}::uuid FOR UPDATE`;
        await tx.automation.update({ where: { workflowId: id }, data: { version: { increment: 1 }, nextAt: null } });
        sweep = sweepSchedules(tick);
        await until(async () => {
            const [result] = await tx.$queryRaw<{ waiting: boolean }[]>`
                SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                    WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting`;
            return !!result?.waiting;
        });
    }, { timeout: 15000 });
    assert.equal(await sweep, 0);
    assert.equal(await prisma.execution.count({ where: { workflowId: id } }), 0);
});

test("Schedule edits cannot bypass the five-minute frequency floor", async () => {
    const { id, ownerId } = await automaticFixture();
    await configure(id, ownerId, schedule, beforeTick);
    assert.equal(await sweepSchedules(tick), 1);
    const run = await prisma.execution.findFirstOrThrow({ where: { workflowId: id } });
    await finishInterrupted(run.id);
    await configure(id, ownerId, { ...schedule, version: 1, expression: "1 * * * *" }, tick);
    assert.equal(await sweepSchedules(new Date("2026-12-21T09:01Z")), 0);
    await configure(id, ownerId, { action: "remove", version: 2 });
});

test("Direct and automatic requests share the per-owner outstanding execution limit", async () => {
    const { flow, manage, hook, close } = await apiFixture();
    try {
        const { secret } = (await (await manage({ action: "enable", version: 0 })).json()).data;
        const manual = await acceptRun(flow.ownerId, flow.id);
        assert.equal((await hook(secret, "same-event")).status, 429);
        await finishInterrupted(manual.id);
        const accepted = await hook(secret, "same-event");
        assert.equal(accepted.status, 202);
        await assert.rejects(acceptRun(flow.ownerId, flow.id), { statusCode: 429 });
        await finishInterrupted((await accepted.json()).data.executionId);
    } finally { await close(); }
});

test("Session rotation, CSRF, reuse detection, logout and one-use password recovery", async () => {
    const mailbox: string[] = [];
    const server = createServer(createProductionApp(undefined, "direct", async (_email, token) => { mailbox.push(token); }));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port + "/api/auth/";
    const email = randomUUID() + "@example.test";
    const password = randomBytes(24).toString("hex") + "K9!";
    const post = (path: string, body: object, cookie = "", client = "web", origin = "http://localhost:5173") =>
        fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: {
            "Content-Type": "application/json", Cookie: cookie, Origin: origin, "X-FlowForge-Client": client
        } });
    const readCookie = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;
    const me = (token: string) => fetch(base + "me", { headers: { Authorization: "Bearer " + token } });
    try {
        const registration = await post("register", { name: "Session Fixture", email, password });
        assert.equal(registration.status, 201);
        const userId = (await registration.json()).data.id;
        owners.push(userId);
        const login = await post("login", { email, password });
        assert.match(login.headers.get("set-cookie")!, /HttpOnly.*SameSite=Strict/i);
        const first = readCookie(login);
        const access = (await login.json()).data.accessToken;
        assert.equal((await me(access)).status, 200);
        assert.equal((await post("refresh", {}, first, "")).status, 403);
        assert.equal((await post("refresh", {}, first, "web", "https://foreign.invalid")).status, 403);
        const rotated = await post("refresh", {}, first);
        assert.equal(rotated.status, 200);
        const second = readCookie(rotated);
        assert.notEqual(first, second);
        assert.equal((await post("refresh", {}, first)).status, 401);
        assert.equal((await post("refresh", {}, second)).status, 401);
        assert.equal((await me(access)).status, 401);
        const next = await post("login", { email, password });
        const token = (await next.json()).data.accessToken;
        assert.equal((await post("logout", {}, readCookie(next))).status, 204);
        assert.equal((await me(token)).status, 401);
        const race = readCookie(await post("login", { email, password }));
        const results = await Promise.all([post("refresh", {}, race), post("refresh", {}, race)]);
        assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
        assert.equal((await post("refresh", {}, readCookie(results.find(r => r.ok)!))).status, 401);
        const last = await post("login", { email, password });
        const unknown = await post("forgot-password", { email: randomUUID() + "@example.test" });
        const known = await post("forgot-password", { email });
        assert.equal(known.status, 202);
        assert.equal(await known.text(), await unknown.text());
        await until(async () => mailbox.length === 1);
        const replacement = randomBytes(24).toString("hex") + "Z8!";
        const reset = (code: string) => post("reset-password", { token: code, password: replacement });
        await prisma.passwordReset.update({ where: { userId }, data: { expires: new Date(0) } });
        assert.equal((await reset(mailbox[0]!)).status, 400);
        await post("forgot-password", { email });
        await until(async () => mailbox.length === 2);
        const saved = await prisma.passwordReset.findUniqueOrThrow({ where: { userId } });
        assert.notEqual(saved.digest, mailbox[1]);
        const changed = await Promise.all([reset(mailbox[1]!), reset(mailbox[1]!)]);
        assert.deepEqual(changed.map(r => r.status).sort(), [204, 400]);
        assert.equal((await post("refresh", {}, readCookie(last))).status, 401);
        assert.equal((await me((await last.json()).data.accessToken)).status, 401);
        assert.equal((await post("login", { email, password })).status, 401);
        assert.equal((await post("login", { email, password: replacement })).status, 200);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("Shared rate admission is atomic under concurrency and does not store identifiers", async () => {
    const { sharedLimit } = await import("../src/middleware/security.js");
    const identity = randomUUID();
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => sharedLimit("test", identity, 3, 60)));
    assert.equal(results.filter(r => r.status === "fulfilled").length, 3);
    assert.ok(results.every(r => r.status === "fulfilled" || r.reason.statusCode === 429));
    assert.equal(await prisma.requestWindow.count({ where: { key: { contains: identity } } }), 0);
});

test("Production security rejects insecure configuration and response projection removes credential strings", async () => {
    const { productionConfig } = await import("../src/middleware/security.js");
    const source = { JWT_SECRET: randomBytes(32).toString("hex"), WEBHOOK_MASTER_KEY: randomBytes(32).toString("hex"),
        RESET_PROVIDER_KEY: randomUUID(), APP_ORIGIN: "https://flow.example.test", RESET_PROVIDER_URL: "https://example.test/send",
        REDIS_URL: "redis://127.0.0.1", DATABASE_URL: "postgresql://fixture:example@localhost/test" };
    productionConfig(source);
    for (const changes of [{ WEBHOOK_MASTER_KEY: source.JWT_SECRET }, { APP_ORIGIN: "http://localhost" },
        { RESET_PROVIDER_KEY: "" }, { REDIS_URL: "redis://public.example" }]) {
        assert.throws(() => productionConfig({ ...source, ...changes }));
    }
    const { productPayload } = await import("../src/modules/executions/execution.http.js");
    assert.deepEqual(productPayload({ id: 1, title: "Bearer example", apiKey: "omit" }), { id: 1, title: "[REDACTED]" });
});

test("Monitoring flags overdue, saturated and unavailable workers", async () => {
    const { alerts } = await import("../src/operations.js");
    assert.deepEqual(alerts(false, 0, 0, 0, 0, 0), []);
    assert.deepEqual(alerts(true, 0, 60, 0, 0, 0), ["worker_or_redis_unavailable", "old_pending_work"]);
    assert.deepEqual(alerts(true, 1, 1, 800, 2, 2), ["worker_saturation", "queue_pressure"]);
});

test("Private metrics correlate queued admission, track retries and withdraw stopped workers", async () => {
    const { monitorWorker } = await import("../src/operations.js");
    const old = process.env.OPS_TOKEN;
    const secret = randomBytes(32).toString("hex");
    process.env.OPS_TOKEN = secret;
    const server = createServer(createProductionApp(undefined, "queued"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port + "/api/";
    const probe = (path = "ready") => fetch(base + "ops/" + path, { headers: { authorization: "Bearer " + secret } });
    try {
        assert.equal((await fetch(base + "ops/metrics")).status, 404);
        assert.equal((await probe()).status, 503);
        const initial = await (await probe("metrics")).json();
        const workflow = await make();
        const token = (await new TokenService(readAuthConfig()).issueAccessToken(workflow.ownerId)).accessToken;
        const response = await fetch(base + "workflows/" + workflow.id + "/execute", { method: "POST",
            headers: { authorization: "Bearer " + token, "X-Request-Id": "untrusted" } });
        assert.equal(response.status, 202);
        const id = (await response.json()).data.executionId;
        const correlation = response.headers.get("x-request-id");
        assert.match(correlation!, /^[0-9a-f-]{36}$/);
        assert.equal((await read(id)).requestId, correlation);
        let calls = 0;
        const http = createHttpHandler({
            async resolve() { return ["8.8.8.8"]; },
            async get() { return { status: calls++ ? 200 : 503, contentType: "application/json",
                body: Buffer.from('{"id":1,"stock":3}') }; }
        });
        const worker = startWorker(config, prefix, job => consumeExecution(job, http));
        const stop = monitorWorker(worker, config.concurrency);
        try {
            await until(async () => (await read(id)).status === "COMPLETED" && (await probe()).ok);
            const metrics = await (await probe("metrics?private=untrusted")).json();
            assert.equal(metrics.workers.slots, config.concurrency);
            assert.equal(metrics.redisObserved, true);
            assert.equal(metrics.retries, initial.retries + 1);
            assert.ok(metrics.runs.some((r: { status: string }) => r.status === "COMPLETED"));
            assert.ok(metrics.db[0].numbackends > 0);
            assert.ok(metrics.api.routes["GET ops"].serverErrors >= 1);
            for (const value of [id, secret, token, "untrusted"]) assert.ok(!JSON.stringify(metrics).includes(value));
        } finally { await stop(); await worker.close(); }
        assert.equal((await probe()).status, 503);
    } finally {
        if (old === undefined) delete process.env.OPS_TOKEN;
        else process.env.OPS_TOKEN = old;
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
});
