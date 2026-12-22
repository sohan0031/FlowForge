import type { Prisma } from "../../generated/prisma/client.js";

export async function readDashboard(db: Prisma.TransactionClient, ownerId: string) {
    const visible = { ownerId, deletedAt: null };
    const history = { workflow: { ownerId } };
    const workflows = await db.workflow.count({ where: visible });
    const featured = await db.workflow.findFirst({
        where: visible, orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        select: { id: true, name: true, description: true, status: true, updatedAt: true, definition: true }
    });
    const counts = await db.execution.groupBy({ by: ["status"], where: history, _count: true });
    const recent = await db.execution.findMany({
        where: history, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 4,
        select: { id: true, origin: true, status: true, createdAt: true, workflow: { select: { name: true } } }
    });
    return { workflows, featured, counts, recent };
}
