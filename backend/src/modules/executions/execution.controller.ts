import type {
    RequestHandler
} from "express";

import {
    requireAuthenticatedUserId
} from "../../common/auth/auth-context.js";

import {
    parseRequest
} from "../../common/validation/parseRequest.js";

import {
    resourceIdParamsSchema
} from "../../common/validation/common.schemas.js";

import type {
    ExecutionService
} from "./execution.service.js";


// ==========================================
// CONTROLLER DEPENDENCY
// ==========================================

export type ExecutionControllerService = Pick<
    ExecutionService,
    "list" | "findById" | "findNodes"
>;


// ==========================================
// EXECUTION CONTROLLER
// ==========================================

export class ExecutionController {

    constructor(
        private readonly service:
            ExecutionControllerService
    ) {}


    // GET /api/workflows/:id/executions

    readonly list: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const result =
                await this.service.list(

                    ownerId,

                    id,

                    req.query

                );

            res.status(200).json({

                success: true,

                data: result

            });

        };


    // GET /api/executions/:id

    readonly findById: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const execution =
                await this.service.findById(

                    ownerId,

                    id

                );

            res.status(200).json({

                success: true,

                data: execution

            });

        };


    // GET /api/executions/:id/nodes

    readonly findNodes: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const result =
                await this.service.findNodes(

                    ownerId,

                    id

                );

            res.status(200).json({

                success: true,

                data: result

            });

        };

}