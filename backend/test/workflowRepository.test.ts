import { test, before, after } from "node:test";

import assert from "node:assert/strict";

import { randomUUID } from "node:crypto";

import { prisma } from "../src/config/database.js";

import { env } from "../src/config/env.js";

import type {
    Prisma
} from "../src/generated/prisma/client.js";

import {
    WorkflowRepository
} from "../src/modules/workflows/workflow.repository.js";

import type {
    SaveWorkflowData
} from "../src/modules/workflows/workflow.repository.js";

import type {
    DraftWorkflowDefinition
} from "../src/modules/workflows/workflow.schemas.js";


// ==========================================
// TEST FIXTURES
// ==========================================

class TestRollback extends Error {}


const definition: DraftWorkflowDefinition = {

    nodes: [
        {
            id: "n1",

            type: "trigger",

            label: "Start",

            position: { x: 100, y: 100 },

            config: {
                mode: "manual"
            }
        },
        {
            id: "n2",

            type: "output",

            label: "Output",

            position: { x: 300, y: 100 },

            config: {
                message: "Repository test"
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


function workflowData(
    name: string
): SaveWorkflowData {

    return {

        name,

        description: "Repository integration test",

        definition,

        status: "READY"

    };

}


async function createTestUser(
    tx: Prisma.TransactionClient
) {

    return tx.user.create({

        data: {

            name: "Repository Test User",

            email:
                `test-${randomUUID()}@flowforge.example`,

            passwordHash:
                "DISABLED_TEST_ACCOUNT"

        }

    });

}


// ==========================================
// TRANSACTION-BASED TEST ISOLATION
// ==========================================

async function withRollback(

    callback: (
        repository: WorkflowRepository,
        tx: Prisma.TransactionClient
    ) => Promise<void>

): Promise<void> {

    await assert.rejects(

        prisma.$transaction(

            async (tx) => {

                const repository =
                    new WorkflowRepository(tx);

                await callback(repository, tx);

                // Roll back successful test writes.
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


// ==========================================
// DATABASE LIFECYCLE
// ==========================================

before(async () => {

    const url = new URL(
        process.env.DATABASE_URL ?? ""
    );

    if (
        env.NODE_ENV !== "development" ||

        !["localhost", "127.0.0.1"]
            .includes(url.hostname) ||

        url.pathname !== "/flowforge"
    ) {

        throw new Error(
            "Repository tests require local development database"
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


// ==========================================
// TEST 1: CREATE AND RETRIEVE
// ==========================================

test("Creates and retrieves an owned workflow", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createTestUser(tx);

        const created = await repository.create(

            user.id,

            workflowData("Inventory Monitor")

        );

        assert.ok(created.id);
        assert.equal(created.version, 1);

        assert.equal(
            created.ownerId,
            user.id
        );

        assert.equal(
            created.name,
            "Inventory Monitor"
        );

        assert.equal(
            created.status,
            "READY"
        );

        assert.deepEqual(
            created.definition,
            definition
        );


        const retrieved = await repository.findById(
            user.id,
            created.id
        );

        assert.ok(retrieved);

        assert.equal(
            retrieved.id,
            created.id
        );

        assert.deepEqual(
            retrieved.definition,
            definition
        );

    });

});


// ==========================================
// TEST 2: OWNERSHIP ISOLATION
// ==========================================

test("Prevents cross-owner workflow access", async () => {

    await withRollback(async (repository, tx) => {

        const userA = await createTestUser(tx);

        const userB = await createTestUser(tx);


        const workflow = await repository.create(

            userA.id,

            workflowData("Private Workflow")

        );


        // User B cannot retrieve the workflow.

        const result = await repository.findById(
            userB.id,
            workflow.id
        );

        assert.equal(result, null);


        // User B cannot list User A's workflow.

        const page = await repository.list(
            userB.id,
            { limit: 20 }
        );

        assert.equal(page.items.length, 0);


        // User B cannot update the workflow.

        const updated = await repository.update(
    userB.id,
    workflow.id,
    workflowData("Unauthorized Update"),
    workflow.version
);

        assert.equal(updated, null);


        // User B cannot delete the workflow.

        const deleted = await repository.softDelete(
            userB.id,
            workflow.id
        );

        assert.equal(deleted, false);


        // User A's workflow remains unchanged.

        const original = await repository.findById(
            userA.id,
            workflow.id
        );

        assert.ok(original);

        assert.equal(
            original.name,
            "Private Workflow"
        );

    });

});


// ==========================================
// TEST 3: KEYSET PAGINATION
// ==========================================

test("Paginates workflows without skipping timestamp ties", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createTestUser(tx);

        const ids: string[] = [];


        for (let i = 1; i <= 5; i++) {

            const workflow =
                await repository.create(

                    user.id,

                    {

                        ...workflowData(`Workflow ${i}`),

                        status:
                            i === 5 ? "DRAFT" : "READY"

                    }

                );

            ids.push(workflow.id);

        }


        // Give all five records the same timestamp.
        // This deliberately tests our ID tie-breaker.

        await tx.workflow.updateMany({

            where: {
                ownerId: user.id
            },

            data: {
                updatedAt:
                    new Date("2026-01-01T00:00:00.000Z")
            }

        });


        const expectedIds =
            [...ids].sort().reverse();


        const firstPage = await repository.list(

            user.id,

            { limit: 2 }

        );

        assert.equal(firstPage.items.length, 2);

        assert.ok(firstPage.nextCursor);


        const secondPage = await repository.list(

            user.id,

            {
                limit: 2,

                cursor: firstPage.nextCursor
            }

        );

        assert.equal(secondPage.items.length, 2);

        assert.ok(secondPage.nextCursor);


        const thirdPage = await repository.list(

            user.id,

            {
                limit: 2,

                cursor: secondPage.nextCursor
            }

        );

        assert.equal(thirdPage.items.length, 1);

        assert.equal(thirdPage.nextCursor, null);


        const actualIds = [

            ...firstPage.items,

            ...secondPage.items,

            ...thirdPage.items

        ].map((item) => item.id);


        assert.deepEqual(
            actualIds,
            expectedIds
        );


        // Verify lightweight dashboard selection.

        for (const item of firstPage.items) {

            assert.equal(
                "definition" in item,
                false
            );

        }


        // Verify status filtering.

        const readyPage = await repository.list(

            user.id,

            {
                limit: 10,

                status: "READY"
            }

        );

        assert.equal(
            readyPage.items.length,
            4
        );

        assert.ok(

            readyPage.items.every(
                (item) => item.status === "READY"
            )

        );

        assert.equal(readyPage.nextCursor, null);

    });

});


// ==========================================
// TEST 4: UPDATE AND SNAPSHOT PRESERVATION
// ==========================================

test("Updates workflows without modifying execution snapshots", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createTestUser(tx);


        const workflow = await repository.create(

            user.id,

            workflowData("Original Workflow")

        );


        const execution = await tx.execution.create({

            data: {

                workflowId: workflow.id,

                workflowSnapshot: definition

            }

        });


        const updated = await repository.update(
    user.id,
    workflow.id,
    {
        name: "Updated Workflow",
        description: null,
        definition: {
            nodes: [],
            edges: []
        },
        status: "DRAFT"
    },
    workflow.version
);


        assert.ok(updated);

        assert.equal(
    updated.version,
    workflow.version + 1
);

        assert.equal(
            updated.name,
            "Updated Workflow"
        );

        assert.equal(
            updated.status,
            "DRAFT"
        );

        assert.equal(
            updated.description,
            null
        );

        assert.deepEqual(

            updated.definition,

            {
                nodes: [],
                edges: []
            }

        );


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

    });

});


// ==========================================
// TEST 5: SOFT DELETION
// ==========================================

test("Soft-deletes workflows and preserves execution history", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createTestUser(tx);


        const workflow = await repository.create(

            user.id,

            workflowData("Workflow To Delete")

        );


        const execution = await tx.execution.create({

            data: {

                workflowId: workflow.id,

                workflowSnapshot: definition

            }

        });


        await tx.nodeExecution.create({

            data: {

                executionId: execution.id,

                nodeId: "n1",

                nodeType: "TRIGGER"

            }

        });


        const deleted =
            await repository.softDelete(

                user.id,

                workflow.id

            );

        assert.equal(deleted, true);


        // Deleted workflow is no longer visible.

        const retrieved =
            await repository.findById(

                user.id,

                workflow.id

            );

        assert.equal(retrieved, null);


        const page = await repository.list(

            user.id,

            { limit: 20 }

        );

        assert.equal(page.items.length, 0);


        // Deleted workflow cannot be updated.

        const updated = await repository.update(
    user.id,
    workflow.id,
    workflowData("Unexpected Update"),
    workflow.version
);

        assert.equal(updated, null);


        // Physical database record still exists.

        const stored =
            await tx.workflow.findUniqueOrThrow({

                where: {
                    id: workflow.id
                }

            });

        assert.ok(stored.deletedAt);


        // Execution history remains intact.

        const executionCount =
            await tx.execution.count({

                where: {
                    workflowId: workflow.id
                }

            });

        assert.equal(executionCount, 1);


        const nodeCount =
            await tx.nodeExecution.count({

                where: {
                    executionId: execution.id
                }

            });

        assert.equal(nodeCount, 1);


        // Repeated deletion cannot change the timestamp.

        const repeatedDelete =
            await repository.softDelete(

                user.id,

                workflow.id

            );

        assert.equal(repeatedDelete, false);


        const storedAgain =
            await tx.workflow.findUniqueOrThrow({

                where: {
                    id: workflow.id
                }

            });

        assert.deepEqual(

            storedAgain.deletedAt,

            stored.deletedAt

        );

    });

});

test("Only one concurrent update can win with the same workflow version", async () => {

    const repository = new WorkflowRepository();

    const owner = await createTestUser(prisma);

    try {

        const workflow = await repository.create(
            owner.id,
            workflowData("Original Workflow")
        );


        const results = await Promise.all([

            repository.update(
                owner.id,
                workflow.id,
                workflowData("Concurrent update A"),
                workflow.version
            ),

            repository.update(
                owner.id,
                workflow.id,
                workflowData("Concurrent update B"),
                workflow.version
            )

        ]);


        const winners = results.filter(
            result => result !== null
        );

        const losers = results.filter(
            result => result === null
        );

        assert.equal(winners.length, 1);
        assert.equal(losers.length, 1);


        const winner = winners[0]!;

        assert.equal(
            winner.version,
            workflow.version + 1
        );


        const stored = await repository.findById(
            owner.id,
            workflow.id
        );

        assert.deepEqual(stored, winner);

    } finally {

        // Remove only the records created by this test.

        await prisma.workflow.deleteMany({
            where: { ownerId: owner.id }
        });

        await prisma.user.delete({
            where: { id: owner.id }
        });

    }

});