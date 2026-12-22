import { Link } from "react-router";
import { FileQuestion } from "lucide-react";
import { lazy, Suspense } from "react";
import { useAuth } from "../features/auth/auth.context";

const RecentWorkflows = lazy(() => import("../features/workflows/RecentWorkflows"));

export function DashboardPage() {
    const { user } = useAuth();
    return user && <Suspense fallback={<div role="status" className="skeleton">Loading dashboard…</div>}>
        <RecentWorkflows key={user.id} />
    </Suspense>;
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