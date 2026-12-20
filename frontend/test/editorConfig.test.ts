import { sameValue } from "../src/features/workflows/editor/editor.equal.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { createDraftNode } from "../src/features/workflows/editor/editor.model.ts";

import {
    createNodeConfigForm,
    parseNodeConfig,
    configureDraftNode
} from "../src/features/workflows/editor/editor.config.ts";

import {
    EditorRuleError,
    moveDraftNodes
} from "../src/features/workflows/editor/editor.operations.ts";

const origin = { x: 10, y: 20 };

test("Configures an approved HTTP request", () => {

    const node = createDraftNode("http", origin, "http");

    const form = {
        ...createNodeConfigForm(node),
        label: " Fetch product ",
        url: "https://dummyjson.com/products/1",
        timeoutMs: "5000",
        acceptJson: true
    };

    const updated = parseNodeConfig(node, form);

    assert.equal(updated.label, "Fetch product");

    assert.deepEqual(updated.config, {
        method: "GET",
        url: "https://dummyjson.com/products/1",
        headers: { accept: "application/json" },
        timeoutMs: 5000
    });

    assert.deepEqual(updated.position, origin);
    assert.deepEqual(node.config, { method: "GET" });
});

test("Rejects unsupported URLs and invalid timeouts", () => {

    const node = createDraftNode("http", origin, "http");
    const form = createNodeConfigForm(node);

    for (const url of [
        "http://dummyjson.com/products/1",
        "https://example.com/products/1",
        "https://dummyjson.com/products/1?extra=true"
    ]) {
        assert.throws(
            () => parseNodeConfig(node, { ...form, url }),
            EditorRuleError
        );
    }

    for (const timeoutMs of [
        "99", "10001", "1.5", "1e3", "-100"
    ]) {
        assert.throws(
            () => parseNodeConfig(node, { ...form, timeoutMs }),
            EditorRuleError
        );
    }
});

test("Allows incomplete configurations while editing drafts", () => {

    const node = createDraftNode("http", origin, "http");

    assert.deepEqual(
        parseNodeConfig(node, createNodeConfigForm(node)).config,
        { method: "GET" }
    );
});

test("Parses transform field lists and rejects invalid names", () => {

    const node = createDraftNode("transform", origin, "transform");
    const form = createNodeConfigForm(node);

    assert.deepEqual(
        parseNodeConfig(node, {
            ...form,
            fields: "id, price, title"
        }).config,
        {
            operation: "select",
            fields: ["id", "price", "title"]
        }
    );

    for (const fields of [
        "id,id", "id,,price", "__proto__", "product.price"
    ]) {
        assert.throws(
            () => parseNodeConfig(node, { ...form, fields }),
            EditorRuleError
        );
    }
});

test("Preserves typed condition values including falsy values", () => {

    const node = createDraftNode("condition", origin, "condition");

    const form = {
        ...createNodeConfigForm(node),
        field: "price",
        operator: "eq"
    };

    for (const [valueType, value, expected] of [
        ["number", "0", 0],
        ["string", "0", "0"],
        ["string", "", ""],
        ["boolean", "false", false],
        ["null", "", null]
    ] as const) {

        const updated = parseNodeConfig(node, {
            ...form,
            valueType,
            value
        });

        assert.deepEqual(updated.config, {
            field: "price",
            operator: "eq",
            value: expected
        });

        const restored = createNodeConfigForm(updated);

        assert.equal(restored.valueType, valueType);
        assert.equal(restored.value, value);
    }
});

test("Rejects invalid numbers and ordered nonnumeric comparisons", () => {

    const node = createDraftNode("condition", origin, "condition");

    const form = {
        ...createNodeConfigForm(node),
        field: "price",
        operator: "gt"
    };

    for (const value of [
        "", "Infinity", "0x20", "NaN", "1e999"
    ]) {
        assert.throws(
            () => parseNodeConfig(node, {
                ...form,
                valueType: "number",
                value
            }),
            EditorRuleError
        );
    }

    assert.throws(
        () => parseNodeConfig(node, {
            ...form,
            valueType: "string",
            value: "100"
        }),
        EditorRuleError
    );

    assert.deepEqual(
        parseNodeConfig(node, {
            ...form,
            valueType: "number",
            value: "100"
        }).config,
        {
            field: "price",
            operator: "gt",
            value: 100
        }
    );
});

test("Validates node labels and output text", () => {

    const node = createDraftNode("output", origin, "out");
    const form = createNodeConfigForm(node);

    assert.deepEqual(
        parseNodeConfig(node, {
            ...form,
            message: "Success!"
        }).config,
        { message: "Success!" }
    );

    assert.throws(
        () => parseNodeConfig(node, {
            ...form,
            label: " "
        }),
        EditorRuleError
    );

    assert.throws(
        () => parseNodeConfig(node, {
            ...form,
            message: "x".repeat(2001)
        }),
        EditorRuleError
    );

    assert.throws(
        () => parseNodeConfig(node, {
            ...form,
            message: "a\u0000b"
        }),
        EditorRuleError
    );
});

test("Updates only the selected node and preserves its latest position", () => {

    const node = createDraftNode("trigger", origin, "start");
    const other = createDraftNode("output", origin, "out");

    const original = {
        nodes: [node, other],
        edges: [{
            id: "e1",
            source: "start",
            target: "out"
        }]
    };

    const form = createNodeConfigForm(node);

    assert.equal(
        configureDraftNode(original, "start", form),
        original
    );

    const moved = moveDraftNodes(original, [{
        id: "start",
        position: { x: 100, y: 200 }
    }]);

    const updated = configureDraftNode(moved, "start", {
        ...form,
        label: "Start flow"
    });

    assert.equal(updated.nodes[0].label, "Start flow");

    assert.deepEqual(
        updated.nodes[0].position,
        { x: 100, y: 200 }
    );

    assert.equal(updated.nodes[1], other);
    assert.equal(updated.edges, original.edges);
    assert.equal(original.nodes[0].label, "Manual trigger");

    assert.throws(
        () => configureDraftNode(original, "missing", form),
        EditorRuleError
    );
});
test("Graph equality ignores object key order but preserves array order and typed values", () => {
    const a = { nodes: [{ id: "n", config: { value: false, fields: ["a", "b"] } }] };
    assert.ok(sameValue(a, { nodes: [{ config: { fields: ["a", "b"], value: false }, id: "n" }] }));
    for (const value of [0, "false", null]) {
        assert.ok(!sameValue(a, { nodes: [{ id: "n", config: { value, fields: ["a", "b"] } }] }));
    }
    assert.ok(!sameValue(["a", "b"], ["b", "a"]));
});
