import "./env.js";

import { Buffer } from "node:buffer";


// ==========================================
// AUTHENTICATION CONFIGURATION
// ==========================================

export const AUTH_POLICY = Object.freeze({

    algorithm: "HS256",

    issuer: "flowforge-api",

    audience: "flowforge-client",

    accessTokenTtlSeconds: 30 * 60,

    clockToleranceSeconds: 5

} as const);


// ==========================================
// CONFIGURATION TYPE
// ==========================================

export interface AuthConfig {

    signingKey: Uint8Array;

    algorithm: typeof AUTH_POLICY.algorithm;

    issuer: string;

    audience: string;

    accessTokenTtlSeconds: number;

    clockToleranceSeconds: number;

}


// ==========================================
// CONFIGURATION VALIDATION
// ==========================================

export function readAuthConfig(

    source: NodeJS.ProcessEnv = process.env

): AuthConfig {

    const secret = source.JWT_SECRET;


    if (

        typeof secret !== "string" ||

        secret.length !== 64 ||

        !/^[a-fA-F0-9]{64}$/.test(secret)

    ) {

        throw new Error(

            "JWT_SECRET must be a 64-character hexadecimal signing key"

        );

    }


    const signingKey = Buffer.from(
        secret,
        "hex"
    );


    if (signingKey.length !== 32) {

        throw new Error(
            "JWT signing key must contain 32 bytes"
        );

    }


    return {

        signingKey,

        ...AUTH_POLICY

    };

}