
import type {
    Request,
    Response,
    NextFunction
} from "express";

import { performance } from "node:perf_hooks";

export function requestLogger(
    req: Request,
    res: Response,
    next: NextFunction
): void {

    const start = performance.now();

    const path = req.path.split("/").slice(0, 5).map(part => /^(api|auth|register|login|me|health|workflows|executions|nodes|execute|retry|webhooks|triggers|refresh|logout|reset-password|forgot-password|validate)?$/.test(part) ? part : "[id]").join("/");

    res.on("finish", () => {

        const duration = (
            performance.now() - start
        ).toFixed(2);

        console.log(
            `${req.method} ${path} ${res.statusCode} ${duration}ms`
        );

    });

    next();
}
