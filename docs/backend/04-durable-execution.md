# Durable execution and recovery

## Configuration and upgrade

Drain older workers and direct requests before applying `npm run db:deploy` in backend against the intended development database. Regenerate Prisma, build and restart the API and workers together. Follow [local setup](03-background-execution.md). Legacy running jobs without a known claim generation fail on reconciliation. History from older versions can have no attempt records. PostgreSQL connections use UTC so lease timestamps round-trip independently of the database server time zone.

- EXECUTION_MAX_ATTEMPTS defaults to 3 including the first GET. Set an integer from 1 through 4. One disables automatic retries.
- EXECUTION_BACKOFF_MS defaults to 250. Set an integer from 50 through 1000. Both values are captured when a run is accepted.
- After failure number n, the delay ceiling is the smaller of 4000 ms and base × 2^(n−1). Equal jitter samples the upper half of this interval, rounded down to milliseconds. A valid Retry-After increases the minimum wait. Invalid or excessive values stop the retry. The due time and chosen delay are persisted before sleeping. Waiting occupies a worker slot.
- The existing 30-second budget starts at the first claim. Recovery and backoff consume that same budget. Database and queue latency can extend wall time. Worker concurrency and each GET's timeout, network validation, size limits and response filtering still apply.

## Retry policy

Only the approved read-only product GET can retry. Eligible failures are HTTP 408, 429, 500, 502, 503 and 504, timeouts and selected transient network errors (connection reset/refusal, temporary DNS failure and network timeout). No retry on invalid configuration, authentication, authorization, blocked addresses, redirects, bad data, ordinary client errors, failed transforms, exhausted run deadlines or unknown outcomes. BullMQ has one delivery attempt and no stalled-job replay. The outbox can reoffer pending work independently of the node retry budget.

An owner may use **Retry from checkpoint** once on an eligible failed original execution of a nondeleted workflow. The new execution references its parent and gets a fresh bounded policy and deadline. It copies the original graph, completed records and branch skips, then starts at the failed GET. The old execution remains failed. A unique parent constraint prevents multiple children. Children cannot spawn further manual retries. A new ordinary Run action starts from scratch and may repeat earlier requests.

[API details](../architecture/05-api-contracts.md) cover submission keys and status codes. Execution details show worker claims, node attempts, sanitized failure codes, retry delay, recovery status and links between retries. A queued 202 describes acceptance. Refresh the original execution if a retry response is lost.

## Worker failure procedure

1. Check PostgreSQL availability and the worker logs. Ensure the correct Redis instance is reachable. Start a worker with `npm run worker` after a build. Never manually reset RUNNING rows or replay Redis jobs.
2. Workers acquire one generation under a database row lock. Leases last nine seconds and renew every three. Each journal transaction locks the run, verifies the generation and expiry and checks expiry again before returning. An expired owner cannot renew or replace a later owner's results. Only pending work can be claimed. API startup excludes worker-owned runs. Direct mode retains its single-session lock and fails unfinished direct runs on restart.
3. The worker sweep checks expired claims. It returns eligible work to pending and rearms the outbox atomically, with at most three total claims. Generation-specific job IDs allow dispatch even when an older Redis job is stalled. Completed output, branch skips, next node and attempt closure commit together. Recovery reads the last output and follows the recorded successor. Terminal results commit with the final node.
4. A crash during an active HTTP step, including after a response but before its checkpoint, produces EXTERNAL_OUTCOME_UNKNOWN. Inspect the external system before taking further action. FlowForge conservatively blocks both retry paths even if the request might never have left the process. Exactly-once external effects are not guaranteed.

## Backup and restore drill

Protect backups as private application data. Pause submissions, drain workers, and stop writers before a planned backup. Verify source and destination identities independently. Using secure PostgreSQL connection settings, run `pg_dump -Fc --no-acl -f flowforge.dump` against the source. Switch to a **new empty isolated** destination, verify its data directory and database name, then run `pg_restore --no-owner --no-acl --exit-on-error -d flowforge flowforge.dump` as the intended owner. Check migrations, relationships, run and node counts, attempts, checkpoints and outbox rows. Keep restored workers disconnected from the original Redis instance. An older backup may omit later effects. Reconcile those externally before authorizing any dispatch from restored data. Do not run two active copies.

## Manual checks

Use an isolated development environment. Run the five-node-type workflow in [the queue checklist](03-background-execution.md). Inspect completed and skipped nodes and the attempt history. Use the deterministic `npm run test:queue` suite for controlled failures and worker termination. For an eligible failed GET use Retry from checkpoint, confirm one linked child and inspect the preserved parent. Check that uncertain outcomes have no retry action. Confirm direct 201 and queued 202 behavior after draining between modes.
