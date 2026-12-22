import { ArrowRight, Braces, Globe, Spline, Zap, Circle } from "lucide-react";
import { useId } from "react";
import type { DraftWorkflowDefinition, DraftWorkflowNode } from "../features/workflows/workflow.types";

type Kind = DraftWorkflowNode["type"];
const icons = { trigger: Zap, http: Globe, transform: Braces, condition: Circle, output: ArrowRight };
type Point = { x: number; y: number };

function Tile({ x, y, type, index, solid = false }: Point & { type: Kind; index: number; solid?: boolean }) {
    const Icon = icons[type];
    const id = useId();
    return <g transform={`translate(${x} ${y})`} className={"tile " + type}>
        <defs>
            <linearGradient id={id} x2="0.25" y2="1">
                <stop stopColor="currentColor" stopOpacity=".65" />
                <stop offset=".28" stopColor="currentColor" stopOpacity=".18" />
                <stop offset=".74" stopColor="currentColor" stopOpacity=".08" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".48" />
            </linearGradient>
        </defs>
        <g className={solid ? "float" : ""} style={{animationDelay: index * -0.73 + "s"}}>
            <g transform={solid ? "matrix(1.42 -.41 .86 1.24 0 0)" : undefined}>
                {solid && Array.from({length: 11}, (_, i) =>
                    <rect key={i} x={-42 + i * .65} y={-21 - i * 1.25} width="70" height="66" rx="14"
                        fill="currentColor" stroke="currentColor" style={{filter: `brightness(${1.35-i*.09})`}} />)}
                <rect x="-35" y="-33" width="70" height="66" rx="13" fill="#090d22" />
                <rect x="-35" y="-33" width="70" height="66" rx="13" stroke="currentColor"
                    strokeWidth="1.6" fill={`url(#${id})`} />
                {type === "condition" ?
                    <g fill="none" stroke="currentColor" strokeWidth="3.3">
                        <circle cx="-10" cy="10" r="5" /><circle cx="10" cy="-10" r="5" /><path d="M-6 6 6-6" />
                    </g> : <Icon x="-17" y="-17" size={34} strokeWidth={2.2} />}
            </g>
        </g>
    </g>;
}

function Wire({ from, to, type }: { from: Point; to: Point; type: Kind }) {
    const mid = (from.x + to.x) / 2;
    const d = `M${from.x} ${from.y} C${mid} ${from.y} ${mid} ${to.y} ${to.x} ${to.y}`;
    return <g className={"wire " + type} fill="none">
        <path d={d} stroke="currentColor" strokeWidth="4" />
        <path d={d} stroke="#d5efff" strokeWidth="2" />
        <path d={d} pathLength="100" stroke="white" strokeWidth="6" strokeLinecap="round"
            strokeDasharray="1 24" className="spark" />
    </g>;
}

const scene = [
    { x:100, y:300, type:"trigger" }, { x:275, y:251, type:"http" },
    { x:430, y:213, type:"transform" }, { x:585, y:175, type:"condition" },
    { x:770, y:64, type:"output" }, { x:790, y:239, type:"output" }
] as const;

export function Illustration() {
    return <svg className="scene" viewBox="-10 -50 920 530" aria-hidden="true">
        <path d="M-90 245 130 148 200 162 350 85 430 97 550 34 496 16 680 -64 M130 494 300 413 520 477 851 290 M367 432 603 315"
            stroke="#5063db" strokeOpacity=".6" fill="none" />
        {scene.slice(1).map((to,i) => <Wire key={i} from={scene[Math.min(i,3)]!} to={to} type={to.type} />)}
        {scene.map((node,i) => <Tile key={i} {...node} index={i} solid />)}
    </svg>;
}

// Layer small graphs by dependencies. Summarize dense, cyclic or very wide drafts.
export function GraphPreview({ definition: { nodes, edges } }: { definition: DraftWorkflowDefinition }) {
    const summary = `${nodes.length} node${nodes.length === 1 ? "" : "s"} · ${edges.length} connection${edges.length === 1 ? "" : "s"}`;
    const brief = <div className="brief"><Spline />{nodes.length ? summary : "No nodes yet"}</div>;
    if (!nodes.length || nodes.length > 10 || edges.length > 12) return brief;
    const positions = new Map<string, Point>();
    let column = 0;
    while (positions.size < nodes.length) {
        const layer = nodes.filter(n => !positions.has(n.id) &&
            edges.every(e => e.target !== n.id || positions.has(e.source)))
            .sort((a,b) => a.position.y - b.position.y);
        if (!layer.length || layer.length > 4) return brief;
        layer.forEach((n,i) => positions.set(n.id, { x: column * 145, y: (i - (layer.length-1)/2) * 99 }));
        column++;
    }
    const width = Math.max(620, column * 145);
    const height = Math.max(210, ...Array.from(positions.values(), p => Math.abs(p.y)*2 + 100));
    return <svg className="preview" role="img" aria-label={summary + ". " + nodes.map(n=>n.label).join(", ")}
        viewBox={[(145*(column-1)-width)/2, -height/2, width, height].join(" ")}>
        {edges.map(e => <Wire key={e.id} from={positions.get(e.source)!} to={positions.get(e.target)!}
            type={nodes.find(n=>n.id===e.target)!.type} />)}
        {nodes.map((n,i) => <Tile key={n.id} {...positions.get(n.id)!} type={n.type} index={i} />)}
    </svg>;
}
