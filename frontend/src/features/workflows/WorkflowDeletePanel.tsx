import {
    useEffect,
    useRef,
    useState
} from "react";

import {
    Link,
    useNavigate
} from "react-router";

import {
    Trash2,
    TriangleAlert,
    LoaderCircle,
    CircleAlert
} from "lucide-react";

import { useAuth } from "../auth/auth.context.ts";

import { ApiError } from "../../services/api.ts";

import { createWorkflowApi } from "./workflow.api.ts";

import type {
    WorkflowDetail
} from "./workflow.types.ts";


interface WorkflowDeletePanelProps {
    workflow: WorkflowDetail;
}


export default function WorkflowDeletePanel({
    workflow
}: WorkflowDeletePanelProps) {

    const navigate = useNavigate();

    const {
        requestData,
        requestNoContent
    } = useAuth();

    const dialogRef =
        useRef<HTMLDialogElement | null>(null);

    const attemptRef =
        useRef<AbortController | null>(null);

    const [isDeleting, setIsDeleting] =
        useState(false);

    const [error, setError] =
        useState<string | null>(null);


    useEffect(() => {

        return () => {

            attemptRef.current?.abort();

            attemptRef.current = null;

        };

    }, []);


    function openConfirmation(): void {

        const dialog = dialogRef.current;

        if (dialog && !dialog.open) {

            dialog.showModal();

        }

    }


    function closeConfirmation(): void {

        if (attemptRef.current) {

            return;

        }

        dialogRef.current?.close();

    }


    async function handleDelete(): Promise<void> {

        if (
            attemptRef.current ||
            error ||
            !dialogRef.current?.open
        ) {

            return;

        }

        const attempt = new AbortController();

        attemptRef.current = attempt;

        setIsDeleting(true);


        try {

            const api = createWorkflowApi({
                requestData,
                requestNoContent
            });

            await api.remove(
                workflow.id,
                attempt.signal
            );

            if (!attempt.signal.aborted) {

                dialogRef.current?.close();

                navigate("/workflows", {
                    replace: true
                });

            }

        } catch (caughtError) {

            if (attempt.signal.aborted) {

                return;

            }

            if (
                caughtError instanceof ApiError &&
                caughtError.code === "WORKFLOW_NOT_FOUND"
            ) {

                setError(
                    "This workflow is no longer available. " +
                    "Return to the workflow list."
                );

            } else {

                setError(
                    "The deletion could not be confirmed. " +
                    "Check your workflow list before trying again."
                );

            }

        } finally {

            if (attemptRef.current === attempt) {

                attemptRef.current = null;

                setIsDeleting(false);

            }

        }

    }


    return (

        <section
            className="workflow-danger-zone"
            aria-labelledby="workflow-danger-title"
        >

            <div className="workflow-danger-zone-heading">

                <div>

                    <h2 id="workflow-danger-title">
                        Danger zone
                    </h2>

                    <p>
                        Remove this workflow from your workspace.
                        Existing execution history is retained.
                    </p>

                </div>

                <button
                    type="button"
                    className="workflow-danger-button"
                    onClick={openConfirmation}
                    disabled={isDeleting}
                >

                    <Trash2
                        size={17}
                        aria-hidden="true"
                    />

                    Delete workflow

                </button>

            </div>


            <dialog
                ref={dialogRef}
                className="workflow-delete-dialog"
                aria-labelledby="delete-dialog-title"
                aria-describedby="delete-dialog-description"
                onCancel={event => {

                    if (attemptRef.current) {

                        event.preventDefault();

                    }

                }}
            >

                <div
                    className="workflow-delete-dialog-content"
                    aria-busy={isDeleting}
                >

                    <div className="workflow-delete-dialog-icon">

                        <TriangleAlert
                            size={25}
                            aria-hidden="true"
                        />

                    </div>


                    <h2 id="delete-dialog-title">
                        Delete workflow?
                    </h2>


                    <p id="delete-dialog-description">

                        Are you sure you want to delete

                        {" "}

                        <strong>{workflow.name}</strong>?

                        {" "}

                        It will no longer be available
                        in your workflow list.

                    </p>


                    {error && (

                        <div
                            className="auth-alert"
                            role="alert"
                        >

                            <CircleAlert
                                size={18}
                                aria-hidden="true"
                            />

                            <span>{error}</span>

                        </div>

                    )}


                    <div className="workflow-delete-dialog-actions">

                        <button
                            type="button"
                            className="workflow-secondary-button"
                            disabled={isDeleting}
                            onClick={closeConfirmation}
                        >

                            Cancel

                        </button>


                        {error ? (

                            <Link
                                to="/workflows"
                                className="workflow-secondary-button"
                                replace
                            >

                                View workflows

                            </Link>

                        ) : (

                            <button
                                type="button"
                                className="workflow-danger-button"
                                disabled={isDeleting}
                                onClick={handleDelete}
                            >

                                {isDeleting ? (

                                    <LoaderCircle
                                        size={17}
                                        className="loading-spinner"
                                        aria-hidden="true"
                                    />

                                ) : (

                                    <Trash2
                                        size={17}
                                        aria-hidden="true"
                                    />

                                )}

                                {isDeleting
                                    ? "Deleting..."
                                    : "Delete workflow"}

                            </button>

                        )}

                    </div>

                </div>

            </dialog>

        </section>

    );

}