import { ingressRouter, triggerRouter } from "./modules/triggers/trigger.routes.js";
import { executionMode } from "./config/queue.js";
import { directExecutionService } from "./modules/executions/execution.run.js";
import type { Express } from "express";

import "./config/env.js";

import { createApp } from "./app.js";
import { readAuthConfig } from "./config/auth.config.js";

import { createAuthenticate } from
    "./middleware/authenticate.js";

import { createAuthRateLimiters } from
    "./middleware/authRateLimiter.js";

import { authService } from
    "./modules/auth/auth.service.js";

import { TokenService } from
    "./modules/auth/token.service.js";

import { createAuthRouter } from
    "./modules/auth/auth.routes.js";

import { workflowService } from
    "./modules/workflows/workflow.service.js";

import { createWorkflowRouter } from
    "./modules/workflows/workflow.routes.js";

import { executionService } from
    "./modules/executions/execution.service.js";

import { createExecutionRouter } from
    "./modules/executions/execution.routes.js";

export function createProductionApp(direct = directExecutionService, mode = executionMode()): Express {

    // Validate authentication configuration.
    const authConfig = readAuthConfig();

    // Shared JWT service.
    const tokens = new TokenService(authConfig);

    // Real authentication middleware.
    const authenticate = createAuthenticate(tokens);

    // Authentication rate limiters.
    const rateLimiters = createAuthRateLimiters();

    // Authentication API.
    const authRouter = createAuthRouter({
        service: authService,
        tokens,
        authenticate,
        ...rateLimiters
    });

    // Workflow management API.
    const workflowRouter = createWorkflowRouter(
        authenticate,
        workflowService
    );

    // Execution history API.
    const executionRouter = createExecutionRouter(
        authenticate,
        executionService,
        direct,
        mode === "queued"
    );

    return createApp({
        ingress: ingressRouter(),
        triggers: triggerRouter(authenticate),
        auth: authRouter,
        workflows: workflowRouter,
        executions: executionRouter
    });
}
