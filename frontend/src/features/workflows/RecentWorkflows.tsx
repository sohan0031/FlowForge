import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, ArrowUpRight, Calendar, CheckCircle2, Clock, GitBranch, MousePointer2,
    Play, Plus, RefreshCw, TriangleAlert, Webhook, XCircle, type LucideIcon } from "lucide-react";
import { useAuth } from "../auth/auth.context";
import { decodeDashboard, type Dashboard } from "./dashboard.api";
import { GraphPreview } from "../../components/FlowArt";

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const origins = { MANUAL: MousePointer2, WEBHOOK: Webhook, SCHEDULED: Calendar };
const labels = { COMPLETED: "Success", FAILED: "Failed", RUNNING: "Running", PENDING: "Pending" };

function format(n: number, percent: boolean) {
    return percent ? n.toFixed(1) + "%" : Math.round(n).toLocaleString();
}

function Counter({ value, percent }: { value: number | null; percent: boolean }) {
    const ref = useRef<HTMLSpanElement>(null);

    const text = value === null ? "—" : format(value, percent);
    useEffect(() => {
        const element = ref.current;
        if (!element || value === null || !window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return;
        const start = performance.now();
        let frame: number;
        function tick(now: number) {
            const t = Math.min(1, Math.max(0, (now-start)/600));
            element!.textContent = format(value! * (1 - (1-t)**3), percent);
            if (t < 1) frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value, percent]);
    return <strong><span className="sr">{text}</span><span aria-hidden="true" ref={ref}>{text}</span></strong>;
}

function Metric({ label, value, icon: Icon, ring = false }: {
    label: string; value: number | null; icon: LucideIcon; ring?: boolean;
}) {
    return <div className="metric panel" title={ring ? "Completed divided by completed and failed runs. Pending and running executions are excluded." : undefined}>
        <div><Icon size={30} />{label}</div>
        {ring && <span className="sr">Among finished runs only</span>}
        <Counter value={value} percent={ring} />
        {ring ? <svg viewBox="0 0 42 42" className="ring" aria-hidden="true">
            <circle cx="21" cy="21" r="17" stroke={value === null ? "var(--border)" : "var(--danger)"} />
            <circle cx="21" cy="21" r="17" stroke="currentColor" pathLength="100" strokeDasharray="100"
                strokeDashoffset={100-(value ?? 0)} transform="rotate(-90 21 21)" />
        </svg> : <svg className="flourish" viewBox="0 0 80 36" aria-hidden="true">
            <path d={label === "Failed executions" ? "M1 22h20l5-4 5 5 7-18 9 29 6-13h25" :
                label === "Total workflows" ? "M7 28l20-16 20 14 21-16" :
                "M2 30l9-16M15 30l9-16M28 30l9-16M41 30l9-16M54 30l9-16M67 30l9-16"} />
            {label === "Total workflows" && [[7,28],[27,12],[47,26],[68,10]].map(([x,y]) =>
                <circle key={x} cx={x} cy={y} r="5" fill="var(--surface)" />)}
        </svg>}
    </div>;
}

function Activity({ data, reload }: { data: Dashboard; reload: () => void }) {
    const { workflows, executions, completed, failed, featured, recent } = data;
    const finished = completed + failed;
    return <>
        <section className="metrics" aria-label="Account statistics">
            <Metric label="Total workflows" value={workflows} icon={GitBranch} />
            <Metric label="Total executions" value={executions} icon={Play} />
            <Metric label="Success rate" value={finished ? completed/finished*100 : null} icon={CheckCircle2} ring />
            <Metric label="Failed executions" value={failed} icon={TriangleAlert} />
        </section>
        <div className="section-row">
            <h2>Recent workflows</h2>
            <button className="icon-action" aria-label="Refresh dashboard" onClick={reload}><RefreshCw size={19} /></button>
            <Link aria-label="View all workflows" to="/workflows">View all <ArrowRight size={18} /></Link>
        </div>
        {featured ? <section className="panel feature">
            <div>
                <span className={"pill " + featured.status}>{featured.status === "READY" ? "Ready" : "Draft"}</span>
                <h3>{featured.name}</h3>
                {featured.description && <p>{featured.description}</p>}
                <time dateTime={featured.updatedAt}><Clock size={19} /> Updated {date.format(new Date(featured.updatedAt))}</time>
                <Link className="outline-action" to={"/workflows/"+featured.id}>Open workflow <ArrowUpRight size={19} /></Link>
            </div>
            <GraphPreview definition={featured.definition} />
        </section> : <section className="panel blank">
            <GitBranch size={38} /><h3>No workflows yet</h3>
            <p>Start with a trigger and connect your first steps.</p>
            <Link className="outline-action" to="/workflows/new">Create a workflow <ArrowRight size={18} /></Link>
        </section>}
        <div className="section-row"><h2>Recent executions</h2>
            <Link aria-label="View all executions" to="/executions">View all <ArrowRight size={18} /></Link>
        </div>
        {!recent.length ? <p className="panel blank">Your first run will appear here.</p> :
            <div className="panel table-wrap" role="region" aria-label="Recent executions" tabIndex={0}>
                <table><thead><tr>{["Status","Workflow","Origin","Timestamp"].map(h=><th key={h}>{h}</th>)}</tr></thead>
                <tbody>{recent.map(run => {
                    const Origin = origins[run.origin];
                    const Status = run.status === "COMPLETED" ? CheckCircle2 : run.status === "FAILED" ? XCircle : Clock;
                    return <tr key={run.id}>
                        <td><span className={"pill "+run.status}><Status size={18} />{labels[run.status]}</span></td>
                        <td><Link to={"/executions/"+run.id}>{run.workflow.name}</Link></td>
                        <td><span><Origin size={20} />{run.origin === "SCHEDULED" ? "Schedule" : run.origin === "WEBHOOK" ? "Webhook" : "Manual"}</span></td>
                        <td><time dateTime={run.createdAt}>{date.format(new Date(run.createdAt))}</time></td>
                    </tr>;
                })}</tbody></table>
            </div>}
    </>;
}

export default function RecentWorkflows() {
    const { requestData } = useAuth();
    const [state,setState] = useState<Dashboard | "loading" | "error">("loading");
    const [attempt,setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        requestData("/api/workflows/dashboard", decodeDashboard, { signal }).then(
            data => { if (!signal.aborted) setState(data); },
            () => { if (!signal.aborted) setState("error"); }
        );
        return () => controller.abort();
    }, [attempt, requestData]);
    function reload() { setState("loading"); setAttempt(n=>n+1); }
    return <div className="dashboard">
        <header className="section-row"><h1>Dashboard</h1>
            <Link className="primary-action" to="/workflows/new"><Plus /> New workflow</Link>
        </header>
        {state === "loading" ? <div role="status" className="skeleton">Loading dashboard…</div> :
            state === "error" ? <div role="alert" className="panel blank">Unable to load dashboard.
                <button className="outline-action" onClick={reload}>Try again</button></div> :
            <Activity data={state} reload={reload} />}
    </div>;
}
