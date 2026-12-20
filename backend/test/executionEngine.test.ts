import { test } from "node:test";
import assert from "node:assert/strict";
import { executableGraph, executeGraph, NodeFailure, RUN_LIMITS } from "../src/modules/executions/execution.engine.js";
import { createHttpHandler, publicAddress } from "../src/modules/executions/execution.http.js";
import type { HttpTransport } from "../src/modules/executions/execution.http.js";
import type { WorkflowDefinition } from "../src/modules/workflows/workflow.schemas.js";
import type { ExecutionJournal, Json } from "../src/modules/executions/execution.engine.js";

const graph: WorkflowDefinition = {
    nodes: [
        { id: "out", type: "output", label: "End", position: { x: 2, y: 0 }, config: { message: "Done" } },
        { id: "http", type: "http", label: "HTTP", position: { x: 1, y: 0 },
            config: { method: "GET", url: "https://dummyjson.com/products/1", timeoutMs: 100 } },
        { id: "start", type: "trigger", label: "Start", position: { x: 0, y: 0 }, config: { mode: "manual" } }
    ],
    edges: [{ id: "b", source: "http", target: "out" }, { id: "a", source: "start", target: "http" }]
};
const context = () => ({ executionId: "fixture", signal: new AbortController().signal });
const config = { method: "GET", url: "https://dummyjson.com/products/1", timeoutMs: 100 } as const;
function recording() {
    const events: [string, string, unknown][] = [];
    const journal: ExecutionJournal = {
        async start(id, value) { events.push(["start", id, value]); },
        async complete(id, value) { events.push(["complete", id, value]); },
        async fail(id, value) { events.push(["fail", id, value]); }
    };
    return { events, journal };
}
test("Traversal follows edges regardless of node array order and propagates output", async () => {
    const input = structuredClone(graph);
    const compiled = executableGraph(input);
    input.nodes[0]!.label = "Changed";
    const { events, journal } = recording();
    const value: Json = { id: 1, stock: 4 };
    assert.deepEqual(await executeGraph(compiled, context(), async () => value, journal),
        { status: "COMPLETED", output: { message: "Done", data: value } });
    assert.equal(compiled.snapshot.nodes[0]!.label, "End");
    assert.deepEqual(events.filter(e => e[0] === "start"), [["start", "start", null], ["start", "http", null], ["start", "out", value]]);
});
test("Invalid graph and unavailable handlers are rejected before execution", () => {
    assert.throws(() => executableGraph({ ...graph, edges: [] }), { code: "INVALID_WORKFLOW" });
    const input = structuredClone(graph);
    input.nodes[1] = { id: "http", label: "Transform", position: { x: 1, y: 0 },
        type: "transform", config: { operation: "select", fields: ["id"] } };
    assert.throws(() => executableGraph(input), { code: "UNSUPPORTED_NODE_TYPE" });
});
test("Failure halts dependent nodes and returns structured error", async () => {
    const { events, journal } = recording();
    const outcome = await executeGraph(executableGraph(graph), context(), async () => {
        throw new NodeFailure("HTTP_STATUS", "Failed");
    }, journal);
    assert.deepEqual(outcome, { status: "FAILED", error: { code: "HTTP_STATUS", message: "Failed", nodeId: "http" } });
    assert.ok(!events.some(event => event[1] === "out"));
});
test("Run deadline and output size are enforced", async () => {
    const { journal } = recording();
    const controller = new AbortController();
    controller.abort();
    const expired = await executeGraph(executableGraph(graph), { executionId: "fixture", signal: controller.signal },
        async () => assert.fail("No HTTP"), journal);
    assert.equal(expired.status === "FAILED" && expired.error.code, "RUN_TIMEOUT");
    const large = await executeGraph(executableGraph(graph), context(), async () => "x".repeat(RUN_LIMITS.valueBytes), journal);
    assert.equal(large.status === "FAILED" && large.error.code, "PAYLOAD_LIMIT");
});
function fixture(overrides: Partial<HttpTransport> = {}): HttpTransport {
    return { async resolve() { return ["8.8.8.8"]; },
        async get(url, address) {
            assert.equal(url.hostname, "dummyjson.com");
            assert.equal(address, "8.8.8.8");
            return { status: 200, contentType: "application/json", body: Buffer.from('{"id":1,"stock":5,"token":"secret"}') };
        }, ...overrides };
}
test("HTTP handler uses pinned address and retains approved public data", async () => {
    assert.deepEqual(await createHttpHandler(fixture())(config, context()), { id: 1, stock: 5 });
});
test("HTTP rejects unsafe destination configuration and DNS answers before connecting", async () => {
    for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.0.1", "100.64.1.1", "::1", "224.1.1.1"]) {
        assert.equal(publicAddress(address), false);
        const handler = createHttpHandler(fixture({ async resolve() { return ["8.8.8.8", address]; }, async get() { assert.fail("Unsafe connection"); } }));
        await assert.rejects(handler(config, context()), { code: "HTTP_BLOCKED" });
    }
    await assert.rejects(createHttpHandler(fixture())({ ...config, url: "https://dummyjson.com.evil.example/products/1" }, context()),
        { code: "HTTP_BLOCKED" });
});
test("HTTP redirects, malformed or oversized responses and wrong content type fail closed", async () => {
    for (const [status, contentType, body, code] of [
        [302, "application/json", "{}", "HTTP_STATUS"],
        [200, "text/html", "{}", "INVALID_HTTP_RESPONSE"],
        [200, "application/json", "{", "INVALID_HTTP_RESPONSE"],
        [200, "application/json", "x".repeat(RUN_LIMITS.responseBytes + 1), "PAYLOAD_LIMIT"]
    ] as const) {
        const handler = createHttpHandler(fixture({ async get() { return { status, contentType, body: Buffer.from(body) }; } }));
        await assert.rejects(handler(config, context()), { code });
    }
});
test("HTTP timeout includes resolution and transport", async () => {
    const handler = createHttpHandler(fixture({ async resolve(_host, signal) {
        return new Promise((_resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("fixture stalled")), 2000);
            signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
        });
    } }));
    await assert.rejects(handler(config, context()), { code: "HTTP_TIMEOUT" });
});
