import { beforeEach, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import RecentWorkflows from "../src/features/workflows/RecentWorkflows";
import { decodeDashboard } from "../src/features/workflows/dashboard.api";
import WorkspaceLayout from "../src/layouts/WorkspaceLayout";
import AuthLayout from "../src/layouts/AuthLayout";
import { GraphPreview } from "../src/components/FlowArt";

const requestData = vi.hoisted(() => vi.fn());
vi.mock("../src/features/auth/auth.context", () => ({
    useAuth: () => ({ requestData, user: { name:"Ann", email:"ann@example.test" } })
}));
vi.mock("../src/services/api", async importOriginal => ({
    ...await importOriginal<typeof import("../src/services/api")>(),
    getBackendHealth: async () => ({ message:"Healthy" })
}));
const empty = { workflows:0, executions:0, completed:0, failed:0, featured:null, recent:[] };
const id = "bd59e137-2044-49cb-a6ea-cbd2109a4a61";
const createdAt = "2026-12-21T00:00:00.000Z";
const run = { id, createdAt, status:"PENDING", origin:"WEBHOOK", workflow:{ name:"Run A" } };
const node = { id:"a", label:"Start", type:"trigger" as const, config:{}, position:{ x:0,y:0 } };
const definition = { nodes:[node, { ...node, id:"b", type:"output" as const, label:"End" }],
    edges:[{ id:"ab",source:"a",target:"b" }] };
const featured = { id, name:"Flow", description:null, updatedAt:createdAt, status:"DRAFT", definition };
beforeEach(() => { requestData.mockReset(); });
function mount() { return render(<MemoryRouter><RecentWorkflows /></MemoryRouter>); }

test("loading is announced and unmount cancels the account request", () => {
    requestData.mockReturnValue(new Promise(()=>{}));
    const { unmount } = mount();
    expect(screen.getByRole("status").textContent).toMatch(/Loading/);
    const [path,,{ signal }] = requestData.mock.calls[0]!;
    expect(path).toBe("/api/workflows/dashboard");
    unmount();
    expect(signal.aborted).toBe(true);
});

test("failed load offers retry, empty account offers creation and no invented rate", async () => {
    requestData.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(empty);
    mount();
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button",{name:"Try again"}));
    await screen.findByText("No workflows yet");
    expect(screen.getByRole("link",{name:"New workflow"}).getAttribute("href")).toBe("/workflows/new");
    expect(screen.getByLabelText("Account statistics").textContent).toContain("—");
});

test("rate excludes active work, renders the saved graph and refreshes pending-only history", async () => {
    requestData.mockResolvedValueOnce(decodeDashboard({ workflows:1, executions:12, completed:6, failed:1, featured,
        recent:Array.from({length:4},()=>({...run,id:crypto.randomUUID()})) }))
        .mockResolvedValueOnce(decodeDashboard({ ...empty, executions:1, recent:[run] }));
    mount();
    await screen.findByText("Flow");
    expect(screen.getByLabelText("Account statistics").textContent).toContain("85.7%");
    expect(screen.getByRole("img",{name:/2 nodes · 1 connection.*Start, End/}).querySelectorAll(".wire")).toHaveLength(1);
    expect(screen.getAllByRole("row")).toHaveLength(5);
    await userEvent.click(screen.getByRole("button",{name:"Refresh dashboard"}));
    await screen.findByText("No workflows yet");
    expect(screen.getByLabelText("Account statistics").textContent).toContain("—");
    expect(screen.getByRole("link",{name:"Run A"}).getAttribute("href")).toBe("/executions/"+id);
});

test("inconsistent totals and bad graph endpoints fail closed", () => {
    expect(()=>decodeDashboard({...empty,completed:1})).toThrow();
    expect(()=>decodeDashboard({...empty,workflows:1,featured:{...featured,definition:{...definition,nodes:[]}}})).toThrow();
});

test("cyclic and empty drafts are summarized", () => {
    const {rerender} = render(<GraphPreview definition={{...definition,edges:[...definition.edges,{id:"ba",source:"b",target:"a"}]}} />);
    screen.getByText("2 nodes · 2 connections");
    rerender(<GraphPreview definition={{nodes:[],edges:[]}} />);
    screen.getByText("No nodes yet");
});

test("compact navigation keeps keyboard names and drawer closes after navigation", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={["/dashboard"]}><WorkspaceLayout /></MemoryRouter>);
    await screen.findByText("Backend connected");
    await user.click(screen.getByRole("button",{name:"Collapse sidebar"}));
    expect(screen.getByRole("link",{name:"Dashboard"}).getAttribute("aria-current")).toBe("page");
    await user.click(screen.getByRole("button",{name:"Open navigation"}));
    const dialog = screen.getByRole("dialog",{name:"Workspace navigation"});
    await user.click(within(dialog).getByRole("link",{name:"Executions"}));
    expect(screen.queryByRole("dialog")).toBeNull();
});

test("auth scene is decorative and the approved tagline is readable", () => {
    const { container } = render(<MemoryRouter><AuthLayout /></MemoryRouter>);
    expect(screen.getByRole("main").textContent).toContain("Build workflows. Automate the rest.");
    expect(container.querySelectorAll(".scene[aria-hidden=true] .tile")).toHaveLength(6);
});
