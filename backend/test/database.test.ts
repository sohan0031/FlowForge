import { test, before, after } from "node:test";

import assert from "node:assert/strict";

import { randomUUID } from "node:crypto";

import { prisma } from "../src/config/database.js";

import { env } from "../src/config/env.js";


// Used to intentionally roll back test fixtures.

class TestRollback extends Error {}


// Generate unique test account details.

function createTestUser() {

    return {
        name: "Database Test User",

        email:
            `test-${randomUUID()}@flowforge.example`,

        passwordHash: "DISABLED_TEST_ACCOUNT"
    };

}


// Minimal valid workflow definition.

const definition = {
    nodes: [
        {
            id: "n1",
            type: "trigger",
            label: "Start",
            position: { x: 100, y: 100 },
            config: { mode: "manual" }
        },
        {
            id: "n2",
            type: "output",
            label: "Output",
            position: { x: 300, y: 100 },
            config: {
                message: "Database test"
            }
        }
    ],

    edges: [
        {
            id: "e1",
            source: "n1",
            target: "n2"
        }
    ]
};


// Verify the database before running tests.

before(async () => {

    const url = new URL(
        process.env.DATABASE_URL ?? ""
    );

    if (
        env.NODE_ENV !== "development" ||
        !["localhost", "127.0.0.1"].includes(
            url.hostname
        ) ||
        url.pathname !== "/flowforge"
    ) {

        throw new Error(
            "Database tests require local development database."
        );

    }

    await prisma.$connect();

    const result = await prisma.$queryRaw<
        { database_name: string }[]
    >`
        SELECT current_database() AS database_name
    `;

    assert.equal(
        result[0]?.database_name,
        "flowforge"
    );

});


// Release connections after all tests.

after(async () => {

    await prisma.$disconnect();

});


// TEST 1: Database connectivity.

test("Connects to the FlowForge database", async () => {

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


// TEST 2: Unique email constraint.

test("Rejects duplicate user email addresses", async () => {

    const userData = createTestUser();

    await assert.rejects(

        prisma.$transaction(async (tx) => {

            await tx.user.create({
                data: userData
            });

            await tx.user.create({
                data: userData
            });

            throw new TestRollback();

        }),

        { code: "P2002" }

    );

    const remaining = await prisma.user.findUnique({
        where: {
            email: userData.email
        }
    });

    assert.equal(remaining, null);

});


// TEST 3: Foreign-key deletion restriction.

test("Protects users with dependent workflows", async () => {

    const userData = createTestUser();

    await assert.rejects(

        prisma.$transaction(async (tx) => {

            const user = await tx.user.create({
                data: userData
            });

            await tx.workflow.create({
                data: {
                    ownerId: user.id,
                    name: "Test Workflow",
                    definition,
                    status: "READY"
                }
            });

            await tx.user.delete({
                where: {
                    id: user.id
                }
            });

            throw new TestRollback();

        }),

        { code: "P2003" }

    );

    const remaining = await prisma.user.findUnique({
        where: {
            email: userData.email
        }
    });

    assert.equal(remaining, null);

});


// TEST 4: Historical snapshots and transaction rollback.

test("Preserves snapshots and rolls back test data", async () => {

    const userData = createTestUser();

    await assert.rejects(

        prisma.$transaction(async (tx) => {

            const user = await tx.user.create({
                data: userData
            });

            const workflow = await tx.workflow.create({
                data: {
                    ownerId: user.id,
                    name: "Snapshot Test",
                    definition,
                    status: "READY"
                }
            });

            const execution = await tx.execution.create({
                data: {
                    workflowId: workflow.id,
                    workflowSnapshot: definition
                }
            });

            // Change the current workflow definition.
            await tx.workflow.update({
                where: {
                    id: workflow.id
                },
                data: {
                    definition: {
                        nodes: [],
                        edges: []
                    },
                    status: "DRAFT"
                }
            });

            const historicalExecution =
                await tx.execution.findUniqueOrThrow({
                    where: {
                        id: execution.id
                    }
                });

            assert.deepEqual(
                historicalExecution.workflowSnapshot,
                definition
            );

            // Soft-delete the workflow.
            await tx.workflow.update({
                where: {
                    id: workflow.id
                },
                data: {
                    deletedAt: new Date()
                }
            });

            // Confirm that execution history still exists.
            const executionCount =
                await tx.execution.count({
                    where: {
                        workflowId: workflow.id
                    }
                });

            assert.equal(executionCount, 1);

            // Roll back all test writes.
            throw new TestRollback();

        }),

        TestRollback

    );

    const remaining = await prisma.user.findUnique({
        where: {
            email: userData.email
        }
    });

    assert.equal(remaining, null);

});


// TEST 5: Verify custom CHECK constraints.

test("Contains the required database CHECK constraints", async () => {

    const constraints = await prisma.$queryRaw<
        { constraint_name: string }[]
    >`
        SELECT conname::text AS constraint_name
        FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace
          AND contype = 'c'
          AND convalidated = true
          AND conname IN (
              'node_executions_duration_nonnegative',
              'executions_timestamp_order',
              'node_executions_timestamp_order',
              'workflows_version_positive'
          )
    `;

    const actual = constraints
        .map(item => item.constraint_name)
        .sort();

    const expected = [
    "node_executions_duration_nonnegative",
    "executions_timestamp_order",
    "node_executions_timestamp_order",
    "workflows_version_positive"
].sort();

    assert.deepEqual(actual, expected);

});

test("Initializes new workflows at version one", async () => {

    await assert.rejects(
        prisma.$transaction(async (tx) => {

            const user = await tx.user.create({
                data: createTestUser()
            });

            const workflow = await tx.workflow.create({
                data: {
                    ownerId: user.id,
                    name: "Version default test",
                    definition
                }
            });

            assert.equal(workflow.version, 1);

            throw new TestRollback();

        }),
        TestRollback
    );

});


test("Rejects nonpositive workflow versions", async () => {

    for (const version of [0, -1]) {

        await assert.rejects(
            prisma.$transaction(async (tx) => {

                const user = await tx.user.create({
                    data: createTestUser()
                });

                await tx.workflow.create({
                    data: {
                        ownerId: user.id,
                        name: "Invalid version test",
                        definition,
                        version
                    }
                });

                throw new TestRollback();

            }),
            error =>
                error instanceof Error &&
                error.message.includes(
                    "workflows_version_positive"
                )
        );

    }

});