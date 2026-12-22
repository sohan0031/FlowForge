import {
    afterEach,
    beforeEach,
    expect,
    test,
    vi
} from "vitest";

import { render, screen } from "@testing-library/react";

import WorkflowCanvas from
    "../src/features/workflows/editor/WorkflowCanvas";

import {
    createDraftNode
} from "../src/features/workflows/editor/editor.model.ts";


beforeEach(() => {

    vi.stubGlobal("ResizeObserver", class {
        observe() {}
        unobserve() {}
        disconnect() {}
    });

});

afterEach(() => vi.unstubAllGlobals());


test("Displays an empty workflow", () => {

    render(
        <WorkflowCanvas
            definition={{
                nodes: [],
                edges: []
            }}
        />
    );

    expect(
        screen.getByText("No nodes yet")
    ).toBeTruthy();

});


test("Displays all five node types and condition ports", () => {

    render(

        <WorkflowCanvas definition={{

            nodes: [

                createDraftNode(
                    "trigger",
                    { x: 0, y: 0 },
                    "trigger"
                ),

                createDraftNode(
                    "http",
                    { x: 250, y: 0 },
                    "http"
                ),

                createDraftNode(
                    "transform",
                    { x: 500, y: 0 },
                    "transform"
                ),

                createDraftNode(
                    "condition",
                    { x: 750, y: 0 },
                    "condition"
                ),

                createDraftNode(
                    "output",
                    { x: 1000, y: 0 },
                    "output"
                )

            ],

            edges: []

        }} />

    );

    expect(screen.getAllByText("Manual trigger")).toHaveLength(2);
    expect(screen.getAllByText("HTTP request")).toHaveLength(2);
    expect(screen.getAllByText("Data transform")).toHaveLength(2);
    expect(screen.getAllByText("Condition")).toHaveLength(2);
    expect(screen.getAllByText("Output")).toHaveLength(2);

    expect(screen.getByText("True")).toBeTruthy();
    expect(screen.getByText("False")).toBeTruthy();

});
test("Layout only moves nodes after an explicit action and remains keyboard accessible", () => {
    const onMoveNodes = vi.fn();
    render(<WorkflowCanvas definition={{nodes:[createDraftNode("trigger",{x:42,y:5},"a")],edges:[]}}
        onMoveNodes={onMoveNodes} />);
    expect(onMoveNodes).not.toHaveBeenCalled();
    const action = screen.getByRole("button",{name:"Auto layout"});
    action.focus();
    expect(document.activeElement).toBe(action);
    action.click();
    expect(onMoveNodes).toHaveBeenCalledWith([{id:"a",position:{x:0,y:-84}}]);
    for (const name of ["Zoom in","Zoom out","Fit view"]) screen.getByRole("button",{name});
});
