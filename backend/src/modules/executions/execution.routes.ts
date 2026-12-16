import { Router } from "express";

import type {
    RequestHandler
} from "express";

import {
    ExecutionController
} from "./execution.controller.js";

import type {
    ExecutionControllerService
} from "./execution.controller.js";


// ==========================================
// PRIVATE RESPONSE CACHE POLICY
// ==========================================

const preventCaching: RequestHandler =
    (_req, res, next) => {

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        next();

    };


// ==========================================
// EXECUTION ROUTER FACTORY
// ==========================================

export function createExecutionRouter(

    authenticate: RequestHandler,

    service: ExecutionControllerService

): Router {

    const router = Router();

    const controller =
        new ExecutionController(service);


    // GET /api/workflows/:id/executions

    router.get(

        "/workflows/:id/executions",

        preventCaching,

        authenticate,

        controller.list

    );


    // GET /api/executions/:id/nodes

    router.get(

        "/executions/:id/nodes",

        preventCaching,

        authenticate,

        controller.findNodes

    );


    // GET /api/executions/:id

    router.get(

        "/executions/:id",

        preventCaching,

        authenticate,

        controller.findById

    );


    return router;

}