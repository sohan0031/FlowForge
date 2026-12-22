import { prisma } from "../../config/database.js";
import { readDashboard } from "./dashboard.repository.js";

export function summarize({ workflows, featured, counts, recent }: Awaited<ReturnType<typeof readDashboard>>) {
    const completed = counts.find(row => row.status === "COMPLETED")?._count ?? 0;
    const failed = counts.find(row => row.status === "FAILED")?._count ?? 0;
    const executions = counts.reduce((sum, row) => sum + row._count, 0);
    return { workflows, executions, completed, failed, featured, recent };
}

export function dashboard(ownerId: string) {
    return prisma.$transaction(async tx => summarize(await readDashboard(tx, ownerId)),
        { isolationLevel: "RepeatableRead" });
}
