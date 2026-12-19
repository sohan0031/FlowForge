import {

    beforeEach,

    describe,

    expect,

    test,

    vi

} from "vitest";

import {

    render,

    screen

} from "@testing-library/react";

import userEvent from
    "@testing-library/user-event";

import { ApiError } from
    "../src/services/api.ts";

import type { WorkflowDetail } from
    "../src/features/workflows/workflow.types.ts";

import WorkflowValidationPanel from
    "../src/features/workflows/WorkflowValidationPanel";


const mocks = vi.hoisted(() => ({

    validate: vi.fn(),

    requestData: vi.fn(),

    requestNoContent: vi.fn()

}));


vi.mock(

    "../src/features/auth/auth.context.ts",

    () => ({

        useAuth: () => ({

            requestData: mocks.requestData,

            requestNoContent: mocks.requestNoContent

        })

    })

);


vi.mock(

    "../src/features/workflows/workflow.api.ts",

    () => ({

        createWorkflowApi: () => ({

            validate: mocks.validate

        })

    })

);


const workflow: WorkflowDetail = {

    id: "11111111-1111-4111-8111-111111111111",

    ownerId: "22222222-2222-4222-8222-222222222222",

    name: "Test workflow",

    description: null,

    status: "DRAFT",

    createdAt: "2026-12-17T10:00:00.000Z",
    version: 1,

    updatedAt: "2026-12-17T10:00:00.000Z",

    definition: {

        nodes: [],

        edges: []

    }

};


beforeEach(() => {

    mocks.validate.mockReset();

});


describe("WorkflowValidationPanel", () => {

    test("Displays initial validation state", () => {

        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        expect(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        ).toBeTruthy();


        expect(

            mocks.validate

        ).not.toHaveBeenCalled();

    });


    test("Displays successful validation results", async () => {

        mocks.validate.mockResolvedValue({

            valid: true,

            errors: []

        });


        const user = userEvent.setup();


        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        expect(

            await screen.findByText(
                /Validation passed/
            )

        ).toBeTruthy();


        expect(

            mocks.validate

        ).toHaveBeenCalledWith(

            workflow.id,

            expect.anything()

        );

    });


    test("Displays backend validation errors", async () => {

        mocks.validate.mockResolvedValue({

            valid: false,

            errors: [

                {

                    code: "INCOMPLETE_CONFIGURATION",

                    message:
                        "A workflow must contain at least one node.",

                    path: "nodes"

                }

            ]

        });


        const user = userEvent.setup();


        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        expect(

            await screen.findByText(
                "INCOMPLETE_CONFIGURATION"
            )

        ).toBeTruthy();


        expect(

            screen.getByText(
                "A workflow must contain at least one node."
            )

        ).toBeTruthy();


        expect(

            screen.getByText("Field: nodes")

        ).toBeTruthy();

    });


    test("Displays a safe message when validation fails", async () => {

        mocks.validate.mockRejectedValue(

            new Error("Internal database failure.")

        );


        const user = userEvent.setup();


        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        const alert =
            await screen.findByRole("alert");


        expect(alert.textContent).toContain(

            "Unable to validate the workflow."

        );


        expect(alert.textContent).not.toContain(

            "Internal database failure."

        );

    });


    test("Handles unavailable workflows", async () => {

        mocks.validate.mockRejectedValue(

            new ApiError(

                "Workflow not found.",

                404,

                "WORKFLOW_NOT_FOUND"

            )

        );


        const user = userEvent.setup();


        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        expect(

            await screen.findByText(
                "This workflow is no longer available."
            )

        ).toBeTruthy();

    });


    test("Prevents duplicate validation requests", async () => {

        mocks.validate.mockImplementation(

            () => new Promise<never>(() => {})

        );


        const user = userEvent.setup();


        render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        const loadingButton = screen.getByRole(

            "button",

            {
                name: "Validating..."
            }

        ) as HTMLButtonElement;


        expect(loadingButton.disabled).toBe(true);


        await user.click(loadingButton);


        expect(

            mocks.validate

        ).toHaveBeenCalledTimes(1);

    });


    test("Cancels validation when the component unmounts", async () => {

        mocks.validate.mockImplementation(

            () => new Promise<never>(() => {})

        );


        const user = userEvent.setup();


        const { unmount } = render(

            <WorkflowValidationPanel
                workflow={workflow}
            />

        );


        await user.click(

            screen.getByRole("button", {
                name: "Validate workflow"
            })

        );


        const signal =
            mocks.validate.mock.calls[0][1] as AbortSignal;


        expect(signal.aborted).toBe(false);


        unmount();


        expect(signal.aborted).toBe(true);

    });

});