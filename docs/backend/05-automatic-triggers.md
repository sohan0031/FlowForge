# Automatic triggers (Module 14)

## Local setup

Use [a dedicated local PostgreSQL database and Redis](03-background-execution.md). Stop older processes before applying the migration. Run `npm run db:deploy` and `npm run db:generate` from backend against your verified development database. Generate a separate master key locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set WEBHOOK_MASTER_KEY in the private backend environment to these 64 hex digits. Keep it separate from JWT_SECRET and identical across API processes. Missing or invalid key configuration prevents issuing and verifying webhook credentials. Keep clocks synchronized.

Run `npm run dev` and `npm run worker:dev` in separate backend terminals. Run `npm run dev` from frontend. Workers scan schedules on startup and ten seconds after each completed scan. All automatic runs use PostgreSQL acceptance, the transactional outbox, Redis and BullMQ even when EXECUTION_MODE=direct. Manual runs retain direct 201 or queued 202. All modes share one outstanding run per owner. The queued backlog limit remains 1,000.

## Owner controls

Open **Automatic triggers** on a saved READY workflow. A workflow can have one webhook and one schedule. Trigger settings are independent of the immutable graph and use the same validated root. Payloads signal a run only. They never become workflow input. Edits affect later admissions. Drafts and deleted workflows cannot accept automatic runs. Saving a draft as READY makes its enabled triggers eligible again. Disable before editing to avoid that behavior. Disabling, removing or deleting prevents future admissions. Already committed runs retain their snapshots.

Authenticated GET and PUT `/api/workflows/:id/triggers` return version, webhookEnabled and nullable schedule with expression, zone and nextAt. PUT takes the current integer version and one action.

| Action | Effect |
|---|---|
| enable | Enable a disabled webhook and show its signing key once |
| rotate | Immediately replace the enabled key and show its replacement once |
| revoke | Disable and discard the signing salt |
| schedule | Set expression, zone and boolean enabled. Compute the next future instant when enabled |
| pause | Clear nextAt, preserving schedule configuration |
| remove | Clear schedule configuration and nextAt |

A stale edit returns 409. Refresh settings before trying again. Foreign and deleted workflows return 404. The API derives each key from the master key, workflow ID and a new random 32-byte salt. Only enable and rotate return the secret in a no-store response. Save it privately at issuance. Closing the panel clears it. Rotate if lost or if issuance is uncertain. Revocation also invalidates the old key after re-enabling. Changing the master key invalidates every existing signature. Coordinate across API processes, rotate enabled hooks and update senders. Never put secrets in URLs, logs, graph definitions, browser storage or version control.

## Local webhook protocol

POST `/api/webhooks/:workflowId` with Content-Type application/json and an uncompressed UTF-8 JSON object up to 16 KiB. Use a fresh stable event ID per logical event. Sign the following concatenation with HMAC-SHA256 using the **displayed key as UTF-8 text**. Preserve the exact body bytes including whitespace.

```text
ASCII(timestamp + "." + eventId + ".") || rawBody
```

- X-FlowForge-Timestamp is a ten-digit Unix timestamp in seconds, within five minutes of API time.
- X-FlowForge-Event is 1–128 ASCII letters, digits, dots, underscores or hyphens.
- X-FlowForge-Signature is sha256= followed by the lowercase hex digest. Verification uses a constant-time comparison.

For a loopback-only check, provide the one-time key as FF_SIGNING_KEY through a private process environment and the workflow UUID as FF_WORKFLOW_ID. Run the following with Node 22. Do not save the key in source or shell history.

```js
const { createHmac } = require("node:crypto");
const timestamp = String(Math.floor(Date.now() / 1000));
const event = "local-check-1";
const body = Buffer.from('{ "test": true }');
const signature = createHmac("sha256", process.env.FF_SIGNING_KEY)
    .update(timestamp + "." + event + ".").update(body).digest("hex");
fetch("http://127.0.0.1:5000/api/webhooks/" + process.env.FF_WORKFLOW_ID, {
    method: "POST", body, headers: {
        "Content-Type": "application/json",
        "X-FlowForge-Timestamp": timestamp,
        "X-FlowForge-Event": event,
        "X-FlowForge-Signature": "sha256=" + signature
    }
}).then(response => console.log(response.status));
```

Expect 202 with executionId, workflowId and PENDING. A durable scoped digest rejects a repeated accepted event with 409, including after rotation or workflow edits. Deduplication lasts for the execution record lifetime. Failed admission does not consume the ID. Invalid authentication returns 401, invalid JSON 400, oversized content 413, unsupported content 415, ineligible workflow 422 and capacity or rate limits 429. Rate limiting allows 30 attempts per minute per IP per API process, including invalid requests. Production also enforces this limit across processes through PostgreSQL. Keep ingress on loopback for local development. No provider or public tunnel is required.

## Schedule semantics

The five fields are minute, hour, day of month, month and weekday, separated by single spaces. Minutes accept 0–59 or */5, */10, */15, */20, */30. Hours accept 0–23 or *. Day of month and month must be *. Weekdays accept *, 0–6 (Sunday first) or an ascending inclusive range. For example, `0 9 * * 1-5` with America/New_York means weekday mornings at 09:00. Specify UTC or a named IANA zone. Gaps skip nonexistent minutes. A repeated minute matches both distinct UTC instants. Scheduled occurrences for a workflow must be at least five minutes apart even across edits.

The scheduler locks the workflow, rechecks configuration version and due time, and commits the next time with acceptance. A second scanner sees the changed cursor. A scan can admit one stored occurrence less than five minutes late. Older occurrences and draft slots are skipped, with the cursor moved to the first future match. No backlog replay. Capacity contention rolls back the cursor for another scan within the grace period. A Redis outage leaves accepted work in PostgreSQL. Check worker availability, queue limits and clock synchronization if a next time remains overdue.

## Verification

1. Enable a hook. Send the local example twice. Confirm 202 then 409 and one WEBHOOK history row. Rotate, check the old key fails, then revoke.
2. Enable `*/5 * * * *` with UTC. Inspect the next time, SCHEDULED history and original occurrence. Disable before the next slot and confirm no new run.
3. Run manually and verify MANUAL history. A user-initiated retry is manual and links to the parent. Worker recovery retains the original execution ID, origin and scheduledAt.
4. Run `npm run test:queue` only with [isolated test infrastructure](03-background-execution.md#verification). Controlled fixtures cover concurrency, restart, DST and signature checks. Never run an independent worker against a test database during the suite.
