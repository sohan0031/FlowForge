import { pruneSecurityRecords } from "./middleware/security.js";
import { executionMode } from "./config/queue.js";
import { Client } from "pg";
import { createServer } from "node:http";
import { once } from "node:events";

// import app from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/database.js";

const HOST = "127.0.0.1";

const SHUTDOWN_TIMEOUT_MS = 10000;

const server = createServer({ requestTimeout: 30000, headersTimeout: 10000, maxHeaderSize: 16384 });
server.maxRequestsPerSocket = 500;

let isShuttingDown = false;
let executionLock: Client | undefined;

// Hold a dedicated session lock before reconciling runs. The direct MVP
// permits one serving API process per database.
async function acquireExecutionLock() {
    const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    executionLock = client;
    client.on("error", () => {
        console.error("Direct execution database lock lost");
        process.exit(1);
    });
    await client.connect();
    const { acquireDirectExecutionLock } = await import("./modules/executions/execution.run.repository.js");
    await acquireDirectExecutionLock(client);
}


// Gracefully stop the application.

async function shutdown(
    signal: string
): Promise<void> {

    if (isShuttingDown) {
        return;
    }

    isShuttingDown = true;

    console.log(`\nReceived ${signal}`);
    console.log("Shutting down FlowForge...");

    const forceShutdown = setTimeout(() => {

        console.error(
            "Shutdown deadline exceeded. Forcing exit."
        );

        process.exit(1);

    }, SHUTDOWN_TIMEOUT_MS);

    forceShutdown.unref();

    try {

        // Stop accepting new HTTP requests.
        await new Promise<void>((resolve, reject) => {

            server.close((error) => {

                if (error) {
                    reject(error);
                } else {
                    resolve();
                }

            });

        });

        console.log("HTTP server closed.");

        // Release database connections.
        await prisma.$disconnect();
        await executionLock?.end();

        console.log("Database connections closed.");

        clearTimeout(forceShutdown);

        console.log("FlowForge stopped successfully.");

        process.exitCode = 0;

    } catch {

        console.error("Graceful shutdown failed.");

        process.exitCode = 1;

    }
}


// Initialize and start the application.

async function start(): Promise<void> {

    try {
                // Initialize the complete application.
        const { createProductionApp } = await import(
            "./productionApp.js"
        );

        const app = createProductionApp();

        server.on("request", app);

        // Initialize database connectivity.
        await prisma.$connect();

        // Verify that PostgreSQL can execute queries.
        await prisma.$queryRaw`SELECT 1`;

        console.log("PostgreSQL connected successfully.");

        const { reconcileInterruptedExecutions } = await import("./modules/executions/execution.run.js");
        if (executionMode() === "direct") {
            await acquireExecutionLock();
            await reconcileInterruptedExecutions();
        }

        setInterval(() => void pruneSecurityRecords().catch(() => console.error("Security cleanup failed")), 3600000).unref();
        // Start HTTP server.
        const listening = once(server, "listening");

        server.listen(env.PORT, HOST);

        await listening;

        console.log("=================================");
        console.log("FlowForge Backend Started");
        console.log(`Environment: ${env.NODE_ENV}`);
        console.log(`Server: http://${HOST}:${env.PORT}`);
        console.log(
            `Health: http://${HOST}:${env.PORT}/api/health`
        );
        console.log("=================================");

        // Register shutdown handlers.
        process.on("SIGINT", () => {
            void shutdown("SIGINT");
        });

        process.on("SIGTERM", () => {
            void shutdown("SIGTERM");
        });

    } catch (error) {

        console.error("Failed to start FlowForge.");

        if (error instanceof Error) {
            console.error(`Error type: ${error.name}`);
        }

        try {
            await prisma.$disconnect();
            await executionLock?.end();
        } catch {
            console.error(
                "Failed to release database connections."
            );
        }

        process.exitCode = 1;

    }
}

void start();