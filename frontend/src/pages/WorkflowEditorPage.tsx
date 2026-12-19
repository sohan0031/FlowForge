import { useEffect, useState } from "react";

import { Link, useParams } from "react-router";

import {
    ArrowLeft,
    CircleAlert,
    LoaderCircle
} from "lucide-react";

import { useAuth } from "../features/auth/auth.context.ts";

import { ApiError } from "../services/api.ts";

import {
    createWorkflowApi
} from "../features/workflows/workflow.api.ts";

import type {
    WorkflowDetail
} from "../features/workflows/workflow.types.ts";

import WorkflowCanvas from
    "../features/workflows/editor/WorkflowCanvas";


type EditorState =
    | { status: "loading" }
    | { status: "success"; workflow: WorkflowDetail }
    | { status: "error"; message: string };


function WorkflowEditorContent({
    workflowId
}: { workflowId: string }) {

    const {
        requestData,
        requestNoContent
    } = useAuth();

    const [state, setState] = useState<EditorState>({
        status: "loading"
    });

    const [attempt, setAttempt] = useState(0);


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

                if (controller.signal.aborted) return;

                const unavailable =
                    error instanceof ApiError &&
                    (
                        error.status === 404 ||
                        error.status === 403 ||
                        error.code === "INVALID_WORKFLOW_ID"
                    );

                setState({

                    status: "error",

                    message: unavailable
                        ? "This workflow does not exist or is no longer accessible."
                        : "Unable to load this workflow. Please try again."

                });

            }

        }

        void loadWorkflow();

        return () => controller.abort();

    }, [
        workflowId,
        requestData,
        requestNoContent,
        attempt
    ]);


    function reload() {

        setState({ status: "loading" });

        setAttempt(previous => previous + 1);

    }


    return (

        <div className="workspace-page ff-editor-page">

            <Link
                to={`/workflows/${encodeURIComponent(workflowId)}`}
                className="workflow-back-link"
            >

                <ArrowLeft size={17} aria-hidden="true" />

                Back to workflow details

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

                            <h1>{state.workflow.name}</h1>

                            <p>
                                {state.workflow.definition.nodes.length} nodes

                                {" · "}

                                {state.workflow.definition.edges.length} connections
                            </p>

                        </div>

                        <span className="workflow-secondary-button ff-preview-label">
                            Read-only preview
                        </span>

                    </header>


                    <WorkflowCanvas
                        definition={state.workflow.definition}
                    />

                </>

            )}

        </div>

    );

}


export default function WorkflowEditorPage() {

    const { workflowId } = useParams();

    const { user } = useAuth();

    if (!user || !workflowId) return null;

    return (

        <WorkflowEditorContent
            key={`${user.id}:${workflowId}`}
            workflowId={workflowId}
        />

    );

}