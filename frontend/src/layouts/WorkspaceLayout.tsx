import { Link, NavLink, Outlet } from "react-router";

import {
    Workflow,
    LayoutDashboard,
    GitBranch,
    History
} from "lucide-react";

const navigation = [

    {
        label: "Dashboard",
        path: "/dashboard",
        icon: LayoutDashboard
    },

    {
        label: "Workflows",
        path: "/workflows",
        icon: GitBranch
    },

    {
        label: "Executions",
        path: "/executions",
        icon: History
    }

];


export default function WorkspaceLayout() {

    return (

        <div className="workspace-layout">

            <a
                href="#workspace-content"
                className="skip-link"
            >
                Skip to main content
            </a>

            <aside className="workspace-sidebar">

                <Link
                    className="workspace-brand"
                    to="/dashboard"
                >

                    <span className="workspace-brand-icon">

                        <Workflow
                            size={24}
                            aria-hidden="true"
                        />

                    </span>

                    <span className="workspace-brand-name">
                        FlowForge
                    </span>

                </Link>


                <nav
                    className="workspace-navigation"
                    aria-label="Main navigation"
                >

                    {navigation.map(item => {

                        const Icon = item.icon;

                        return (

                            <NavLink
                                key={item.path}
                                to={item.path}
                                end={item.path === "/dashboard"}
                                className={({ isActive }) =>
                                    `workspace-nav-link${isActive ? " active" : ""}`
                                }
                            >

                                <Icon
                                    size={20}
                                    aria-hidden="true"
                                />

                                <span>{item.label}</span>

                            </NavLink>

                        );

                    })}

                </nav>

            </aside>


            <main
                id="workspace-content"
                className="workspace-content"
                tabIndex={-1}
            >

                <Outlet />

            </main>

        </div>

    );

}