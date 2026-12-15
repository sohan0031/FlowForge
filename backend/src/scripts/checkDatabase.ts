import { prisma } from "../config/database.js";

interface DatabaseInfo {
    database_name: string;
    database_user: string;
    server_version: string;
}

async function checkDatabase(): Promise<void> {
    try {
        await prisma.$connect();

        const result =
            await prisma.$queryRaw<DatabaseInfo[]>`
                SELECT
                    current_database() AS database_name,
                    current_user AS database_user,
                    version() AS server_version
            `;

        console.log(
            "FlowForge database connected successfully!"
        );

        console.table(result);

    } catch (error) {
        console.error(
            "Database connection test failed."
        );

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

void checkDatabase();