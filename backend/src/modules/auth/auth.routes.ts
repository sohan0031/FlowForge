import { Router } from "express";

import type {
    RequestHandler
} from "express";

import {
    AuthController
} from "./auth.controller.js";

import type {
    AuthControllerService,
    AccessTokenIssuer
} from "./auth.controller.js";


// REQUIRED ROUTER DEPENDENCIES

export interface AuthRouterDependencies {

    service: AuthControllerService;

    tokens: AccessTokenIssuer;

    authenticate: RequestHandler;

    globalLimiter: RequestHandler;

    registrationLimiter: RequestHandler;

    loginLimiter: RequestHandler;
    sessions?: ReturnType<typeof import("./session.routes.js").sessions>;

}


// AUTHENTICATION ROUTER FACTORY

export function createAuthRouter(

    dependencies: AuthRouterDependencies

): Router {

    const router = Router();

    const controller = new AuthController(

        dependencies.service,

        dependencies.tokens, dependencies.sessions?.login

    );


    router.use((_req, res, next) => {

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        next();

    });


    if (dependencies.sessions) router.use(dependencies.sessions.router);

    // PUBLIC REGISTRATION

    router.post(

        "/register",

        dependencies.globalLimiter,

        dependencies.registrationLimiter,

        controller.register

    );


    // PUBLIC LOGIN

    router.post(

        "/login",

        dependencies.globalLimiter,

        dependencies.loginLimiter,

        controller.login

    );


    // PROTECTED USER PROFILE

    router.get(

        "/me",

        dependencies.authenticate,

        controller.me

    );


    return router;

}