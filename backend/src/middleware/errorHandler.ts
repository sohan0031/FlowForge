
import type {
    Request,
    Response,
    NextFunction
} from "express";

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

    if (
        typeof error === "object" &&
        error !== null &&
        "type" in error
    ) {

        if (error.type === "entity.parse.failed") {

            res.status(400).json({
                success: false,
                message: "Invalid JSON request body"
            });

            return;
        }

        if (error.type === "entity.too.large") {

            res.status(413).json({
                success: false,
                message: "Request body is too large"
            });

            return;
        }
    }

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
            message: "Invalid request"
        });

        return;
    }

    console.error("Unexpected application error");

    res.status(500).json({
        success: false,
        message: "Internal server error"
    });
}
