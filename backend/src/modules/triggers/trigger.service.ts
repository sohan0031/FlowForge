import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../common/errors/AppError.js";

const minute = /^(?:[0-5]?\d|\*\/(?:5|10|15|20|30))$/;
const hour = /^(?:\*|[01]?\d|2[0-3])$/;
const weekday = /^(?:\*|[0-6](?:-[0-6])?)$/;

export function validExpression(value: string) {
    const [m, h, day, month, dow, extra] = value.split(" ");
    return !!(m && minute.test(m) && h && hour.test(h) && day === "*" && month === "*" &&
        dow && weekday.test(dow) && (!dow.includes("-") || dow[0]! < dow[2]!) && extra === undefined);
}

export function validZone(zone: string) {
    if (zone !== "UTC" && !/^[A-Za-z_]+\/[A-Za-z0-9_+\-/]+$/.test(zone)) return false;
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; }
    catch { return false; }
}

const version = z.number().int().nonnegative();
export const changeSchema = z.discriminatedUnion("action", [
    z.strictObject({ version, action: z.enum(["enable", "rotate", "revoke", "pause", "remove"]) }),
    z.strictObject({ version, action: z.literal("schedule"),
        expression: z.string().trim().max(40).refine(validExpression),
        zone: z.string().trim().max(80).refine(validZone), enabled: z.boolean() })
]);
export type Change = z.infer<typeof changeSchema>;

// Walk real instants. Gaps have no match and a repeated minute has two distinct UTC identities.
export function nextOccurrence(expression: string, zone: string, after: Date) {
    if (!validExpression(expression) || !validZone(zone)) throw new Error("Invalid schedule");
    const [m, h, , , days] = expression.split(" ") as [string, string, string, string, string];
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const step = m.startsWith("*/") ? Number(m.slice(2)) : 60;
    const target = step === 60 ? Number(m) : 0;
    let time = Math.floor(after.getTime() / 60000) * 60000 + 60000;
    const limit = time + 15 * 86400000;
    while (time < limit) {
        const parts = Object.fromEntries(fmt.formatToParts(time).map(p => [p.type, p.value]));
        const day = names.indexOf(parts.weekday!);
        const delta = (target - Number(parts.minute) % step + step) % step;
        if (!delta && (h === "*" || Number(h) === Number(parts.hour)) &&
            (days === "*" || (day >= Number(days[0]) && day <= Number(days.at(-1))))) return new Date(time);
        // Check at least every 15 minutes to accommodate fractional-hour offset changes.
        time += Math.min(15, delta || step) * 60000;
    }
    throw new Error("No occurrence within bounded horizon");
}

export function hookKey(id: string, salt: string) {
    const master = process.env.WEBHOOK_MASTER_KEY;
    if (!master || !/^[a-fA-F0-9]{64}$/.test(master) || master === process.env.JWT_SECRET)
        throw new AppError(503, "HOOK_UNAVAILABLE", "Configure an independent webhook master key");
    return createHmac("sha256", Buffer.from(master, "hex")).update("flowforge/v1/" + id + "/" + salt).digest("base64url");
}

export function issueKey(id: string) {
    const salt = randomBytes(32).toString("hex");
    return { salt, secret: hookKey(id, salt) };
}

export const denied = () => new AppError(401, "INVALID_WEBHOOK", "Webhook authentication failed");

export function verifyHook(id: string, salt: string, raw: Buffer, timestamp: string,
    event: string, signature: string, now = Date.now()) {
    if (!/^\d{10}$/.test(timestamp) || Math.abs(now - Number(timestamp) * 1000) > 300000 ||
        !/^[a-zA-Z0-9_.-]{1,128}$/.test(event) || !/^sha256=[a-f0-9]{64}$/.test(signature)) throw denied();
    const expected = createHmac("sha256", hookKey(id, salt)).update(timestamp + "." + event + ".").update(raw).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) throw denied();
    try {
        const payload: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error();
    } catch { throw new AppError(400, "INVALID_PAYLOAD", "Expected a UTF-8 JSON object"); }
}
