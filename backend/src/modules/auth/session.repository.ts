import { randomBytes, randomUUID, createHash } from "node:crypto";
import { prisma } from "../../config/database.js";
import type { PublicUser } from "../users/user.repository.js";
import { AppError } from "../../common/errors/AppError.js";

export const ttl = 7 * 86400000;
export const opaque = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const select = { id: true, name: true, email: true, createdAt: true, updatedAt: true };
const invalid = () => new AppError(401, "UNAUTHORIZED", "Sign in again");

export async function begin(user: PublicUser) {
    const family = randomUUID(), token = opaque(), expires = new Date(Date.now() + ttl);
    await prisma.$transaction(async tx => {
        const rows = await tx.$queryRaw<{ updated: Date }[]>`
            SELECT updated_at AS updated FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
        if (rows[0]?.updated.getTime() !== user.updatedAt.getTime()) throw invalid();
        await tx.refreshGrant.create({ data: { userId: user.id, digest: hash(token), family, expires } });
    });
    return { family, token, expires };
}

export async function validSession(userId: string, family: string) {
    return !!await prisma.refreshGrant.findFirst({ where: { userId, family, used: false, expires: { gt: new Date() } },
        select: { family: true } });
}

// The user lock orders reset, rotation, reuse detection and logout across all API instances.
export async function rotate(value: string, logout = false) {
    const digest = hash(value);
    return prisma.$transaction(async tx => {
        const grant = await tx.refreshGrant.findUnique({ where: { digest } });
        if (!grant) return null;
        const { userId, family, expires } = grant;
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const taken = await tx.refreshGrant.updateMany({ where: { digest, used: false, expires: { gt: new Date() } },
            data: { used: true } });
        if (logout || !taken.count) {
            await tx.refreshGrant.deleteMany({ where: { family } });
            return null;
        }
        const token = opaque();
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select });
        await tx.refreshGrant.create({ data: { userId, digest: hash(token), family, expires } });
        return { user, token, family, expires };
    });
}

export async function createReset(email: string) {
    const token = opaque();
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return;
    const data = { digest: hash(token), expires: new Date(Date.now() + 15 * 60000) };
    await prisma.passwordReset.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    return token;
}

export function resetOwner(token: string) {
    return prisma.passwordReset.findFirst({ where: { digest: hash(token), expires: { gt: new Date() } },
        select: { user: { select } } });
}

export function replacePassword(userId: string, token: string, passwordHash: string) {
    return prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const taken = await tx.passwordReset.deleteMany({ where: { userId, digest: hash(token), expires: { gt: new Date() } } });
        if (!taken.count) return false;
        await tx.user.update({ where: { id: userId }, data: { passwordHash } });
        await tx.refreshGrant.deleteMany({ where: { userId } });
        return true;
    });
}
