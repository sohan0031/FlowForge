import { useEffect, useRef, useState } from "react";
import { Play, History } from "lucide-react";
import { Link } from "react-router";
import { useAuth } from "../../auth/auth.context.ts";
import { ApiError } from "../../../services/api.ts";
import { createExecutionApi } from "../../executions/execution.api.ts";
import type { RunResult } from "../../executions/execution.api.ts";
import { activeStatus, executionPoll } from "../../executions/execution.poll.ts";
import type { WorkflowDetail } from "../workflow.types.ts";

export default function RunWorkflowButton({ workflow, disabled, history = true }: { workflow: WorkflowDetail; disabled: boolean; history?: boolean }) {
    const client = useAuth();
    const active = useRef<AbortController | null>(null);
    const [dismissed,setDismissed] = useState(false);
    const [running, setRunning] = useState(false);
    const [last, setLast] = useState<RunResult | null>(null);
    const [error, setError] = useState("");
    useEffect(() => () => active.current?.abort(), []);

    const { requestData } = client;
    const pendingId = last && activeStatus(last.status) ? last.id : null;
    useEffect(() => {
        if (!pendingId) return;
        const controller = new AbortController();
        const api = createExecutionApi({ requestData });
        const poll = executionPoll(controller.signal, async () => {
            try {
                const updated = await api.get(pendingId, controller.signal);
                if (controller.signal.aborted) return;
                setError("");
                setLast(updated);
                poll.update(activeStatus(updated.status));
            } catch (cause) {
                if (controller.signal.aborted) return;
                setError("Status refresh failed. Check execution history.");
                poll.retry(cause);
            }
        });
        poll.update(true);
        return () => controller.abort();
    }, [pendingId, requestData]);

    async function run() {
        if (active.current || pendingId || disabled || workflow.status !== "READY") return;
        const controller = new AbortController();
        active.current = controller;
        setRunning(true);
        setDismissed(false);
        setLast(null);
        setError("");
        try {
            const result = await createExecutionApi(client).execute(workflow.id, controller.signal);
            if (!controller.signal.aborted) setLast(result);
        } catch (cause) {
            if (!controller.signal.aborted) {
                setError(cause instanceof ApiError && cause.status === 422 ?
                    "The saved workflow cannot execute. Check validation and node configuration." :
                    "Execution could not be confirmed. Check execution history before trying again.");
            }
        } finally {
            active.current = null;
            if (!controller.signal.aborted) setRunning(false);
        }
    }

    return <div className="ff-run">
        <button className="primary-action" aria-label={running ? "Running…" : "Run saved workflow"} title="Run saved workflow" type="button" disabled={running || !!pendingId || disabled || workflow.status !== "READY"}
            onClick={() => void run()}><Play size={19} /><span>{running ? "Running…" : "Run workflow"}</span></button>
        {last && !dismissed && <span role="status">Run {last.status.toLowerCase()}. <Link to={"/executions/" + last.id}>View execution</Link>
            {!pendingId && <button className="icon-action" aria-label="Dismiss run result" onClick={() => setDismissed(true)}>×</button>}</span>}
        {error && <span role="alert">{error}</span>}
        {history && <Link className="ff-history" title="Execution history" aria-label="Execution history" to={"/executions?workflowId=" + workflow.id}><History size={20} /><span>Execution history</span></Link>}
    </div>;
}
