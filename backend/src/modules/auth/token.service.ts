import {
    SignJWT,
    jwtVerify,
    errors as joseErrors
} from "jose";

import { AppError } from
    "../../common/errors/AppError.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import type {
    AuthConfig
} from "../../config/auth.config.js";


// TOKEN POLICY

export const MAX_ACCESS_TOKEN_LENGTH = 2048;

const TOKEN_TYPE = "JWT";

const TOKEN_PURPOSE = "access";

const TOKEN_PATTERN =
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;


// RESPONSE TYPES

export interface AccessTokenResult {
    accessToken: string;
    tokenType: "Bearer";
    expiresIn: number;
}


// ERROR HELPER

function invalidToken(): AppError {

    return new AppError(
        401,
        "UNAUTHORIZED",
        "Authentication required"
    );

}


// TOKEN SERVICE

export class TokenService {

    constructor(
        private readonly config: AuthConfig,
        private readonly checkSession?: (user: string, family: string) => Promise<boolean>
    ) {}


    // ISSUE ACCESS TOKEN

    async issueAccessToken(
        userId: string, family?: string
    ): Promise<AccessTokenResult> {

        const subject =
            resourceIdSchema.parse(userId);

        const issuedAt =
            Math.floor(Date.now() / 1000);

        const expiresAt =
            issuedAt +
            this.config.accessTokenTtlSeconds;

        const accessToken = await new SignJWT({
            ...(family ? { sid: family } : {}),
            token_use: TOKEN_PURPOSE
        })
            .setProtectedHeader({
                alg: this.config.algorithm,
                typ: TOKEN_TYPE
            })
            .setIssuer(this.config.issuer)
            .setAudience(this.config.audience)
            .setSubject(subject)
            .setIssuedAt(issuedAt)
            .setExpirationTime(expiresAt)
            .sign(this.config.signingKey);

        return {
            accessToken,
            tokenType: "Bearer",
            expiresIn:
                this.config.accessTokenTtlSeconds
        };

    }


    // VERIFY ACCESS TOKEN

    async verifyAccessToken(
        token: string
    ): Promise<string> {

        if (
            typeof token !== "string" ||
            token.length === 0 ||
            token.length > MAX_ACCESS_TOKEN_LENGTH ||
            !TOKEN_PATTERN.test(token)
        ) {

            throw invalidToken();

        }

        try {

            const { payload } = await jwtVerify(

                token,

                this.config.signingKey,

                {
                    algorithms: [
                        this.config.algorithm
                    ],

                    issuer: this.config.issuer,

                    audience: this.config.audience,

                    typ: TOKEN_TYPE,

                    clockTolerance:
                        this.config.clockToleranceSeconds,

                    maxTokenAge:
                        this.config.accessTokenTtlSeconds,

                    requiredClaims: [
                        "sub",
                        "iat",
                        "exp",
                        "token_use"
                    ]
                }

            );


            // Verify token purpose.

            if (
                payload.token_use !== TOKEN_PURPOSE
            ) {

                throw invalidToken();

            }


            // Verify timestamps and token lifetime.

            const issuedAt = payload.iat;
            const expiresAt = payload.exp;

            if (
                typeof issuedAt !== "number" ||
                typeof expiresAt !== "number" ||
                !Number.isSafeInteger(issuedAt) ||
                !Number.isSafeInteger(expiresAt) ||
                expiresAt - issuedAt !==
                    this.config.accessTokenTtlSeconds
            ) {

                throw invalidToken();

            }


            // Validate authenticated user identity.

            const subject =
                resourceIdSchema.safeParse(
                    payload.sub
                );

            if (!subject.success) {

                throw invalidToken();

            }

            if (this.checkSession && (payload.sid !== undefined || process.env.NODE_ENV === "production")) {
                const family = resourceIdSchema.safeParse(payload.sid);
                if (!family.success || !await this.checkSession(subject.data, family.data)) throw invalidToken();
            }
            return subject.data;

        } catch (error) {

            // Do not expose cryptographic or token
            // validation details to the client.

            if (
                error instanceof joseErrors.JOSEError
            ) {

                throw invalidToken();

            }

            throw error;

        }

    }

}