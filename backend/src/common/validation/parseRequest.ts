import { z } from "zod";

import { AppError } from
    "../errors/AppError.js";

export function parseRequest<
    TSchema extends z.ZodType
>(
    schema: TSchema,
    input: unknown
): z.output<TSchema> {

    const result = schema.safeParse(input);

    if (!result.success) {

        const errors = result.error.issues.map(
            (issue) => ({
                path: issue.path.length > 0
                    ? issue.path.map(String).join(".")
                    : "$",

                code: issue.code,
                message: issue.message
            })
        );

        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request validation failed",
            errors
        );
    }

    return result.data;
}