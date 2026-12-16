import express from "express";
import type { Express, Router } from "express";

import healthRoutes from "./routes/health.routes.js";

import { requestLogger } from "./middleware/requestLogger.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

export interface ApiRouters {
    auth: Router;
    workflows: Router;
    executions: Router;
}

export function createApp(
    routers?: ApiRouters
): Express {

    const app = express();

    app.disable("x-powered-by");

    // Request logging.
    app.use(requestLogger);

    // JSON request parsing.
    app.use(express.json({
        limit: "1mb"
    }));

    // Public health endpoint.
    app.use("/api/health", healthRoutes);

    // Application API routes.
    if (routers) {

        app.use(
            "/api/auth",
            routers.auth
        );

        app.use(
            "/api",
            routers.executions
        );

        app.use(
            "/api/workflows",
            routers.workflows
        );

    }

    // Unmatched routes.
    app.use(notFound);

    // Centralized error handling.
    app.use(errorHandler);

    return app;
}

// Preserve the database-independent application
// used by existing foundational HTTP tests.
export default createApp();