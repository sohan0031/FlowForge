import { test } from "node:test";
import assert from "node:assert/strict";
import { executableGraph, executeGraph, NodeFailure, RUN_LIMITS } from "../src/modules/executions/execution.engine.js";
import { createHttpHandler, publicAddress } from "../src/modules/executions/execution.http.js";
import type { HttpTransport } from "../src/modules/executions/execution.http.js";
import type { WorkflowDefinition } from "../src/modules/workflows/workflow.schemas.js";
import type { ExecutionJournal, Json } from "../src/modules/executions/execution.engine.js";
import type { ConditionNode } from "../src/modules/workflows/workflow.schemas.js";
import { branchGraph } from "./fixtures/branchGraph.js";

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
        async fail(id, value) { events.push(["fail", id, value]); },
        async skip(ids) { for (const id of ids) events.push(["skip", id, null]); }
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
test("Invalid graph and invalid transform or condition configurations are rejected before execution", () => {
    assert.throws(() => executableGraph({ ...graph, edges: [] }), { code: "INVALID_WORKFLOW" });
    const input = structuredClone(graph);
    input.nodes[1] = { id: "http", label: "Transform", position: { x: 1, y: 0 },
        type: "transform", config: { operation: "select", fields: ["id"] } };
    assert.equal(executableGraph(input).nodes.get("http")?.type, "transform");
    for (const fields of [[], ["id", "id"], ["__proto__"], ["a.b"]]) {
        const invalid = structuredClone(input);
        invalid.nodes[1] = { id: "http", label: "Transform", position: { x: 1, y: 0 },
            type: "transform", config: { operation: "select", fields } };
        assert.throws(() => executableGraph(invalid), { code: "INVALID_WORKFLOW" });
    }
    assert.throws(() => executableGraph(branchGraph({ field: "stock", operator: "lt", value: "10" })), { code: "INVALID_WORKFLOW" });
    const incomplete = branchGraph();
    incomplete.edges = incomplete.edges.filter(edge => edge.branch !== "true");
    assert.throws(() => executableGraph(incomplete), { code: "INVALID_WORKFLOW" });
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

test("Five node types select one branch deterministically and preserve the selected data", async () => {
    for (const [stock, selected, skipped, message] of [
        [5, "low", "high", "Restock"], [10, "high", "low", "Stock OK"], [20, "high", "low", "Stock OK"]
    ] as const) {
        const { events, journal } = recording();
        const value = Object.freeze({ id: 1, stock, title: "Fixture" });
        const data = { id: 1, stock };
        const outcome = await executeGraph(executableGraph(branchGraph()), context(), async () => value, journal);
        assert.deepEqual(outcome, { status: "COMPLETED", output: { message, data } });
        assert.deepEqual(events.filter(e => e[0] === "start"), [
            ["start", "start", null], ["start", "http", null], ["start", "select", value],
            ["start", "condition", data], ["start", selected, data]
        ]);
        assert.deepEqual(events.filter(e => e[0] === "skip"), [["skip", skipped, null]]);
        assert.deepEqual(value, { id: 1, stock, title: "Fixture" });
    }
});

test("Transform retains null, falsy and nested values without sharing mutable objects", async () => {
    const input = { id: 0, stock: 2, enabled: false, note: "", empty: null, details: { tags: ["a"] } };
    const definition = branchGraph();
    const node = definition.nodes.find(node => node.type === "transform")!;
    node.config.fields = Object.keys(input);
    const { events, journal } = recording();
    const result = await executeGraph(executableGraph(definition), context(), async () => input, journal);
    assert.equal(result.status, "COMPLETED");
    const projected = events.find(e => e[0] === "complete" && e[1] === "select")![2] as typeof input;
    assert.deepEqual(projected, input);
    assert.notEqual(projected, input);
    assert.notEqual(projected.details, input.details);
    projected.details.tags.push("b");
    assert.deepEqual(input.details.tags, ["a"]);
});

test("Transform rejects missing own fields, inherited properties and nonobjects", async () => {
    const inherited = Object.assign(Object.create({ stock: 5 }), { id: 1 }) as Json;
    for (const [input, code] of [[{ id: 1 }, "MISSING_FIELD"], [inherited, "MISSING_FIELD"],
        [null, "INVALID_NODE_INPUT"], [[1], "INVALID_NODE_INPUT"],
        [5, "INVALID_NODE_INPUT"]] as const) {
        const { events, journal } = recording();
        const result = await executeGraph(executableGraph(branchGraph()), context(), async () => input as Json, journal);
        assert.equal(result.status === "FAILED" && result.error.code, code);
        assert.equal(result.status === "FAILED" && result.error.nodeId, "select");
        assert.ok(!events.some(e => e[1] === "condition"));
    }
});

test("All six comparison operators honor numeric boundaries and typed equality", async () => {
    const cases: [ConditionNode["config"]["operator"], Json, ConditionNode["config"]["value"], boolean][] = [
        ["eq", 10, 10, true], ["eq", 9, 10, false], ["neq", 10, 10, false], ["neq", 9, 10, true],
        ["gt", 10, 10, false], ["gt", 11, 10, true], ["gte", 9, 10, false], ["gte", 10, 10, true],
        ["lt", 10, 10, false], ["lt", 9, 10, true], ["lte", 11, 10, false], ["lte", 10, 10, true],
        ["eq", "10", "10", true], ["eq", "A", "a", false], ["neq", "", "x", true],
        ["eq", false, false, true], ["neq", true, false, true], ["eq", null, null, true], ["neq", null, null, false]
    ];
    for (const [operator, stock, value, matches] of cases) {
        const { events, journal } = recording();
        const result = await executeGraph(executableGraph(branchGraph({ field: "stock", operator, value })), context(), async () => ({ id: 1, stock }), journal);
        assert.equal(result.status, "COMPLETED");
        assert.ok(events.some(e => e[0] === "start" && e[1] === (matches ? "low" : "high")), operator);
    }
});

test("Condition rejects missing, incompatible, non-scalar and nonnumeric operands", async () => {
    const cases: [ConditionNode["config"], Json, string][] = [
        [{ field: "missing", operator: "eq", value: 1 }, 1, "MISSING_FIELD"],
        [{ field: "stock", operator: "eq", value: 1 }, "1", "INVALID_COMPARISON"],
        [{ field: "stock", operator: "neq", value: null }, 1, "INVALID_COMPARISON"],
        [{ field: "stock", operator: "gt", value: 1 }, true, "INVALID_COMPARISON"],
        [{ field: "stock", operator: "lte", value: 1 }, null, "INVALID_COMPARISON"],
        [{ field: "stock", operator: "eq", value: 1 }, [1], "INVALID_COMPARISON"],
        [{ field: "stock", operator: "eq", value: 1 }, { value: 1 }, "INVALID_COMPARISON"]
    ];
    for (const [config, stock, code] of cases) {
        const { events, journal } = recording();
        const result = await executeGraph(executableGraph(branchGraph(config)), context(), async () => ({ id: 1, stock }), journal);
        assert.equal(result.status === "FAILED" && result.error.code, code);
        assert.equal(result.status === "FAILED" && result.error.nodeId, "condition");
        assert.ok(!events.some(e => e[1] === "low" || e[1] === "high"));
    }
});

test("A condition receiving null directly from the trigger fails as an invalid structure", async () => {
    const definition = branchGraph();
    definition.nodes = definition.nodes.filter(node => node.id !== "http" && node.id !== "select");
    definition.edges = definition.edges.filter(edge => !["a", "b", "c"].includes(edge.id));
    definition.edges.push({ id: "root", source: "start", target: "condition" });
    const { journal } = recording();
    const result = await executeGraph(executableGraph(definition), context(), async () => assert.fail("Unexpected HTTP"), journal);
    assert.equal(result.status === "FAILED" && result.error.code, "INVALID_NODE_INPUT");
    assert.equal(result.status === "FAILED" && result.error.nodeId, "condition");
});

test("Sequential conditions skip entire unselected subtrees without HTTP side effects", async () => {
    const definition = branchGraph();
    const position = { x: 0, y: 0 };
    definition.nodes.push(
        { id: "again", type: "condition", label: "Check again", position, config: { field: "id", operator: "eq", value: 1 } },
        { id: "extra", type: "http", label: "Never called", position, config: { method: "GET", url: "https://dummyjson.com/products/2", timeoutMs: 100 } },
        { id: "other", type: "output", label: "Other", position, config: { message: "Other" } }
    );
    definition.edges.find(edge => edge.id === "true")!.target = "again";
    definition.edges.push({ id: "again-true", source: "again", target: "low", branch: "true" },
        { id: "again-false", source: "again", target: "extra", branch: "false" },
        { id: "extra-out", source: "extra", target: "other" });
    for (const [stock, selected, skipped] of [[5, "low", ["high", "extra", "other"]],
        [20, "high", ["again", "extra", "low", "other"]]] as const) {
        const { events, journal } = recording();
        const calls: string[] = [];
        const result = await executeGraph(executableGraph(definition), context(), async config => {
            calls.push(config.url); return { id: 1, stock };
        }, journal);
        assert.equal(result.status, "COMPLETED");
        assert.deepEqual(calls, ["https://dummyjson.com/products/1"]);
        assert.ok(events.some(e => e[0] === "start" && e[1] === selected));
        assert.deepEqual(events.filter(e => e[0] === "skip").map(e => e[1]).sort(), [...skipped].sort());
    }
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

test("Retry-After raises the GET delay floor and excessive waits fail closed", async () => {
    const handler = (retryAfter: string) => createHttpHandler(fixture({
        async get() { return { status: 429, contentType: "application/json", body: Buffer.alloc(0), retryAfter }; }
    }));
    await assert.rejects(handler("2")(config, context()), { code: "HTTP_TRANSIENT", retryAfterMs: 2000 });
    await assert.rejects(handler("3600")(config, context()), { code: "HTTP_RETRY_LATER" });
});
