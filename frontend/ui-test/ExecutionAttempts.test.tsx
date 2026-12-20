import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ExecutionAttempts from "../src/features/executions/ExecutionAttempts";
import type { ExecutionDetail } from "../src/features/executions/execution.types";

const retry = vi.hoisted(() => vi.fn());
vi.mock("../src/features/auth/auth.context.ts", () => ({ useAuth: () => ({ requestData: vi.fn() }) }));
vi.mock("../src/features/executions/execution.api.ts", () => ({ createExecutionApi: () => ({ retry }) }));

const failed: ExecutionDetail = {
    id: "parent", workflowId: "workflow", status: "FAILED", output: null, error: null,
    createdAt: "", startedAt: null, completedAt: null,
    progress: { completedNodes: 1, failedNodes: 1, skippedNodes: 1, totalNodes: 3 },
    reliability: { generation: 1, maxAttempts: 3, retryAt: null, canRetry: true, retryId: null, retryOf: null,
        attempts: [{ generation: 1, nodeId: "http", startedAt: "", endedAt: "", failure: "HTTP_TIMEOUT", delayMs: null }] }
};

function show(execution = failed) {
    return render(<MemoryRouter><ExecutionAttempts execution={execution} /></MemoryRouter>);
}

describe("Retry controls", () => {
    test("Submits once and replaces the action with a link to the child", async () => {
        let finish!: (result: { id: string }) => void;
        retry.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        show();
        const button = screen.getByRole("button", { name: "Retry from checkpoint" });
        fireEvent.click(button);
        fireEvent.click(button);
        expect(retry).toHaveBeenCalledTimes(1);
        await act(async () => { finish({ id: "child" }); });
        expect(screen.getByText("View retry").getAttribute("href")).toBe("/executions/child");
        expect(screen.queryByRole("button")).toBeNull();
    });

    test("An uncertain outcome warns without offering replay", () => {
        const execution = structuredClone(failed);
        execution.reliability!.canRetry = false;
        execution.reliability!.attempts[0]!.failure = "EXTERNAL_OUTCOME_UNKNOWN";
        show(execution);
        expect(screen.getByRole("alert").textContent).toMatch(/External outcome unknown/);
        expect(screen.queryByRole("button")).toBeNull();
    });

    test("Cancels the request on navigation", () => {
        retry.mockReturnValueOnce(new Promise(() => {}));
        const view = show();
        fireEvent.click(screen.getByRole("button"));
        const signal = retry.mock.calls.at(-1)![2] as AbortSignal;
        view.unmount();
        expect(signal.aborted).toBe(true);
    });
});
