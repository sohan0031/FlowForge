import {
    useEffect,
    useState
} from "react";

import {
    ChevronLeft,
    ChevronRight,
    RefreshCw,
    LoaderCircle,
    CircleAlert
} from "lucide-react";

import { useAuth } from "../auth/auth.context.ts";

import { createWorkflowApi } from
    "../workflows/workflow.api.ts";

import type {
    WorkflowPage
} from "../workflows/workflow.types.ts";


const PAGE_SIZE = 20;


type SelectorState =

    | { status: "loading" }

    | {
        status: "success";
        page: WorkflowPage;
    }

    | {
        status: "error";
        message: string;
    };


interface ExecutionWorkflowSelectorProps {

    selectedWorkflowId: string | null;

    onSelect: (workflowId: string | null) => void;

}


export default function ExecutionWorkflowSelector({

    selectedWorkflowId,

    onSelect

}: ExecutionWorkflowSelectorProps) {

    const {

        requestData,

        requestNoContent

    } = useAuth();


    const [state, setState] =
        useState<SelectorState>({
            status: "loading"
        });


    const [cursors, setCursors] =
        useState<Array<string | undefined>>([
            undefined
        ]);


    const [refreshVersion, setRefreshVersion] =
        useState(0);


    const currentCursor =
        cursors[cursors.length - 1];


    useEffect(() => {

        const controller = new AbortController();

        const api = createWorkflowApi({

            requestData,

            requestNoContent

        });


        async function loadWorkflows(): Promise<void> {

            try {

                const page = await api.list(

                    {

                        limit: PAGE_SIZE,

                        ...(currentCursor !== undefined
                            ? { cursor: currentCursor }
                            : {})

                    },

                    controller.signal

                );


                if (!controller.signal.aborted) {

                    setState({

                        status: "success",

                        page

                    });

                }

            } catch {

                if (!controller.signal.aborted) {

                    setState({

                        status: "error",

                        message:
                            "Unable to load workflows. Please try again."

                    });

                }

            }

        }


        void loadWorkflows();


        return () => {

            controller.abort();

        };

    }, [

        currentCursor,

        refreshVersion,

        requestData,

        requestNoContent

    ]);


    function refresh(): void {

        setState({
            status: "loading"
        });

        setCursors([undefined]);

        setRefreshVersion(
            previous => previous + 1
        );

    }


    function retry(): void {

        setState({
            status: "loading"
        });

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

        setState({
            status: "loading"
        });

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

        const nextCursor = state.page.nextCursor;

        setState({
            status: "loading"
        });

        setCursors(
            previous => [...previous, nextCursor]
        );

    }


    const workflows =

        state.status === "success"

            ? state.page.items

            : [];


    const selectedWorkflowVisible = workflows.some(

        workflow =>

            workflow.id.toLowerCase() ===
            selectedWorkflowId?.toLowerCase()

    );


    const selectedOptionValue =

        workflows.find(
            workflow =>

                workflow.id.toLowerCase() ===
                selectedWorkflowId?.toLowerCase()
        )?.id

        ?? selectedWorkflowId

        ?? "";


    const isLoading = state.status === "loading";


    return (

        <section
            className="execution-workflow-selector"
            aria-labelledby="execution-workflow-selector-title"
            aria-busy={isLoading}
        >

            <div className="execution-selector-heading">

                <div>

                    <h2 id="execution-workflow-selector-title">
                        Select workflow
                    </h2>

                    <p>
                        Choose a workflow to view its execution history.
                    </p>

                </div>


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


            <div className="execution-selector-field">

                <label htmlFor="execution-workflow-select">

                    Workflow

                </label>


                <select
                    id="execution-workflow-select"
                    value={selectedOptionValue}
                    disabled={state.status !== "success"}
                    onChange={event => {

                        onSelect(
                            event.target.value || null
                        );

                    }}
                >

                    <option value="">

                        {isLoading
                            ? "Loading workflows..."
                            : "Choose a workflow"}

                    </option>


                    {selectedWorkflowId &&
                        !selectedWorkflowVisible && (

                            <option value={selectedWorkflowId}>

                                Selected workflow —
                                {" "}
                                {selectedWorkflowId.slice(0, 8)}

                            </option>

                        )}


                    {workflows.map(workflow => (

                        <option
                            key={workflow.id}
                            value={workflow.id}
                        >

                            {workflow.name}
                            {" — "}
                            {workflow.status === "READY"
                                ? "Ready"
                                : "Draft"}

                        </option>

                    ))}

                </select>

            </div>


            {state.status === "success" &&

                workflows.length === 0 && (

                    <p
                        className="execution-selector-empty"
                        role="status"
                    >

                        No active workflows on this page.

                    </p>

                )}


            <div className="execution-selector-pagination">

                <span>
                    Workflow page {cursors.length}
                </span>

                <div className="execution-pagination-buttons">

                    <button
                        type="button"
                        className="workflow-secondary-button"
                        disabled={
                            state.status !== "success" ||
                            cursors.length <= 1
                        }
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

                            state.status !== "success" ||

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

        </section>

    );

}