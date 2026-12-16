import type {
    RequestHandler
} from "express";

import { AppError } from
    "../common/errors/AppError.js";

import {
    resourceIdSchema
} from "../common/validation/common.schemas.js";

import {
    MAX_ACCESS_TOKEN_LENGTH
} from "../modules/auth/token.service.js";

import type {
    TokenService
} from "../modules/auth/token.service.js";


// MIDDLEWARE DEPENDENCY

export type AccessTokenVerifier = Pick<
    TokenService,
    "verifyAccessToken"
>;


// AUTHORIZATION HEADER FORMAT

const BEARER_PATTERN =
    /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;


// ERROR HELPER

function unauthorized(): AppError {

    return new AppError(
        401,
        "UNAUTHORIZED",
        "Authentication required"
    );

}


// AUTHENTICATION MIDDLEWARE FACTORY

export function createAuthenticate(

    tokens: AccessTokenVerifier

): RequestHandler {

    return async (req, res, next) => {

        // Never reuse a preexisting identity.

        delete res.locals.authenticatedUserId;

        try {

            // Reject duplicate Authorization headers.

            let authorizationHeaderCount = 0;

            for (
                let index = 0;
                index < req.rawHeaders.length;
                index += 2
            ) {

                if (
                    req.rawHeaders[index]
                        ?.toLowerCase() === "authorization"
                ) {

                    authorizationHeaderCount++;

                }

            }

            if (authorizationHeaderCount !== 1) {

                throw unauthorized();

            }


            // Extract the Bearer token.

            const authorization =
                req.get("authorization");

            if (
                !authorization ||
                authorization.length >
                    MAX_ACCESS_TOKEN_LENGTH + 7
            ) {

                throw unauthorized();

            }

            const match =
                BEARER_PATTERN.exec(authorization);

            const token = match?.[1];

            if (
                !token ||
                match?.[0] !== authorization
            ) {

                throw unauthorized();

            }


            // Cryptographically verify the token.

            const userId =
                await tokens.verifyAccessToken(token);


            // Validate the trusted identity.

            const identity =
                resourceIdSchema.safeParse(userId);

            if (!identity.success) {

                throw unauthorized();

            }


            // Store identity in server-side context.

            res.locals.authenticatedUserId =
                identity.data;

        } catch (error) {

            if (
                error instanceof AppError &&
                error.statusCode === 401
            ) {

                res.setHeader(
                    "WWW-Authenticate",
                    "Bearer"
                );

            }

            next(error);

            return;

        }

        next();

    };

}