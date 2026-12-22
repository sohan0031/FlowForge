import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import App from "./App.tsx";

import AuthProvider from
    "./features/auth/AuthProvider.tsx";

import "./index.css";
import "./design.css";
import "./flows.css";

function syncVisibility() {
    document.documentElement.classList.toggle("motion-paused", document.hidden);
}
syncVisibility();
document.addEventListener("visibilitychange", syncVisibility);


const router = createBrowserRouter([{ path: "*", element: <App /> }]);

createRoot(
    document.getElementById("root")!
).render(

    <StrictMode>

        <AuthProvider>
            <RouterProvider router={router} />
        </AuthProvider>

    </StrictMode>

);