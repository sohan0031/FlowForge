import { readFile } from "node:fs/promises";
import { get } from "node:http";

async function main() {
    if (process.argv[2] === "worker") {
        const { prisma } = await import("../config/database.js");
        try {
            const id = await readFile(process.env.WORKER_HEALTH_FILE!, "utf8");
            const pulse = await prisma.workerPulse.findUnique({ where: { id } });
            if (!pulse?.online || Date.now() - pulse.seen.getTime() > 20000) process.exitCode = 1;
        } finally { await prisma.$disconnect(); }
        return;
    }
    const endpoint = process.argv[2] === "ready" ? "ops/ready" : "health";
    const origin = new URL(process.env.APP_ORIGIN!);
    await new Promise<void>((resolve, reject) => {
        const request = get({
            hostname: "127.0.0.1", port: process.env.PORT ?? "5000", path: "/api/" + endpoint,
            signal: AbortSignal.timeout(4000),
            headers: { host: origin.host, "x-forwarded-proto": "https",
                ...(endpoint === "ops/ready" ? { authorization: "Bearer " + process.env.OPS_TOKEN } : {}) }
        }, response => {
            if (response.statusCode !== 200) process.exitCode = 1;
            response.resume();
            response.once("end", resolve);
            response.once("error", reject);
        });
        request.once("error", reject);
    });
}

void main().catch(() => { process.exitCode = 1; });
