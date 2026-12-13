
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

    const path = req.path;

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
