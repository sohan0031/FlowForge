import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../src/config/database.js";
import { env } from "../src/config/env.js";

import type {
    Prisma
} from "../src/generated/prisma/client.js";

import {
    UserRepository,
    DuplicateEmailError
} from "../src/modules/users/user.repository.js";


// TEST FIXTURES

class TestRollback extends Error {}

const TEST_HASH = "DISABLED_TEST_ACCOUNT";


// TRANSACTION ISOLATION

async function withRollback(

    callback: (
        repository: UserRepository,
        tx: Prisma.TransactionClient
    ) => Promise<void>

): Promise<void> {

    await assert.rejects(

        prisma.$transaction(

            async (tx) => {

                const repository =
                    new UserRepository(tx);

                await callback(repository, tx);

                throw new TestRollback();

            },

            {
                maxWait: 5000,
                timeout: 15000
            }

        ),

        TestRollback

    );

}


// DATABASE SAFETY CHECK

before(async () => {

    const url = new URL(
        process.env.DATABASE_URL ?? ""
    );

    if (
        env.NODE_ENV !== "development" ||
        !["localhost", "127.0.0.1"].includes(url.hostname) ||
        url.pathname !== "/flowforge"
    ) {

        throw new Error(
            "User repository tests require local development database"
        );

    }

    await prisma.$connect();

    const result = await prisma.$queryRaw<
        {
            database_name: string;
            database_user: string;
        }[]
    >`
        SELECT
            current_database() AS database_name,
            current_user AS database_user
    `;

    assert.equal(
        result[0]?.database_name,
        "flowforge"
    );

    assert.equal(
        result[0]?.database_user,
        "flowforge_app"
    );

});


after(async () => {

    await prisma.$disconnect();

});


// TEST 1: USER CREATION AND FIELD SELECTION

test("Creates normalized users without exposing password hashes", async () => {

    await withRollback(async (repository, tx) => {

        const email =
            `test-${randomUUID()}@flowforge.example`;

        const created = await repository.create({

            name: "Authentication Test User",

            email: `  ${email.toUpperCase()}  `,

            passwordHash: TEST_HASH

        });

        assert.ok(created.id);

        assert.equal(
            created.name,
            "Authentication Test User"
        );

        assert.equal(created.email, email);

        assert.equal(
            "passwordHash" in created,
            false
        );

        assert.ok(created.createdAt instanceof Date);
        assert.ok(created.updatedAt instanceof Date);


        // Verify actual database storage.

        const stored = await tx.user.findUniqueOrThrow({

            where: {
                id: created.id
            }

        });

        assert.equal(stored.email, email);
        assert.equal(stored.passwordHash, TEST_HASH);


        // Public user retrieval.

        const publicUser = await repository.findById(
            created.id
        );

        assert.ok(publicUser);

        assert.deepEqual(publicUser, created);

        assert.equal(
            "passwordHash" in publicUser,
            false
        );


        // Private authentication lookup.

        const authUser =
            await repository.findByEmailForAuthentication(
                `  ${email.toUpperCase()}  `
            );

        assert.ok(authUser);

        assert.equal(authUser.id, created.id);
        assert.equal(authUser.email, email);
        assert.equal(authUser.passwordHash, TEST_HASH);

    });

});


// TEST 2: MISSING USERS

test("Returns null for nonexistent users", async () => {

    await withRollback(async (repository) => {

        const missingId = randomUUID();

        const missingEmail =
            `missing-${randomUUID()}@flowforge.example`;

        assert.equal(

            await repository.findById(missingId),

            null

        );

        assert.equal(

            await repository.findByEmailForAuthentication(
                missingEmail
            ),

            null

        );

    });

});


// TEST 3: DUPLICATE EMAIL PROTECTION

test("Rejects duplicate normalized email addresses", async () => {

    const email =
        `test-${randomUUID()}@flowforge.example`;

    await assert.rejects(

        prisma.$transaction(

            async (tx) => {

                const repository =
                    new UserRepository(tx);

                await repository.create({

                    name: "First User",

                    email,

                    passwordHash: TEST_HASH

                });

                await repository.create({

                    name: "Duplicate User",

                    email: `  ${email.toUpperCase()}  `,

                    passwordHash: TEST_HASH

                });

                // If duplicate creation unexpectedly succeeds,
                // roll back and fail the expected-error assertion.

                throw new TestRollback();

            },

            {
                maxWait: 5000,
                timeout: 15000
            }

        ),

        DuplicateEmailError

    );


    // Verify transaction rollback.

    const remaining = await prisma.user.count({

        where: {
            email
        }

    });

    assert.equal(remaining, 0);

});