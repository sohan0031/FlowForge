import {
    Routes,
    Route,
    Navigate
} from "react-router";

import WorkspaceLayout from
    "./layouts/WorkspaceLayout";

import {
    DashboardPage,
    WorkflowsPage,
    ExecutionsPage,
    NotFoundPage
} from "./pages/WorkspacePages";

import "./App.css";


export default function App() {

    return (

        <Routes>

            <Route
                path="/"
                element={<WorkspaceLayout />}
            >

                <Route
                    index
                    element={
                        <Navigate
                            to="/dashboard"
                            replace
                        />
                    }
                />

                <Route
                    path="dashboard"
                    element={<DashboardPage />}
                />

                <Route
                    path="workflows"
                    element={<WorkflowsPage />}
                />

                <Route
                    path="executions"
                    element={<ExecutionsPage />}
                />

                <Route
                    path="*"
                    element={<NotFoundPage />}
                />

            </Route>

        </Routes>

    );

}