
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

if (existsSync(".env")) {
    loadEnvFile(".env");
}

const port = Number(process.env.PORT ?? "5000");

if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
) {
    throw new Error("PORT must be a valid port number");
}

const nodeEnv = process.env.NODE_ENV ?? "development";

if (
    nodeEnv !== "development" &&
    nodeEnv !== "production" &&
    nodeEnv !== "test"
) {
    throw new Error("Invalid NODE_ENV value");
}

export const env = {
    PORT: port,
    NODE_ENV: nodeEnv
} as const;
