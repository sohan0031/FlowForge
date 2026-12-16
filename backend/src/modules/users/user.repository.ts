import { prisma } from "../../config/database.js";

import {
    Prisma
} from "../../generated/prisma/client.js";


// REPOSITORY INPUT TYPES

export interface CreateUserData {
    name: string;
    email: string;
    passwordHash: string;
}


// PUBLIC USER FIELD SELECTION

const publicUserSelect = {
    id: true,
    name: true,
    email: true,
    createdAt: true,
    updatedAt: true
} as const satisfies Prisma.UserSelect;


// PRIVATE AUTHENTICATION FIELD SELECTION

const authenticationUserSelect = {
    ...publicUserSelect,
    passwordHash: true
} as const satisfies Prisma.UserSelect;


// REPOSITORY OUTPUT TYPES

export type PublicUser =
    Prisma.UserGetPayload<{
        select: typeof publicUserSelect;
    }>;

export type AuthenticationUser =
    Prisma.UserGetPayload<{
        select: typeof authenticationUserSelect;
    }>;


// REPOSITORY ERROR

export class DuplicateEmailError extends Error {

    constructor() {

        super("Email address already registered");

        this.name = "DuplicateEmailError";

    }

}


// EMAIL NORMALIZATION

export function normalizeEmail(
    email: string
): string {

    return email.trim().toLowerCase();

}


// USER REPOSITORY

export class UserRepository {

    constructor(
        private readonly db:
            Pick<Prisma.TransactionClient, "user">
            = prisma
    ) {}


    // CREATE USER

    async create(
        data: CreateUserData
    ): Promise<PublicUser> {

        try {

            return await this.db.user.create({

                data: {
                    name: data.name,
                    email: normalizeEmail(data.email),
                    passwordHash: data.passwordHash
                },

                select: publicUserSelect

            });

        } catch (error) {

            if (
                error instanceof
                    Prisma.PrismaClientKnownRequestError &&
                error.code === "P2002"
            ) {

                throw new DuplicateEmailError();

            }

            throw error;

        }

    }


    // FIND USER FOR AUTHENTICATION

    async findByEmailForAuthentication(
        email: string
    ): Promise<AuthenticationUser | null> {

        return this.db.user.findUnique({

            where: {
                email: normalizeEmail(email)
            },

            select: authenticationUserSelect

        });

    }


    // FIND PUBLIC USER BY ID

    async findById(
        userId: string
    ): Promise<PublicUser | null> {

        return this.db.user.findUnique({

            where: {
                id: userId
            },

            select: publicUserSelect

        });

    }

}


// SHARED APPLICATION REPOSITORY

export const userRepository =
    new UserRepository();