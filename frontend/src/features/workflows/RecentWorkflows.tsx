import {
    useEffect,
    useState
} from "react";

import { Link } from "react-router";

import {
    ArrowRight,
    GitBranch,
    RefreshCw,
    LoaderCircle,
    CircleAlert
} from "lucide-react";

import {
    useAuth
} from "../auth/auth.context.ts";

import {
    ApiError
} from "../../services/api.ts";

import {
    createWorkflowApi
} from "./workflow.api.ts";

import type {

    WorkflowPage,

    WorkflowStatus

} from "./workflow.types.ts";


type LoadingState =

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


const dateFormatter = new Intl.DateTimeFormat(

    undefined,

    {
        dateStyle: "medium",
        timeStyle: "short"
    }

);


// Display the actual workflow status.

function WorkflowStatusBadge({
    status
}: {
    status: WorkflowStatus;
}) {

    return (

        <span
            className={
                `workflow-status workflow-status-${status.toLowerCase()}`
            }
        >

            <span
                className="workflow-status-dot"
                aria-hidden="true"
            />

            {status === "READY"
                ? "Ready"
                : "Draft"}

        </span>

    );

}


export default function RecentWorkflows() {

    const {
        requestData,
        requestNoContent
    } = useAuth();


    const [state, setState] =
        useState<LoadingState>({
            status: "loading"
        });

    const [attempt, setAttempt] =
        useState(0);


    useEffect(() => {

        const controller = new AbortController();

        const api = createWorkflowApi({

            requestData,

            requestNoContent

        });


        async function loadWorkflows() {

            try {

                const page = await api.list(

                    {
                        limit: 5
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


                let message =
                    "Unable to load your workflows.";


                if (
                    error instanceof ApiError &&

                    error.code === "NETWORK_ERROR"
                ) {

                    message =
                        "Unable to connect to FlowForge.";

                }


                if (
                    error instanceof ApiError &&

                    error.code === "REQUEST_TIMEOUT"
                ) {

                    message =
                        "The workflow request timed out.";

                }


                setState({

                    status: "error",

                    message

                });

            }

        }


        void loadWorkflows();


        return () => {

            controller.abort();

        };

    }, [

        requestData,

        requestNoContent,

        attempt

    ]);


    function reload(): void {

        setState({

            status: "loading"

        });

        setAttempt(previous => previous + 1);

    }


    return (

        <section

            className="workspace-section"

            aria-labelledby="recent-workflows-heading"

        >

            <div className="recent-section-header">

                <h2 id="recent-workflows-heading">

                    Recent workflows

                </h2>


                <div className="recent-section-actions">

                    <button

                        type="button"

                        className="recent-refresh-button"

                        onClick={reload}

                        disabled={
                            state.status === "loading"
                        }

                        aria-label="Refresh workflows"

                        title="Refresh workflows"

                    >

                        <RefreshCw

                            size={17}

                            aria-hidden="true"

                        />

                    </button>


                    <Link

                        className="recent-view-link"

                        to="/workflows"

                    >

                        View all

                        <ArrowRight
                            size={16}
                            aria-hidden="true"
                        />

                    </Link>

                </div>

            </div>


            <div

                className="recent-workflow-panel"

                aria-busy={
                    state.status === "loading"
                }

            >


                {/* Loading state */}

                {state.status === "loading" && (

                    <div
                        className="recent-workflow-state"
                        role="status"
                    >

                        <LoaderCircle

                            size={26}

                            className="loading-spinner"

                            aria-hidden="true"

                        />

                        <p>Loading your workflows...</p>

                    </div>

                )}


                {/* Error state */}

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

                            onClick={reload}

                        >

                            Try again

                        </button>

                    </div>

                )}


                {/* Empty state */}

                {state.status === "success" &&

                    state.page.items.length === 0 && (

                    <div className="recent-workflow-state">

                        <span className="recent-empty-icon">

                            <GitBranch

                                size={28}

                                aria-hidden="true"

                            />

                        </span>

                        <h3>No workflows yet</h3>

                        <p>

                            Your recently updated workflows

                            will appear here.

                        </p>

                        <Link

                            to="/workflows"

                            className="recent-view-link"

                        >

                            Manage workflows

                            <ArrowRight

                                size={16}

                                aria-hidden="true"

                            />

                        </Link>

                    </div>

                )}


                {/* Populated state */}

                {state.status === "success" &&

                    state.page.items.length > 0 && (

                    <>

                        <ul
                            className="recent-workflow-list"
                            aria-label="Recent workflows"
                        >

                            {state.page.items.map(workflow => (

                                <li

                                    key={workflow.id}

                                    className="recent-workflow-row"

                                >

                                    <div className="recent-workflow-info">

                                        <span
                                            className="recent-row-icon"
                                        >

                                            <GitBranch

                                                size={20}

                                                aria-hidden="true"

                                            />

                                        </span>


                                        <div
                                            className="recent-workflow-text"
                                        >

                                            <h3 title={workflow.name}>

    <Link

        to={`/workflows/${workflow.id}`}

        className="workflow-name-link"

    >

        {workflow.name}

    </Link>

</h3>

                                            {workflow.description && (

                                                <p
                                                    title={
                                                        workflow.description
                                                    }
                                                >

                                                    {workflow.description}

                                                </p>

                                            )}

                                        </div>

                                    </div>


                                    <WorkflowStatusBadge

                                        status={workflow.status}

                                    />


                                    <div
                                        className="recent-workflow-date"
                                    >

                                        <span>
                                            Updated
                                        </span>

                                        <time
                                            dateTime={
                                                workflow.updatedAt
                                            }
                                        >

                                            {dateFormatter.format(

                                                new Date(
                                                    workflow.updatedAt
                                                )

                                            )}

                                        </time>

                                    </div>

                                </li>

                            ))}

                        </ul>


                        {state.page.nextCursor !== null && (

                            <div
                                className="recent-workflow-footer"
                            >

                                Showing the five most recently
                                updated workflows.

                            </div>

                        )}

                    </>

                )}

            </div>

        </section>

    );

}