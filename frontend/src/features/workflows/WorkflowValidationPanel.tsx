import {
    useEffect,
    useRef,
    useState
} from "react";

import {
    ShieldCheck,
    LoaderCircle,
    CircleCheck,
    CircleAlert
} from "lucide-react";

import { useAuth } from "../auth/auth.context.ts";

import { ApiError } from "../../services/api.ts";

import { createWorkflowApi } from "./workflow.api.ts";

import type {
    WorkflowDetail,
    WorkflowValidationResult
} from "./workflow.types.ts";


type ValidationState =
    | { status: "idle" }
    | { status: "loading" }
    | {
        status: "success";
        result: WorkflowValidationResult;
    }
    | {
        status: "error";
        message: string;
    };


interface WorkflowValidationPanelProps {
    workflow: WorkflowDetail;
}


export default function WorkflowValidationPanel({
    workflow
}: WorkflowValidationPanelProps) {

    const {
        requestData,
        requestNoContent
    } = useAuth();

    const [state, setState] =
        useState<ValidationState>({
            status: "idle"
        });

    const attemptRef =
        useRef<AbortController | null>(null);


    useEffect(() => {

        return () => {

            attemptRef.current?.abort();

            attemptRef.current = null;

        };

    }, []);


    async function handleValidate(): Promise<void> {

        if (attemptRef.current) {

            return;

        }

        const attempt = new AbortController();

        attemptRef.current = attempt;

        setState({
            status: "loading"
        });


        try {

            const api = createWorkflowApi({
                requestData,
                requestNoContent
            });

            const result = await api.validate(
                workflow.id,
                attempt.signal
            );

            if (!attempt.signal.aborted) {

                setState({
                    status: "success",
                    result
                });

            }

        } catch (error) {

            if (attempt.signal.aborted) {

                return;

            }

            let message =
                "Unable to validate the workflow. Please try again.";

            if (
                error instanceof ApiError &&
                error.code === "WORKFLOW_NOT_FOUND"
            ) {

                message =
                    "This workflow is no longer available.";

            }

            setState({
                status: "error",
                message
            });

        } finally {

            if (attemptRef.current === attempt) {

                attemptRef.current = null;

            }

        }

    }


    const isValidating = state.status === "loading";


    return (

        <section
            className="workflow-validation-panel"
            aria-labelledby="workflow-validation-title"
            aria-busy={isValidating}
        >

            <div className="workflow-validation-header">

                <div>

                    <h2 id="workflow-validation-title">
                        Workflow validation
                    </h2>

                    <p>
                        Check whether the saved workflow is
                        ready for execution.
                    </p>

                </div>

                <button
                    type="button"
                    className="workflow-secondary-button"
                    disabled={isValidating}
                    onClick={handleValidate}
                >

                    {isValidating ? (

                        <LoaderCircle
                            size={18}
                            className="loading-spinner"
                            aria-hidden="true"
                        />

                    ) : (

                        <ShieldCheck
                            size={18}
                            aria-hidden="true"
                        />

                    )}

                    {isValidating
                        ? "Validating..."
                        : "Validate workflow"}

                </button>

            </div>


            {state.status === "idle" && (

                <p className="workflow-validation-hint">

                    Run validation to check the saved workflow
                    for configuration errors.

                </p>

            )}


            {state.status === "error" && (

                <div
                    className="auth-alert"
                    role="alert"
                >

                    <CircleAlert
                        size={18}
                        aria-hidden="true"
                    />

                    <span>{state.message}</span>

                </div>

            )}


            {state.status === "success" &&
                state.result.valid && (

                    <div
                        className="auth-success"
                        role="status"
                    >

                        <CircleCheck
                            size={18}
                            aria-hidden="true"
                        />

                        <span>
                            Validation passed.
                            Your workflow is ready for execution.
                        </span>

                    </div>

                )}


            {state.status === "success" &&
                !state.result.valid && (

                    <div className="workflow-validation-results">

                        <div
                            className="auth-alert"
                            role="status"
                        >

                            <CircleAlert
                                size={18}
                                aria-hidden="true"
                            />

                            <span>

                                Validation failed.

                                {" "}

                                {state.result.errors.length}

                                {" "}

                                {state.result.errors.length === 1
                                    ? "issue found."
                                    : "issues found."}

                            </span>

                        </div>


                        <ul className="workflow-validation-errors">

                            {state.result.errors.map(
                                (issue, index) => (

                                    <li
                                        key={`${issue.code}:${index}`}
                                        className="workflow-validation-error"
                                    >

                                        <span className="workflow-validation-error-code">

                                            {issue.code}

                                        </span>

                                        <p>{issue.message}</p>


                                        {(issue.nodeId || issue.path) && (

                                            <div className="workflow-validation-error-location">

                                                {issue.nodeId && (

                                                    <span>
                                                        Node: {issue.nodeId}
                                                    </span>

                                                )}

                                                {issue.path && (

                                                    <span>
                                                        Field: {issue.path}
                                                    </span>

                                                )}

                                            </div>

                                        )}

                                    </li>

                                )
                            )}

                        </ul>

                    </div>

                )}

        </section>

    );

}