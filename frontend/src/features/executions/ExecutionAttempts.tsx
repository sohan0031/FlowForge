import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/auth.context.ts";
import { ApiError } from "../../services/api.ts";
import { createExecutionApi } from "./execution.api.ts";
import type { ExecutionDetail } from "./execution.types.ts";

export default function ExecutionAttempts({ execution }: { execution: ExecutionDetail }) {
    const { requestData } = useAuth();
    const active = useRef<AbortController | null>(null);
    const [busy, setBusy] = useState(false);
    const [child, setChild] = useState<string>();
    const [error, setError] = useState("");
    useEffect(() => () => active.current?.abort(), []);
    const info = execution.reliability;
    if (!info) return null;
    const retryId = child ?? info.retryId;
    const uncertain = info.attempts.some(a => a.failure === "EXTERNAL_OUTCOME_UNKNOWN");

    async function retry() {
        if (active.current || retryId || !info?.canRetry || execution.status !== "FAILED") return;
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        setError("");
        try {
            const run = await createExecutionApi({ requestData }).retry(execution.id, execution.workflowId, controller.signal);
            if (!controller.signal.aborted) setChild(run.id);
        } catch (cause) {
            if (!controller.signal.aborted) setError(cause instanceof ApiError && cause.status === 409
                ? "Retry unavailable. Refresh to check for an existing retry."
                : "Retry could not be confirmed. Check execution history before trying again.");
        } finally {
            active.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    return <section className="execution-history-panel" aria-label="Attempts and recovery">
        <h2>Attempts and recovery</h2>
        <p>Execution attempts — {info.generation} · Maximum attempts per HTTP step — {info.maxAttempts}</p>
        {info.retryOf && <Link to={"/executions/" + info.retryOf}>View original execution</Link>}
        {info.retryAt && <p role="status">Waiting to retry at {new Date(info.retryAt).toLocaleTimeString()}</p>}
        {info.generation > 1 && <p>Resumed from saved progress.</p>}
        {info.generation > 0 && execution.status === "PENDING" && <p>Waiting for a recovery worker.</p>}
        {uncertain && <p role="alert">External outcome unknown. Verify the remote result before starting another run.</p>}
        {retryId ? <Link to={"/executions/" + retryId}>View retry</Link> :
            info.canRetry && execution.status === "FAILED" && <div>
                <p>Retry the failed GET once in a new execution using the original snapshot and completed results.</p>
                <button type="button" className="workflow-secondary-button" disabled={busy} onClick={() => void retry()}>
                    {busy ? "Submitting…" : "Retry from checkpoint"}
                </button>
            </div>}
        {error && <p role="alert">{error}</p>}
        <details>
            <summary>Attempt history</summary>
            <ol>{info.attempts.map((attempt, index) => <li key={index}>
                {attempt.nodeId ?? "Execution"} · {attempt.failure ?? (attempt.endedAt ? "Completed" : "Running")}
                {attempt.delayMs !== null && " · retry delay " + attempt.delayMs + " ms"}
            </li>)}</ol>
        </details>
    </section>;
}
