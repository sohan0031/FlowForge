import { DirectExecutionService } from "../src/modules/executions/execution.run.js";
import { spawn } from "node:child_process";
import { backoff, claim, createJournal, renew } from "../src/modules/executions/execution.durable.js";
import { NodeFailure } from "../src/modules/executions/execution.engine.js";
import { createHttpHandler } from "../src/modules/executions/execution.http.js";
import { executionService } from "../src/modules/executions/execution.service.js";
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
