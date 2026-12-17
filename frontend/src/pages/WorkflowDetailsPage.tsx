    import {
    useEffect,
    useRef,
    useState
} from "react";

import type { FormEvent } from "react";

import {
    Link,
    useParams
} from "react-router";

import {
    ArrowLeft,
    LoaderCircle,
    CircleAlert,
    CircleCheck,
    Save
} from "lucide-react";

import {
    useAuth
} from "../features/auth/auth.context.ts";

import {
    ApiError
} from "../services/api.ts";

import {
    createWorkflowApi
} from "../features/workflows/workflow.api.ts";

import type {
    WorkflowDetail
} from "../features/workflows/workflow.types.ts";

import {
    validateWorkflowMetadata,
    normalizeWorkflowMetadata,
    getWorkflowFormFeedback
} from "../features/workflows/workflow.forms.ts";

import type {
    WorkflowMetadata,
    WorkflowField,
    WorkflowFieldErrors
} from "../features/workflows/workflow.forms.ts";

import WorkflowMetadataFields from
    "../features/workflows/WorkflowMetadataFields";

import WorkflowValidationPanel from
    "../features/workflows/WorkflowValidationPanel";

import WorkflowDeletePanel from
    "../features/workflows/WorkflowDeletePanel";


const dateFormatter = new Intl.DateTimeFormat(
    undefined,
    {
        dateStyle: "medium",
        timeStyle: "short"
    }
);


type DetailsState =
    | { status: "loading" }
    | { status: "success"; workflow: WorkflowDetail }
    | { status: "error"; message: string };


// ==========================================
// WORKFLOW METADATA EDITOR
// ==========================================

interface MetadataEditorProps {
    workflow: WorkflowDetail;
    onSaved: (workflow: WorkflowDetail) => void;
    onReload: () => void;
}


function MetadataEditor({
    workflow,
    onSaved,
    onReload
}: MetadataEditorProps) {

    const {
        requestData,
        requestNoContent
    } = useAuth();

    const [values, setValues] =
        useState<WorkflowMetadata>({
            name: workflow.name,
            description: workflow.description ?? ""
        });

    const [errors, setErrors] =
        useState<WorkflowFieldErrors>({});

    const [message, setMessage] =
        useState<string | null>(null);

    const [isSubmitting, setIsSubmitting] =
        useState(false);

    const [conflicted, setConflicted] =
        useState(false);

    const controllerRef =
        useRef<AbortController | null>(null);


    const normalized =
        normalizeWorkflowMetadata(values);

    const isDirty =
        normalized.name !== workflow.name ||
        normalized.description !== workflow.description;


    useEffect(() => {

        return () => {

            controllerRef.current?.abort();

            controllerRef.current = null;

        };

    }, []);


    function handleChange(
        field: WorkflowField,
        value: string
    ): void {

        setValues(previous => ({
            ...previous,
            [field]: value
        }));

        setErrors(previous => ({
            ...previous,
            [field]: undefined
        }));

        if (!conflicted) {

            setMessage(null);

        }

    }


    function reset(): void {

        setValues({
            name: workflow.name,
            description: workflow.description ?? ""
        });

        setErrors({});

        setMessage(null);

    }


    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ): Promise<void> {

        event.preventDefault();

        if (
            controllerRef.current ||
            !isDirty ||
            conflicted
        ) {

            return;

        }


        const validationErrors =
            validateWorkflowMetadata(values);

        setErrors(validationErrors);

        setMessage(null);

        if (
            Object.keys(validationErrors).length > 0
        ) {

            setMessage(
                "Please check the highlighted fields."
            );

            return;

        }


        const controller = new AbortController();

        controllerRef.current = controller;

        setIsSubmitting(true);


        try {

            const api = createWorkflowApi({
                requestData,
                requestNoContent
            });


            // Retrieve the latest persisted graph
            // before performing a full PUT update.

            const latest = await api.get(
                workflow.id,
                controller.signal
            );

            controller.signal.throwIfAborted();


            // Avoid overwriting changes made since
            // this workflow was originally loaded.

            if (
                latest.updatedAt !== workflow.updatedAt
            ) {

                setConflicted(true);

                setMessage(
                    "This workflow has changed since you opened it. Reload before editing again."
                );

                return;

            }


            const updated = await api.update(

                workflow.id,

                {
                    ...normalized,

                    // Preserve every node and edge.
                    definition: latest.definition
                },

                controller.signal

            );

            controller.signal.throwIfAborted();

            onSaved(updated);

        } catch (error) {

            if (!controller.signal.aborted) {

                const feedback =
                    getWorkflowFormFeedback(error);

                setErrors(feedback.fields);

                setMessage(feedback.message);

            }

        } finally {

            if (
                controllerRef.current === controller
            ) {

                controllerRef.current = null;

                setIsSubmitting(false);

            }

        }

    }


    return (

        <section className="workflow-form-card">

            <h2 className="workflow-editor-heading">

                Workflow information

            </h2>


            <form
                className="workflow-form"
                onSubmit={handleSubmit}
                noValidate
                aria-busy={isSubmitting}
            >

                {message && (

                    <div
                        className="auth-alert"
                        role="alert"
                    >

                        <CircleAlert
                            size={18}
                            aria-hidden="true"
                        />

                        <span>{message}</span>

                    </div>

                )}


                <WorkflowMetadataFields

                    idPrefix="edit-workflow"

                    values={values}

                    errors={errors}

                    disabled={
                        isSubmitting || conflicted
                    }

                    onChange={handleChange}

                />


                <div className="workflow-form-actions">

                    {conflicted ? (

                        <button
                            type="button"
                            className="workflow-secondary-button"
                            onClick={onReload}
                        >

                            Reload and discard edits

                        </button>

                    ) : (

                        <>

                            <button
                                type="button"
                                className="workflow-secondary-button"
                                disabled={
                                    !isDirty || isSubmitting
                                }
                                onClick={reset}
                            >

                                Discard changes

                            </button>


                            <button
                                type="submit"
                                className="workflow-primary-button"
                                disabled={
                                    !isDirty || isSubmitting
                                }
                            >

                                {isSubmitting ? (

                                    <>

                                        <LoaderCircle
                                            size={18}
                                            className="loading-spinner"
                                            aria-hidden="true"
                                        />

                                        Saving...

                                    </>

                                ) : (

                                    <>

                                        <Save
                                            size={18}
                                            aria-hidden="true"
                                        />

                                        Save changes

                                    </>

                                )}

                            </button>

                        </>

                    )}

                </div>

            </form>

        </section>

    );

}


// ==========================================
// WORKFLOW DETAILS CONTENT
// ==========================================

function WorkflowDetailsContent({
    workflowId
}: {
    workflowId: string;
}) {

    const {
        requestData,
        requestNoContent
    } = useAuth();


    const [state, setState] =
        useState<DetailsState>({
            status: "loading"
        });

    const [attempt, setAttempt] =
        useState(0);

    const [notice, setNotice] =
        useState<string | null>(null);


    useEffect(() => {

        const controller = new AbortController();

        const api = createWorkflowApi({
            requestData,
            requestNoContent
        });


        async function loadWorkflow() {

            try {

                const workflow = await api.get(

                    workflowId,

                    controller.signal

                );

                if (!controller.signal.aborted) {

                    setState({
                        status: "success",
                        workflow
                    });

                }

            } catch (error) {

                if (
                    controller.signal.aborted ||

                    (
                        error instanceof DOMException &&
                        error.name === "AbortError"
                    )
                ) {

                    return;

                }


                const notFound =
                    error instanceof ApiError &&
                    error.status === 404;

                setState({

                    status: "error",

                    message: notFound

                        ? "This workflow does not exist or is no longer accessible."

                        : "Unable to load this workflow."

                });

            }

        }


        void loadWorkflow();

        return () => {

            controller.abort();

        };

    }, [

        workflowId,

        requestData,

        requestNoContent,

        attempt

    ]);


    function reload(): void {

        setNotice(null);

        setState({
            status: "loading"
        });

        setAttempt(previous => previous + 1);

    }


    function handleSaved(
        workflow: WorkflowDetail
    ): void {

        setState({
            status: "success",
            workflow
        });

        setNotice(
            "Workflow details saved successfully."
        );

    }


    return (

        <div className="workspace-page">

            <Link
                to="/workflows"
                className="workflow-back-link"
            >

                <ArrowLeft
                    size={17}
                    aria-hidden="true"
                />

                Back to workflows

            </Link>


            {state.status === "loading" && (

                <div
                    className="recent-workflow-state"
                    role="status"
                >

                    <LoaderCircle
                        size={28}
                        className="loading-spinner"
                        aria-hidden="true"
                    />

                    <p>Loading workflow...</p>

                </div>

            )}


            {state.status === "error" && (

                <section
                    className="workspace-empty"
                    role="alert"
                >

                    <CircleAlert
                        size={32}
                        className="recent-error-icon"
                        aria-hidden="true"
                    />

                    <h1>Workflow unavailable</h1>

                    <p>{state.message}</p>

                    <button
                        type="button"
                        className="retry-button"
                        onClick={reload}
                    >

                        Try again

                    </button>

                </section>

            )}


            {state.status === "success" && (

                <>

                    <header className="workspace-page-header">

                        <div>

                            <h1>
                                {state.workflow.name}
                            </h1>

                            <p>
                                Manage workflow information.
                            </p>

                        </div>

                        <span

                            className={
                                `workflow-status workflow-status-${state.workflow.status.toLowerCase()}`
                            }

                        >

                            <span
                                className="workflow-status-dot"
                                aria-hidden="true"
                            />

                            {state.workflow.status === "READY"
                                ? "Ready"
                                : "Draft"}

                        </span>

                    </header>


                    <dl className="workflow-details-summary">

                        <div className="workflow-detail-stat">

                            <dt>Nodes</dt>

                            <dd>
                                {state.workflow.definition.nodes.length}
                            </dd>

                        </div>


                        <div className="workflow-detail-stat">

                            <dt>Connections</dt>

                            <dd>
                                {state.workflow.definition.edges.length}
                            </dd>

                        </div>


                        <div className="workflow-detail-stat">

                            <dt>Last updated</dt>

                            <dd className="workflow-detail-date">

                                <time
                                    dateTime={
                                        state.workflow.updatedAt
                                    }
                                >

                                    {dateFormatter.format(

                                        new Date(
                                            state.workflow.updatedAt
                                        )

                                    )}

                                </time>

                            </dd>

                        </div>

                    </dl>


                    {notice && (

                        <div
                            className="auth-success"
                            role="status"
                        >

                            <CircleCheck
                                size={18}
                                aria-hidden="true"
                            />

                            <span>{notice}</span>

                        </div>

                    )}


                    <MetadataEditor

                        key={
                            `${state.workflow.id}:${state.workflow.updatedAt}`
                        }

                        workflow={state.workflow}

                        onSaved={handleSaved}

                        onReload={reload}

                    />
                    <WorkflowValidationPanel
    key={`validation:${state.workflow.id}:${state.workflow.updatedAt}`}
    workflow={state.workflow}
/>
<WorkflowDeletePanel
    key={state.workflow.id}
    workflow={state.workflow}
/>

                </>

            )}

        </div>

    );

}


// ==========================================
// ROUTE ENTRY POINT
// ==========================================

export default function WorkflowDetailsPage() {

    const { workflowId } = useParams();

    const { user } = useAuth();

    if (!user || !workflowId) {

        return null;

    }

    return (

        <WorkflowDetailsContent

            key={`${user.id}:${workflowId}`}

            workflowId={workflowId}

        />

    );

}