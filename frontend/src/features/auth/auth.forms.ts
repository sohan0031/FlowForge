import { ApiError } from "../../services/api.ts";

import type {
    LoginCredentials,
    RegisterCredentials
} from "./auth.types.ts";


export type AuthField =
    "name" | "email" | "password";

export type AuthFieldErrors =
    Partial<Record<AuthField, string>>;

export interface AuthFormFeedback {
    message: string;
    fields: AuthFieldErrors;
}


const EMAIL_PATTERN =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


// Validate login fields.

export function validateLogin(
    credentials: LoginCredentials
): AuthFieldErrors {

    const errors: AuthFieldErrors = {};

    const email = credentials.email.trim();

    if (!email) {

        errors.email = "Enter your email address.";

    } else if (
        email.length > 254 ||
        !EMAIL_PATTERN.test(email)
    ) {

        errors.email = "Enter a valid email address.";

    }

    const password = credentials.password;

    if (!password) {

        errors.password = "Enter your password.";

    } else {

        const bytes = new TextEncoder().encode(
            password
        );

        if (bytes.length > 1024) {

            errors.password = "The password is too long.";

        } else if (
            new TextDecoder(
                "utf-8",
                { ignoreBOM: true }
            ).decode(bytes) !== password
        ) {

            errors.password =
                "The password contains invalid characters.";

        }

    }

    return errors;

}


// Validate registration fields.

export function validateRegistration(
    credentials: RegisterCredentials
): AuthFieldErrors {

    const errors = validateLogin(credentials);

    const name = credentials.name.trim();

    if (!name) {

        errors.name = "Enter your name.";

    } else if (
        name.length > 100 ||
        name.includes("\0")
    ) {

        errors.name = "Enter a valid name.";

    }

    if (
        !errors.password &&
        Array.from(credentials.password).length < 15
    ) {

        errors.password =
            "Use at least 15 characters for your password.";

    }

    return errors;

}


// Convert API errors into appropriate form feedback.

export function getAuthFormFeedback(
    error: unknown
): AuthFormFeedback {

    const fields: AuthFieldErrors = {};

    if (!(error instanceof ApiError)) {

        return {
            message: "Something went wrong. Please try again.",
            fields
        };

    }


    for (const issue of error.issues) {

        if (
            issue.path === "name" ||
            issue.path === "email" ||
            issue.path === "password"
        ) {

            if (!fields[issue.path]) {

                fields[issue.path] = issue.message;

            }

        }

    }


    switch (error.code) {

        case "INVALID_CREDENTIALS":

            return {
                message: "Invalid email or password.",
                fields
            };


        case "EMAIL_ALREADY_REGISTERED":

            return {
                message: "An account with this email already exists.",
                fields: {
                    ...fields,
                    email: "This email is already registered."
                }
            };


        case "WEAK_PASSWORD":

            return {
                message: "Choose a stronger password.",
                fields: {
                    ...fields,
                    password: error.message
                }
            };


        case "VALIDATION_ERROR":

            return {
                message: "Please check the highlighted fields.",
                fields
            };


        case "RATE_LIMIT_EXCEEDED":

            return {
                message: "Too many attempts. Please try again later.",
                fields
            };


        case "REQUEST_TIMEOUT":

            return {
                message: "The request timed out. Please try again.",
                fields
            };


        case "NETWORK_ERROR":

            return {
                message: "Unable to connect to FlowForge.",
                fields
            };


        default:

            return {
                message: error.status === 503

                    ? "Authentication is temporarily busy. Please try again."

                    : "Unable to complete the request. Please try again.",

                fields
            };

    }

}