import { readDashboard } from "../src/modules/workflows/dashboard.repository.js";
import { summarize } from "../src/modules/workflows/dashboard.service.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";

import express from "express";

import type { RequestHandler } from "express";

import { prisma } from "../src/config/database.js";
import { env } from "../src/config/env.js";

import { AppError } from "../src/common/errors/AppError.js";
import { notFound } from "../src/middleware/notFound.js";
import { errorHandler } from "../src/middleware/errorHandler.js";

import { WorkflowRepository } from
    "../src/modules/workflows/workflow.repository.js";

import { WorkflowService } from
    "../src/modules/workflows/workflow.service.js";

import { createWorkflowRouter } from
    "../src/modules/workflows/workflow.routes.js";

import { ExecutionRepository } from
    "../src/modules/executions/execution.repository.js";

import { ExecutionService } from
    "../src/modules/executions/execution.service.js";

import { createExecutionRouter } from
    "../src/modules/executions/execution.routes.js";


// TEST FIXTURES

class TestRollback extends Error {}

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
            config: { message: "Integration test" }
        }
    ],
    edges: [
        { id: "e1", source: "n1", target: "n2" }
    ]
};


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
            "API integration tests require local development database"
        );
    }

    await prisma.$connect();

    const rows = await prisma.$queryRaw<
        {
            database_name: string;
            database_user: string;
        }[]
    >`
        SELECT
            current_database() AS database_name,
            current_user AS database_user
    `;

    assert.equal(rows[0]?.database_name, "flowforge");
    assert.equal(rows[0]?.database_user, "flowforge_app");

});

after(async () => {
    await prisma.$disconnect();
});


// COMPLETE API INTEGRATION TEST

test("Integrates workflow and execution APIs with PostgreSQL", async () => {

    const ownerEmail =
        `test-${randomUUID()}@flowforge.example`;

    const otherEmail =
        `test-${randomUUID()}@flowforge.example`;

    await assert.rejects(

        prisma.$transaction(async (tx) => {

            const owner = await tx.user.create({
                data: {
                    name: "Integration Owner",
                    email: ownerEmail,
                    passwordHash: "DISABLED_TEST_ACCOUNT"
                }
            });

            const other = await tx.user.create({
                data: {
                    name: "Integration Other User",
                    email: otherEmail,
                    passwordHash: "DISABLED_TEST_ACCOUNT"
                }
            });


            // TEST-ONLY AUTHENTICATION

            const authenticate: RequestHandler =
                (req, res, next) => {

                    const token = req.get("authorization");

                    if (token === "Bearer test-owner") {
                        res.locals.authenticatedUserId = owner.id;
                        next();
                        return;
                    }

                    if (token === "Bearer test-other") {
                        res.locals.authenticatedUserId = other.id;
                        next();
                        return;
                    }

                    next(new AppError(
                        401,
                        "UNAUTHORIZED",
                        "Authentication required"
                    ));

                };


            // REAL APPLICATION COMPONENTS

            const workflowService = new WorkflowService(
                new WorkflowRepository(tx)
            );

            const executionService = new ExecutionService(
                new ExecutionRepository(tx)
            );

            const app = express();

            app.disable("x-powered-by");
            app.use(express.json({ limit: "1mb" }));

            app.use(
                "/api",
                createExecutionRouter(
                    authenticate,
                    executionService
                )
            );

            app.use(
                "/api/workflows",
                createWorkflowRouter(
                    authenticate,
                    workflowService,
                    async id => summarize(await readDashboard(tx, id))
                )
            );

            app.use(notFound);
            app.use(errorHandler);

            const server = createServer(app);

            try {

                const listening = once(server, "listening");

                server.listen(0, "127.0.0.1");

                await listening;

                const address = server.address();

                assert.ok(address);

                if (typeof address === "string") {
                    throw new Error("Unexpected server address");
                }

                const baseUrl =
                    `http://127.0.0.1:${address.port}`;

                async function request(
                    path: string,
                    method = "GET",
                    body?: unknown,
                    token: string | null = "test-owner"
                ) {

                    const headers = new Headers();

                    if (token !== null) {
                        headers.set(
                            "Authorization",
                            `Bearer ${token}`
                        );
                    }

                    if (body !== undefined) {
                        headers.set(
                            "Content-Type",
                            "application/json"
                        );
                    }

                    return fetch(`${baseUrl}${path}`, {
                        method,
                        headers,
                        body: body === undefined
                            ? undefined
                            : JSON.stringify(body),
                        signal: AbortSignal.timeout(5000)
                    });

                }


                // 1. Verify authentication enforcement.

                const unauthorized = await request(
                    "/api/workflows",
                    "GET",
                    undefined,
                    null
                );

                assert.equal(unauthorized.status, 401);

                await unauthorized.json();


                // 2. Create a draft workflow.

                const created = await request(
                    "/api/workflows",
                    "POST",
                    {
                        name: "Integration Workflow",
                        definition: {
                            nodes: [],
                            edges: []
                        }
                    }
                );

                assert.equal(created.status, 201);

                const createdBody = await created.json();

                assert.equal(createdBody.success, true);
                assert.equal(createdBody.data.status, "DRAFT");
                assert.equal(createdBody.data.ownerId, owner.id);
                assert.equal(createdBody.data.version, 1);

                const workflowId: string = createdBody.data.id;

                const workflowPath =
                    `/api/workflows/${workflowId}`;

                assert.equal(
                    created.headers.get("location"),
                    workflowPath
                );

                // Invalid text must be rejected before persistence.

const invalidTextBodies = [

    {
        name: "Invalid\u0000name",
        definition
    },

    {
        name: "Invalid description",
        description: "\uD800",
        definition
    },

    {
        name: "Invalid node label",
        definition: {
            ...definition,

            nodes: definition.nodes.map(node =>
                node.id === "n1"
                    ? {
                        ...node,
                        label: "Invalid\u0000label"
                    }
                    : node
            )
        }
    }

];


for (const body of invalidTextBodies) {

    const rejectedCreate = await request(

        "/api/workflows",

        "POST",

        body

    );

    assert.equal(rejectedCreate.status, 400);

    assert.equal(
        (await rejectedCreate.json()).code,
        "VALIDATION_ERROR"
    );


    const rejectedUpdate = await request(
    workflowPath,
    "PUT",
    {
        ...body,
        expectedVersion: 1
    }
);

    assert.equal(rejectedUpdate.status, 400);

    assert.equal(
        (await rejectedUpdate.json()).code,
        "VALIDATION_ERROR"
    );

}


const unchanged = await request(workflowPath);

assert.equal(unchanged.status, 200);

const unchangedBody = await unchanged.json();

assert.equal(
    unchangedBody.data.name,
    "Integration Workflow"
);

assert.equal(unchangedBody.data.version, 1);

assert.deepEqual(

    unchangedBody.data.definition,

    {
        nodes: [],
        edges: []
    }

);


                // 3. Validate the incomplete draft.

                const invalid = await request(
                    `${workflowPath}/validate`,
                    "POST"
                );

                assert.equal(invalid.status, 200);

                const invalidBody = await invalid.json();

                assert.equal(invalidBody.data.valid, false);
                assert.ok(invalidBody.data.errors.length > 0);


                // 4. Update workflow to READY.

                const updated = await request(
    workflowPath,
    "PUT",
    {
        name: "Integration Workflow",
        definition,
        expectedVersion: 1
    }
);

                assert.equal(updated.status, 200);

                const updatedBody = await updated.json();

                assert.equal(updatedBody.data.status, "READY");

                assert.equal(updatedBody.data.version, 2);

const stale = await request(
    workflowPath,
    "PUT",
    {
        name: "Stale overwrite",
        definition: {
            nodes: [],
            edges: []
        },
        expectedVersion: 1
    }
);

assert.equal(stale.status, 409);

assert.equal(
    (await stale.json()).code,
    "WORKFLOW_VERSION_CONFLICT"
);

                const valid = await request(
                    `${workflowPath}/validate`,
                    "POST"
                );

                assert.equal(valid.status, 200);

                assert.deepEqual(
                    (await valid.json()).data,
                    {
                        valid: true,
                        errors: []
                    }
                );


                // 5. Verify actual database persistence.

                const stored = await tx.workflow.findUniqueOrThrow({
                    where: { id: workflowId }
                });

                assert.equal(stored.ownerId, owner.id);
                assert.equal(stored.status, "READY");

                assert.equal(stored.name, "Integration Workflow");

assert.equal(stored.version, 2);
                assert.deepEqual(stored.definition, definition);


                // 6. Verify workflow listing.

                const list = await request("/api/workflows");

                assert.equal(list.status, 200);

                const listBody = await list.json();

                assert.equal(listBody.data.items.length, 1);
                assert.equal(
                    listBody.data.items[0].id,
                    workflowId
                );

                assert.equal(
                    "definition" in listBody.data.items[0],
                    false
                );


                // 7. Verify cross-owner protection.

                const forbidden = await request(
                    workflowPath,
                    "GET",
                    undefined,
                    "test-other"
                );

                assert.equal(forbidden.status, 404);

                assert.equal(
                    (await forbidden.json()).code,
                    "WORKFLOW_NOT_FOUND"
                );


                // 8. Create historical execution fixtures.
                // These are test records, not actual engine runs.

                const time = new Date();

                const execution = await tx.execution.create({
                    data: {
                        workflowId,
                        workflowSnapshot: definition,
                        status: "COMPLETED",
                        output: { message: "Integration test" },
                        startedAt: time,
                        completedAt: time
                    }
                });

                await tx.nodeExecution.createMany({
                    data: [
                        {
                            executionId: execution.id,
                            nodeId: "n1",
                            nodeType: "TRIGGER",
                            status: "COMPLETED",
                            startedAt: time,
                            completedAt: time,
                            durationMs: 0
                        },
                        {
                            executionId: execution.id,
                            nodeId: "n2",
                            nodeType: "OUTPUT",
                            status: "COMPLETED",
                            startedAt: time,
                            completedAt: time,
                            durationMs: 0
                        }
                    ]
                });

                const executionPath =
                    `/api/executions/${execution.id}`;


                // 9. Verify execution history.

                const history = await request(
                    `${workflowPath}/executions`
                );

                assert.equal(history.status, 200);

                const historyBody = await history.json();

                assert.equal(historyBody.data.items.length, 1);
                assert.equal(
                    historyBody.data.items[0].id,
                    execution.id
                );


                // 10. Verify execution details and progress.

                const details = await request(executionPath);

                assert.equal(details.status, 200);

                const detailsBody = await details.json();

                assert.deepEqual(detailsBody.data.progress, {
                    completedNodes: 2,
                    failedNodes: 0,
                    skippedNodes: 0,
                    totalNodes: 2
                });


                // 11. Verify node results.

                const nodes = await request(
                    `${executionPath}/nodes`
                );

                assert.equal(nodes.status, 200);
                assert.equal(
                    (await nodes.json()).data.items.length,
                    2
                );


                // 12. Soft-delete the workflow.

                const deleted = await request(
                    workflowPath,
                    "DELETE"
                );

                assert.equal(deleted.status, 204);
                assert.equal(await deleted.text(), "");

                const missing = await request(workflowPath);

                assert.equal(missing.status, 404);

                await missing.json();


                const stats = "/api/workflows/dashboard";
                assert.equal((await request(stats, "GET", undefined, null)).status, 401);
                const hidden = await request(stats, "GET", undefined, "test-other");
                assert.deepEqual((await hidden.json()).data, {
                    workflows: 0, executions: 0, completed: 0, failed: 0, featured: null, recent: []
                });
                const archived = (await (await request(stats)).json()).data;
                assert.equal(archived.workflows, 0);
                assert.equal(archived.featured, null);
                assert.equal(archived.completed, 1);

                // 13. Verify preserved historical access.

                const historical = await request(
                    `${workflowPath}/executions`
                );

                assert.equal(historical.status, 200);

                assert.equal(
                    (await historical.json()).data.items.length,
                    1
                );

                const preserved = await request(executionPath);

                assert.equal(preserved.status, 200);

                await preserved.json();

                const active = await tx.workflow.create({ data: { ownerId: owner.id, name: "Fresh", definition } });
                await tx.execution.createMany({ data: Array.from({ length: 6 }, () => ({
                    workflowId: active.id, workflowSnapshot: definition
                })) });
                await tx.execution.create({ data: { workflowId: active.id, workflowSnapshot: definition,
                    status: "FAILED", startedAt: time, completedAt: time, error: { message: "fixture" } } });
                const response = await request(stats);
                assert.equal(response.headers.get("cache-control"), "no-store");
                const summary = (await response.json()).data;
                assert.equal(summary.workflows, 1);
                assert.deepEqual(summary.featured.definition, definition);
                assert.equal(summary.featured.id, active.id);
                assert.equal(summary.executions, 8);
                assert.equal(summary.completed, 1);
                assert.equal(summary.failed, 1);
                assert.equal(summary.recent.length, 4);
                assert.equal((await (await request(stats, "GET", undefined, "test-other")).json()).data.executions, 0);


                // 14. Verify historical ownership isolation.

                for (const path of [
                    `${workflowPath}/executions`,
                    executionPath,
                    `${executionPath}/nodes`
                ]) {

                    const response = await request(
                        path,
                        "GET",
                        undefined,
                        "test-other"
                    );

                    assert.equal(response.status, 404);

                    await response.json();

                }

            } finally {

                if (server.listening) {

                    await new Promise<void>((resolve, reject) => {
                        server.close(error => {
                            if (error) reject(error);
                            else resolve();
                        });

                        server.closeAllConnections();
                    });

                }

            }

            // Roll back every test record.

            throw new TestRollback();

        }, {
            maxWait: 5000,
            timeout: 60000
        }),

        TestRollback

    );


    // Confirm that test data was removed.

    const remaining = await prisma.user.count({
        where: {
            email: {
                in: [ownerEmail, otherEmail]
            }
        }
    });

    assert.equal(remaining, 0);

});