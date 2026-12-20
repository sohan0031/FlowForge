import "./env.js";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from
    "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
    throw new Error(
        "DATABASE_URL environment variable is missing"
    );
}

const adapter = new PrismaPg({
    connectionString: databaseUrl,
    // Keep timestamptz values and lease comparisons consistent across server time zones.
    options: "-c timezone=UTC",
    max: 5,
    connectionTimeoutMillis: 5000
});

export const prisma = new PrismaClient({
    adapter
});