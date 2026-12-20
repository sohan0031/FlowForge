import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../../auth/auth.context.ts";
import { ApiError } from "../../../services/api.ts";
import { createExecutionApi } from "../../executions/execution.api.ts";
import type { ExecutionDetail } from "../../executions/execution.types.ts";
import type { WorkflowDetail } from "../workflow.types.ts";

export default function RunWorkflowButton({ workflow, disabled }: { workflow: WorkflowDetail; disabled: boolean }) {
    const client = useAuth();
    const active = useRef<AbortController | null>(null);
    const [running, setRunning] = useState(false);
    const [last, setLast] = useState<ExecutionDetail | null>(null);
    const [error, setError] = useState("");
    const supported = workflow.definition.nodes.every(node => node.type !== "transform" && node.type !== "condition");
    useEffect(() => () => active.current?.abort(), []);

    async function run() {
        if (active.current || disabled || !supported || workflow.status !== "READY") return;
        const controller = new AbortController();
        active.current = controller;
        setRunning(true);
        setLast(null);
        setError("");
        try {
            const result = await createExecutionApi(client).execute(workflow.id, controller.signal);
            if (!controller.signal.aborted) setLast(result);
        } catch (cause) {
            if (!controller.signal.aborted) {
                setError(cause instanceof ApiError && cause.status === 422 ?
                    "The saved workflow cannot execute. Check validation and supported node types." :
                    "Execution could not be confirmed. Check execution history before trying again.");
            }
        } finally {
            active.current = null;
            if (!controller.signal.aborted) setRunning(false);
        }
    }

    return <div className="ff-actions">
        <button type="button" disabled={running || disabled || !supported || workflow.status !== "READY"}
            onClick={() => void run()}>{running ? "Running…" : "Run saved workflow"}</button>
        {!supported && <span>Transform and condition execution arrive in Module 11.</span>}
        {last && <span role="status">Run {last.status.toLowerCase()}. <Link to={"/executions/" + last.id}>View execution</Link></span>}
        {error && <span role="alert">{error}</span>}
        <Link to={"/executions?workflowId=" + workflow.id}>Execution history</Link>
    </div>;
}
