import { log } from "./requestLogger.js";
import type {
    Request,
    Response,
    NextFunction
} from "express";

import { AppError } from
    "../common/errors/AppError.js";

export function errorHandler(
    error: unknown,
    _req: Request,
    res: Response,
    next: NextFunction
): void {

    if (res.headersSent) {
        next(error);
        return;
    }

    // Known application-level errors.

    if (error instanceof AppError) {

        res.status(error.statusCode).json({
            success: false,
            code: error.code,
            message: error.message,

            ...(error.errors !== undefined
                ? { errors: error.errors }
                : {})
        });

        return;
    }

    // Errors from the JSON body parser.

    if (
        typeof error === "object" &&
        error !== null &&
        "type" in error
    ) {

        if (error.type === "entity.parse.failed") {

            res.status(400).json({
                success: false,
                code: "INVALID_JSON",
                message: "Invalid JSON request body"
            });

            return;
        }

        if (error.type === "entity.too.large") {

            res.status(413).json({
                success: false,
                code: "PAYLOAD_TOO_LARGE",
                message: "Request body is too large"
            });

            return;
        }
    }

    // Other client-side HTTP errors.

    if (
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        typeof error.status === "number" &&
        Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status < 500
    ) {

        res.status(error.status).json({
            success: false,
            code: "INVALID_REQUEST",
            message: "Invalid request"
        });

        return;
    }

    // Unexpected internal errors.

    log("Unexpected application error", {}, "error");

    res.status(500).json({
        success: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "Internal server error"
    });
}