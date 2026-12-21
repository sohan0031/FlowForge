import { expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import RecoveryPage from "../src/pages/RecoveryPage";

vi.mock("../src/services/api.ts", () => ({ apiClient: {
    requestData: vi.fn().mockResolvedValue({ accepted: true }), requestNoContent: vi.fn().mockResolvedValue(undefined)
} }));

test("Password recovery is labeled, keyboard operable and announces completion", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RecoveryPage /></MemoryRouter>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Email address"));
    await user.keyboard("fixture@example.test{Enter}");
    expect((await screen.findByRole("status")).textContent).toContain("If the account exists");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Reset code"));
    await user.keyboard("a".repeat(43));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("New password"));
    await user.keyboard("sample-test-password-246{Enter}");
    expect((await screen.findByText(/Password changed/)).getAttribute("role")).toBe("status");
});
