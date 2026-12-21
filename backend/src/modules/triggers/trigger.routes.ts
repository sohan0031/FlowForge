import express, { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { AppError } from "../../common/errors/AppError.js";
import { parseRequest } from "../../common/validation/parseRequest.js";
import { resourceIdParamsSchema } from "../../common/validation/common.schemas.js";
import { requireAuthenticatedUserId } from "../../common/auth/auth-context.js";
import { configure, receive, settings } from "./trigger.repository.js";
import { changeSchema } from "./trigger.service.js";

const privateResponse: RequestHandler = (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
};

export function triggerRouter(authenticate: RequestHandler) {
    const router = Router();
    router.route("/workflows/:id/triggers")
        .all(privateResponse, authenticate)
        .get(async (req, res) => {
            const id = parseRequest(resourceIdParamsSchema, req.params).id.toLowerCase();
            res.json({ success: true, data: await settings(id, requireAuthenticatedUserId(res)) });
        })
        .put(async (req, res) => {
            const id = parseRequest(resourceIdParamsSchema, req.params).id.toLowerCase();
            const change = parseRequest(changeSchema, req.body);
            res.json({ success: true, data: await configure(id, requireAuthenticatedUserId(res), change) });
        });
    return router;
}

export function ingressRouter() {
    const router = Router();
    const limit = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false,
        handler: (_req, _res, next) => next(new AppError(429, "WEBHOOK_LIMIT", "Too many webhook requests")) });
    router.post("/:id", privateResponse, limit, express.raw({ type: "application/json", limit: 16384, inflate: false }),
        async (req, res) => {
            const id = parseRequest(resourceIdParamsSchema, req.params).id.toLowerCase();
            if (!Buffer.isBuffer(req.body)) throw new AppError(415, "JSON_REQUIRED", "Send application/json");
            const run = await receive(id, req.body, req.get("X-FlowForge-Timestamp") ?? "",
                req.get("X-FlowForge-Event") ?? "", req.get("X-FlowForge-Signature") ?? "");
            res.status(202).json({ success: true, data: { executionId: run.id, workflowId: id, status: "PENDING" } });
        });
    return router;
}
