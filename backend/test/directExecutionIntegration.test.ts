import { Client } from "pg";
import { acquireDirectExecutionLock } from "../src/modules/executions/execution.run.repository.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { prisma } from "../src/config/database.js";
import { env } from "../src/config/env.js";
import { DirectExecutionService, reconcileInterruptedExecutions } from "../src/modules/executions/execution.run.js";
import { createProductionApp } from "../src/productionApp.js";
import { TokenService } from "../src/modules/auth/token.service.js";
import { readAuthConfig } from "../src/config/auth.config.js";
import { NodeFailure } from "../src/modules/executions/execution.engine.js";

const definition = {
    nodes: [
        { id: "start", type: "trigger", label: "Start", position: { x: 0, y: 0 }, config: { mode: "manual" } },
        { id: "http", type: "http", label: "HTTP", position: { x: 1, y: 0 },
            config: { method: "GET", url: "https://dummyjson.com/products/1", timeoutMs: 1000 } },
        { id: "out", type: "output", label: "Output", position: { x: 2, y: 0 }, config: { message: "Done" } }
    ],
    edges: [{ id: "1", source: "start", target: "http" }, { id: "2", source: "http", target: "out" }]
};
const owners: string[] = [];
before(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    assert.equal(env.NODE_ENV, "development");
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    assert.equal(url.pathname, "/flowforge");
    // Require separate explicit test-cluster identity; never reconcile personal records.
    const expected = process.env.FLOWFORGE_TEST_DATA_DIRECTORY;
    assert.ok(expected, "Confirm isolated test data directory before running direct execution tests");
    const rows = await prisma.$queryRaw<{ data_directory: string }[]>`SHOW data_directory`;
    assert.equal(rows[0]?.data_directory.replaceAll("\\", "/").toLowerCase(), expected.replaceAll("\\", "/").toLowerCase());
});
after(async () => {
    if (owners.length) {
        const where = { workflow: { ownerId: { in: owners } } };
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
    return prisma.workflow.create({ data: { ownerId: owner.id, name: "Direct fixture", definition: graph } });
}
test("Direct execution persists snapshot, node inputs and output even if workflow is edited during HTTP", async () => {
    const workflow = await make();
    const execute = new DirectExecutionService(async () => {
        await prisma.workflow.update({ where: { id: workflow.id }, data: { definition: { nodes: [], edges: [] } } });
        return { id: 1, stock: 3 };
    });
    const result = await execute.execute(workflow.ownerId, workflow.id);
    assert.equal(result.status, "COMPLETED");
    assert.deepEqual(result.output, { message: "Done", data: { id: 1, stock: 3 } });
    assert.equal(result.progress.completedNodes, 3);
    const row = await prisma.execution.findUniqueOrThrow({ where: { id: result.id }, include: { nodeExecutions: true } });
    assert.deepEqual(row.workflowSnapshot, definition);
    assert.deepEqual(row.nodeExecutions.find(node => node.nodeId === "out")?.input, { id: 1, stock: 3 });
    assert.ok(row.nodeExecutions.every(node => node.status === "COMPLETED" && node.durationMs !== null));
});
test("Node failure persists failure and skips remaining work", async () => {
    const workflow = await make();
    const service = new DirectExecutionService(async () => { throw new NodeFailure("HTTP_TIMEOUT", "Timed out"); });
    const result = await service.execute(workflow.ownerId, workflow.id);
    assert.equal(result.status, "FAILED");
    assert.deepEqual(result.progress, { completedNodes: 1, failedNodes: 1, skippedNodes: 1, totalNodes: 3 });
});
test("Owner, deleted and invalid graphs are rejected without creating runs", async () => {
    const workflow = await make({ nodes: [], edges: [] });
    const service = new DirectExecutionService();
    await assert.rejects(service.execute(randomUUID(), workflow.id), { statusCode: 404 });
    await assert.rejects(service.execute(workflow.ownerId, workflow.id), { statusCode: 422 });
    await prisma.workflow.update({ where: { id: workflow.id }, data: { deletedAt: new Date() } });
    await assert.rejects(service.execute(workflow.ownerId, workflow.id), { statusCode: 404 });
    assert.equal(await prisma.execution.count({ where: { workflowId: workflow.id } }), 0);
});
test("Production route creates a run (201), enforces ownership and lists history", async () => {
    const workflow = await make({ nodes: [definition.nodes[0]!, definition.nodes[2]!], edges: [{ id: "e", source: "start", target: "out" }] });
    const tokens = new TokenService(readAuthConfig());
    const token = (await tokens.issueAccessToken(workflow.ownerId)).accessToken;
    const other = (await tokens.issueAccessToken(randomUUID())).accessToken;
    const server = createServer(createProductionApp());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port + "/api/workflows/" + workflow.id;
    try {
        const call = (auth: string) => fetch(url + "/execute", { method: "POST", headers: { Authorization: "Bearer " + auth } });
        assert.equal((await call(other)).status, 404);
        const response = await call(token);
        assert.equal(response.status, 201);
        const result = await response.json();
        assert.equal(result.data.status, "COMPLETED");
        const history = await fetch(url + "/executions", { headers: { Authorization: "Bearer " + token } });
        assert.equal((await history.json()).data.items[0].id, result.data.id);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
test("Concurrent runs for an owner are rejected while the accepted run finishes", async () => {
    const workflow = await make();
    let release!: () => void;
    let entered!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const service = new DirectExecutionService(async () => {
        entered(); await wait; return { id: 1 };
    });
    const first = service.execute(workflow.ownerId, workflow.id);
    await ready;
    try { await assert.rejects(service.execute(workflow.ownerId, workflow.id), { statusCode: 429 }); }
    finally { release(); }
    assert.equal((await first).status, "COMPLETED");
});

test("Startup reconciliation terminates pending and running records", async () => {
    const workflow = await make();
    const run = await prisma.execution.create({ data: { workflowId: workflow.id, workflowSnapshot: definition,
        status: "RUNNING", startedAt: new Date(),
        nodeExecutions: { create: [{ nodeId: "start", nodeType: "TRIGGER", status: "RUNNING", startedAt: new Date() },
            { nodeId: "out", nodeType: "OUTPUT" }] } } });
    await reconcileInterruptedExecutions();
    const loaded = await prisma.execution.findUniqueOrThrow({ where: { id: run.id }, include: { nodeExecutions: true } });
    assert.equal(loaded.status, "FAILED");
    assert.deepEqual(loaded.nodeExecutions.map(node => node.status).sort(), ["FAILED", "SKIPPED"]);
});

test("A second API cannot acquire the database execution lock until the first disconnects", async () => {
    const first = new Client({ connectionString: process.env.DATABASE_URL });
    const second = new Client({ connectionString: process.env.DATABASE_URL });
    await first.connect();
    await second.connect();
    let released = false;
    try {
        await acquireDirectExecutionLock(first);
        await assert.rejects(acquireDirectExecutionLock(second), /Another direct execution API/);
        await first.end();
        released = true;
        await acquireDirectExecutionLock(second);
    } finally {
        if (!released) await first.end();
        await second.end();
    }
});
