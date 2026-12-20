import {

    beforeEach,

    describe,

    expect,

    test,

    vi

} from "vitest";

import {

    act,
    render,

    screen,

    waitFor

} from "@testing-library/react";

import userEvent from
    "@testing-library/user-event";

import { MemoryRouter } from "react-router";

import { ApiError } from "../src/services/api.ts";

import type {

    ExecutionPage,

    ExecutionSummary

} from "../src/features/executions/execution.types.ts";

import ExecutionHistoryList from
    "../src/features/executions/ExecutionHistoryList";


const mocks = vi.hoisted(() => ({

    list: vi.fn(),

    requestData: vi.fn()

}));


vi.mock(

    "../src/features/auth/auth.context.ts",

    () => ({

        useAuth: () => ({

            requestData: mocks.requestData

        })

    })

);


vi.mock(

    "../src/features/executions/execution.api.ts",

    () => ({

        createExecutionApi: () => ({

            list: mocks.list

        })

    })

);


const WORKFLOW_ID =
    "11111111-1111-4111-8111-111111111111";

const FIRST_EXECUTION_ID =
    "22222222-2222-4222-8222-222222222222";

const SECOND_EXECUTION_ID =
    "33333333-3333-4333-8333-333333333333";


const firstExecution: ExecutionSummary = {

    id: FIRST_EXECUTION_ID,

    workflowId: WORKFLOW_ID,

    status: "COMPLETED",

    createdAt: "2026-12-17T10:00:00.000Z",

    startedAt: "2026-12-17T10:00:01.000Z",

    completedAt: "2026-12-17T10:00:02.000Z"

};


const secondExecution: ExecutionSummary = {

    ...firstExecution,

    id: SECOND_EXECUTION_ID,

    status: "FAILED"

};


const emptyPage: ExecutionPage = {

    items: [],

    nextCursor: null

};


function renderHistory() {

    return render(

        <MemoryRouter>

            <ExecutionHistoryList
                workflowId={WORKFLOW_ID}
            />

        </MemoryRouter>

    );

}


beforeEach(() => {

    mocks.list.mockReset();

});


describe("ExecutionHistoryList", () => {

    test("Displays the loading state", () => {

        mocks.list.mockImplementation(

            () => new Promise<never>(() => {})

        );


        renderHistory();


        expect(

            screen.getByText("Loading executions...")

        ).toBeTruthy();

    });


    test("Displays an empty execution history", async () => {

        mocks.list.mockResolvedValue(emptyPage);


        renderHistory();


        expect(

            await screen.findByText("No executions yet")

        ).toBeTruthy();

    });


    test("Displays execution records and details links", async () => {

        mocks.list.mockResolvedValue({

            items: [

                firstExecution,

                secondExecution

            ],

            nextCursor: null

        });


        renderHistory();


        const firstLink = await screen.findByRole(

            "link",

            {
                name: `View execution ${FIRST_EXECUTION_ID}`
            }

        );


        const secondLink = screen.getByRole(

            "link",

            {
                name: `View execution ${SECOND_EXECUTION_ID}`
            }

        );


        expect(

            firstLink.getAttribute("href")

        ).toBe(

            `/executions/${FIRST_EXECUTION_ID}`

        );


        expect(

            secondLink.getAttribute("href")

        ).toBe(

            `/executions/${SECOND_EXECUTION_ID}`

        );


        expect(

            screen.getByText("COMPLETED")

        ).toBeTruthy();


        expect(

            screen.getByText("FAILED")

        ).toBeTruthy();

    });


    test("Requests executions using the selected status filter", async () => {

        mocks.list.mockResolvedValueOnce({

            items: [firstExecution],

            nextCursor: null

        });


        mocks.list.mockResolvedValueOnce(emptyPage);


        const user = userEvent.setup();


        renderHistory();


        await screen.findByText("COMPLETED");


        await user.selectOptions(

            screen.getByRole("combobox", {
                name: "Status"
            }),

            "FAILED"

        );


        expect(

            await screen.findByText(
                "No matching executions"
            )

        ).toBeTruthy();


        expect(

            mocks.list

        ).toHaveBeenLastCalledWith(

            WORKFLOW_ID,

            {

                limit: 20,

                status: "FAILED"

            },

            expect.anything()

        );

    });


    test("Supports forward and backward cursor pagination", async () => {

        const firstPage: ExecutionPage = {

            items: [firstExecution],

            nextCursor: "next-page-cursor"

        };


        const secondPage: ExecutionPage = {

            items: [secondExecution],

            nextCursor: null

        };


        mocks.list

            .mockResolvedValueOnce(firstPage)

            .mockResolvedValueOnce(secondPage)

            .mockResolvedValueOnce(firstPage);


        const user = userEvent.setup();


        renderHistory();


        await screen.findByText("COMPLETED");


        await user.click(

            screen.getByRole("button", {
                name: "Next"
            })

        );


        await screen.findByText("FAILED");


        expect(

            mocks.list

        ).toHaveBeenLastCalledWith(

            WORKFLOW_ID,

            {

                limit: 20,

                cursor: "next-page-cursor"

            },

            expect.anything()

        );


        await user.click(

            screen.getByRole("button", {
                name: "Previous"
            })

        );


        await screen.findByText("COMPLETED");


        expect(

            mocks.list

        ).toHaveBeenLastCalledWith(

            WORKFLOW_ID,

            {

                limit: 20

            },

            expect.anything()

        );

    });


    test("Displays request failures and supports retry", async () => {

        mocks.list.mockRejectedValueOnce(

            new Error("Internal failure.")

        );


        mocks.list.mockResolvedValueOnce(emptyPage);


        const user = userEvent.setup();


        renderHistory();


        const alert =
            await screen.findByRole("alert");


        expect(alert.textContent).toContain(

            "Unable to load execution history."

        );


        expect(alert.textContent).not.toContain(

            "Internal failure."

        );


        await user.click(

            screen.getByRole("button", {
                name: "Retry"
            })

        );


        expect(

            await screen.findByText("No executions yet")

        ).toBeTruthy();

    });


    test("Handles unavailable workflows", async () => {

        mocks.list.mockRejectedValue(

            new ApiError(

                "Workflow not found.",

                404,

                "WORKFLOW_NOT_FOUND"

            )

        );


        renderHistory();


        expect(

            await screen.findByText(
                "This workflow is no longer available."
            )

        ).toBeTruthy();

    });


    test("Polls active history serially and stops after completion", async () => {
        vi.useFakeTimers();
        try {
            let finish!: (value: ExecutionPage) => void;
            const pending = new Promise<ExecutionPage>(resolve => { finish = resolve; });
            mocks.list.mockResolvedValueOnce({ items: [{ ...firstExecution, status: "PENDING" }], nextCursor: null })
                .mockReturnValueOnce(pending);
            await act(async () => { renderHistory(); });
            await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
            expect(mocks.list).toHaveBeenCalledTimes(2);
            await act(async () => { finish({ items: [{ ...firstExecution, status: "COMPLETED" }], nextCursor: null }); });
            await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
            expect(mocks.list).toHaveBeenCalledTimes(2);
        } finally { vi.useRealTimers(); }
    });

    test("Cancels scheduled refresh on unmount", async () => {
        vi.useFakeTimers();
        try {
            mocks.list.mockResolvedValue({ items: [{ ...firstExecution, status: "RUNNING" }], nextCursor: null });
            let dispose!: () => void;
            await act(async () => { dispose = renderHistory().unmount; });
            dispose();
            await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
            expect(mocks.list).toHaveBeenCalledTimes(1);
        } finally { vi.useRealTimers(); }
    });

    test("Cancels pending requests when unmounted", async () => {

        mocks.list.mockImplementation(

            () => new Promise<never>(() => {})

        );


        const { unmount } = renderHistory();


        await waitFor(() => {

            expect(mocks.list).toHaveBeenCalled();

        });


        const signal =
            mocks.list.mock.calls[0][2] as AbortSignal;


        expect(signal.aborted).toBe(false);


        unmount();


        expect(signal.aborted).toBe(true);

    });

});