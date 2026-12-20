import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/auth.context.ts";
import { ApiError, invalidApiResponse } from "../../../services/api.ts";
import { createWorkflowApi } from "../workflow.api.ts";
import type { DraftWorkflowDefinition, WorkflowDetail, WorkflowValidationResult } from "../workflow.types.ts";
import { sameValue } from "./editor.equal.ts";

type Operation = "Saving" | "Validating" | "Reloading";

export function useWorkflowPersistence(
    initial: WorkflowDetail,
    definition: DraftWorkflowDefinition,
    pending: boolean,
    restore: (workflow: WorkflowDetail) => void
) {
    const api = createWorkflowApi(useAuth());
    const [saved, setSaved] = useState(initial);
    const [busy, setBusy] = useState<Operation | null>(null);
    const [conflict, setConflict] = useState(false);
    const [error, setError] = useState("");
    const [result, setResult] = useState<WorkflowValidationResult | null>(null);
    const active = useRef<AbortController | null>(null);
    const dirty = pending || !sameValue(definition, saved.definition);

    useEffect(() => () => active.current?.abort(), []);

    async function run(action: "save" | "validate" | "reload", graph = definition) {
        if (active.current || (conflict && action !== "reload")) return false;
        const controller = new AbortController();
        const { signal } = controller;
        active.current = controller;
        setError("");
        setResult(null);
        let operation: Operation = action === "reload" ? "Reloading" : "Saving";
        try {
            if (action === "reload") {
                setBusy(operation);
                const latest = await api.get(saved.id, signal);
                if (signal.aborted) return false;
                if (latest.ownerId !== saved.ownerId || latest.version <= saved.version) {
                    throw invalidApiResponse();
                }
                restore(latest);
                setSaved(latest);
                setConflict(false);
                return true;
            }

            let revision = saved;
            if (!sameValue(graph, saved.definition)) {
                setBusy(operation);
                revision = await api.update(saved.id, {
                    name: saved.name,
                    description: saved.description,
                    expectedVersion: saved.version,
                    definition: graph
                }, signal);
                if (signal.aborted) return false;
                if (revision.ownerId !== saved.ownerId || !sameValue(revision.definition, graph)) {
                    throw invalidApiResponse();
                }
                // Only advance the baseline. The reducer may already contain newer edits.
                setSaved(revision);
            }

            if (action === "validate") {
                operation = "Validating";
                setBusy(operation);
                const validation = await api.validate(saved.id, signal);
                if (signal.aborted) return false;
                // POST validates persisted data and carries no revision identifier.
                const current = await api.get(saved.id, signal);
                if (signal.aborted) return false;
                if (current.version !== revision.version) {
                    setConflict(true);
                    return false;
                }
                if (current.ownerId !== saved.ownerId || !sameValue(current.definition, graph)) {
                    throw invalidApiResponse();
                }
                setResult(validation);
            }
            return true;
        } catch (cause) {
            if (signal.aborted) return false;
            const status = cause instanceof ApiError ? cause.status : null;
            if (status === 409) setConflict(true);
            else setError(status === 401 ? "Session expired. Sign in again." :
                status === 403 || status === 404 ? "Workflow deleted or access denied. Check your access." :
                operation + " failed. Your local edits are intact. Please try again.");
            return false;
        } finally {
            active.current = null;
            if (!signal.aborted) setBusy(null);
        }
    }

    return { saved, dirty, busy, conflict, error, run,
        validation: dirty || conflict || busy ? null : result };
}
