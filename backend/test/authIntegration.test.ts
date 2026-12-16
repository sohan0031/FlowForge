import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID, randomBytes } from "node:crypto";

import { env } from "../src/config/env.js";


// Restrict integration tests to the local development database.

const databaseUrl = new URL(
    process.env.DATABASE_URL ?? ""
);

if (
    env.NODE_ENV !== "development" ||
    !["localhost", "127.0.0.1"].includes(
        databaseUrl.hostname
    ) ||
    databaseUrl.pathname !== "/flowforge"
) {

    throw new Error(
        "Authentication integration tests require the local development database."
    );

}


// Generate a test-only signing secret.

process.env.JWT_SECRET =
    randomBytes(32).toString("hex");

const { createProductionApp } = await import(
    "../src/productionApp.js"
);

const { prisma } = await import(
    "../src/config/database.js"
);


const app = createProductionApp();

const server = createServer(app);

let baseUrl: string;

let cleanupAllowed = false;


// Unique test fixtures.

const emailA =
    `auth-a-${randomUUID()}@flowforge.example`;

const emailB =
    `auth-b-${randomUUID()}@flowforge.example`;

const fixtureEmails = [emailA, emailB];

const passwordA =
    `${randomBytes(24).toString("hex")}A9!q`;

const passwordB =
    `${randomBytes(24).toString("hex")}B8!z`;


interface UserDto {
    id: string;
    name: string;
    email: string;
    createdAt: string;
    updatedAt: string;
}

interface LoginDto {
    accessToken: string;
    tokenType: string;
    expiresIn: number;
    user: UserDto;
}


let userA: UserDto;
let userB: UserDto;

let loginA: LoginDto;
let loginB: LoginDto;

let workflowAId: string;
let workflowBId: string;

let executionId: string;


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
                message: "Authentication integration test"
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


// HTTP helpers.

async function request(
    method: string,
    path: string,
    options: {
        token?: string;
        body?: unknown;
        headers?: Record<string, string>;
    } = {}
): Promise<Response> {

    return fetch(`${baseUrl}${path}`, {

        method,

        headers: {

            ...options.headers,

            ...(options.token
                ? {
                    Authorization:
                        `Bearer ${options.token}`
                }
                : {}),

            ...(options.body !== undefined
                ? {
                    "Content-Type": "application/json"
                }
                : {})

        },

        ...(options.body !== undefined
            ? {
                body: JSON.stringify(options.body)
            }
            : {}),

        signal: AbortSignal.timeout(15000)

    });

}


async function expectSuccess<T>(
    response: Response,
    status: number
): Promise<T> {

    assert.equal(response.status, status);

    const payload = await response.json();

    assert.equal(payload.success, true);

    assert.ok(payload.data);

    return payload.data as T;

}


async function expectError(
    response: Response,
    status: number,
    code: string
) {

    assert.equal(response.status, status);

    const payload = await response.json();

    assert.equal(payload.success, false);

    assert.equal(payload.code, code);

    return payload;

}


// Initialize the test environment.

before(async () => {

    await prisma.$connect();

    const database = await prisma.$queryRaw<
        { database_name: string; database_user: string }[]
    >`
        SELECT
            current_database() AS database_name,
            current_user AS database_user
    `;

    assert.equal(
        database[0]?.database_name,
        "flowforge"
    );

    assert.equal(
        database[0]?.database_user,
        "flowforge_app"
    );

    // Prevent cleanup of pre-existing accounts.

    const existingUsers = await prisma.user.count({
        where: {
            email: {
                in: fixtureEmails
            }
        }
    });

    assert.equal(existingUsers, 0);

    cleanupAllowed = true;

    const listening = once(server, "listening");

    server.listen(0, "127.0.0.1");

    await listening;

    const address = server.address();

    assert.ok(
        address && typeof address !== "string"
    );

    baseUrl = `http://127.0.0.1:${address.port}`;


    // Register two independent users.

    userA = await expectSuccess<UserDto>(
        await request(
            "POST",
            "/api/auth/register",
            {
                body: {
                    name: " Integration Alpha ",
                    email: emailA.toUpperCase(),
                    password: passwordA
                }
            }
        ),
        201
    );

    userB = await expectSuccess<UserDto>(
        await request(
            "POST",
            "/api/auth/register",
            {
                body: {
                    name: "Integration Beta",
                    email: emailB,
                    password: passwordB
                }
            }
        ),
        201
    );


    // Authenticate both users.

    loginA = await expectSuccess<LoginDto>(
        await request(
            "POST",
            "/api/auth/login",
            {
                body: {
                    email: emailA,
                    password: passwordA
                }
            }
        ),
        200
    );

    loginB = await expectSuccess<LoginDto>(
        await request(
            "POST",
            "/api/auth/login",
            {
                body: {
                    email: emailB,
                    password: passwordB
                }
            }
        ),
        200
    );


    // Create workflows through authenticated APIs.

    const workflowA = await expectSuccess<{ id: string }>(
        await request(
            "POST",
            "/api/workflows",
            {
                token: loginA.accessToken,
                body: {
                    name: "Integration Workflow A",
                    definition
                }
            }
        ),
        201
    );

    const workflowB = await expectSuccess<{ id: string }>(
        await request(
            "POST",
            "/api/workflows",
            {
                token: loginB.accessToken,
                body: {
                    name: "Integration Workflow B",
                    definition
                }
            }
        ),
        201
    );

    workflowAId = workflowA.id;

    workflowBId = workflowB.id;


    // Create execution-history fixtures.
    // The actual execution engine is not implemented yet.

    const execution = await prisma.execution.create({
        data: {
            workflowId: workflowAId,
            workflowSnapshot: definition,
            status: "PENDING"
        }
    });

    executionId = execution.id;

    await prisma.nodeExecution.createMany({
        data: [
            {
                executionId,
                nodeId: "n1",
                nodeType: "TRIGGER",
                status: "PENDING"
            },
            {
                executionId,
                nodeId: "n2",
                nodeType: "OUTPUT",
                status: "PENDING"
            }
        ]
    });

});


// Clean up only the accounts generated by this test suite.

after(async () => {

    try {

        if (server.listening) {

            await new Promise<void>(
                (resolve, reject) => {

                    server.close(error => {

                        if (error) {
                            reject(error);
                        } else {
                            resolve();
                        }

                    });

                }
            );

        }

    } finally {

        try {

            if (cleanupAllowed) {

                await prisma.$transaction(
                    async tx => {

                        const users = await tx.user.findMany({
                            where: {
                                email: {
                                    in: fixtureEmails
                                }
                            },
                            select: {
                                id: true
                            }
                        });

                        const ownerIds = users.map(
                            user => user.id
                        );

                        await tx.nodeExecution.deleteMany({
                            where: {
                                execution: {
                                    is: {
                                        workflow: {
                                            is: {
                                                ownerId: {
                                                    in: ownerIds
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        });

                        await tx.execution.deleteMany({
                            where: {
                                workflow: {
                                    is: {
                                        ownerId: {
                                            in: ownerIds
                                        }
                                    }
                                }
                            }
                        });

                        await tx.workflow.deleteMany({
                            where: {
                                ownerId: {
                                    in: ownerIds
                                }
                            }
                        });

                        await tx.user.deleteMany({
                            where: {
                                id: {
                                    in: ownerIds
                                }
                            }
                        });

                    }
                );

            }

        } finally {

            await prisma.$disconnect();

        }

    }

});


// TEST 1

test(
    "Registration persists normalized accounts without exposing password hashes",
    async () => {

        assert.equal(userA.email, emailA);

        assert.equal(userA.name, "Integration Alpha");

        assert.notEqual(userA.id, userB.id);

        assert.equal("passwordHash" in userA, false);

        assert.equal("passwordHash" in userB, false);

        for (const [user, password] of [
            [userA, passwordA],
            [userB, passwordB]
        ] as const) {

            const stored = await prisma.user.findUnique({
                where: {
                    id: user.id
                }
            });

            assert.ok(stored);

            assert.equal(stored.email, user.email);

            assert.ok(stored.passwordHash.length > 0);

            assert.notEqual(
                stored.passwordHash,
                password
            );

        }

    }
);


// TEST 2

test(
    "Duplicate registration is rejected by the real persistence layer",
    async () => {

        await expectError(
            await request(
                "POST",
                "/api/auth/register",
                {
                    body: {
                        name: "Duplicate Account",
                        email: emailA.toUpperCase(),
                        password: passwordA
                    }
                }
            ),
            409,
            "EMAIL_ALREADY_REGISTERED"
        );

        const count = await prisma.user.count({
            where: {
                email: emailA
            }
        });

        assert.equal(count, 1);

    }
);


// TEST 3

test(
    "Login issues usable JWTs and returns the correct authenticated profiles",
    async () => {

        for (const [login, user] of [
            [loginA, userA],
            [loginB, userB]
        ] as const) {

            assert.equal(login.tokenType, "Bearer");

            assert.equal(login.expiresIn, 1800);

            assert.equal(login.user.id, user.id);

            assert.ok(login.accessToken.length > 0);

            assert.equal(
                "passwordHash" in login.user,
                false
            );

            const profile = await expectSuccess<UserDto>(
                await request(
                    "GET",
                    "/api/auth/me",
                    {
                        token: login.accessToken
                    }
                ),
                200
            );

            assert.equal(profile.id, user.id);

            assert.equal(profile.email, user.email);

            assert.equal(
                "passwordHash" in profile,
                false
            );

        }

    }
);


// TEST 4

test(
    "Invalid passwords and nonexistent accounts receive consistent errors",
    async () => {

        const invalidPassword = await expectError(
            await request(
                "POST",
                "/api/auth/login",
                {
                    body: {
                        email: emailA,
                        password: "incorrect-password"
                    }
                }
            ),
            401,
            "INVALID_CREDENTIALS"
        );

        const nonexistentAccount = await expectError(
            await request(
                "POST",
                "/api/auth/login",
                {
                    body: {
                        email:
                            `missing-${randomUUID()}@flowforge.example`,
                        password: "incorrect-password"
                    }
                }
            ),
            401,
            "INVALID_CREDENTIALS"
        );

        assert.deepEqual(
            invalidPassword,
            nonexistentAccount
        );

    }
);


// TEST 5

test(
    "Authenticated users cannot access or modify other users' workflows",
    async () => {

        const list = await expectSuccess<{
            items: { id: string }[];
        }>(
            await request(
                "GET",
                "/api/workflows",
                {
                    token: loginA.accessToken
                }
            ),
            200
        );

        assert.deepEqual(
            list.items.map(item => item.id),
            [workflowAId]
        );

        assert.equal(
            list.items.some(
                item => item.id === workflowBId
            ),
            false
        );

        const ownedWorkflow = await expectSuccess<{
            id: string;
            ownerId: string;
        }>(
            await request(
                "GET",
                `/api/workflows/${workflowAId}`,
                {
                    token: loginA.accessToken
                }
            ),
            200
        );

        assert.equal(ownedWorkflow.ownerId, userA.id);

        const path = `/api/workflows/${workflowAId}`;

        for (const method of [
            "GET", "PUT", "DELETE"
        ]) {

            await expectError(
                await request(
                    method,
                    path,
                    {
                        token: loginB.accessToken,

                        // Forged identity must be ignored.
                        headers: {
                            "X-User-Id": userA.id
                        },

                        ...(method === "PUT"
                            ? {
                                body: {
                                    name: "Unauthorized change",
                                    definition
                                }
                            }
                            : {})
                    }
                ),
                404,
                "WORKFLOW_NOT_FOUND"
            );

        }

        const stored = await prisma.workflow.findUnique({
            where: {
                id: workflowAId
            }
        });

        assert.ok(stored);

        assert.equal(stored.ownerId, userA.id);

        assert.equal(stored.deletedAt, null);

        assert.equal(
            stored.name,
            "Integration Workflow A"
        );

    }
);


// TEST 6

test(
    "Execution history is available only to the owning user",
    async () => {

        const listPath =
            `/api/workflows/${workflowAId}/executions`;

        const detailPath =
            `/api/executions/${executionId}`;

        const nodesPath =
            `${detailPath}/nodes`;

        const list = await expectSuccess<{
            items: { id: string }[];
        }>(
            await request(
                "GET",
                listPath,
                {
                    token: loginA.accessToken
                }
            ),
            200
        );

        assert.deepEqual(
            list.items.map(item => item.id),
            [executionId]
        );

        const detail = await expectSuccess<{
            id: string;
            status: string;
            progress: {
                totalNodes: number;
            };
        }>(
            await request(
                "GET",
                detailPath,
                {
                    token: loginA.accessToken
                }
            ),
            200
        );

        assert.equal(detail.id, executionId);

        assert.equal(detail.status, "PENDING");

        assert.equal(detail.progress.totalNodes, 2);

        const nodes = await expectSuccess<{
            items: { nodeId: string }[];
        }>(
            await request(
                "GET",
                nodesPath,
                {
                    token: loginA.accessToken
                }
            ),
            200
        );

        assert.deepEqual(
            nodes.items.map(node => node.nodeId),
            ["n1", "n2"]
        );

        await expectError(
            await request(
                "GET",
                listPath,
                {
                    token: loginB.accessToken
                }
            ),
            404,
            "WORKFLOW_NOT_FOUND"
        );

        for (const path of [
            detailPath,
            nodesPath
        ]) {

            await expectError(
                await request(
                    "GET",
                    path,
                    {
                        token: loginB.accessToken
                    }
                ),
                404,
                "EXECUTION_NOT_FOUND"
            );

        }

    }
);