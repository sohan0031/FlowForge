import { beforeEach, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import TriggerManager from "../src/features/workflows/editor/TriggerManager";

const requestData = vi.hoisted(() => vi.fn());
vi.mock("../src/features/auth/auth.context.ts", () => ({ useAuth: () => ({ requestData }) }));

const initial = { version: 0, webhookEnabled: false, schedule: null };
beforeEach(() => {
    requestData.mockReset();
    requestData.mockImplementationOnce(async (_path, decode) => decode(initial));
});

async function open() {
    render(<TriggerManager id="workflow" ready />);
    fireEvent.click(screen.getByText("Automatic triggers"));
    await screen.findByText("Enable webhook");
}

test("Signing key appears once and closing the panel clears it", async () => {
    const secret = "a".repeat(43);
    await open();
    requestData.mockImplementationOnce(async (_path, decode) => decode({
        version: 1, webhookEnabled: true, schedule: null, secret
    }));
    fireEvent.click(screen.getByText("Enable webhook"));
    expect(await screen.findByText(secret)).toBeTruthy();
    expect(requestData.mock.calls[1][2].body).toEqual({ action: "enable", version: 0 });
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(secret);
    fireEvent.click(screen.getByText("Automatic triggers"));
    expect(screen.queryByText(secret)).toBeNull();
});

test("Rejects a fast expression and submits a valid schedule with the selected zone", async () => {
    await open();
    const expression = screen.getByLabelText("Schedule expression");
    fireEvent.change(expression, { target: { value: "* * * * *" } });
    fireEvent.click(screen.getByText("Save and enable schedule"));
    expect(screen.getByRole("alert").textContent).toMatch(/schedule format/);
    expect(requestData).toHaveBeenCalledTimes(1);
    const schedule = { expression: "*/10 * * * *", zone: "Asia/Kolkata" };
    fireEvent.change(expression, { target: { value: schedule.expression } });
    fireEvent.change(screen.getByLabelText("IANA time zone"), { target: { value: schedule.zone } });
    requestData.mockImplementationOnce(async (_path, decode) => decode({
        ...initial, version: 1, schedule: { ...schedule, nextAt: "2026-12-21T10:00:00.000Z" }
    }));
    fireEvent.click(screen.getByText("Save and enable schedule"));
    expect(await screen.findByText(/Next due/)).toBeTruthy();
    expect(requestData.mock.calls[1][2].body).toEqual({ ...schedule, enabled: true, version: 0, action: "schedule" });
    expect(screen.getByText("Disable schedule")).toBeTruthy();
});

test("A closed panel aborts the in-flight management request", async () => {
    await open();
    requestData.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(screen.getByText("Enable webhook"));
    const signal = requestData.mock.calls[1][2].signal;
    fireEvent.click(screen.getByText("Automatic triggers"));
    expect(signal.aborted).toBe(true);
});

test("Next occurrence refreshes after the due time without losing edits and stops on close", async () => {
    await open();
    vi.useFakeTimers();
    try {
        const scheduled = (offset: number) => ({ ...initial, version: 1, schedule: {
            expression: "0 9 * * 1-5", zone: "UTC", nextAt: new Date(Date.now() + offset).toISOString()
        } });
        requestData.mockImplementationOnce(async (_path, decode) => decode(scheduled(1000)));
        await act(async () => { fireEvent.click(screen.getByText("Save and enable schedule")); });
        const input = screen.getByLabelText("Schedule expression") as HTMLInputElement;
        fireEvent.change(input, { target: { value: "0 8 * * *" } });
        const updated = scheduled(300000);
        requestData.mockImplementationOnce(async (_path, decode) => decode(updated));
        await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
        expect(input.value).toBe("0 8 * * *");
        expect(screen.getByText(/Next due/).textContent).toContain(updated.schedule.nextAt);
        fireEvent.click(screen.getByText("Automatic triggers"));
        await act(async () => { await vi.advanceTimersByTimeAsync(400000); });
        expect(requestData).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
});

test("Revocation requires confirmation and cancellation sends no mutation", async () => {
    requestData.mockReset().mockImplementationOnce(async (_,decode)=>decode({...initial,webhookEnabled:true}));
    render(<TriggerManager id="workflow" ready />);
    fireEvent.click(screen.getByRole("button",{name:"Automatic triggers"}));
    await screen.findByText("Copy endpoint");
    fireEvent.click(screen.getByText("Disable and revoke key"));
    fireEvent.click(screen.getByText("Cancel"));
    expect(requestData).toHaveBeenCalledTimes(1);
    requestData.mockImplementationOnce(async (_,decode)=>decode({...initial,version:1}));
    fireEvent.click(screen.getByText("Disable and revoke key"));
    fireEvent.click(screen.getByText("Confirm"));
    await screen.findByText("Enable webhook");
    expect(requestData.mock.calls[1][2].body).toEqual({action:"revoke",version:0});
});
