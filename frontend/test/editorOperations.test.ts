import assert from "node:assert/strict";
import test from "node:test";

import {
    addDraftNode,
    connectDraftNodes,
    getConnectionError,
    moveDraftNodes,
    removeDraftElements,
    EditorRuleError
} from "../src/features/workflows/editor/editor.operations.ts";

import {
    draftWorkflowDefinitionSchema,
    WORKFLOW_LIMITS
} from "../src/features/workflows/workflow.definition.ts";

import type { DraftWorkflowDefinition } from
    "../src/features/workflows/workflow.definition.ts";


const origin = { x: 0, y: 0 };


function graph(): DraftWorkflowDefinition {

    let definition: DraftWorkflowDefinition = {
        nodes: [],
        edges: []
    };

    definition = addDraftNode(definition, "trigger", origin, "start");

    definition = addDraftNode(definition, "http", origin, "http");

    definition = addDraftNode(definition, "condition", origin, "condition");

    definition = addDraftNode(definition, "output", origin, "yes");

    return addDraftNode(definition, "output", origin, "no");

}


test("Adds nodes without mutating the existing graph", () => {

    const original = graph();

    const updated = addDraftNode(
        original, "transform", origin, "transform"
    );

    assert.equal(original.nodes.length, 5);
    assert.equal(updated.nodes.length, 6);
    assert.equal(updated.nodes[5].type, "transform");

    assert.equal(
        draftWorkflowDefinitionSchema.safeParse(updated).success,
        true
    );

});


test("Rejects duplicate triggers, identifiers and excess nodes", () => {

    const definition = graph();

    assert.throws(
        () => addDraftNode(definition, "trigger", origin, "start2"),
        EditorRuleError
    );

    assert.throws(
        () => addDraftNode(definition, "http", origin, "http"),
        EditorRuleError
    );

    let full: DraftWorkflowDefinition = {
        nodes: [],
        edges: []
    };

    for (let i = 0; i < WORKFLOW_LIMITS.MAX_NODES; i++) {

        full = addDraftNode(
            full, "output", origin, `n${i}`
        );

    }

    assert.throws(
        () => addDraftNode(full, "output", origin, "extra"),
        EditorRuleError
    );

});


test("Creates ordinary connections without branch metadata", () => {

    const original = graph();

    const updated = connectDraftNodes(
        original,
        { source: "start", target: "http" },
        "e1"
    );

    assert.deepEqual(updated.edges, [
        { id: "e1", source: "start", target: "http" }
    ]);

    assert.deepEqual(original.edges, []);

});


test("Supports one connection per condition branch", () => {

    let definition = graph();

    definition = connectDraftNodes(definition, {
        source: "condition",
        target: "yes",
        sourceHandle: "true"
    }, "e1");

    definition = connectDraftNodes(definition, {
        source: "condition",
        target: "no",
        sourceHandle: "false"
    }, "e2");

    assert.deepEqual(
        definition.edges.map(edge => edge.branch),
        ["true", "false"]
    );

    assert.equal(
        draftWorkflowDefinitionSchema.safeParse(definition).success,
        true
    );

});


test("Rejects missing endpoints, self-loops and invalid node directions", () => {

    const definition = graph();

    for (const connection of [

        { source: "missing", target: "http" },

        { source: "start", target: "missing" },

        { source: "http", target: "http" },

        { source: "http", target: "start" },

        { source: "yes", target: "http" }

    ]) {

        assert.notEqual(
            getConnectionError(definition, connection),
            null
        );

        assert.throws(
            () => connectDraftNodes(definition, connection, "e1"),
            EditorRuleError
        );

    }

});


test("Rejects invalid branches and handles", () => {

    const definition = graph();

    for (const connection of [

        {
            source: "condition",
            target: "yes"
        },

        {
            source: "condition",
            target: "yes",
            sourceHandle: "unassigned"
        },

        {
            source: "http",
            target: "yes",
            sourceHandle: "true"
        },

        {
            source: "start",
            target: "http",
            targetHandle: "unknown"
        }

    ]) {

        assert.notEqual(
            getConnectionError(definition, connection),
            null
        );

    }

});


test("Rejects duplicate edges, multiple incoming edges and excess outgoing edges", () => {

    const definition = connectDraftNodes(
        graph(),
        { source: "start", target: "http" },
        "e1"
    );

    for (const connection of [

        { source: "start", target: "http" },

        {
            source: "condition",
            target: "http",
            sourceHandle: "true"
        },

        { source: "start", target: "yes" }

    ]) {

        assert.notEqual(
            getConnectionError(definition, connection),
            null
        );

    }

    assert.throws(() => connectDraftNodes(
        definition,
        { source: "http", target: "yes" },
        "e1"
    ), EditorRuleError);

});


test("Rejects reused condition branches and branch targets", () => {

    const definition = connectDraftNodes(graph(), {
        source: "condition",
        target: "yes",
        sourceHandle: "true"
    }, "e1");


    assert.notEqual(getConnectionError(definition, {
        source: "condition",
        target: "no",
        sourceHandle: "true"
    }), null);


    assert.notEqual(getConnectionError(definition, {
        source: "condition",
        target: "yes",
        sourceHandle: "false"
    }), null);

});


test("Rejects connections that would introduce directed cycles", () => {

    const definition = connectDraftNodes(graph(), {
        source: "http",
        target: "condition"
    }, "e1");

    assert.match(getConnectionError(definition, {
        source: "condition",
        target: "http",
        sourceHandle: "true"
    }) ?? "", /cycle/);

});


test("Rejects connection creation at the edge limit", () => {

    const definition = graph();

    definition.edges = Array.from(
        { length: WORKFLOW_LIMITS.MAX_EDGES },
        (_, i) => ({
            id: `e${i}`,
            source: "http",
            target: "condition"
        })
    );

    assert.match(getConnectionError(definition, {
        source: "start",
        target: "yes"
    }) ?? "", /limit/);

});


test("Moves nodes immutably and rejects out-of-range positions", () => {

    const original = graph();

    const updated = moveDraftNodes(original, [

        {
            id: "http",
            position: { x: 240, y: -50 }
        }

    ]);

    assert.deepEqual(
        updated.nodes[1].position,
        { x: 240, y: -50 }
    );

    assert.deepEqual(
        original.nodes[1].position,
        origin
    );

    assert.throws(() => moveDraftNodes(original, [

        {
            id: "http",
            position: { x: 1000001, y: 0 }
        }

    ]), EditorRuleError);

    assert.equal(
        moveDraftNodes(original, []),
        original
    );

});


test("Deleting a node removes incident edges and preserves unrelated edges", () => {

    let definition = graph();

    definition = connectDraftNodes(definition, {
        source: "start",
        target: "http"
    }, "e1");

    definition = connectDraftNodes(definition, {
        source: "http",
        target: "condition"
    }, "e2");

    definition = connectDraftNodes(definition, {
        source: "condition",
        target: "yes",
        sourceHandle: "true"
    }, "e3");


    const updated = removeDraftElements(
        definition,
        ["http"],
        []
    );


    assert.equal(
        updated.nodes.some(node => node.id === "http"),
        false
    );

    assert.deepEqual(
        updated.edges.map(edge => edge.id),
        ["e3"]
    );

    assert.equal(definition.edges.length, 3);

    assert.equal(
        draftWorkflowDefinitionSchema.safeParse(updated).success,
        true
    );

    assert.deepEqual(
        removeDraftElements(updated, [], ["e3"]).edges,
        []
    );

    assert.equal(
        removeDraftElements(updated, [], []),
        updated
    );

});