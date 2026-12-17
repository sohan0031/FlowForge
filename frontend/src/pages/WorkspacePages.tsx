import { Link } from "react-router";

import {
    ArrowRight,
    GitBranch,
    History,
    FileQuestion
} from "lucide-react";

import BackendStatus from "../components/BackendStatus";

import RecentWorkflows from
    "../features/workflows/RecentWorkflows";

import { useAuth } from
    "../features/auth/auth.context.ts";


export function DashboardPage() {

    const { user } = useAuth();

    return (

        <div className="workspace-page">

            <header className="workspace-page-header">

                <div>

                    <h1>Dashboard</h1>

                    <p>
                        Manage your workflows and monitor
                        their executions.
                    </p>

                </div>

            </header>


            <section
                className="workspace-shortcuts"
                aria-label="Workspace shortcuts"
            >

                <Link
                    to="/workflows"
                    className="workspace-shortcut"
                >

                    <span className="workspace-card-icon">

                        <GitBranch
                            size={24}
                            aria-hidden="true"
                        />

                    </span>

                    <div>

                        <h2>Workflows</h2>

                        <p>
                            Create and manage your workflows.
                        </p>

                    </div>

                    <ArrowRight
                        size={20}
                        aria-hidden="true"
                    />

                </Link>


                <Link
                    to="/executions"
                    className="workspace-shortcut"
                >

                    <span className="workspace-card-icon">

                        <History
                            size={24}
                            aria-hidden="true"
                        />

                    </span>

                    <div>

                        <h2>Execution history</h2>

                        <p>
                            Review workflow execution results.
                        </p>

                    </div>

                    <ArrowRight
                        size={20}
                        aria-hidden="true"
                    />

                </Link>

            </section>


            <section
                className="workspace-section"
                aria-labelledby="system-status-heading"
            >
                {user && (

    <RecentWorkflows key={user.id} />

)}

                <h2 id="system-status-heading">
                    System status
                </h2>

                <BackendStatus />

            </section>

        </div>

    );

}


// export function WorkflowsPage() {

//     return (

//         <div className="workspace-page">

//             <header className="workspace-page-header">

//                 <div>

//                     <h1>Workflows</h1>

//                     <p>
//                         Manage your automated workflows.
//                     </p>

//                 </div>

//             </header>


//             <section className="workspace-empty">

//                 <span className="workspace-empty-icon">

//                     <GitBranch
//                         size={32}
//                         aria-hidden="true"
//                     />

//                 </span>

//                 <h2>Workflow management</h2>

//                 <p>
//                     Workflow data will become available
//                     once account authentication is connected.
//                 </p>

//             </section>

//         </div>

//     );

// }


export function ExecutionsPage() {

    return (

        <div className="workspace-page">

            <header className="workspace-page-header">

                <div>

                    <h1>Executions</h1>

                    <p>
                        Monitor workflow runs and execution results.
                    </p>

                </div>

            </header>


            <section className="workspace-empty">

                <span className="workspace-empty-icon">

                    <History
                        size={32}
                        aria-hidden="true"
                    />

                </span>

                <h2>Execution history</h2>

                <p>
                    Execution history will be available
                    after authentication and workflow selection
                    are connected.
                </p>

                <Link
                    className="workspace-button"
                    to="/workflows"
                >
                    Browse workflows

                    <ArrowRight
                        size={17}
                        aria-hidden="true"
                    />

                </Link>

            </section>

        </div>

    );

}


export function NotFoundPage() {

    return (

        <div className="workspace-page">

            <section className="workspace-empty">

                <span className="workspace-empty-icon">

                    <FileQuestion
                        size={32}
                        aria-hidden="true"
                    />

                </span>

                <h1>Page not found</h1>

                <p>
                    The requested page does not exist.
                </p>

                <Link
                    to="/dashboard"
                    className="workspace-button"
                >
                    Return to dashboard
                </Link>

            </section>

        </div>

    );

}