import { expect, test, vi } from "vitest";

import {
    render,
    screen
} from "@testing-library/react";

import userEvent from "@testing-library/user-event";

import {
    MemoryRouter,
    Routes,
    Route
} from "react-router";

import { ApiError } from "../src/services/api.ts";

import type { WorkflowDetail } from
    "../src/features/workflows/workflow.types.ts";

import WorkflowDetailsPage from
    "../src/pages/WorkflowDetailsPage";


const mocks = vi.hoisted(() => ({

    requestData: vi.fn(),

    requestNoContent: vi.fn()

}));


vi.mock("../src/features/auth/auth.context.ts", () => ({

    useAuth: () => ({

        user: {
            id: "22222222-2222-4222-8222-222222222222"
        },

        requestData: mocks.requestData,

        requestNoContent: mocks.requestNoContent

    })

}));


const initial: WorkflowDetail = {

    id: "11111111-1111-4111-8111-111111111111",

    ownerId: "22222222-2222-4222-8222-222222222222",

    name: "Original workflow",

    description: null,

    status: "DRAFT",

    version: 1,

    createdAt: "2026-12-17T10:00:00.000Z",

    updatedAt: "2026-12-17T10:00:00.000Z",

    definition: {
        nodes: [],
        edges: []
    }

};


test("Preserves edits on conflict and saves only after explicitly reloading", async () => {

    const latest: WorkflowDetail = {

        ...initial,

        name: "Newer workflow",

        version: 2,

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


    const saved: WorkflowDetail = {

        ...latest,

        name: "Final workflow",

        version: 3

    };


    mocks.requestData.mockReset()

        .mockImplementationOnce(
            async (_path, decode) => decode(initial)
        )

        .mockRejectedValueOnce(

            new ApiError(

                "Workflow has changed.",

                409,

                "WORKFLOW_VERSION_CONFLICT"

            )

        )

        .mockImplementationOnce(
            async (_path, decode) => decode(latest)
        )

        .mockImplementationOnce(
            async (_path, decode) => decode(saved)
        );


    const user = userEvent.setup();


    render(

        <MemoryRouter
            initialEntries={[`/workflows/${initial.id}`]}
        >

            <Routes>

                <Route
                    path="/workflows/:workflowId"
                    element={<WorkflowDetailsPage />}
                />

            </Routes>

        </MemoryRouter>

    );


    await screen.findByRole("heading", {
        name: "Original workflow"
    });


    const nameInput = screen.getByRole("textbox", {

        name: "Workflow name"

    }) as HTMLInputElement;


    await user.clear(nameInput);

    await user.type(nameInput, "Unsaved stale edit");

    await user.click(
        screen.getByRole("button", {
            name: "Save changes"
        })
    );


    const reload = await screen.findByRole("button", {

        name: "Reload and discard edits"

    });


    expect(nameInput.value).toBe("Unsaved stale edit");

    expect(nameInput.disabled).toBe(true);

    expect(
        screen.queryByRole("button", {
            name: "Save changes"
        })
    ).toBeNull();


    expect(mocks.requestData).toHaveBeenCalledTimes(2);

    expect(
        mocks.requestData.mock.calls[1]?.[2]
    ).toMatchObject({

        method: "PUT",

        body: {

            name: "Unsaved stale edit",

            definition: initial.definition,

            expectedVersion: 1

        }

    });


    await user.click(reload);

    await screen.findByRole("heading", {
        name: "Newer workflow"
    });


    const reloadedInput = screen.getByRole("textbox", {

        name: "Workflow name"

    }) as HTMLInputElement;


    expect(reloadedInput.value).toBe("Newer workflow");

    expect(reloadedInput.disabled).toBe(false);


    await user.clear(reloadedInput);

    await user.type(reloadedInput, "Final workflow");

    await user.click(
        screen.getByRole("button", {
            name: "Save changes"
        })
    );


    await screen.findByRole("heading", {
        name: "Final workflow"
    });


    expect(mocks.requestData).toHaveBeenCalledTimes(4);

    expect(
        mocks.requestData.mock.calls[3]?.[2]
    ).toMatchObject({

        method: "PUT",

        body: {

            name: "Final workflow",

            definition: latest.definition,

            expectedVersion: 2

        }

    });


    expect(
        screen.getByText(
            "Workflow details saved successfully."
        )
    ).toBeTruthy();

});