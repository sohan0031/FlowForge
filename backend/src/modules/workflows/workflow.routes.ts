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

    service: WorkflowControllerService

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