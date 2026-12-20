# Background execution (Module 12)

## Local setup

Use a dedicated development PostgreSQL database and a private Redis instance with no eviction. Never share Redis between environments. For example, start a new local container on an unused port.

```sh
docker run --name flowforge-redis -p 127.0.0.1:6379:6379 -d redis:7.4-alpine redis-server --appendonly yes --maxmemory-policy noeviction
```

Follow the [backend setup](../../README.md) for database and authentication settings. In backend/.env set EXECUTION_MODE=queued, REDIS_URL=redis://127.0.0.1:6379 and WORKER_CONCURRENCY=2 (integer 1–4 per worker). Use rediss for TLS. Use the same configuration across processes. Verify the development database target before applying migrations.

```sh
cd backend
npm ci
npm run db:deploy
npm run db:generate
npm run dev
```

In another backend terminal run `npm run worker:dev`. For compiled code run `npm run build` then `npm start` and `npm run worker` separately. Start the frontend with `npm run dev` from frontend after installing dependencies. The default EXECUTION_MODE=direct keeps the [synchronous 201 contract](02-direct-execution.md) without Redis. Drain outstanding work before switching modes.

## Guarantees and limits

- POST uses the same ownership, validation and snapshot rules in both modes. In queued mode one transaction commits the execution, all nodes and one outbox row before [202 acceptance](../architecture/05-api-contracts.md). Admission is serialized in PostgreSQL and returns 429 above one outstanding queued execution per owner or 1,000 globally. A second POST after completion creates another run. Check history after an uncertain response.
- Each worker sweeps PostgreSQL on startup and 1.5 seconds after each sweep. Batches contain up to 50 due pending IDs. The publisher uses the execution UUID as BullMQ job ID and sends only that ID. It records publication after Redis acknowledges the write and reoffers unclaimed work after 30 seconds. Redis outages leave accepted work in PostgreSQL. Outbox rows remain as ownership markers for the lifetime of the run history.
- A dedicated PostgreSQL session advisory lock per active run and an atomic PENDING to RUNNING update prevent duplicate claims. Use session-capable connections. Workers revalidate the stored snapshot and use the existing engine limits from claim time. API startup reconciliation excludes queued work. Workers mark unlocked orphaned RUNNING records interrupted and preserve terminal states. A worker must be online for reconciliation. PostgreSQL must detect a disconnected session before its lock is released.
- SIGINT or SIGTERM stops dispatch and drains active jobs with a 45-second process shutdown limit. Forced shutdown may leave uncertain external effects. No automatic workflow retries, resume or exactly-once guarantee. Module 13 covers durable recovery.
- Editor, history, details and node results refresh while active. Each poll waits two seconds after the previous response, backs off on transient refresh errors up to 30 seconds and stops on terminal results, access loss or unmount.

## Verification

Run `npm run test:queue` in backend after Prisma generation with a **disposable** PostgreSQL cluster, FLOWFORGE_TEST_DATA_DIRECTORY matching its verified data directory, and REDIS_URL pointing at dedicated loopback Redis (127.0.0.1). Run separately from other suites and workers. Tests reconcile unfinished records and briefly add an outbox constraint to simulate failure. Redis keys use a random test prefix. HTTP handlers use deterministic fixtures.

1. With the worker stopped, run a saved READY workflow using trigger, GET https://dummyjson.com/products/1, select id and stock, condition stock greater than 0 and two outputs. Confirm 202 and pending history.
2. Start the worker. Inspect progress, final output, the skipped branch and persisted snapshot. Check that network polling stops. Change the comparison to exercise the opposite branch.
3. Stop only the disposable Redis instance, accept another run, restart Redis and confirm one completed run. Restart the API during active processing and check history again. Stop the worker gracefully.
4. After draining, switch to direct mode, restart the API and confirm 201 and terminal details.
