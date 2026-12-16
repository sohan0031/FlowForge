import { z } from "zod";
import { Buffer } from "node:buffer";

import {
    PASSWORD_POLICY
} from "./password.service.js";


// AUTHENTICATION LIMITS

export const AUTH_LIMITS = Object.freeze({

    MAX_NAME_LENGTH: 100,

    MAX_EMAIL_LENGTH: 254,

    MIN_PASSWORD_LENGTH: 15,

    MAX_PASSWORD_BYTES:
        PASSWORD_POLICY.maxPasswordBytes

} as const);


// USER NAME SCHEMA

export const userNameSchema = z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(AUTH_LIMITS.MAX_NAME_LENGTH)
    .refine(
        value => !value.includes("\u0000"),
        "Name contains an invalid character"
    );


// EMAIL SCHEMA

export const emailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .max(AUTH_LIMITS.MAX_EMAIL_LENGTH)
    .pipe(z.email());


// SHARED PASSWORD INPUT SCHEMA

const passwordInputSchema = z
    .string()
    .min(1, "Password is required")
    .max(AUTH_LIMITS.MAX_PASSWORD_BYTES)
    .refine(
        password =>
            Buffer.byteLength(password, "utf8") <=
            AUTH_LIMITS.MAX_PASSWORD_BYTES,

        "Password exceeds the maximum UTF-8 byte length"
    )
    .refine(
        password =>
            Buffer.from(password, "utf8")
                .toString("utf8") === password,

        "Password contains invalid Unicode characters"
    );


// REGISTRATION PASSWORD SCHEMA

export const registrationPasswordSchema =
    passwordInputSchema.refine(

        password =>
            Array.from(password).length >=
            AUTH_LIMITS.MIN_PASSWORD_LENGTH,

        `Password must contain at least ${
            AUTH_LIMITS.MIN_PASSWORD_LENGTH
        } characters`

    );


// REGISTER REQUEST SCHEMA

export const registerSchema = z.strictObject({

    name: userNameSchema,

    email: emailSchema,

    password: registrationPasswordSchema

});


// LOGIN REQUEST SCHEMA

export const loginSchema = z.strictObject({

    email: emailSchema,

    password: passwordInputSchema

});


// INFERRED REQUEST TYPES

export type RegisterInput =
    z.infer<typeof registerSchema>;

export type LoginInput =
    z.infer<typeof loginSchema>;