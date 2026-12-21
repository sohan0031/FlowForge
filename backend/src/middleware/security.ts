import type { RequestHandler } from "express";
import { createHash } from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../common/errors/AppError.js";
import { prisma } from "../config/database.js";

export function productionConfig(source = process.env) {
    const invalid = () => new Error("Production security settings are incomplete");
    const keys = [source.JWT_SECRET, source.WEBHOOK_MASTER_KEY];
    if (keys.some(k => !k || !/^[a-f0-9]{64}$/i.test(k) || new Set(k).size < 8) ||
        new Set(keys.map(k => k?.toLowerCase())).size !== keys.length ||
        !source.RESET_PROVIDER_KEY || source.RESET_PROVIDER_KEY.length < 24 ||
        keys.includes(source.RESET_PROVIDER_KEY)) throw invalid();
    if (source.OPS_TOKEN && (!/^[a-f0-9]{64}$/i.test(source.OPS_TOKEN) ||
        new Set(source.OPS_TOKEN).size < 8 ||
        [...keys, source.RESET_PROVIDER_KEY].some(key => key?.toLowerCase() === source.OPS_TOKEN?.toLowerCase())))
        throw invalid();
    for (const value of [source.APP_ORIGIN, source.RESET_PROVIDER_URL]) {
        const url = value && URL.parse(value);
        if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
            (value === source.APP_ORIGIN && url.origin !== value)) throw invalid();
    }
    const db = URL.parse(source.DATABASE_URL ?? "");
    const redis = URL.parse(source.REDIS_URL ?? "");
    if (!db || !["postgresql:", "postgres:"].includes(db.protocol) || !db.password ||
        (!["localhost", "127.0.0.1"].includes(db.hostname) && db.searchParams.get("sslmode") !== "verify-full") ||
        !redis || !(redis.protocol === "rediss:" && redis.password ||
            redis.protocol === "redis:" && ["localhost", "127.0.0.1"].includes(redis.hostname))) throw invalid();
}

export async function sharedLimit(scope: string, identity: string, max: number, seconds: number) {
    const key = createHash("sha256").update(scope + ":" + identity).digest("hex");
    const [row] = await prisma.$queryRaw<{ hits: number }[]>`
        INSERT INTO request_windows AS w (key, hits, expires)
        VALUES (${key}, 1, now() + ${seconds} * interval '1 second')
        ON CONFLICT (key) DO UPDATE SET
            hits = CASE WHEN w.expires <= now() THEN 1 ELSE w.hits + 1 END,
            expires = CASE WHEN w.expires <= now() THEN excluded.expires ELSE w.expires END
        RETURNING hits`;
    if (!row || row.hits > max) throw new AppError(429, "RATE_LIMIT_EXCEEDED", "Too many requests. Try again later.");
}

export function security(): RequestHandler {
    const prod = process.env.NODE_ENV === "production";
    if (prod) productionConfig();
    const recovery = rateLimit({ windowMs: 900000, limit: 20,
        handler: (_req, _res, next) => next(new AppError(429, "RATE_LIMIT_EXCEEDED", "Try again later")) });
    const origins = prod ? [process.env.APP_ORIGIN] : ["http://localhost:5173", "http://127.0.0.1:5173", process.env.APP_ORIGIN];
    return async (req, res, next) => {
        res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "Cache-Control": "no-store" });
        const denied = new AppError(403, "REQUEST_DENIED", "Request denied");
        if (prod) {
            if (!req.secure || req.get("host") !== new URL(process.env.APP_ORIGIN!).host) throw denied;
            res.set("Strict-Transport-Security", "max-age=31536000");
        }
        const origin = req.get("origin");
        if (origin && !origins.includes(origin)) throw denied;
        const path = req.path.toLowerCase().replace(/\/+$/, "");
        const action = path.split("/").at(-1)!;
        const ip = ipKeyGenerator(req.ip ?? "unknown");
        // Liveness must remain independent of the database. Limit probes at the edge.
        if (path === "/api/health" && ["GET", "HEAD"].includes(req.method)) return next();
        if (prod) {
            await sharedLimit("api", ip, 600, 60).catch(error => {
                if (error instanceof AppError) throw error;
                throw new AppError(503, "SERVICE_UNAVAILABLE", "Admission temporarily unavailable");
            });
            if (path.startsWith("/api/webhooks/")) await sharedLimit("webhook", ip, 30, 60);
            if (req.method === "POST" && path.startsWith("/api/auth/")) {
                await sharedLimit("auth", "all", 300, 900);
                if (["register", "login"].includes(action)) await sharedLimit(action, ip, action === "login" ? 15 : 5, 900);
            }
        }
        if (req.method === "POST" && path.startsWith("/api/auth/")) {
            if (["refresh", "logout"].includes(action) || (prod && action === "login")) {
                if (req.get("X-FlowForge-Client") !== "web" || (prod && !origin) ||
                    req.get("sec-fetch-site") === "cross-site") throw denied;
            }
            if (["forgot-password", "reset-password", "refresh"].includes(action)) {
                if (!prod) return recovery(req, res, next);
                await sharedLimit(action, ip, action === "refresh" ? 60 : 10, 900);
            }
        }
        next();
    };
}

export async function pruneSecurityRecords() {
    const expires = { lte: new Date() };
    await Promise.all([prisma.refreshGrant.deleteMany({ where: { expires } }),
        prisma.passwordReset.deleteMany({ where: { expires } }), prisma.requestWindow.deleteMany({ where: { expires } })]);
}
