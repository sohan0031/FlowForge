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
    WorkflowService
} from "./workflow.service.js";


// ==========================================
// CONTROLLER DEPENDENCY
// ==========================================

export type WorkflowControllerService = Pick<
    WorkflowService,
    "create" |
    "findById" |
    "list" |
    "update" |
    "softDelete" |
    "validate"
>;


// ==========================================
// WORKFLOW CONTROLLER
// ==========================================

export class WorkflowController {

    constructor(
        private readonly service:
            WorkflowControllerService
    ) {}


    // POST /api/workflows

    readonly create: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const workflow =
                await this.service.create(
                    ownerId,
                    req.body
                );

            res.location(
                `/api/workflows/${encodeURIComponent(workflow.id)}`
            );

            res.status(201).json({
                success: true,
                data: workflow
            });

        };


    // GET /api/workflows

    readonly list: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const result =
                await this.service.list(
                    ownerId,
                    req.query
                );

            res.status(200).json({
                success: true,
                data: result
            });

        };


    // GET /api/workflows/:id

    readonly findById: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const workflow =
                await this.service.findById(
                    ownerId,
                    id
                );

            res.status(200).json({
                success: true,
                data: workflow
            });

        };


    // PUT /api/workflows/:id

    readonly update: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const workflow =
                await this.service.update(
                    ownerId,
                    id,
                    req.body
                );

            res.status(200).json({
                success: true,
                data: workflow
            });

        };


    // DELETE /api/workflows/:id

    readonly softDelete: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            await this.service.softDelete(
                ownerId,
                id
            );

            res.status(204).end();

        };


    // POST /api/workflows/:id/validate

    readonly validate: RequestHandler =
        async (req, res) => {

            const ownerId =
                requireAuthenticatedUserId(res);

            const { id } = parseRequest(
                resourceIdParamsSchema,
                req.params
            );

            const result =
                await this.service.validate(
                    ownerId,
                    id
                );

            res.status(200).json({
                success: true,
                data: result
            });

        };

}