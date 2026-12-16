import type { Response } from "express";

import { AppError } from "../errors/AppError.js";

import {
    resourceIdSchema
} from "../validation/common.schemas.js";


export interface AuthenticatedLocals {

    authenticatedUserId?: string;

}


export function requireAuthenticatedUserId(
    res: Response
): string {

    const locals: AuthenticatedLocals = res.locals;

    const result = resourceIdSchema.safeParse(
        locals.authenticatedUserId
    );

    if (!result.success) {

        throw new AppError(
            401,
            "UNAUTHORIZED",
            "Authentication required"
        );

    }

    return result.data;

}