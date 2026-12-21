import { activeStatus, executionPoll } from "./execution.poll.ts";
import { useEffect, useState } from "react";

import {
    History,
    RefreshCw,
    LoaderCircle,
    CircleAlert,
    ChevronLeft,
    ChevronRight
} from "lucide-react";

import { useAuth } from "../auth/auth.context.ts";

import { ApiError } from "../../services/api.ts";

import { createExecutionApi } from "./execution.api.ts";

import { executionStatusSchema } from "./execution.schemas.ts";

import type {
    ExecutionPage,
    ExecutionStatus
} from "./execution.types.ts";

import { Link } from "react-router";


const PAGE_SIZE = 20;

type StatusFilter = "ALL" | ExecutionStatus;


type HistoryState =

    | { status: "loading" }

    | {
        status: "success";
        page: ExecutionPage;
    }

    | {
        status: "error";
        message: string;
    };


interface HistoryResult {

    key: string;

    state: HistoryState;

}


interface ExecutionHistoryListProps {

    workflowId: string;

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


export default function ExecutionHistoryList({
    workflowId
}: ExecutionHistoryListProps) {

    const { requestData } = useAuth();

    const [filter, setFilter] =
        useState<StatusFilter>("ALL");

    const [cursors, setCursors] =
        useState<Array<string | undefined>>([
            undefined
        ]);

    const [refreshVersion, setRefreshVersion] =
        useState(0);

    const [result, setResult] =
        useState<HistoryResult | null>(null);


    const currentCursor =
        cursors[cursors.length - 1];


    const requestKey = JSON.stringify([

        workflowId,

        filter,

        currentCursor,

        refreshVersion

    ]);


    const state: HistoryState =

        result?.key === requestKey

            ? result.state

            : { status: "loading" };


    useEffect(() => {

        const controller = new AbortController();

        const api = createExecutionApi({
            requestData
        });


        const poll = executionPoll(controller.signal, loadExecutions);

        async function loadExecutions(): Promise<void> {

            try {

                const page = await api.list(

                    workflowId,

                    {

                        limit: PAGE_SIZE,

                        ...(filter !== "ALL"
                            ? { status: filter }
                            : {}),

                        ...(currentCursor !== undefined
                            ? { cursor: currentCursor }
                            : {})

                    },

                    controller.signal

                );


                if (!controller.signal.aborted) {
                    poll.update(page.items.some(item => activeStatus(item.status)));

                    setResult({

                        key: requestKey,

                        state: {
                            status: "success",
                            page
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

                    error.code === "WORKFLOW_NOT_FOUND"

                        ? "This workflow is no longer available."

                        : "Unable to load execution history. Please try again.";


                setResult({

                    key: requestKey,

                    state: {
                        status: "error",
                        message
                    }

                });

            }

        }


        void loadExecutions();


        return () => {

            controller.abort();

        };

    }, [

        workflowId,

        filter,

        currentCursor,

        refreshVersion,

        requestKey,

        requestData

    ]);


    function changeFilter(value: string): void {

        const parsed =
            executionStatusSchema.safeParse(value);

        if (value !== "ALL" && !parsed.success) {

            return;

        }

        setFilter(
            parsed.success ? parsed.data : "ALL"
        );

        setCursors([undefined]);

    }


    function refresh(): void {

        setCursors([undefined]);

        setRefreshVersion(
            previous => previous + 1
        );

    }


    function retry(): void {

        setRefreshVersion(
            previous => previous + 1
        );

    }


    function previousPage(): void {

        if (
            state.status !== "success" ||
            cursors.length <= 1
        ) {

            return;

        }

        setCursors(
            previous => previous.slice(0, -1)
        );

    }


    function nextPage(): void {

        if (
            state.status !== "success" ||
            !state.page.nextCursor ||
            cursors.includes(state.page.nextCursor)
        ) {

            return;

        }

        const cursor = state.page.nextCursor;

        setCursors(
            previous => [...previous, cursor]
        );

    }


    const isLoading = state.status === "loading";


    return (

        <section
            className="execution-history-panel"
            aria-labelledby="execution-history-title"
            aria-busy={isLoading}
        >

            <div className="execution-history-heading">

                <h2 id="execution-history-title">

                    Execution history

                </h2>


                <div className="execution-history-controls">

                    <label
                        className="execution-filter-label"
                        htmlFor="execution-status-filter"
                    >

                        Status

                    </label>


                    <select
                        id="execution-status-filter"
                        className="execution-status-filter"
                        value={filter}
                        onChange={event => {

                            changeFilter(event.target.value);

                        }}
                    >

                        <option value="ALL">All statuses</option>

                        <option value="PENDING">Pending</option>

                        <option value="RUNNING">Running</option>

                        <option value="COMPLETED">Completed</option>

                        <option value="FAILED">Failed</option>

                    </select>


                    <button
                        type="button"
                        className="workflow-secondary-button"
                        disabled={isLoading}
                        onClick={refresh}
                    >

                        <RefreshCw
                            size={17}
                            aria-hidden="true"
                        />

                        Refresh

                    </button>

                </div>

            </div>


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

                    <p>Loading executions...</p>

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
                        onClick={retry}
                    >
                        Retry
                    </button>

                </div>

            )}


            {state.status === "success" && (

                <>

                    {state.page.items.length === 0 ? (

                        <div className="execution-history-empty">

                            <History
                                size={32}
                                aria-hidden="true"
                            />

                            <h3>
                                {filter === "ALL"
                                    ? "No executions yet"
                                    : "No matching executions"}
                            </h3>

                            <p>

                                {filter === "ALL"

                                    ? "Execution records will appear here when your workflow runs."

                                    : "Try selecting a different status."}

                            </p>

                        </div>

                    ) : (

                        <div className="execution-table-container">

                            <table
                                className="execution-table"
                                aria-label="Workflow execution history"
                            >

                                <thead>

                                    <tr>

                                        <th scope="col">Execution ID</th>

                                        <th scope="col">Origin</th>
                                        <th scope="col">Status</th>

                                        <th scope="col">Created</th>

                                        <th scope="col">Started</th>

                                        <th scope="col">Completed</th>

                                    </tr>

                                </thead>


                                <tbody>

                                    {state.page.items.map(execution => (

                                        <tr key={execution.id}>

                                            <td>

                                                <Link
    to={`/executions/${execution.id}`}
    className="execution-id execution-id-link"
    title={execution.id}
    aria-label={`View execution ${execution.id}`}
>

    {execution.id.slice(0, 8)}…{execution.id.slice(-4)}

</Link>

                                            </td>
                                            <td>{execution.origin ?? "MANUAL"}</td>


                                            <td>

                                                <span
                                                    className={
                                                        `execution-status execution-status--${execution.status.toLowerCase()}`
                                                    }
                                                >

                                                    {execution.status}

                                                </span>

                                            </td>


                                            <td>
                                                {formatDate(execution.createdAt)}
                                            </td>

                                            <td>
                                                {formatDate(execution.startedAt)}
                                            </td>

                                            <td>
                                                {formatDate(execution.completedAt)}
                                            </td>

                                        </tr>

                                    ))}

                                </tbody>

                            </table>

                        </div>

                    )}


                    <div className="execution-selector-pagination">

                        <span>

                            Page {cursors.length}

                            {" · "}

                            {state.page.items.length} executions

                        </span>


                        <div className="execution-pagination-buttons">

                            <button
                                type="button"
                                className="workflow-secondary-button"
                                disabled={cursors.length <= 1}
                                onClick={previousPage}
                            >

                                <ChevronLeft
                                    size={17}
                                    aria-hidden="true"
                                />

                                Previous

                            </button>


                            <button
                                type="button"
                                className="workflow-secondary-button"
                                disabled={
                                    !state.page.nextCursor ||
                                    cursors.includes(
                                        state.page.nextCursor
                                    )
                                }
                                onClick={nextPage}
                            >

                                Next

                                <ChevronRight
                                    size={17}
                                    aria-hidden="true"
                                />

                            </button>

                        </div>

                    </div>

                </>

            )}

        </section>

    );

}