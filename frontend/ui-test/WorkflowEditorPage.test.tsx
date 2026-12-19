import { expect, test, vi } from "vitest";

import { render, screen } from "@testing-library/react";

import userEvent from "@testing-library/user-event";

import {
    MemoryRouter,
    Route,
    Routes
} from "react-router";

import WorkflowEditorPage from
    "../src/pages/WorkflowEditorPage";

import { ApiError } from "../src/services/api.ts";

import { RequireAuth } from
    "../src/features/auth/AuthGuards";

import type {
    WorkflowDetail
} from "../src/features/workflows/workflow.types.ts";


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
        definition
    }: { definition: WorkflowDetail["definition"] }) => (

        <div>
            Canvas: {definition.nodes.length} nodes
        </div>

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

    return render(

        <MemoryRouter
            initialEntries={[
                `/workflows/${workflow.id}/editor`
            ]}
        >

            <Routes>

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

            </Routes>

        </MemoryRouter>

    );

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