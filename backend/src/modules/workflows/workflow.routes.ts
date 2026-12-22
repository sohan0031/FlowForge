import { requireAuthenticatedUserId } from "../../common/auth/auth-context.js";
import type { dashboard } from "./dashboard.service.js";
import { Router } from "express";

import type {
    RequestHandler
} from "express";

import {
    WorkflowController
} from "./workflow.controller.js";

import type {
    WorkflowControllerService
} from "./workflow.controller.js";


// ==========================================
// WORKFLOW ROUTER FACTORY
// ==========================================

export function createWorkflowRouter(

    authenticate: RequestHandler,

    service: WorkflowControllerService,
    summary?: typeof dashboard

): Router {

    const router = Router();

    const controller =
        new WorkflowController(service);


    // Prevent caching of private workflow data.

    router.use((_req, res, next) => {

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        next();

    });


    // Every workflow endpoint requires authentication.

    router.use(authenticate);


    if (summary) {
        router.get("/dashboard", async (_req, res) => {
            const data = await summary(requireAuthenticatedUserId(res));
            res.json({ success: true, data });
        });
    }

    // Workflow collection routes.

    router.post(
        "/",
        controller.create
    );

    router.get(
        "/",
        controller.list
    );


    // Individual workflow routes.

    router.get(
        "/:id",
        controller.findById
    );

    router.put(
        "/:id",
        controller.update
    );

    router.delete(
        "/:id",
        controller.softDelete
    );


    // Workflow validation.

    router.post(
        "/:id/validate",
        controller.validate
    );


    return router;

}