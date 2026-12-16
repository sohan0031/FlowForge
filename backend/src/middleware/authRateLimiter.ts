import { rateLimit } from "express-rate-limit";

import type {
    RequestHandler
} from "express";

import { AppError } from
    "../common/errors/AppError.js";


// AUTHENTICATION RATE LIMIT POLICY

export const AUTH_RATE_LIMIT_POLICY = Object.freeze({

    windowMs: 15 * 60 * 1000,

    registrationLimit: 5,

    loginLimit: 15,

    globalLimit: 300,

    ipv6Subnet: 56

} as const);


// RATE LIMITER CONFIGURATION

export interface AuthRateLimitConfig {

    windowMs: number;

    registrationLimit: number;

    loginLimit: number;

    globalLimit: number;

}


// RATE LIMIT ERROR HANDLER

const rateLimitExceeded: RequestHandler =
    (_req, _res, next) => {

        next(new AppError(

            429,

            "RATE_LIMIT_EXCEEDED",

            "Too many authentication requests. Try again later."

        ));

    };


// RATE LIMITER FACTORY

export function createAuthRateLimiters(

    config: AuthRateLimitConfig =
        AUTH_RATE_LIMIT_POLICY

) {

    const values = [

        config.windowMs,

        config.registrationLimit,

        config.loginLimit,

        config.globalLimit

    ];

    if (
        values.some(
            value =>
                !Number.isSafeInteger(value) ||
                value <= 0
        ) ||
        config.windowMs > 2147483647
    ) {

        throw new Error(
            "Invalid authentication rate limit configuration"
        );

    }


    const commonOptions = {

        windowMs: config.windowMs,

        standardHeaders: "draft-8" as const,

        legacyHeaders: false,

        statusCode: 429,

        passOnStoreError: false,

        skipSuccessfulRequests: false,

        skipFailedRequests: false,

        handler: rateLimitExceeded

    };


    // APPLICATION-WIDE AUTHENTICATION LIMIT

    const globalLimiter = rateLimit({

        ...commonOptions,

        limit: config.globalLimit,

        identifier: "auth-global",

        keyGenerator: () => "auth-global"

    });


    // REGISTRATION LIMIT PER CLIENT

    const registrationLimiter = rateLimit({

        ...commonOptions,

        limit: config.registrationLimit,

        identifier: "auth-registration",

        ipv6Subnet:
            AUTH_RATE_LIMIT_POLICY.ipv6Subnet

    });


    // LOGIN LIMIT PER CLIENT

    const loginLimiter = rateLimit({

        ...commonOptions,

        limit: config.loginLimit,

        identifier: "auth-login",

        ipv6Subnet:
            AUTH_RATE_LIMIT_POLICY.ipv6Subnet

    });


    return {

        globalLimiter,

        registrationLimiter,

        loginLimiter

    };

}