import express from "express";
import type { Express, Router } from "express";

import healthRoutes from "./routes/health.routes.js";

import { requestLogger } from "./middleware/requestLogger.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { listenerConfig } from "./config/proxy.js";

export interface ApiRouters {
    auth: Router;
    workflows: Router;
    executions: Router;
    operations?: Router;
    triggers?: Router;
    ingress?: Router;
    security?: express.RequestHandler;
}

export function createApp(
    routers?: ApiRouters
): Express {

    const app = express();

    app.disable("x-powered-by");

    // Request logging.
    app.use(requestLogger);

    if (routers?.security) {
        if (process.env.NODE_ENV === "production") app.set("trust proxy", listenerConfig().trusted);
        app.use(routers.security);
        app.use("/api/auth", express.json({ limit: "8kb", inflate: false }));
    }

    // Webhooks authenticate the original bytes before any JSON parsing.
    if (routers?.ingress) app.use("/api/webhooks", routers.ingress);

    // JSON request parsing.
    app.use(express.json({
        limit: "1mb", inflate: false
    }));

    // Public health endpoint.
    app.use("/api/health", healthRoutes);

    // Application API routes.
    if (routers) {
        if (routers.operations) app.use("/api/ops", routers.operations);
        if (routers.triggers) app.use("/api", routers.triggers);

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
