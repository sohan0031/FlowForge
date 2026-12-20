import { acceptRun, retryWorkflow } from "./execution.run.repository.js";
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
        const submit = (retry: boolean): RequestHandler => async (req, res) => {
            const ownerId = requireAuthenticatedUserId(res);
            const { id } = parseRequest(resourceIdParamsSchema, req.params);
            parseRequest(z.strictObject({}), req.body === undefined ? {} : req.body);
            const key = parseRequest(z.string().regex(/^[A-Za-z0-9._-]{1,128}$/).optional(), req.get("Idempotency-Key"));
            const workflowId = retry ? await retryWorkflow(ownerId, id) : id.toLowerCase();
            const options = { ...(key ? { key } : {}), ...(retry ? { retryOf: id.toLowerCase() } : {}) };
            if (queued) {
                const run = await acceptRun(ownerId, workflowId, true, options);
                res.status(202).json({ success: true, data: {
                    executionId: run.id, workflowId, status: "PENDING"
                } });
                return;
            }
            const execution = await direct.execute(ownerId, workflowId, options);
            res.status(201).json({ success: true, data: execution });
        };
        router.post("/workflows/:id/execute", preventCaching, authenticate, submit(false));
        router.post("/executions/:id/retry", preventCaching, authenticate, submit(true));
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