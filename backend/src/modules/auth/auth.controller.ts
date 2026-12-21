import type { RequestHandler } from "express";

import { AppError } from
    "../../common/errors/AppError.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import type {
    AuthService
} from "./auth.service.js";

import type {
    TokenService
} from "./token.service.js";


// CONTROLLER DEPENDENCIES

export type AuthControllerService = Pick<
    AuthService,
    "register" | "login" | "getCurrentUser"
>;

export type AccessTokenIssuer = Pick<
    TokenService,
    "issueAccessToken"
>;


// AUTHENTICATION CONTROLLER

export class AuthController {

    constructor(

        private readonly service:
            AuthControllerService,

        private readonly tokens:
            AccessTokenIssuer,
        private readonly begin?: ReturnType<typeof import("./session.routes.js").sessions>["login"]

    ) {}


    // POST /api/auth/register

    readonly register: RequestHandler =
        async (req, res) => {

            const user =
                await this.service.register(req.body);

            res.status(201).json({

                success: true,

                data: user

            });

        };


    // POST /api/auth/login

    readonly login: RequestHandler =
        async (req, res) => {

            // Verify credentials before issuing a token.

            const user =
                await this.service.login(req.body);

            const token = this.begin ? await this.begin(user, res) :
                await this.tokens.issueAccessToken(
                    user.id
                );

            res.status(200).json({

                success: true,

                data: {

                    ...token,

                    user

                }

            });

        };


    // GET /api/auth/me

    readonly me: RequestHandler =
        async (_req, res) => {

            const identity =
                resourceIdSchema.safeParse(
                    res.locals.authenticatedUserId
                );

            if (!identity.success) {

                res.setHeader(
                    "WWW-Authenticate",
                    "Bearer"
                );

                throw new AppError(

                    401,

                    "UNAUTHORIZED",

                    "Authentication required"

                );

            }

            const user =
                await this.service.getCurrentUser(
                    identity.data
                );

            res.status(200).json({

                success: true,

                data: user

            });

        };

}