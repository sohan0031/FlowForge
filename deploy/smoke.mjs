import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

// This drill creates persistent synthetic history and a scratch restore database.
// Restrict it to an explicitly named fresh stack.
assert.equal(process.argv[2], "--isolated");
const project = process.env.COMPOSE_PROJECT_NAME;
assert.match(project ?? "", /^ff17-smoke-[a-z0-9-]+$/);
const origin = "https://localhost";
const compose = (args, options = {}) => execFileSync("docker",
    ["compose", "--env-file", ".env.production", "-p", project, ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options }).trim();
const empty = compose(["exec", "-T", "database", "psql", "-U", "postgres", "-d", "flowforge", "-XAt",
    "-c", "SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM workflows), (SELECT count(*) FROM executions)"]);
assert.equal(empty, "0|0|0", "Use an empty disposable smoke database");
const email = randomUUID() + "@example.test";
const password = randomBytes(24).toString("hex");
let token;
async function call(path, expected, method = "GET", body, extra = {}) {
    const response = await fetch(origin + path, {
        method, signal: AbortSignal.timeout(15000), headers: {
            Origin: origin, "X-FlowForge-Client": "web",
            ...(token ? { Authorization: "Bearer " + token } : {}),
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...extra
        }, ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {})
    });
    assert.equal(response.status, expected, method + " " + path);
    if (path === "/api/auth/login" && expected === 200) {
        const cookie = response.headers.get("set-cookie") ?? "";
        for (const attribute of [/__Host-ff_refresh=/, /; Secure/i, /; HttpOnly/i, /; SameSite=Strict/i]) {
            if (!attribute.test(cookie)) throw new Error("Production refresh cookie attribute missing");
        }
    }
    if (path.startsWith("/api/") && expected < 300) return (await response.json()).data;
    return response;
}
async function completed(id, expectedOrigin) {
    for (let n = 0; n < 80; n++) {
        const run = await call("/api/executions/" + id, 200);
        assert.notEqual(run.status, "FAILED");
        if (run.status === "COMPLETED") {
            assert.equal(run.origin, expectedOrigin);
            return;
        }
        await delay(1000);
    }
    throw new Error("Execution timed out");
}
const graph = {
    nodes: [
        { id: "start", type: "trigger", label: "Start", position: { x: 0, y: 0 }, config: { mode: "manual" } },
        { id: "output", type: "output", label: "Done", position: { x: 100, y: 0 }, config: { message: "Smoke complete" } }
    ], edges: [{ id: "one", source: "start", target: "output" }]
};
await call("/api/health", 200);
assert.match(await (await call("/dashboard", 200)).text(), /id="root"/);
await call("/api/ops/ready", 404);
await call("/api/auth/register", 403, "POST", {}, { Origin: "https://untrusted.example.test" });
await call("/api/auth/register", 201, "POST", { name: "Smoke fixture", email, password });
const login = await call("/api/auth/login", 200, "POST", { email, password });
token = login.accessToken;
const flow = await call("/api/workflows", 201, "POST", { name: "Smoke graph", definition: graph });
assert.equal(flow.status, "READY");
const base = "/api/workflows/" + flow.id;
const queued = await call(base + "/execute", 202, "POST");
await completed(queued.executionId, "MANUAL");
const hook = await call(base + "/triggers", 200, "PUT", { version: 0, action: "enable" });
const now = String(Math.floor(Date.now() / 1000)), event = randomUUID(), raw = "{}";
const signature = createHmac("sha256", hook.secret).update(now + "." + event + "." + raw).digest("hex");
const triggered = await call("/api/webhooks/" + flow.id, 202, "POST", raw, {
    "X-FlowForge-Timestamp": now, "X-FlowForge-Event": event, "X-FlowForge-Signature": "sha256=" + signature
});
await completed(triggered.executionId, "WEBHOOK");
console.log("HTTPS, private probes, authentication, queued execution and webhook passed.");
const next = new Date(Date.now() + 90000);
const setting = await call(base + "/triggers", 200, "PUT", {
    version: hook.version, action: "schedule", expression: next.getUTCMinutes() + " * * * *", zone: "UTC", enabled: true
});
let scheduled;
for (let n = 0; n < 120 && !scheduled; n++) {
    const list = await call(base + "/executions", 200);
    scheduled = list.items.find(run => run.origin === "SCHEDULED");
    if (!scheduled) await delay(1000);
}
assert.ok(scheduled, "Scheduler did not persist a run");
await completed(scheduled.id, "SCHEDULED");
console.log("Scheduled execution passed.");
await call(base + "/triggers", 200, "PUT", {
    version: setting.version, action: "schedule", expression: next.getUTCMinutes() + " * * * *", zone: "UTC", enabled: false
});

compose(["restart", "database", "redis", "worker", "api", "proxy"]);
compose(["up", "-d", "--wait", "--wait-timeout", "180"]);
assert.equal((await call(base, 200)).id, flow.id);
await completed(queued.executionId, "MANUAL");
compose(["exec", "-T", "api", "node", "dist/scripts/containerHealth.js", "ready"]);
compose(["up", "-d", "--wait", "--wait-timeout", "180", "--force-recreate", "api"],
    { env: { ...process.env, EXECUTION_MODE: "direct" } });
const direct = await call(base + "/execute", 201, "POST");
assert.equal(direct.status, "COMPLETED");
compose(["stop", "proxy", "api", "worker"]);
for (const service of ["api", "worker"]) {
    const id = compose(["ps", "-aq", service]);
    const exit = execFileSync("docker", ["inspect", "--format", "{{.State.ExitCode}}", id], { encoding: "utf8" }).trim();
    assert.equal(exit, "0", service + " graceful shutdown");
}

const database = "ff17_restore_" + randomBytes(6).toString("hex");
compose(["exec", "-T", "database", "createdb", "-U", "postgres", "-O", "flowforge", database]);
compose(["exec", "-T", "database", "sh", "-ec",
    'dump="/tmp/$1.dump"; trap \'rm -f "$dump"\' EXIT; pg_dump -U postgres -Fc --no-acl -f "$dump" flowforge; pg_restore -U postgres --role=flowforge --no-owner --no-acl --exit-on-error -d "$1" "$dump"',
    "restore", database]);
const query = "SELECT (SELECT count(*) FROM executions), (SELECT count(*) FROM node_executions), (SELECT count(*) FROM _prisma_migrations), (SELECT count(*) FROM execution_attempts), (SELECT md5(string_agg(row_to_json(e)::text, '' ORDER BY id)) FROM executions e), (SELECT md5(string_agg(row_to_json(n)::text, '' ORDER BY id)) FROM node_executions n)";
const counts = name => compose(["exec", "-T", "database", "psql", "-U", "postgres", "-d", name, "-XAt", "-c", query]);
const before = counts("flowforge");
assert.match(before, /^4\|8\|7\|[1-9][0-9]*\|[0-9a-f]{32}\|[0-9a-f]{32}$/);
assert.equal(counts(database), before);
console.log("Container smoke passed: HTTPS, auth, SPA, direct and queued runs, automatic triggers, restart and populated restore.");
