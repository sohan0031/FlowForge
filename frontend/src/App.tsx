import {
    Routes,
    Route,
    Navigate
} from "react-router";

import WorkspaceLayout from
    "./layouts/WorkspaceLayout";

import AuthLayout from
    "./layouts/AuthLayout";

import {
    RequireAuth,
    PublicOnlyRoute
} from "./features/auth/AuthGuards";

import {

    DashboardPage,

    WorkflowsPage,

    ExecutionsPage,

    NotFoundPage

} from "./pages/WorkspacePages";

import RegisterPage from "./pages/RegisterPage";

import "./App.css";

import LoginPage from "./pages/LoginPage";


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

                <Route element={<AuthLayout />}>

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
                        path="/dashboard"
                        element={<DashboardPage />}
                    />

                    <Route
                        path="/workflows"
                        element={<WorkflowsPage />}
                    />

                    <Route
                        path="/executions"
                        element={<ExecutionsPage />}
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