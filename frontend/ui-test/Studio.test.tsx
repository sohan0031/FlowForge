import { expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { layoutMoves, nodeSummary } from "../src/features/workflows/editor/layout";
import { moveDraftNodes } from "../src/features/workflows/editor/editor.operations";
import { createDraftNode } from "../src/features/workflows/editor/editor.model";
import type { DraftWorkflowDefinition } from "../src/features/workflows/workflow.types";
import WorkflowsPage from "../src/pages/WorkflowsPage";
import CreateWorkflowPage from "../src/pages/CreateWorkflowPage";

const {requestData,requestNoContent} = vi.hoisted(() => ({ requestData:vi.fn(), requestNoContent:vi.fn() }));
vi.mock("../src/features/auth/auth.context.ts", () => ({
    useAuth: () => ({user:{id:"owner"}, requestData, requestNoContent})
}));
const position = {x:10,y:10};
const time = "2026-12-17T10:00:00.000Z";
const row = {
    name:"First", description:"A workflow", createdAt:time, updatedAt:time, status:"DRAFT",
    id:"11111111-1111-4111-8111-111111111111"
};

test("keyboard pagination uses one summary request per page and links to the saved editor", async () => {
    requestData.mockReset().mockImplementationOnce(async (_,decode)=>decode({items:[row],nextCursor:"another"}))
        .mockImplementationOnce(async (_,decode)=>decode({items:[],nextCursor:null}));
    render(<MemoryRouter><WorkflowsPage /></MemoryRouter>);
    const link = await screen.findByRole("link",{name:"Open editor for First"});
    expect(link.getAttribute("href")).toBe("/workflows/"+row.id+"/editor");
    expect(requestData).toHaveBeenCalledTimes(1);
    screen.getByRole("button",{name:"Next"}).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByText("No workflows yet");
    expect(requestData.mock.calls[1]?.[0]).toContain("cursor=another");
    expect(requestData).toHaveBeenCalledTimes(2);
});

test("create form validates, counts characters and submits one empty graph", async () => {
    requestData.mockReset().mockImplementationOnce(async (_,decode)=>decode({
        ...row,version:1,ownerId:crypto.randomUUID(),definition:{nodes:[],edges:[]}
    }));
    render(<MemoryRouter initialEntries={["/workflows/new"]}><Routes>
        <Route path="/workflows/new" element={<CreateWorkflowPage />} />
        <Route path="/workflows" element={<p>Returned</p>} />
    </Routes></MemoryRouter>);
    await userEvent.click(screen.getByRole("button",{name:"Create workflow"}));
    screen.getByText("Enter a workflow name.");
    expect(requestData).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Workflow name"),"First");
    screen.getByText("5 / 150 characters");
    await userEvent.keyboard("{Enter}");
    await screen.findByText("Returned");
    expect(requestData).toHaveBeenCalledTimes(1);
    expect(requestData.mock.calls[0]?.[2].body).toMatchObject({name:"First",definition:{nodes:[],edges:[]}});
});

test("measured layout preserves branches and configuration, handles disconnected nodes and is idempotent", () => {
    const graph: DraftWorkflowDefinition = {
        nodes:[createDraftNode("output",position,"no"),createDraftNode("condition",position,"if"),
            createDraftNode("trigger",position,"start"),createDraftNode("output",position,"yes"),
            createDraftNode("http",position,"other")],
        edges:[{id:"a",source:"start",target:"if"},{id:"b",source:"if",target:"no",branch:"false"},
            {id:"c",source:"if",target:"yes",branch:"true"}]
    };
    const sizes = new Map([["if",{width:435,height:80}],["yes",{width:128,height:350}]]);
    const copy = structuredClone(graph);
    const arranged = moveDraftNodes(graph,layoutMoves(graph,sizes));
    const point = (id:string) => arranged.nodes.find(n=>n.id===id)!.position;
    expect(point("no").x).toBeGreaterThan(point("if").x+435);
    expect(point("yes").y+350).toBeLessThan(point("no").y);
    expect(point("start").x).toBeLessThan(point("if").x);
    expect(point("other").y).not.toBe(point("start").y);
    expect(arranged.edges).toEqual(graph.edges);
    expect(arranged.nodes.map(n=>n.config)).toEqual(graph.nodes.map(n=>n.config));
    expect(graph).toEqual(copy);
    expect(moveDraftNodes(arranged,layoutMoves(arranged,sizes))).toBe(arranged);
});

test("empty, cyclic and maximum-size drafts terminate with unique positions", () => {
    expect(layoutMoves({nodes:[],edges:[]})).toEqual([]);
    const nodes = Array.from({length:100},(_,i)=>createDraftNode("http",position,String(i)));
    const edges = nodes.map((n,i)=>({id:"e"+i,source:n.id,target:String((i+1)%100)}));
    const moves = layoutMoves({nodes,edges});
    expect(new Set(moves.map(m=>JSON.stringify(m.position))).size).toBe(100);
    expect(layoutMoves({nodes,edges})).toEqual(moves);
});

test("summaries omit credentials, query strings, free text and retain typed scalars", () => {
    const base = {id:"a",label:"Example",position};
    const http = (url:string) => nodeSummary({...base,type:"http",config:{method:"GET",url}});
    expect(http("https://dummyjson.com/products/8?field=private")).toBe("GET https://dummyjson.com/products/8");
    expect(http("https://example@dummyjson.com/products/8")).toBe("Check request URL");
    expect(nodeSummary({...base,type:"output",config:{message:"Private"}})).not.toContain("Private");
    expect(nodeSummary({...base,type:"condition",config:{field:"stock",operator:"eq",value:false}})).toBe("stock = false");
    expect(nodeSummary({...base,type:"transform",config:{fields:["id","price"]}})).toBe("id, price");
});
