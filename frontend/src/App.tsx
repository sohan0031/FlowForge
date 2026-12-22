import {
    Routes,
    Route,
    Navigate
} from "react-router";

import WorkspaceLayout from
    "./layouts/WorkspaceLayout";



import {
    RequireAuth,
    PublicOnlyRoute
} from "./features/auth/AuthGuards";

import {
    DashboardPage,
    NotFoundPage
} from "./pages/WorkspacePages";

import WorkflowsPage from "./pages/WorkflowsPage";

import RegisterPage from "./pages/RegisterPage";

import "./App.css";

import LoginPage from "./pages/LoginPage";

import CreateWorkflowPage from "./pages/CreateWorkflowPage";


import ExecutionHistoryPage from "./pages/ExecutionHistoryPage";

import ExecutionDetailsPage from "./pages/ExecutionDetailsPage";

import { lazy, Suspense } from "react";


const AuthLayout = lazy(() => import("./layouts/AuthLayout"));
const RecoveryPage = lazy(() => import("./pages/RecoveryPage"));
const WorkflowDetailsPage = lazy(() => import("./pages/WorkflowDetailsPage"));
const WorkflowEditorPage = lazy(
    () => import("./pages/WorkflowEditorPage")
);

export default function App() {

    return (

        <Routes>

            {/* Default application entry point */}

            <Route
                path="/"
                element={
                    <Navigate
                        to="/dashboard"
                        replace
                    />
                }
            />


            {/* Public-only authentication pages */}

            <Route element={<PublicOnlyRoute />}>

                <Route element={<Suspense fallback={<p role="status" className="skeleton">Loading sign in…</p>}><AuthLayout /></Suspense>}>
                    <Route path="/recover" element={<Suspense fallback={<p role="status">Loading recovery…</p>}><RecoveryPage /></Suspense>} />

                    <Route
    path="/login"
    element={<LoginPage />}
/>

                    <Route
    path="/register"
    element={<RegisterPage />}
/>

                </Route>

            </Route>


            {/* Protected application pages */}

            <Route element={<RequireAuth />}>

                <Route element={<WorkspaceLayout />}>

                <Route
    path="/workflows/new"
    element={<CreateWorkflowPage />}
/>

<Route
    path="/workflows/:workflowId"
    element={<Suspense fallback={<div className="skeleton" role="status">Loading workflow…</div>}><WorkflowDetailsPage /></Suspense>}
/>

<Route
    path="/workflows/:workflowId/editor"
    element={

        <Suspense fallback={

            <div
                className="recent-workflow-state"
                role="status"
            >
                Loading editor...
            </div>

        }>

            <WorkflowEditorPage />

        </Suspense>

    }
/>

                    <Route
                        path="/dashboard"
                        element={<DashboardPage />}
                    />

                    <Route
                        path="/workflows"
                        element={<WorkflowsPage />}
                    />

                    <Route
    path="/executions"
    element={<ExecutionHistoryPage />}
/>

<Route
    path="/executions/:executionId"
    element={<ExecutionDetailsPage />}
/>

                </Route>

            </Route>


            {/* Unmatched routes */}

            <Route
                path="*"
                element={<NotFoundPage />}
            />

        </Routes>

    );

}