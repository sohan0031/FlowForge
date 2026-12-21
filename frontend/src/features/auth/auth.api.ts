import {
    apiClient,
    isRecord,
    invalidApiResponse
} from "../../services/api.ts";

import type {
    PublicUser,
    RegisterCredentials,
    LoginCredentials,
    LoginResponse
} from "./auth.types.ts";


const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const JWT_PATTERN =
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;


// Validate and project public user data.

export function decodePublicUser(
    value: unknown
): PublicUser {

    if (
        !isRecord(value) ||

        typeof value.id !== "string" ||
        !UUID_PATTERN.test(value.id) ||

        typeof value.name !== "string" ||
        value.name.length === 0 ||

        typeof value.email !== "string" ||
        value.email.length === 0 ||

        typeof value.createdAt !== "string" ||
        Number.isNaN(Date.parse(value.createdAt)) ||

        typeof value.updatedAt !== "string" ||
        Number.isNaN(Date.parse(value.updatedAt))
    ) {

        throw invalidApiResponse();

    }

    return {
        id: value.id,
        name: value.name,
        email: value.email,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt
    };

}


// Validate the authentication response structure.

export function decodeLoginResponse(
    value: unknown
): LoginResponse {

    if (
        !isRecord(value) ||

        typeof value.accessToken !== "string" ||

        value.accessToken.length > 4096 ||

        !JWT_PATTERN.test(value.accessToken) ||

        value.tokenType !== "Bearer" ||

        typeof value.expiresIn !== "number" ||

        !Number.isSafeInteger(value.expiresIn) ||

        value.expiresIn <= 0 ||

        value.expiresIn > 86400
    ) {

        throw invalidApiResponse();

    }

    return {

        accessToken: value.accessToken,

        tokenType: value.tokenType,

        expiresIn: value.expiresIn,

        user: decodePublicUser(value.user)

    };

}


// Authentication API factory.

type AuthApiClient = Pick<
    typeof apiClient,
    "requestData"
>;


export function createAuthApi(
    client: AuthApiClient = apiClient
) {

    async function register(
        credentials: RegisterCredentials,
        signal?: AbortSignal
    ): Promise<PublicUser> {

        return client.requestData(

            "/api/auth/register",

            decodePublicUser,

            {
                method: "POST",

                body: {
                    name: credentials.name,
                    email: credentials.email,
                    password: credentials.password
                },

                signal
            }

        );

    }


    async function login(
        credentials: LoginCredentials,
        signal?: AbortSignal
    ): Promise<LoginResponse> {

        return client.requestData(

            "/api/auth/login",

            decodeLoginResponse,

            {
                method: "POST",

                body: {
                    email: credentials.email,
                    password: credentials.password
                },

                signal
            }

        );

    }


    async function getCurrentUser(
        accessToken: string,
        signal?: AbortSignal
    ): Promise<PublicUser> {

        return client.requestData(

            "/api/auth/me",

            decodePublicUser,

            {
                method: "GET",
                token: accessToken,
                signal
            }

        );

    }


    return {

        refresh: (signal: AbortSignal) => client.requestData("/api/auth/refresh", decodeLoginResponse,
            { method: "POST", signal }),
        logout: () => apiClient.requestNoContent("/api/auth/logout", { method: "POST" }),
        register,
        login,
        getCurrentUser

    };

}


export type AuthApi = ReturnType<
    typeof createAuthApi
>;


// Shared authentication API instance.

export const authApi = createAuthApi();