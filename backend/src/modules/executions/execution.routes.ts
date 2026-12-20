import { acceptRun } from "./execution.run.repository.js";
import { z } from "zod";
import { parseRequest } from "../../common/validation/parseRequest.js";
import { resourceIdParamsSchema } from "../../common/validation/common.schemas.js";
import { requireAuthenticatedUserId } from "../../common/auth/auth-context.js";
import type { DirectExecutionService } from "./execution.run.js";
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

    service: ExecutionControllerService,
    direct?: Pick<DirectExecutionService, "execute">,
    queued = false

): Router {

    const router = Router();

    const controller =
        new ExecutionController(service);


    if (direct) {
        router.post("/workflows/:id/execute", preventCaching, authenticate, async (req, res) => {
            const ownerId = requireAuthenticatedUserId(res);
            const { id } = parseRequest(resourceIdParamsSchema, req.params);
            parseRequest(z.strictObject({}), req.body === undefined ? {} : req.body);
            if (queued) {
                const run = await acceptRun(ownerId, id, true);
                res.status(202).json({ success: true, data: {
                    executionId: run.id, workflowId: id, status: "PENDING"
                } });
                return;
            }
            const execution = await direct.execute(ownerId, id);
            res.status(201).json({ success: true, data: execution });
        });
    }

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