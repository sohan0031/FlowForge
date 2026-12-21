import { log } from "./middleware/requestLogger.js";
import { pruneSecurityRecords } from "./middleware/security.js";
import { executionMode } from "./config/queue.js";
import { Client } from "pg";
import { createServer } from "node:http";
import { once } from "node:events";

// import app from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/database.js";

import { listenerConfig } from "./config/proxy.js";
const { host: HOST } = listenerConfig();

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
        log("Direct execution database lock lost", {}, "error");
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

    log("shutdown", { status: signal });
    log("Shutting down FlowForge...");

    const forceShutdown = setTimeout(() => {

        log("Shutdown deadline exceeded. Forcing exit.", {}, "error");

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

        log("HTTP server closed.");

        // Release database connections.
        await prisma.$disconnect();
        await executionLock?.end();

        log("Database connections closed.");

        clearTimeout(forceShutdown);

        log("FlowForge stopped successfully.");

        process.exitCode = 0;

    } catch {

        log("Graceful shutdown failed.", {}, "error");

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

        log("PostgreSQL connected successfully.");

        const { reconcileInterruptedExecutions } = await import("./modules/executions/execution.run.js");
        if (executionMode() === "direct") {
            await acquireExecutionLock();
            await reconcileInterruptedExecutions();
        }

        setInterval(() => void pruneSecurityRecords().catch(() => log("Security cleanup failed", {}, "error")), 3600000).unref();
        // Start HTTP server.
        const listening = once(server, "listening");

        server.listen(env.PORT, HOST);

        await listening;

        log("api_started", { port: env.PORT });

        // Register shutdown handlers.
        process.on("SIGINT", () => {
            void shutdown("SIGINT");
        });

        process.on("SIGTERM", () => {
            void shutdown("SIGTERM");
        });

    } catch {

        log("Failed to start FlowForge.", {}, "error");

        try {
            await prisma.$disconnect();
            await executionLock?.end();
        } catch {
            log("Failed to release database connections.", {}, "error");
        }

        process.exitCode = 1;

    }
}

void start();
