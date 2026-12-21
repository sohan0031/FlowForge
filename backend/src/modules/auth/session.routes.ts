import { log } from "../../middleware/requestLogger.js";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AppError } from "../../common/errors/AppError.js";
import { parseRequest } from "../../common/validation/parseRequest.js";
import { emailSchema, registrationPasswordSchema } from "./auth.schemas.js";
import { hashPassword } from "./password.service.js";
import { assertAcceptablePassword } from "./passwordPolicy.service.js";
import type { TokenService } from "./token.service.js";
import type { PublicUser } from "../users/user.repository.js";
import { begin, rotate, createReset, resetOwner, replacePassword } from "./session.repository.js";

const production = process.env.NODE_ENV === "production";
const name = production ? "__Host-ff_refresh" : "ff_refresh";
const cookie = { httpOnly: true, secure: production, sameSite: "strict" as const, path: production ? "/" : "/api/auth" };
function read(req: Request) {
    const values = req.headers.cookie?.split(/;\s*/).filter(s => s.startsWith(name + "=")) ?? [];
    const token = values[0]?.slice(name.length + 1) ?? "";
    return values.length === 1 && /^[\w-]{43}$/.test(token) ? token : "";
}

export type Delivery = (email: string, token: string) => Promise<void>;
export const deliver: Delivery = async (email, token) => {
    const url = process.env.RESET_PROVIDER_URL;
    const endpoint = url && URL.parse(url);
    if (!endpoint || !process.env.RESET_PROVIDER_KEY ||
        (production ? endpoint.protocol !== "https:" : endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1"))
        throw new Error("Delivery unavailable");
    const response = await fetch(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { authorization: "Bearer " + process.env.RESET_PROVIDER_KEY, "content-type": "application/json" },
        body: JSON.stringify({ email, token, expiresIn: 900 }) });
    await response.body?.cancel();
    if (!response.ok) throw new Error("Delivery failed");
};

export function sessions(tokens: TokenService, send: Delivery) {
    const router = Router();
    async function login(user: PublicUser, res: Response) {
        const grant = await begin(user);
        res.cookie(name, grant.token, { ...cookie, expires: grant.expires });
        return tokens.issueAccessToken(user.id, grant.family);
    }
    router.post("/refresh", async (req, res) => {
        const grant = await rotate(read(req));
        if (!grant) throw new AppError(401, "UNAUTHORIZED", "Sign in again");
        res.cookie(name, grant.token, { ...cookie, expires: grant.expires });
        res.json({ success: true, data: { ...await tokens.issueAccessToken(grant.user.id, grant.family), user: grant.user } });
    });
    router.post("/logout", async (req, res) => {
        await rotate(read(req), true);
        res.clearCookie(name, cookie).status(204).end();
    });
    router.post("/forgot-password", (req, res) => {
        const { email } = parseRequest(z.strictObject({ email: emailSchema }), req.body);
        res.status(202).json({ success: true, data: { accepted: true } });
        // Keep account lookup and provider latency outside the public response.
        void createReset(email).then(token => token ? send(email, token) : undefined)
            .catch(() => log("Password reset delivery unavailable", {}, "error"));
    });
    router.post("/reset-password", async (req, res) => {
        const { token, password } = parseRequest(z.strictObject({
            token: z.string().regex(/^[\w-]{43}$/), password: registrationPasswordSchema
        }), req.body);
        const found = await resetOwner(token);
        const invalid = new AppError(400, "INVALID_RESET", "Request a new reset code");
        if (!found) throw invalid;
        assertAcceptablePassword(password, found.user);
        if (!await replacePassword(found.user.id, token, await hashPassword(password))) throw invalid;
        res.clearCookie(name, cookie).status(204).end();
    });
    return { login, router };
}
