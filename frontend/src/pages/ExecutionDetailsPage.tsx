import ExecutionAttempts from "../features/executions/ExecutionAttempts";
import { activeStatus, executionPoll } from "../features/executions/execution.poll.ts";
import { useEffect, useState } from "react";

import {
    Link,
    useParams
} from "react-router";

import {
    ArrowLeft,
    RefreshCw,
    LoaderCircle,
    CircleAlert
} from "lucide-react";

import { z } from "zod";

import { useAuth } from "../features/auth/auth.context.ts";

import { ApiError } from "../services/api.ts";

import { createExecutionApi } from
    "../features/executions/execution.api.ts";

import type { ExecutionDetail } from
    "../features/executions/execution.types.ts";

import ExecutionJsonViewer from
    "../features/executions/ExecutionJsonViewer";

import NodeExecutionPanel from
    "../features/executions/NodeExecutionPanel";


type DetailState =

    | { status: "loading" }

    | {
        status: "success";
        execution: ExecutionDetail;
    }

    | {
        status: "error";
        message: string;
    };


interface DetailResult {

    version: number;

    state: DetailState;

}


const dateFormatter = new Intl.DateTimeFormat(

    undefined,

    {
        dateStyle: "medium",
        timeStyle: "short"
    }

);


function formatDate(value: string | null): string {

    return value === null

        ? "—"

        : dateFormatter.format(new Date(value));

}


function ExecutionDetailsContent({
    executionId
}: {
    executionId: string;
}) {

    const { requestData } = useAuth();

    const [version, setVersion] =
        useState(0);

    const [result, setResult] =
        useState<DetailResult | null>(null);


    const state: DetailState =

        result?.version === version

            ? result.state

            : { status: "loading" };


    useEffect(() => {

        const controller = new AbortController();

        const api = createExecutionApi({
            requestData
        });


        const poll = executionPoll(controller.signal, loadExecution);

        async function loadExecution(): Promise<void> {

            try {

                const execution = await api.get(

                    executionId,

                    controller.signal

                );

                if (!controller.signal.aborted) {
                    poll.update(activeStatus(execution.status));

                    setResult({

                        version,

                        state: {

                            status: "success",

                            execution

                        }

                    });

                }

            } catch (error) {
                poll.retry(error);

                if (controller.signal.aborted) {

                    return;

                }

                const message =

                    error instanceof ApiError &&

                    error.code === "EXECUTION_NOT_FOUND"

                        ? "This execution is no longer available."

                        : "Unable to load execution details. Please try again.";


                setResult({

                    version,

                    state: {

                        status: "error",

                        message

                    }

                });

            }

        }


        void loadExecution();


        return () => {

            controller.abort();

        };

    }, [
        executionId,
        version,
        requestData
    ]);


    function refresh(): void {

        setVersion(previous => previous + 1);

    }


    const backPath =

        state.status === "success"

            ? `/executions?workflowId=${state.execution.workflowId}`

            : "/executions";


    return (

        <>

            <Link
                to={backPath}
                className="execution-back-link"
            >

                <ArrowLeft
                    size={17}
                    aria-hidden="true"
                />

                Back to executions

            </Link>


            <header className="workspace-page-header">

                <div>

                    <h1>Execution details</h1>

                    <p>
                        Review workflow execution status and results.
                    </p>

                </div>


                <button
                    type="button"
                    className="workflow-secondary-button"
                    disabled={state.status === "loading"}
                    onClick={refresh}
                >

                    <RefreshCw
                        size={17}
                        aria-hidden="true"
                    />

                    Refresh

                </button>

            </header>


            {state.status === "loading" && (

                <div
                    className="execution-history-empty"
                    role="status"
                >

                    <LoaderCircle
                        size={30}
                        className="loading-spinner"
                        aria-hidden="true"
                    />

                    <p>Loading execution details...</p>

                </div>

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

                    <button
                        type="button"
                        className="workflow-secondary-button"
                        onClick={refresh}
                    >

                        Retry

                    </button>

                </div>

            )}


            {state.status === "success" && (

                <div className="execution-page-content">

                    <section className="execution-history-panel">

                        <div className="execution-history-heading">

                            <h2>Execution overview</h2>

                            <span
                                className={
                                    `execution-status execution-status--${state.execution.status.toLowerCase()}`
                                }
                            >

                                {state.execution.status}

                            </span>

                        </div>


                        <dl className="execution-details-grid">

                            <div>

                                <dt>Execution ID</dt>

                                <dd>
                                    {state.execution.id}
                                </dd>

                            </div>

                            <div>

                                <dt>Workflow ID</dt>

                                <dd>
                                    {state.execution.workflowId}
                                </dd>

                            </div>

                            <div>

                                <dt>Origin</dt>
                                <dd>{state.execution.origin ?? "MANUAL"}</dd>
                            </div>
                            {state.execution.scheduledAt && <div>
                                <dt>Scheduled occurrence (UTC)</dt>
                                <dd>{state.execution.scheduledAt}</dd>
                            </div>}
                            <div>
                                <dt>Created at</dt>

                                <dd>
                                    {formatDate(state.execution.createdAt)}
                                </dd>

                            </div>

                            <div>

                                <dt>Started at</dt>

                                <dd>
                                    {formatDate(state.execution.startedAt)}
                                </dd>

                            </div>

                            <div>

                                <dt>Completed at</dt>

                                <dd>
                                    {formatDate(state.execution.completedAt)}
                                </dd>

                            </div>

                        </dl>

                    </section>


                    <section className="execution-history-panel">

                        <h2 className="execution-section-title">
                            Execution progress
                        </h2>


                        <div className="execution-progress-grid">

                            <div className="execution-progress-stat">

                                <span>Total nodes</span>

                                <strong>
                                    {state.execution.progress.totalNodes}
                                </strong>

                            </div>

                            <div className="execution-progress-stat">

                                <span>Completed</span>

                                <strong className="execution-count-completed">
                                    {state.execution.progress.completedNodes}
                                </strong>

                            </div>

                            <div className="execution-progress-stat">

                                <span>Failed</span>

                                <strong className="execution-count-failed">
                                    {state.execution.progress.failedNodes}
                                </strong>

                            </div>

                            <div className="execution-progress-stat">

                                <span>Skipped</span>

                                <strong>
                                    {state.execution.progress.skippedNodes}
                                </strong>

                            </div>

                        </div>


                        <progress
                            className="execution-progress-bar"
                            aria-label="Finished workflow nodes"
                            value={

                                state.execution.progress.completedNodes +

                                state.execution.progress.failedNodes +

                                state.execution.progress.skippedNodes

                            }
                            max={Math.max(
                                state.execution.progress.totalNodes,
                                1
                            )}
                        />


                        <p className="execution-progress-caption">

                            {

                                state.execution.progress.completedNodes +

                                state.execution.progress.failedNodes +

                                state.execution.progress.skippedNodes

                            }

                            {" of "}

                            {state.execution.progress.totalNodes}

                            {" nodes finished"}

                        </p>

                    </section>


                    <section className="execution-history-panel">

                        <h2 className="execution-section-title">
                            Execution results
                        </h2>

                        <ExecutionJsonViewer
                            title="Output"
                            value={state.execution.output}
                        />

                        <ExecutionJsonViewer
                            title="Error details"
                            value={state.execution.error}
                        />

                    </section>

                    <ExecutionAttempts key={"attempts-" + state.execution.id} execution={state.execution} />

                    <NodeExecutionPanel
    key={state.execution.id}
    executionId={state.execution.id}
/>

                </div>

            )}

        </>

    );

}


export default function ExecutionDetailsPage() {

    const { executionId } = useParams();

    const { user } = useAuth();

    const parsedId =
        z.uuid().safeParse(executionId);


    if (!user) {

        return null;

    }


    if (!parsedId.success) {

        return (

            <section className="execution-history-panel">

                <h2 className="execution-section-title">

                    Invalid execution identifier

                </h2>

                <Link
                    to="/executions"
                    className="execution-back-link"
                >

                    Back to executions

                </Link>

            </section>

        );

    }


    return (

        <ExecutionDetailsContent

            key={`${user.id}:${parsedId.data}`}

            executionId={parsedId.data}

        />

    );

}