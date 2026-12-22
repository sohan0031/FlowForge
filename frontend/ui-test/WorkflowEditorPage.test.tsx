import { expect, test, vi } from "vitest";

import { act, render, screen, waitFor } from "@testing-library/react";

import userEvent from "@testing-library/user-event";

import {
    createMemoryRouter, createRoutesFromElements, RouterProvider,
    Route,
    Link
} from "react-router";

import WorkflowEditorPage from
    "../src/pages/WorkflowEditorPage";

import { ApiError } from "../src/services/api.ts";

import { RequireAuth } from
    "../src/features/auth/AuthGuards";

import type {
    WorkflowDetail
} from "../src/features/workflows/workflow.types.ts";

import type { WorkflowCanvasProps } from "../src/features/workflows/editor/WorkflowCanvas";


const mocks = vi.hoisted(() => ({
    requestData: vi.fn(),
    requestNoContent: vi.fn(),
    authenticated: true
}));


vi.mock("../src/features/auth/auth.context.ts", () => ({

    useAuth: () => ({

        isAuthenticated: mocks.authenticated,

        user: mocks.authenticated
            ? { id: "22222222-2222-4222-8222-222222222222" }
            : null,

        requestData: mocks.requestData,

        requestNoContent: mocks.requestNoContent

    })

}));


// Canvas rendering is tested separately.
vi.mock("../src/features/workflows/editor/WorkflowCanvas", () => ({

    default: ({
        definition,
        onConnect,
        onSelectionChange
    }: WorkflowCanvasProps) => (

        <>

            <div>Canvas: {definition.nodes.length} nodes</div>

            <div>Canvas: {definition.edges.length} edges</div>


            <button type="button" onClick={() => {

                const [source, target] = definition.nodes;

                if (source && target) {

                    onConnect?.({
                        source: source.id,
                        target: target.id
                    });

                }

            }}>

                Test connect first two

            </button>


            <button type="button" onClick={() => {

                const [, source, target] = definition.nodes;

                if (source && target) {

                    onConnect?.({
                        source: source.id,
                        target: target.id
                    });

                }

            }}>

                Test connect second and third

            </button>


            <button type="button" onClick={() => {

                const node = definition.nodes[1];

                if (node) {

                    onSelectionChange?.("nodeIds", [{
                        type: "select",
                        id: node.id,
                        selected: true
                    }]);

                }

            }}>

                Test select second node

            </button>


            <button type="button" onClick={() => {

                const edge = definition.edges[0];

                if (edge) {

                    onSelectionChange?.("edgeIds", [{
                        type: "select",
                        id: edge.id,
                        selected: true
                    }]);

                }

            }}>

                Test select first edge

            </button>

        </>

    )

}));


const workflow: WorkflowDetail = {

    id: "11111111-1111-4111-8111-111111111111",

    ownerId: "22222222-2222-4222-8222-222222222222",

    name: "Editor test workflow",

    description: null,

    status: "DRAFT",

    version: 1,

    createdAt: "2026-12-17T10:00:00.000Z",

    updatedAt: "2026-12-17T10:00:00.000Z",

    definition: {

        nodes: [{

            id: "n1",

            type: "trigger",

            label: "Start",

            position: { x: 0, y: 0 },

            config: { mode: "manual" }

        }],

        edges: []

    }

};


function renderEditor() {
    const router = createMemoryRouter(createRoutesFromElements(
        <>
            <Route path="/workflows/:workflowId" element={<h1>Details</h1>} />
            <Route path="/" element={<Link to="/workflows">Home</Link>} />

                <Route element={<RequireAuth />}>

                    <Route
                        path="/workflows/:workflowId/editor"
                        element={<WorkflowEditorPage />}
                    />

                </Route>

                <Route
                    path="/login"
                    element={<h1>Login required</h1>}
                />

            </>
    ), { initialEntries: ["/", "/workflows/" + workflow.id + "/editor"] });
    render(<RouterProvider router={router} />);
    return router;
}


test("Loads a workflow through its authenticated API", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    expect(
        await screen.findByRole("heading", {
            name: workflow.name
        })
    ).toBeTruthy();

    expect(
        screen.getByText("Canvas: 1 nodes")
    ).toBeTruthy();

    expect(mocks.requestData).toHaveBeenCalledWith(

        `/api/workflows/${workflow.id}`,

        expect.any(Function),

        expect.objectContaining({
            method: "GET",
            signal: expect.any(AbortSignal)
        })

    );

});


test("Handles a failed load and retries", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()

        .mockRejectedValueOnce(
            new ApiError(
                "Not found",
                404,
                "WORKFLOW_NOT_FOUND"
            )
        )

        .mockImplementationOnce(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    expect(
        await screen.findByRole("alert")
    ).toBeTruthy();

    expect(
        screen.queryByText("Canvas: 1 nodes")
    ).toBeNull();

    await userEvent.click(
        screen.getByRole("button", {
            name: "Try again"
        })
    );

    expect(
        await screen.findByText("Canvas: 1 nodes")
    ).toBeTruthy();

    expect(mocks.requestData).toHaveBeenCalledTimes(2);

});


test("Prevents unauthenticated users from loading the editor", async () => {

    mocks.authenticated = false;

    mocks.requestData.mockReset();

    renderEditor();

    expect(
        await screen.findByRole("heading", {
            name: "Login required"
        })
    ).toBeTruthy();

    expect(mocks.requestData).not.toHaveBeenCalled();

});

test("Adds a node to the local draft without sending an update request", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    await screen.findByText("Canvas: 1 nodes");

    await userEvent.click(
        screen.getByRole("button", {
            name: "Add HTTP request"
        })
    );

    expect(
        await screen.findByText("Canvas: 2 nodes")
    ).toBeTruthy();

    expect(
        screen.getByText("Unsaved changes")
    ).toBeTruthy();

    expect(
        mocks.requestData
    ).toHaveBeenCalledTimes(1);

    expect(
        workflow.definition.nodes
    ).toHaveLength(1);

});


test("Disables adding a second manual trigger", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    const button = await screen.findByRole("button", {
        name: "Add Manual trigger"
    });

    expect(
        (button as HTMLButtonElement).disabled
    ).toBe(true);

});


test("Connects local nodes and rejects duplicate connections", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    const user = userEvent.setup();

    await screen.findByText("Canvas: 1 nodes");

    await user.click(
        screen.getByRole("button", {
            name: "Add HTTP request"
        })
    );

    const connect = screen.getByRole("button", {
        name: "Test connect first two"
    });

    await user.click(connect);

    expect(
        await screen.findByText("Canvas: 1 edges")
    ).toBeTruthy();


    await user.click(connect);

    expect(
        await screen.findByRole("alert")
    ).toBeTruthy();

    expect(
        screen.getByText("These nodes are already connected.")
    ).toBeTruthy();

    expect(
        screen.getByText("Canvas: 1 edges")
    ).toBeTruthy();

    expect(
        mocks.requestData
    ).toHaveBeenCalledTimes(1);

});


test("Deletes a selected node and all incident edges", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    const user = userEvent.setup();

    await screen.findByText("Canvas: 1 nodes");

    await user.click(
        screen.getByRole("button", {
            name: "Add HTTP request"
        })
    );

    await user.click(
        screen.getByRole("button", {
            name: "Add Output"
        })
    );

    await user.click(
        screen.getByRole("button", {
            name: "Test connect first two"
        })
    );

    await user.click(
        screen.getByRole("button", {
            name: "Test connect second and third"
        })
    );

    expect(
        screen.getByText("Canvas: 2 edges")
    ).toBeTruthy();


    await user.click(
        screen.getByRole("button", {
            name: "Test select second node"
        })
    );

    expect(
        screen.getByText("1 selected")
    ).toBeTruthy();


    await user.click(
        screen.getByRole("button", {
            name: "Delete selected"
        })
    );

    expect(
        screen.getByText("Canvas: 2 nodes")
    ).toBeTruthy();

    expect(
        screen.getByText("Canvas: 0 edges")
    ).toBeTruthy();

    expect(
        screen.getByText("0 selected")
    ).toBeTruthy();

    expect(
        mocks.requestData
    ).toHaveBeenCalledTimes(1);

});


test("Deletes a selected edge without deleting its nodes", async () => {

    mocks.authenticated = true;

    mocks.requestData.mockReset()
        .mockImplementation(
            async (_path, decode) => decode(workflow)
        );

    renderEditor();

    const user = userEvent.setup();

    await screen.findByText("Canvas: 1 nodes");

    await user.click(
        screen.getByRole("button", {
            name: "Add HTTP request"
        })
    );

    await user.click(
        screen.getByRole("button", {
            name: "Test connect first two"
        })
    );

    await user.click(
        screen.getByRole("button", {
            name: "Test select first edge"
        })
    );

    expect(
        screen.getByText("1 selected")
    ).toBeTruthy();


    await user.click(
        screen.getByRole("button", {
            name: "Delete selected"
        })
    );

    expect(
        screen.getByText("Canvas: 2 nodes")
    ).toBeTruthy();

    expect(
        screen.getByText("Canvas: 0 edges")
    ).toBeTruthy();

    expect(
        mocks.requestData
    ).toHaveBeenCalledTimes(1);

});
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => userEvent.click(button(name));

async function openDraft() {
    mocks.authenticated = true;
    let server = { ...workflow, description: "Retain this" };
    mocks.requestData.mockReset().mockImplementation((_path, decode, options) => {
        if (options.method === "PUT") {
            server = { ...server, definition: options.body.definition, version: server.version + 1 };
        }
        return decode(options.method === "POST" ? { valid: true, errors: [] } : server);
    });
    const router = renderEditor();
    await screen.findByText("Canvas: 1 nodes");
    return router;
}

test("Selection is transient and reverting to the saved graph clears protection", async () => {
    await openDraft();
    expect(button("Save workflow").disabled).toBe(true);
    await click("Add Output");
    await click("Save workflow");
    await click("Test select second node");
    expect(button("Save workflow").disabled).toBe(true);
    const field = screen.getByLabelText("Output message");
    await userEvent.type(field, "Draft");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await click("Delete selected");
    await click("Cancel");
    expect(screen.getByDisplayValue("Draft")).toBe(field);
    await click("Apply changes");
    await userEvent.clear(field);
    await click("Apply changes");
    expect(button("Save workflow").disabled).toBe(true);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
});

test("Saves an incomplete draft once and retains edits made during PUT for the next version", async () => {
    await openDraft();
    await click("Add HTTP request");
    let finish!: () => void;
    mocks.requestData.mockImplementationOnce((_path, decode, options) =>
        new Promise(resolve => {
            finish = () => resolve(decode({ ...workflow, description: "Retain this",
                definition: options.body.definition, version: 2 }));
        }));
    await click("Save workflow");
    await click("Save workflow");
    expect(mocks.requestData).toHaveBeenCalledTimes(2);
    const request = mocks.requestData.mock.calls[1][2];
    expect(request.method).toBe("PUT");
    expect(request.body).toMatchObject({ name: workflow.name, description: "Retain this", expectedVersion: 1 });
    expect(request.body.definition.nodes).toHaveLength(2);
    await click("Add Output");
    await act(async () => finish());
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    mocks.requestData.mockImplementationOnce((_path, decode, options) =>
        decode({ ...workflow, definition: options.body.definition, version: 3 }));
    await click("Save workflow");
    expect(mocks.requestData.mock.calls[2][2].body.expectedVersion).toBe(2);
    expect(mocks.requestData.mock.calls[2][2].body.definition.nodes).toHaveLength(3);
    expect(await screen.findByText(/Saved v3/)).toBeTruthy();
});

test("Rejects invalid pending fields, then applies valid fields before saving", async () => {
    await openDraft();
    await click("Add HTTP request");
    await click("Test select second node");
    const url = screen.getByLabelText("Request URL");
    await userEvent.type(url, "https://example.com");
    await click("Save workflow");
    await click("Apply and continue");
    expect(screen.getByRole("alert").textContent).toContain("approved");
    expect(screen.getByDisplayValue("https://example.com")).toBe(url);
    expect(mocks.requestData).toHaveBeenCalledTimes(1);
    await userEvent.clear(url);
    await userEvent.type(url, "https://dummyjson.com/products/1");
    await click("Save workflow");
    await click("Apply and continue");
    expect(mocks.requestData.mock.calls[1][2].body.definition.nodes[1].config.url)
        .toBe("https://dummyjson.com/products/1");
});

test("Conflicts retain edits until an explicit reload succeeds", async () => {
    await openDraft();
    await click("Add Output");
    mocks.requestData.mockRejectedValueOnce(new ApiError("Conflict", 409, "WORKFLOW_VERSION_CONFLICT"));
    await click("Save workflow");
    await click("Keep editing");
    expect(button("Save workflow").disabled).toBe(true);
    await click("Test select second node");
    await userEvent.type(screen.getByLabelText("Output message"), "Pending");
    await click("Reload latest version");
    await click("Cancel");
    expect(screen.getByDisplayValue("Pending")).toBeTruthy();
    expect(mocks.requestData).toHaveBeenCalledTimes(2);
    await click("Reload latest version");
    mocks.requestData.mockImplementationOnce((_path, decode) => decode({ ...workflow, version: 4, name: "Latest" }));
    await click("Discard and reload");
    expect(await screen.findByText("Latest")).toBeTruthy();
    expect(screen.getByText("Canvas: 1 nodes")).toBeTruthy();
    expect(screen.getByText(/Saved v4/)).toBeTruthy();
});

test("Save and leave retains work on failure, then retries before navigating", async () => {
    await openDraft();
    await click("Add Output");
    const back = () => userEvent.click(screen.getByRole("link", { name: "Back to workflow details" }));
    await back();
    mocks.requestData.mockRejectedValueOnce(new Error("offline"));
    await click("Save and leave");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Canvas: 2 nodes")).toBeTruthy();
    await back();
    await click("Save and leave");
    expect(await screen.findByText("Details")).toBeTruthy();
});

test("Back navigation with pending fields can be cancelled or discarded", async () => {
    const router = await openDraft();
    await click("Add Output");
    await click("Save workflow");
    await click("Test select second node");
    await userEvent.type(screen.getByLabelText("Output message"), "Unsaved");
    await act(() => router.navigate(-1));
    await click("Cancel");
    expect(screen.getByDisplayValue("Unsaved")).toBeTruthy();
    await act(() => router.navigate(-1));
    await click("Discard and leave");
    expect(await screen.findByText("Home")).toBeTruthy();
});

test("Validation handles HTTP success with issues and hides stale results after edits", async () => {
    await openDraft();
    mocks.requestData.mockImplementationOnce((_path, decode) => decode({
        valid: false, errors: [{ code: "INVALID_OUT_DEGREE", nodeId: "n1", message: "Missing connection" }]
    }));
    await click("Validate workflow");
    expect(await screen.findByText(/Missing connection/)).toBeTruthy();
    await click("Locate Start");
    screen.getByRole("complementary", {name:"Node configuration"});
    await click("Close inspector");
    await click("Add Output");
    expect(screen.queryByText(/Missing connection/)).toBeNull();
    await click("Save and validate");
    expect(await screen.findByText(/Workflow is ready/)).toBeTruthy();
    expect(mocks.requestData.mock.calls.slice(-3).map(call => call[2].method)).toEqual(["PUT", "POST", "GET"]);
    let reply!: () => void;
    mocks.requestData.mockImplementationOnce(() => new Promise(resolve => {
        reply = () => resolve({ valid: true, errors: [] });
    }));
    await click("Validate workflow");
    await click("Add HTTP request");
    await act(async () => reply());
    await waitFor(() => expect(button("Save and validate").disabled).toBe(false));
    expect(screen.queryByText(/Workflow is ready/)).toBeNull();
});

test("A remote change during validation invalidates the response", async () => {
    await openDraft();
    mocks.requestData.mockResolvedValueOnce({ valid: true, errors: [] })
        .mockImplementationOnce((_path, decode) => decode({ ...workflow, version: 2 }));
    await click("Validate workflow");
    expect(await screen.findByText(/newer server version/)).toBeTruthy();
    expect(screen.queryByText(/Workflow is ready/)).toBeNull();
});

test("Expiry or a malformed save response never advances the local baseline", async () => {
    await openDraft();
    await click("Add Output");
    mocks.requestData.mockImplementationOnce((_path, decode) => decode({ ...workflow, version: 2 }));
    await click("Save workflow");
    expect(await screen.findByText(/Saving failed/)).toBeTruthy();
    mocks.requestData.mockRejectedValueOnce(new ApiError("Expired", 401, "UNAUTHORIZED"));
    await click("Save workflow");
    expect(await screen.findByText(/Session expired/)).toBeTruthy();
    expect(screen.getByText(/Saved v1/)).toBeTruthy();
    expect(screen.getByText("Canvas: 2 nodes")).toBeTruthy();
});

test("Keeps pending fields when reload fails and blocks blind conflict retries", async () => {
    await openDraft();
    await click("Add Output");
    mocks.requestData.mockRejectedValueOnce(new ApiError("Conflict", 409, "WORKFLOW_VERSION_CONFLICT"));
    await click("Save workflow");
    await click("Test select second node");
    await userEvent.type(screen.getByLabelText("Output message"), "Keep me");
    await click("Reload latest version");
    mocks.requestData.mockRejectedValueOnce(new ApiError("Gone", 404, "WORKFLOW_NOT_FOUND"));
    await click("Discard and reload");
    expect(await screen.findByText(/deleted or access denied/)).toBeTruthy();
    expect(screen.getByDisplayValue("Keep me")).toBeTruthy();
    expect(button("Save workflow").disabled).toBe(true);
});

test("Keyboard controls preserve branch choices and protect pending edits when selecting", async () => {
    await openDraft();
    for (const name of ["Condition", "Output", "Output"]) await click("Add " + name);
    const choose = screen.getByRole("combobox", { name: "Choose element" });
    await userEvent.selectOptions(choose, "2. Condition");
    await userEvent.type(screen.getByLabelText("Field name"), "stock");
    await userEvent.selectOptions(choose, "3. Output");
    await click("Cancel");
    expect(screen.getByDisplayValue("stock")).toBeTruthy();
    await userEvent.selectOptions(choose, "3. Output");
    await click("Discard and continue");
    await userEvent.selectOptions(choose, "2. Condition");
    expect(screen.getByLabelText<HTMLInputElement>("Field name").value).toBe("");
    for (const [branch, target] of [["true", "3. Output"], ["false", "4. Output"]]) {
        await userEvent.selectOptions(screen.getByRole("combobox", { name: "Branch" }), branch);
        await userEvent.selectOptions(screen.getByRole("combobox", { name: "Connect to" }), target);
        await click("Connect");
    }
    await click("Save workflow");
    const { nodes, edges } = mocks.requestData.mock.calls[1][2].body.definition;
    expect(edges).toMatchObject([
        { source: nodes[1].id, target: nodes[2].id, branch: "true" },
        { source: nodes[1].id, target: nodes[3].id, branch: "false" }
    ]);
});

test("Leaving during validation aborts it without fetching a stale revision", async () => {
    await openDraft();
    let finish!: () => void;
    mocks.requestData.mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve({ valid: true, errors: [] });
    }));
    await click("Validate workflow");
    await userEvent.click(screen.getByRole("link", { name: "Back to workflow details" }));
    expect(await screen.findByText("Details")).toBeTruthy();
    expect(mocks.requestData.mock.calls[1][2].signal.aborted).toBe(true);
    await act(async () => finish());
    expect(mocks.requestData).toHaveBeenCalledTimes(2);
});

test("Runs a clean supported workflow once and links to its persisted execution", async () => {
    mocks.authenticated = true;
    const ready: WorkflowDetail = { ...workflow, status: "READY", definition: {
        nodes: [...workflow.definition.nodes, {
            id: "out", type: "output", label: "Output", position: { x: 1, y: 0 }, config: { message: "Done" }
        }], edges: [{ id: "e", source: "n1", target: "out" }]
    } };
    mocks.requestData.mockReset().mockImplementationOnce((_path, decode) => decode(ready));
    renderEditor();
    const control = await screen.findByRole<HTMLButtonElement>("button", { name: "Run saved workflow" });
    let finish!: () => void;
    const id = "33333333-3333-4333-8333-333333333333";
    mocks.requestData.mockImplementationOnce((_path, decode) => new Promise(resolve => {
        finish = () => resolve(decode({ id, workflowId: workflow.id, status: "COMPLETED",
            createdAt: workflow.createdAt, startedAt: workflow.createdAt, completedAt: workflow.createdAt,
            output: { message: "Done" }, error: null,
            progress: { completedNodes: 2, failedNodes: 0, skippedNodes: 0, totalNodes: 2 } }));
    }));
    await userEvent.click(control);
    expect(button("Running…").disabled).toBe(true);
    await userEvent.click(button("Running…"));
    expect(mocks.requestData).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    expect(screen.getByRole("link", { name: "View execution" }).getAttribute("href")).toBe("/executions/" + id);
    await click("Add HTTP request");
    expect(button("Run saved workflow").disabled).toBe(true);
});

test("Runs a READY five-type graph and accepts a terminal result with skipped branches", async () => {
    mocks.authenticated = true;
    const position = { x: 0, y: 0 };
    const ready: WorkflowDetail = { ...workflow, status: "READY", definition: {
        nodes: [...workflow.definition.nodes,
            { id: "http", type: "http", label: "Fetch", position, config: { method: "GET", url: "https://dummyjson.com/products/1", timeoutMs: 1000 } },
            { id: "select", type: "transform", label: "Select", position, config: { operation: "select", fields: ["stock"] } },
            { id: "check", type: "condition", label: "Check", position, config: { field: "stock", operator: "lt", value: 10 } },
            { id: "low", type: "output", label: "Low", position, config: { message: "Restock" } },
            { id: "high", type: "output", label: "High", position, config: { message: "Stock OK" } }
        ], edges: [
            { id: "a", source: "n1", target: "http" }, { id: "b", source: "http", target: "select" },
            { id: "c", source: "select", target: "check" }, { id: "d", source: "check", target: "low", branch: "true" },
            { id: "e", source: "check", target: "high", branch: "false" }
        ]
    } };
    const id = "33333333-3333-4333-8333-333333333333";
    mocks.requestData.mockReset().mockImplementationOnce((_path, decode) => decode(ready))
        .mockImplementationOnce((_path, decode) => decode({ id, workflowId: workflow.id, status: "COMPLETED",
            createdAt: workflow.createdAt, startedAt: workflow.createdAt, completedAt: workflow.createdAt,
            output: { message: "Restock", data: { stock: 5 } }, error: null,
            progress: { completedNodes: 5, failedNodes: 0, skippedNodes: 1, totalNodes: 6 } }));
    renderEditor();
    const control = await screen.findByRole<HTMLButtonElement>("button", { name: "Run saved workflow" });
    expect(control.disabled).toBe(false);
    await userEvent.click(control);
    expect(await screen.findByRole("link", { name: "View execution" })).toHaveProperty("href", expect.stringContaining("/executions/" + id));
    expect(mocks.requestData.mock.calls[1][0]).toBe("/api/workflows/" + workflow.id + "/execute");
});

test("Minimize keeps unapplied fields and closing requires a decision", async () => {
    await openDraft();
    await click("Add Output");
    await click("Test select second node");
    await userEvent.type(screen.getByLabelText("Output message"), "Keep");
    await click("Minimize inspector");
    expect(screen.queryByLabelText("Output message")).toBeNull();
    await click("Open inspector");
    expect(screen.getByDisplayValue("Keep")).toBeTruthy();
    await click("Close inspector");
    await click("Cancel");
    expect(screen.getByDisplayValue("Keep")).toBeTruthy();
    await click("Close inspector");
    await click("Apply and continue");
    expect(screen.queryByLabelText("Output message")).toBeNull();
    await click("Save workflow");
    expect(mocks.requestData.mock.calls[1][2].body.definition.nodes[1].config.message).toBe("Keep");
});

test("The secondary toolbar supports keyboard disclosure and Escape", async () => {
    await openDraft();
    const more = button("More workflow actions");
    more.focus();
    await userEvent.keyboard("{Enter}");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link",{name:"Execution history"}).getAttribute("href")).toContain(workflow.id);
    await userEvent.keyboard("{Escape}");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
});
