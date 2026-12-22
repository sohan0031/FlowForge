import type { DraftWorkflowDefinition, DraftWorkflowNode } from "../workflow.types.ts";

type Size = { width?: number; height?: number };

// Stable Kahn layers. Break a cycle in document order for incomplete drafts only.
export function layoutMoves({nodes, edges}: DraftWorkflowDefinition, sizes: ReadonlyMap<string, Size> = new Map()) {
    const remaining = new Set(nodes.map(n => n.id));
    const incoming = new Map(nodes.map(n => [n.id, edges.filter(e => e.target === n.id)]));
    const rank = new Map<string, number>();
    const moves: {id:string; position:{x:number;y:number}}[] = [];
    let x = 0;
    while (remaining.size) {
        const layer = nodes.filter(n => remaining.has(n.id) &&
            incoming.get(n.id)!.every(edge => !remaining.has(edge.source)));
        if (!layer.length) layer.push(nodes.find(n => remaining.has(n.id))!);
        const order = (n: DraftWorkflowNode) => {
            const edge = incoming.get(n.id)?.[0];
            return edge ? (rank.get(edge.source) ?? 0) * 2 + Number(edge.branch === "false") : 0;
        };
        layer.sort((a,b) => order(a)-order(b));
        const heights = layer.map(n => Math.ceil(sizes.get(n.id)?.height ?? 168));
        let y = -(heights.reduce((a,b) => a+b,0) + 76*(layer.length-1))/2;
        layer.forEach((node,i) => {
            moves.push({id:node.id, position:{x,y:Math.round(y)}});
            rank.set(node.id,i);
            remaining.delete(node.id);
            y += heights[i]! + 76;
        });
        x += Math.ceil(Math.max(...layer.map(n => sizes.get(n.id)?.width ?? 256))) + 86;
    }
    return moves;
}

export function nodeSummary(node: DraftWorkflowNode) {
    switch (node.type) {
        case "trigger": return node.config.mode ? "Start manually" : "Choose trigger mode";
        case "http": {
            const { method, url } = node.config;
            if (!url || !method) return "Configure request";
            const safe = url.match(/^https:\/\/dummyjson\.com\/products(?:\/\d+)?\/?(?=[?#]|$)/i);
            return safe ? method + " " + safe[0] : "Check request URL";
        }
        case "condition": {
            const {field, operator, value} = node.config;
            const symbols = {eq:"=", neq:"≠", lt:"<", lte:"≤", gt:">", gte:"≥"};
            return field && operator && value !== undefined
                ? field + " " + symbols[operator] + " " + (typeof value === "string" ? "Text value" : String(value))
                : "Configure comparison";
        }
        case "transform": return node.config.fields?.join(", ") || "Select fields";
        case "output": return node.config.message ? "Custom message configured" : "Return input";
    }
}
