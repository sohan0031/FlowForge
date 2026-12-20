import { activeStatus, executionPoll } from "./execution.poll.ts";
import { useEffect, useState } from "react";

import {
    LoaderCircle,
    CircleAlert,
    RefreshCw,
    GitBranch
} from "lucide-react";

import { useAuth } from "../auth/auth.context.ts";

import { ApiError } from "../../services/api.ts";

import { createExecutionApi } from "./execution.api.ts";

import type {
    NodeExecutionDetail
} from "./execution.types.ts";

import ExecutionJsonViewer from "./ExecutionJsonViewer";


type NodesState =

    | { status: "loading" }

    | {
        status: "success";
        nodes: NodeExecutionDetail[];
    }

    | {
        status: "error";
        message: string;
    };


interface NodesResult {

    key: string;

    state: NodesState;

}


const dateFormatter = new Intl.DateTimeFormat(

    undefined,

    {
        dateStyle: "medium",
        timeStyle: "short"
    }

);


const numberFormatter =
    new Intl.NumberFormat();


function formatDate(value: string | null): string {

    return value === null

        ? "—"

        : dateFormatter.format(new Date(value));

}


function formatDuration(value: number | null): string {

    return value === null

        ? "—"

        : `${numberFormatter.format(value)} ms`;

}


function NodeExecutionCard({
    node
}: {
    node: NodeExecutionDetail;
}) {

    const [isExpanded, setIsExpanded] =
        useState(false);


    return (

        <details
            className="node-execution-card"
            onToggle={event => {

                setIsExpanded(
                    event.currentTarget.open
                );

            }}
        >

            <summary className="node-execution-summary">

                <span className="node-execution-identity">

                    <GitBranch
                        size={20}
                        aria-hidden="true"
                    />

                    <span>

                        <strong>{node.nodeId}</strong>

                        <span className="node-execution-type">
                            {node.nodeType}
                        </span>

                    </span>

                </span>


                <span className="node-execution-summary-status">

                    <span
                        className={
                            `execution-status execution-status--${node.status.toLowerCase()}`
                        }
                    >

                        {node.status}

                    </span>


                    <span className="node-execution-duration">

                        {formatDuration(node.durationMs)}

                    </span>

                </span>

            </summary>


            {isExpanded && (

                <div className="node-execution-content">

                    <dl className="execution-details-grid">

                        <div>

                            <dt>Node type</dt>

                            <dd>{node.nodeType}</dd>

                        </div>

                        <div>

                            <dt>Duration</dt>

                            <dd>
                                {formatDuration(node.durationMs)}
                            </dd>

                        </div>

                        <div>

                            <dt>Started at</dt>

                            <dd>
                                {formatDate(node.startedAt)}
                            </dd>

                        </div>

                        <div>

                            <dt>Completed at</dt>

                            <dd>
                                {formatDate(node.completedAt)}
                            </dd>

                        </div>

                    </dl>


                    {node.skipReason !== null && (

                        <div className="node-execution-skip-reason">

                            <strong>
                                Skipped-node reason
                            </strong>

                            <p>
                                {node.skipReason}
                            </p>

                        </div>

                    )}


                    <ExecutionJsonViewer

                        title="Node input"

                        value={node.input}

                    />


                    <ExecutionJsonViewer

                        title="Node output"

                        value={node.output}

                    />


                    <ExecutionJsonViewer

                        title="Node error"

                        value={node.error}

                    />

                </div>

            )}

        </details>

    );

}


interface NodeExecutionPanelProps {

    executionId: string;

}


export default function NodeExecutionPanel({
    executionId
}: NodeExecutionPanelProps) {

    const { requestData } = useAuth();

    const [version, setVersion] =
        useState(0);

    const [result, setResult] =
        useState<NodesResult | null>(null);


    const requestKey =
        `${executionId}:${version}`;


    const state: NodesState =

        result?.key === requestKey

            ? result.state

            : { status: "loading" };


    useEffect(() => {

        const controller = new AbortController();

        const api = createExecutionApi({
            requestData
        });


        const poll = executionPoll(controller.signal, loadNodes);

        async function loadNodes(): Promise<void> {

            try {

                const response = await api.listNodes(

                    executionId,

                    controller.signal

                );


                if (!controller.signal.aborted) {
                    poll.update(response.items.some(item => activeStatus(item.status)));

                    setResult({

                        key: requestKey,

                        state: {

                            status: "success",

                            nodes: response.items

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

                        : "Unable to load node results. Please try again.";


                setResult({

                    key: requestKey,

                    state: {

                        status: "error",

                        message

                    }

                });

            }

        }


        void loadNodes();


        return () => {

            controller.abort();

        };

    }, [

        executionId,

        requestKey,

        requestData

    ]);


    function refresh(): void {

        setVersion(
            previous => previous + 1
        );

    }


    const isLoading =
        state.status === "loading";


    return (

        <section
            className="execution-history-panel"
            aria-labelledby="node-execution-panel-title"
            aria-busy={isLoading}
        >

            <div className="execution-history-heading">

                <h2 id="node-execution-panel-title">

                    Node execution results

                </h2>


                <button
                    type="button"
                    className="workflow-secondary-button"
                    disabled={isLoading}
                    onClick={refresh}
                >

                    {isLoading ? (

                        <LoaderCircle
                            size={17}
                            className="loading-spinner"
                            aria-hidden="true"
                        />

                    ) : (

                        <RefreshCw
                            size={17}
                            aria-hidden="true"
                        />

                    )}

                    Refresh

                </button>

            </div>


            {state.status === "loading" && (

                <div
                    className="execution-history-empty"
                    role="status"
                >

                    <LoaderCircle
                        size={28}
                        className="loading-spinner"
                        aria-hidden="true"
                    />

                    <p>Loading node results...</p>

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

                state.nodes.length === 0 ? (

                    <div className="execution-history-empty">

                        <GitBranch
                            size={32}
                            aria-hidden="true"
                        />

                        <h3>No node results yet</h3>

                        <p>
                            Node results will appear when they
                            are recorded by the execution engine.
                        </p>

                    </div>

                ) : (

                    <div className="node-execution-list">

                        <p className="node-execution-count">

                            {state.nodes.length}

                            {" "}

                            {state.nodes.length === 1
                                ? "node record"
                                : "node records"}

                        </p>


                        {state.nodes.map(node => (

                            <NodeExecutionCard

                                key={node.id}

                                node={node}

                            />

                        ))}

                    </div>

                )

            )}

        </section>

    );

}