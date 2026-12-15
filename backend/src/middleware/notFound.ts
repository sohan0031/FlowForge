import type {
    Request,
    Response,
    NextFunction
} from "express";

import { AppError } from
    "../common/errors/AppError.js";

export function notFound(
    _req: Request,
    _res: Response,
    next: NextFunction
): void {

    next(
        new AppError(
            404,
            "ROUTE_NOT_FOUND",
            "API endpoint not found"
        )
    );

}