import {

    useEffect,

    useRef,

    useState

} from "react";

import {

    GitBranch,

    RefreshCw,

    LoaderCircle,

    CircleAlert,

    ChevronLeft,

    ChevronRight,

    Plus

} from "lucide-react";

import {

    useAuth

} from "../features/auth/auth.context.ts";

import {

    createWorkflowApi,

    isWorkflowStatus

} from "../features/workflows/workflow.api.ts";

import type {

    WorkflowPage,

    WorkflowStatus

} from "../features/workflows/workflow.types.ts";

import { Link } from "react-router";


type StatusFilter = "ALL" | WorkflowStatus;


type PageState =

    | {
        status: "loading";
    }

    | {
        status: "success";
        page: WorkflowPage;
    }

    | {
        status: "error";
        message: string;
    };


const PAGE_SIZE = 20;


const dateFormatter = new Intl.DateTimeFormat(

    undefined,

    {
        dateStyle: "medium",
        timeStyle: "short"
    }

);


function WorkflowManagement() {

    const {

        requestData,

        requestNoContent

    } = useAuth();


    const [filter, setFilter] =
        useState<StatusFilter>("ALL");


    const [cursorHistory, setCursorHistory] =
        useState<(string | null)[]>([null]);


    const [state, setState] =
        useState<PageState>({
            status: "loading"
        });


    const [attempt, setAttempt] =
        useState(0);


    const controllerRef =
        useRef<AbortController | null>(null);


    const cursor =
        cursorHistory[cursorHistory.length - 1] ?? null;


    const pageNumber = cursorHistory.length;


    useEffect(() => {

        const controller = new AbortController();

        controllerRef.current = controller;


        const api = createWorkflowApi({

            requestData,

            requestNoContent

        });


        async function loadWorkflows() {

            try {

                const page = await api.list(

                    {

                        limit: PAGE_SIZE,

                        ...(filter !== "ALL"

                            ? { status: filter }

                            : {}),

                        ...(cursor !== null

                            ? { cursor }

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


                setState({

                    status: "error",

                    message:
                        "Unable to load your workflows. Please try again."

                });

            }

        }


        void loadWorkflows();


        return () => {

            controller.abort();

            if (controllerRef.current === controller) {

                controllerRef.current = null;

            }

        };

    }, [

        requestData,

        requestNoContent,

        filter,

        cursor,

        attempt

    ]);


    function prepareLoad(): void {

        controllerRef.current?.abort();

        setState({

            status: "loading"

        });

    }


    function changeFilter(value: string): void {

        if (
            value !== "ALL" &&
            !isWorkflowStatus(value)
        ) {

            return;

        }

        if (value === filter) {

            return;

        }


        prepareLoad();

        setFilter(value);

        setCursorHistory([null]);

    }


    function refresh(): void {

        prepareLoad();

        setCursorHistory([null]);

        setAttempt(previous => previous + 1);

    }


    function retry(): void {

        prepareLoad();

        setAttempt(previous => previous + 1);

    }


    function previousPage(): void {

        if (cursorHistory.length <= 1) {

            return;

        }


        prepareLoad();

        setCursorHistory(previous =>

            previous.slice(0, -1)

        );

    }


    function nextPage(): void {

        if (

            state.status !== "success" ||

            state.page.nextCursor === null

        ) {

            return;

        }


        const nextCursor = state.page.nextCursor;

        if (cursorHistory.includes(nextCursor)) {

            return;

        }


        prepareLoad();

        setCursorHistory(previous => [

            ...previous,

            nextCursor

        ]);

    }


    const canGoNext =

        state.status === "success" &&

        state.page.nextCursor !== null &&

        !cursorHistory.includes(state.page.nextCursor);


    return (

        <div className="workspace-page flows flows-library">

            <header className="workspace-page-header">

    <div>

        <h1>Workflows</h1>

        <p>
            Manage your automated workflows.
        </p>

    </div>

    <Link

        to="/workflows/new"

        className="workflow-primary-button"

    >

        <Plus
            size={19}
            aria-hidden="true"
        />

        New workflow

    </Link>

</header>


            <div className="workflow-toolbar">

                <div className="workflow-filter">

                    <label htmlFor="workflow-status-filter">

                        Status

                    </label>

                    <select

                        id="workflow-status-filter"

                        value={filter}

                        onChange={event =>

                            changeFilter(event.target.value)

                        }

                    >

                        <option value="ALL">
                            All statuses
                        </option>

                        <option value="DRAFT">
                            Draft
                        </option>

                        <option value="READY">
                            Ready
                        </option>

                    </select>

                </div>


                <button

                    type="button"

                    className="workflow-refresh-button"

                    onClick={refresh}

                    disabled={
                        state.status === "loading"
                    }

                >

                    <RefreshCw

                        size={17}

                        aria-hidden="true"

                    />

                    Refresh

                </button>

            </div>


            <section

                className="recent-workflow-panel"

                aria-label="Your workflows"

                aria-busy={
                    state.status === "loading"
                }

            >


                {state.status === "loading" && (

                    <div

                        className="recent-workflow-state skeleton"

                        role="status"

                    >

                        <LoaderCircle

                            className="loading-spinner"

                            size={28}

                            aria-hidden="true"

                        />

                        <p>Loading workflows...</p>

                    </div>

                )}


                {state.status === "error" && (

                    <div

                        className="recent-workflow-state"

                        role="alert"

                    >

                        <CircleAlert

                            size={28}

                            className="recent-error-icon"

                            aria-hidden="true"

                        />

                        <h3>Unable to load workflows</h3>

                        <p>{state.message}</p>

                        <button

                            type="button"

                            className="retry-button"

                            onClick={retry}

                        >

                            Try again

                        </button>

                    </div>

                )}


                {state.status === "success" &&

                    state.page.items.length === 0 && (

                    <div className="recent-workflow-state">

                        <svg aria-hidden="true" className="ff-empty-art" viewBox="0 0 250 86" fill="none">
                            <path d="M40 42H110C158 42 127 12 185 12H222M110 42C158 42 127 74 185 74H222"
                                stroke="currentColor" strokeWidth="2" strokeDasharray="3 5"/>
                            {[ [24,42],[115,42],[222,12],[222,74] ].map(([x,y]) =>
                                <rect key={String(x)+y} x={x!-11} y={y!-11} width="22" height="22" rx="6" stroke="currentColor" fill="#231957" />)}
                        </svg>
                        <span className="recent-empty-icon">

                            <GitBranch

                                size={28}

                                aria-hidden="true"

                            />

                        </span>

                        <h3>

                            {filter === "ALL"

                                ? "No workflows yet"

                                : "No matching workflows"}

                        </h3>

                        <p>

                            {filter === "ALL"

                                ? "Workflows created in this account will appear here."

                                : "Try selecting a different workflow status."}

                        </p>

                        {filter !== "ALL" && (

                            <button

                                type="button"

                                className="retry-button"

                                onClick={() => changeFilter("ALL")}

                            >

                                Clear filter

                            </button>

                        )}

                    </div>

                )}


                {state.status === "success" &&

                    state.page.items.length > 0 && (

                    <ul className="recent-workflow-list">

                        {state.page.items.map(workflow => (

                            <li

                                key={workflow.id}

                                className="recent-workflow-row"

                            >

                                <div className="recent-workflow-info">

                                    <span className="recent-row-icon">

                                        <GitBranch

                                            size={20}

                                            aria-hidden="true"

                                        />

                                    </span>


                                    <div className="recent-workflow-text">

                                        <h3 title={workflow.name}>

    <Link

        to={`/workflows/${workflow.id}`}

        className="workflow-name-link"

    >

        {workflow.name}

    </Link>

</h3>

                                        {workflow.description && (

                                            <p title={workflow.description}>

                                                {workflow.description}

                                            </p>

                                        )}

                                    </div>

                                </div>


                                <span

                                    className={
                                        `workflow-status workflow-status-${workflow.status.toLowerCase()}`
                                    }

                                >

                                    <span

                                        className="workflow-status-dot"

                                        aria-hidden="true"

                                    />

                                    {workflow.status === "READY"

                                        ? "Ready"

                                        : "Draft"}

                                </span>


                                <div className="recent-workflow-date">

                                    <span>Updated</span>

                                    <time dateTime={workflow.updatedAt}>

                                        {dateFormatter.format(

                                            new Date(workflow.updatedAt)

                                        )}

                                    </time>

                                </div>

                                <Link className="outline-action" aria-label={"Open editor for " + workflow.name}
                                    to={`/workflows/${workflow.id}/editor`}>Open editor ↗</Link>
                            </li>

                        ))}

                    </ul>

                )}

            </section>


            {(pageNumber > 1 || canGoNext) && (

                <nav

                    className="workflow-pagination"

                    aria-label="Workflow pagination"

                >

                    <button

                        type="button"

                        className="workflow-page-button"

                        disabled={

                            pageNumber <= 1 ||

                            state.status === "loading"

                        }

                        onClick={previousPage}

                    >

                        <ChevronLeft

                            size={17}

                            aria-hidden="true"

                        />

                        Previous

                    </button>


                    <span>

                        Page {pageNumber}

                    </span>


                    <button

                        type="button"

                        className="workflow-page-button"

                        disabled={!canGoNext}

                        onClick={nextPage}

                    >

                        Next

                        <ChevronRight

                            size={17}

                            aria-hidden="true"

                        />

                    </button>

                </nav>

            )}

        </div>

    );

}


export default function WorkflowsPage() {

    const { user } = useAuth();

    if (!user) {

        return null;

    }

    return (

        <WorkflowManagement key={user.id} />

    );

}   