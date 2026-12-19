import assert from "node:assert/strict";
import test from "node:test";

import {
    createDraftNode,
    NODE_LABELS,
    toEditorGraph,
    UNASSIGNED_BRANCH_HANDLE
} from "../src/features/workflows/editor/editor.model.ts";

import type {
    DraftWorkflowDefinition,
    WorkflowEdge
} from "../src/features/workflows/workflow.definition.ts";


test("Creates all five draft node types with valid defaults", () => {

    const nodeTypes = Object.keys(NODE_LABELS) as Array<
    keyof typeof NODE_LABELS
>;

for (const type of nodeTypes) {

        const node = createDraftNode(
            type,
            { x: 10, y: 20 },
            "node-1"
        );

        assert.equal(node.id, "node-1");
        assert.equal(node.type, type);
        assert.equal(node.label, NODE_LABELS[type]);

        assert.deepEqual(
            node.position,
            { x: 10, y: 20 }
        );

    }

    assert.deepEqual(
        createDraftNode("trigger", { x: 0, y: 0 }).config,
        { mode: "manual" }
    );

    assert.deepEqual(
        createDraftNode("http", { x: 0, y: 0 }).config,
        { method: "GET" }
    );

    assert.notEqual(
        createDraftNode("output", { x: 0, y: 0 }).id,
        createDraftNode("output", { x: 0, y: 0 }).id
    );

});


test("Rejects invalid node positions and identifiers", () => {

    assert.throws(() =>
        createDraftNode("trigger", {
            x: Infinity,
            y: 0
        })
    );

    assert.throws(() =>
        createDraftNode(
            "trigger",
            { x: 0, y: 0 },
            "bad id"
        )
    );

});


test("Maps an empty workflow to an empty canvas", () => {

    assert.deepEqual(
        toEditorGraph({ nodes: [], edges: [] }),
        { nodes: [], edges: [] }
    );

});


function makeGraph(): DraftWorkflowDefinition {

    const edges: WorkflowEdge[] = [
        {
            id: "e1",
            source: "start",
            target: "condition"
        },
        {
            id: "e2",
            source: "condition",
            target: "yes",
            branch: "true"
        },
        {
            id: "e3",
            source: "condition",
            target: "no",
            branch: "false"
        }
    ];

    return {

        nodes: [

            createDraftNode(
                "trigger",
                { x: 0, y: 0 },
                "start"
            ),

            createDraftNode(
                "condition",
                { x: 200, y: 0 },
                "condition"
            ),

            createDraftNode(
                "output",
                { x: 400, y: -100 },
                "yes"
            ),

            createDraftNode(
                "output",
                { x: 400, y: 100 },
                "no"
            )

        ],

        edges

    };

}


test("Maps nodes, positions and conditional output handles", () => {

    const definition = makeGraph();

    const graph = toEditorGraph(definition);

    assert.deepEqual(
        graph.nodes.map(node => node.id),
        ["start", "condition", "yes", "no"]
    );

    assert.deepEqual(
        graph.nodes[1].position,
        { x: 200, y: 0 }
    );

    assert.deepEqual(
        graph.nodes[1].data.workflowNode,
        definition.nodes[1]
    );

    assert.deepEqual(
        graph.edges.map(edge => edge.sourceHandle),
        [null, "true", "false"]
    );

    assert.deepEqual(
        graph.edges.map(edge => edge.label),
        [undefined, "True", "False"]
    );

});


test("Represents incomplete conditional drafts without inventing a branch", () => {

    const definition = makeGraph();

    delete definition.edges[1].branch;

    const graph = toEditorGraph(definition);

    assert.equal(
        graph.edges[1].sourceHandle,
        UNASSIGNED_BRANCH_HANDLE
    );

    assert.equal(
        graph.edges[1].label,
        "Unassigned"
    );

    assert.equal(
        definition.edges[1].branch,
        undefined
    );

});


test("Canvas data cannot mutate the original workflow", () => {

    const definition = makeGraph();

    const graph = toEditorGraph(definition);

    graph.nodes[0].position.x = 999;

    graph.nodes[0].data.workflowNode.label = "Changed";

    graph.edges[0].target = "yes";

    assert.equal(
        definition.nodes[0].position.x,
        0
    );

    assert.equal(
        definition.nodes[0].label,
        "Manual trigger"
    );

    assert.equal(
        definition.edges[0].target,
        "condition"
    );

});


test("Rejects structurally invalid graph definitions", () => {

    const definition = makeGraph();

    definition.edges[0].target = "missing";

    assert.throws(() =>
        toEditorGraph(definition)
    );

});