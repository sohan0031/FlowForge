import { prisma } from "../config/database.js";

const DEMO_EMAIL = "demo@flowforge.example";

const workflowDefinition = {
    nodes: [
        {
            id: "n1",
            type: "trigger",
            label: "Manual Trigger",
            position: {
                x: 100,
                y: 100
            },
            config: {
                mode: "manual"
            }
        },
        {
            id: "n2",
            type: "output",
            label: "Output",
            position: {
                x: 350,
                y: 100
            },
            config: {
                message: "Hello from FlowForge!"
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

async function seed(): Promise<void> {
    try {
        // Protect non-development environments.
        if (process.env.NODE_ENV !== "development") {
            throw new Error(
                "Seeding is allowed only in development."
            );
        }

        const databaseUrl = new URL(
            process.env.DATABASE_URL ?? ""
        );

        if (
            !["localhost", "127.0.0.1"].includes(
                databaseUrl.hostname
            ) ||
            databaseUrl.pathname !== "/flowforge"
        ) {
            throw new Error(
                "Seeding is restricted to the local FlowForge database."
            );
        }

        await prisma.$connect();

        console.log("Starting FlowForge database seeding...");

        const result = await prisma.$transaction(
            async (tx) => {
                const existingUser =
                    await tx.user.findUnique({
                        where: {
                            email: DEMO_EMAIL
                        }
                    });

                if (existingUser) {
                    return null;
                }

                // 1. Create a development-only user.
                const user = await tx.user.create({
                    data: {
                        name: "FlowForge Demo User",
                        email: DEMO_EMAIL,
                        passwordHash: "DISABLED_SEED_ACCOUNT"
                    }
                });

                // 2. Create a sample workflow.
                const workflow =
                    await tx.workflow.create({
                        data: {
                            ownerId: user.id,
                            name: "Hello FlowForge",
                            description:
                                "Sample development workflow",
                            definition: workflowDefinition,
                            status: "READY"
                        }
                    });

                const startedAt = new Date();

                const triggerCompletedAt = new Date(
                    startedAt.getTime() + 1
                );

                const completedAt = new Date(
                    startedAt.getTime() + 3
                );

                // 3. Create a simulated execution.
                const execution =
                    await tx.execution.create({
                        data: {
                            workflowId: workflow.id,
                            workflowSnapshot:
                                workflowDefinition,
                            status: "COMPLETED",
                            startedAt,
                            completedAt,
                            output: {
                                message:
                                    "Hello from FlowForge!"
                            },
                            idempotencyKey: "demo-seed-run"
                        }
                    });

                // 4. Create simulated node results.
                await tx.nodeExecution.createMany({
                    data: [
                        {
                            executionId: execution.id,
                            nodeId: "n1",
                            nodeType: "TRIGGER",
                            status: "COMPLETED",
                            output: {},
                            startedAt,
                            completedAt:
                                triggerCompletedAt,
                            durationMs: 1
                        },
                        {
                            executionId: execution.id,
                            nodeId: "n2",
                            nodeType: "OUTPUT",
                            status: "COMPLETED",
                            input: {},
                            output: {
                                message:
                                    "Hello from FlowForge!"
                            },
                            startedAt:
                                triggerCompletedAt,
                            completedAt,
                            durationMs: 2
                        }
                    ]
                });

                return {
                    userId: user.id,
                    workflowId: workflow.id,
                    executionId: execution.id
                };
            }
        );

        if (result === null) {
            console.log(
                "Demo user already exists. Seeding skipped."
            );

            return;
        }

        console.log(
            "FlowForge database seeded successfully!"
        );

        console.table(result);

    } catch (error) {
        console.error("Database seeding failed.");

        console.error(
            error instanceof Error
                ? error.name
                : "Unknown error"
        );

        process.exitCode = 1;

    } finally {
        await prisma.$disconnect();
    }
}

void seed();