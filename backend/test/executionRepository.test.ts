import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../src/config/database.js";
import { env } from "../src/config/env.js";

import type {
    Prisma
} from "../src/generated/prisma/client.js";

import {
    ExecutionRepository
} from "../src/modules/executions/execution.repository.js";

import type {
    ExecutionStatus
} from "../src/modules/executions/execution.schemas.js";


// ==========================================
// TEST FIXTURES
// ==========================================

class TestRollback extends Error {}

const TIMESTAMP =
    new Date("2026-01-01T10:00:00.000Z");

const definition = {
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
                message: "Execution history test"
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


async function createUser(
    tx: Prisma.TransactionClient
) {

    return tx.user.create({
        data: {
            name: "Execution Test User",
            email:
                `test-${randomUUID()}@flowforge.example`,
            passwordHash: "DISABLED_TEST_ACCOUNT"
        }
    });

}


async function createWorkflow(
    tx: Prisma.TransactionClient,
    ownerId: string
) {

    return tx.workflow.create({
        data: {
            ownerId,
            name: "Execution History Test",
            description: "Repository integration test",
            definition,
            status: "READY"
        }
    });

}


async function createExecution(
    tx: Prisma.TransactionClient,
    workflowId: string,
    status: ExecutionStatus = "PENDING",
    createdAt: Date = TIMESTAMP
) {

    return tx.execution.create({
        data: {
            workflowId,
            workflowSnapshot: definition,
            status,
            createdAt
        }
    });

}


// ==========================================
// TRANSACTION ISOLATION
// ==========================================

async function withRollback(
    callback: (
        repository: ExecutionRepository,
        tx: Prisma.TransactionClient
    ) => Promise<void>
): Promise<void> {

    await assert.rejects(

        prisma.$transaction(

            async (tx) => {

                const repository =
                    new ExecutionRepository(tx);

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
            "Execution repository tests require local development database"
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
// TEST 1: EXECUTION HISTORY AND DETAILS
// ==========================================

test("Retrieves execution history and details", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createUser(tx);

        const workflow =
            await createWorkflow(tx, user.id);

        const execution =
            await createExecution(tx, workflow.id);

        const page = await repository.list(
            user.id,
            workflow.id,
            { limit: 20 }
        );

        assert.ok(page);

        assert.equal(page.items.length, 1);

        assert.equal(
            page.items[0]?.id,
            execution.id
        );

        assert.equal(
            page.items[0]?.workflowId,
            workflow.id
        );

        assert.equal(page.nextCursor, null);

        const details = await repository.findById(
            user.id,
            execution.id
        );

        assert.ok(details);

        assert.equal(details.id, execution.id);
        assert.equal(details.status, "PENDING");

        assert.deepEqual(
            details.workflowSnapshot,
            definition
        );

        assert.deepEqual(
            details.nodeExecutions,
            []
        );

        // History summaries exclude large payloads.

        const summary = page.items[0]!;

        assert.equal(
            "workflowSnapshot" in summary,
            false
        );

        assert.equal("output" in summary, false);
        assert.equal("error" in summary, false);

    });

});


// ==========================================
// TEST 2: OWNERSHIP ISOLATION
// ==========================================

test("Prevents cross-owner execution history access", async () => {

    await withRollback(async (repository, tx) => {

        const owner = await createUser(tx);

        const otherUser = await createUser(tx);

        const workflow =
            await createWorkflow(tx, owner.id);

        const execution =
            await createExecution(tx, workflow.id);

        const history = await repository.list(
            otherUser.id,
            workflow.id,
            { limit: 20 }
        );

        assert.equal(history, null);

        const details = await repository.findById(
            otherUser.id,
            execution.id
        );

        assert.equal(details, null);

        const nodes = await repository.findNodes(
            otherUser.id,
            execution.id
        );

        assert.equal(nodes, null);

        // Confirm authorized access still works.

        assert.ok(
            await repository.findById(
                owner.id,
                execution.id
            )
        );

    });

});


// ==========================================
// TEST 3: KEYSET PAGINATION
// ==========================================

test("Paginates execution history using timestamps and IDs", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createUser(tx);

        const workflow =
            await createWorkflow(tx, user.id);

        const tiedIds: string[] = [];

        // Four executions share an identical timestamp.

        for (let i = 0; i < 4; i++) {

            const execution = await createExecution(
                tx,
                workflow.id,
                "COMPLETED",
                TIMESTAMP
            );

            tiedIds.push(execution.id);

        }

        const older = await createExecution(
            tx,
            workflow.id,
            "FAILED",
            new Date("2026-01-01T09:00:00.000Z")
        );

        const first = await repository.list(
            user.id,
            workflow.id,
            { limit: 2 }
        );

        assert.ok(first);
        assert.equal(first.items.length, 2);
        assert.ok(first.nextCursor);

        const second = await repository.list(
            user.id,
            workflow.id,
            {
                limit: 2,
                cursor: first.nextCursor
            }
        );

        assert.ok(second);
        assert.equal(second.items.length, 2);
        assert.ok(second.nextCursor);

        const third = await repository.list(
            user.id,
            workflow.id,
            {
                limit: 2,
                cursor: second.nextCursor
            }
        );

        assert.ok(third);
        assert.equal(third.items.length, 1);
        assert.equal(third.nextCursor, null);

        const actualIds = [
            ...first.items,
            ...second.items,
            ...third.items
        ].map((item) => item.id);

        const expectedIds = [
            ...tiedIds.sort().reverse(),
            older.id
        ];

        assert.deepEqual(
            actualIds,
            expectedIds
        );

    });

});


// ==========================================
// TEST 4: STATUS AND WORKFLOW FILTERING
// ==========================================

test("Filters executions by workflow and status", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createUser(tx);

        const workflow =
            await createWorkflow(tx, user.id);

        const otherWorkflow =
            await createWorkflow(tx, user.id);

        const completed = await createExecution(
            tx,
            workflow.id,
            "COMPLETED"
        );

        const failed = await createExecution(
            tx,
            workflow.id,
            "FAILED"
        );

        await createExecution(
            tx,
            otherWorkflow.id,
            "COMPLETED"
        );

        const completedPage = await repository.list(
            user.id,
            workflow.id,
            {
                limit: 20,
                status: "COMPLETED"
            }
        );

        assert.ok(completedPage);

        assert.deepEqual(
            completedPage.items.map(item => item.id),
            [completed.id]
        );

        const failedPage = await repository.list(
            user.id,
            workflow.id,
            {
                limit: 20,
                status: "FAILED"
            }
        );

        assert.ok(failedPage);

        assert.deepEqual(
            failedPage.items.map(item => item.id),
            [failed.id]
        );

        const pendingPage = await repository.list(
            user.id,
            workflow.id,
            {
                limit: 20,
                status: "PENDING"
            }
        );

        assert.ok(pendingPage);
        assert.deepEqual(pendingPage.items, []);
        assert.equal(pendingPage.nextCursor, null);

    });

});


// ==========================================
// TEST 5: NODE EXECUTION RESULTS
// ==========================================

test("Retrieves node execution results in deterministic order", async () => {

    await withRollback(async (repository, tx) => {

        const user = await createUser(tx);

        const workflow =
            await createWorkflow(tx, user.id);

        const execution =
            await createExecution(tx, workflow.id);

        const empty = await repository.findNodes(
            user.id,
            execution.id
        );

        assert.deepEqual(empty, []);

        // Insert nodes in reverse order.

        await tx.nodeExecution.create({
            data: {
                executionId: execution.id,
                nodeId: "n2",
                nodeType: "OUTPUT",
                status: "SKIPPED",
                skipReason: "Test skipped node"
            }
        });

        await tx.nodeExecution.create({
            data: {
                executionId: execution.id,
                nodeId: "n1",
                nodeType: "TRIGGER",
                status: "COMPLETED",
                output: {
                    triggered: true
                },
                startedAt: TIMESTAMP,
                completedAt: new Date(
                    TIMESTAMP.getTime() + 10
                ),
                durationMs: 10
            }
        });

        const nodes = await repository.findNodes(
            user.id,
            execution.id
        );

        assert.ok(nodes);
        assert.equal(nodes.length, 2);

        assert.deepEqual(
            nodes.map(node => node.nodeId),
            ["n1", "n2"]
        );

        const trigger = nodes[0]!;

        assert.equal(trigger.nodeType, "TRIGGER");
        assert.equal(trigger.status, "COMPLETED");
        assert.equal(trigger.durationMs, 10);

        assert.deepEqual(
            trigger.output,
            { triggered: true }
        );

        const output = nodes[1]!;

        assert.equal(output.status, "SKIPPED");

        assert.equal(
            output.skipReason,
            "Test skipped node"
        );

        const missing = await repository.findNodes(
            user.id,
            randomUUID()
        );

        assert.equal(missing, null);

    });

});


// ==========================================
// TEST 6: HISTORICAL ACCESS AFTER DELETION
// ==========================================

test("Preserves authorized execution history after workflow deletion", async () => {

    await withRollback(async (repository, tx) => {

        const owner = await createUser(tx);
        const otherUser = await createUser(tx);

        const workflow =
            await createWorkflow(tx, owner.id);

        const execution =
            await createExecution(tx, workflow.id);

        await tx.nodeExecution.create({
            data: {
                executionId: execution.id,
                nodeId: "n1",
                nodeType: "TRIGGER"
            }
        });

        // Modify and soft-delete current workflow.

        await tx.workflow.update({
            where: {
                id: workflow.id
            },
            data: {
                definition: {
                    nodes: [],
                    edges: []
                },
                status: "DRAFT",
                deletedAt: new Date()
            }
        });

        const page = await repository.list(
            owner.id,
            workflow.id,
            { limit: 20 }
        );

        assert.ok(page);

        assert.equal(
            page.items[0]?.id,
            execution.id
        );

        const details = await repository.findById(
            owner.id,
            execution.id
        );

        assert.ok(details);

        // Historical snapshot must remain unchanged.

        assert.deepEqual(
            details.workflowSnapshot,
            definition
        );

        const nodes = await repository.findNodes(
            owner.id,
            execution.id
        );

        assert.ok(nodes);
        assert.equal(nodes.length, 1);

        // Deletion must not weaken ownership checks.

        assert.equal(
            await repository.list(
                otherUser.id,
                workflow.id,
                { limit: 20 }
            ),
            null
        );

        assert.equal(
            await repository.findById(
                otherUser.id,
                execution.id
            ),
            null
        );

        assert.equal(
            await repository.findNodes(
                otherUser.id,
                execution.id
            ),
            null
        );

    });

});