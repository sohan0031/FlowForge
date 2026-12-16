import { AppError } from
    "../../common/errors/AppError.js";

import {
    parseRequest
} from "../../common/validation/parseRequest.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import {
    userRepository,
    DuplicateEmailError
} from "../users/user.repository.js";

import type {
    UserRepository,
    PublicUser
} from "../users/user.repository.js";

import {
    hashPassword,
    verifyPassword
} from "./password.service.js";

import {
    registerSchema,
    loginSchema
} from "./auth.schemas.js";

import {
    assertAcceptablePassword
} from "./passwordPolicy.service.js";


// ==========================================
// SERVICE DEPENDENCIES
// ==========================================

export type UserPersistence = Pick<

    UserRepository,

    "create" |
    "findByEmailForAuthentication" |
    "findById"

>;


export interface PasswordOperations {

    hashPassword(
        password: string
    ): Promise<string>;

    verifyPassword(
        password: string,
        storedHash: string | null | undefined
    ): Promise<boolean>;

}


const defaultPasswordOperations: PasswordOperations = {

    hashPassword,

    verifyPassword

};


// ==========================================
// ERROR HELPERS
// ==========================================

function invalidCredentials(): AppError {

    return new AppError(

        401,

        "INVALID_CREDENTIALS",

        "Invalid email or password"

    );

}


function unauthorized(): AppError {

    return new AppError(

        401,

        "UNAUTHORIZED",

        "Authentication required"

    );

}


// ==========================================
// PUBLIC USER PROJECTION
// ==========================================

function toPublicUser(
    user: PublicUser
): PublicUser {

    return {

        id: user.id,

        name: user.name,

        email: user.email,

        createdAt: user.createdAt,

        updatedAt: user.updatedAt

    };

}


// ==========================================
// AUTHENTICATION SERVICE
// ==========================================

export class AuthService {

    constructor(

        private readonly repository:
            UserPersistence = userRepository,

        private readonly passwords:
            PasswordOperations =
                defaultPasswordOperations

    ) {}


    // ======================================
    // REGISTER USER
    // ======================================

    async register(
        input: unknown
    ): Promise<PublicUser> {

        const data = parseRequest(

            registerSchema,

            input

        );

        assertAcceptablePassword(

    data.password,

    {
        name: data.name,
        email: data.email
    }

);


        // Hash before attempting persistence.

        const passwordHash =
            await this.passwords.hashPassword(
                data.password
            );


        try {

            const user =
                await this.repository.create({

                    name: data.name,

                    email: data.email,

                    passwordHash

                });


            return toPublicUser(user);

        } catch (error) {

            if (error instanceof DuplicateEmailError) {

                throw new AppError(

                    409,

                    "EMAIL_ALREADY_REGISTERED",

                    "An account with this email already exists"

                );

            }

            throw error;

        }

    }


    // ======================================
    // VERIFY LOGIN CREDENTIALS
    // ======================================

    async login(
        input: unknown
    ): Promise<PublicUser> {

        const data = parseRequest(

            loginSchema,

            input

        );


        const user =
            await this.repository
                .findByEmailForAuthentication(
                    data.email
                );


        // Always invoke password verification,
        // including for nonexistent accounts.

        const passwordMatches =
            await this.passwords.verifyPassword(

                data.password,

                user?.passwordHash ?? null

            );


        if (!user || !passwordMatches) {

            throw invalidCredentials();

        }


        // JWT issuance is added in Module 7.4.
        // This method only verifies credentials.

        return toPublicUser(user);

    }


    // ======================================
    // GET AUTHENTICATED USER PROFILE
    // ======================================

    async getCurrentUser(
        userId: string
    ): Promise<PublicUser> {

        const parsed =
            resourceIdSchema.safeParse(userId);


        if (!parsed.success) {

            throw unauthorized();

        }


        const user =
            await this.repository.findById(
                parsed.data
            );


        if (!user) {

            throw unauthorized();

        }


        return toPublicUser(user);

    }

}


// ==========================================
// SHARED APPLICATION SERVICE
// ==========================================

export const authService =
    new AuthService();