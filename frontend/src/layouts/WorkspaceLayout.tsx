import { useRef } from "react";
import { Link, NavLink, Outlet } from "react-router";

import {
    Workflow,
    LayoutDashboard,
    GitBranch,
    History,
    LogOut
} from "lucide-react";

import { useAuth } from
    "../features/auth/auth.context.ts";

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

    const confirmLogout = useRef<(() => void) | null>(null);
    const { user, logout } = useAuth();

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
                {user && (

    <div className="workspace-account">

        <span
            className="workspace-avatar"
            aria-hidden="true"
        >

            {Array.from(
                user.name.trim()
            )[0]?.toUpperCase() ?? "?"}

        </span>

        <div className="workspace-account-details">

            <strong title={user.name}>
                {user.name}
            </strong>

            <span title={user.email}>
                {user.email}
            </span>

        </div>

        <button
            type="button"
            className="workspace-logout"
            onClick={() => (confirmLogout.current ?? logout)()}
            aria-label="Sign out"
            title="Sign out"
        >

            <LogOut
                size={19}
                aria-hidden="true"
            />

        </button>

    </div>

)}

            </aside>


            <main
                id="workspace-content"
                className="workspace-content"
                tabIndex={-1}
            >

                <Outlet context={confirmLogout} />

            </main>

        </div>

    );

}