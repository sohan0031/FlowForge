# Monitoring and performance

Apply 20261225000000_operations to the database shared by API and workers. Use one Redis queue per database and synchronize clocks. Give the API an independent cryptographically random 32-byte hex OPS_TOKEN. Omission disables private probes. In production, these endpoints accept only direct loopback connections and the proxy does not forward them. Run monitoring from inside the API container or on the API host. Set the Authorization header to Bearer followed by a space and the token. Never put the credential in query strings, access logs or browser code.

## Probe and response guide

- GET /api/health checks API liveness independently of database access. Limit its traffic at the proxy.
- GET /api/ops/ready checks PostgreSQL and, in queued mode, requires a recent online worker reporting Redis connectivity. Expect 503 when unavailable. Direct mode can serve manual runs without workers. Automatic triggers still need a worker.
- GET /api/ops/metrics includes readiness, queue, process uptime, memory and API statistics, retained execution counts by status and origin, scheduled node retry count and PostgreSQL connection, deadlock and block counters. Metrics remain readable for worker outages. Invalid credentials return 404. The production shared admission check fails closed on database failure.
- Sample readiness every 10 seconds and metrics once per minute. Aggregate counts from the database only once across replicas. Metrics queries scan retained history. Revisit rollups if scrape latency grows. HTTP counters, peak requests and uptime reset per process. Latency bins are exclusive of earlier bins, inclusive of their upper bound, with a final overflow bin. 499 denotes a disconnected client. Logs correlate server-generated X-Request-Id with execution, generation and process UUIDs. Scheduled runs receive synthetic IDs. Never index these as metric labels.
- Workers sample Redis every five seconds after the preceding probe. Ignore pulses older than 20 seconds. Processing counts cover online worker lifetimes and count queue deliveries, including duplicates. Use the newest online sample for queue depth. A reporting process and successful Redis probe do not guarantee progress. Alert on two consecutive failed probes, persistent 5xx or rising deadlocks. Check connectivity, worker logs and the outbox for worker_or_redis_unavailable or old_pending_work (60 seconds). For worker_saturation (waiting with all slots busy) or queue_pressure (800 waiting), reduce submissions and check database headroom before scaling. Follow the [recovery runbook](04-durable-execution.md). Never flush Redis or replay uncertain calls. These are local signals. External alert delivery and long-term availability measurement remain operational tasks.

## Reproduce safely

From backend use npm ci, npm run db:generate and npm run db:deploy **only after** confirming a fresh disposable loopback PostgreSQL database named flowforge and disposable loopback Redis. Stop other applications using those fixtures. Configure NODE_ENV=development, DATABASE_URL and REDIS_URL using 127.0.0.1, a disposable JWT_SECRET and FLOWFORGE_TEST_DATA_DIRECTORY matching SHOW data_directory exactly. Use the normal development retry settings. Run npm run benchmark. The worker scans all pending work, so never share the fixtures. The harness uses a random queue prefix, deletes its own synthetic accounts and prints PLAN and RESULT to stdout. Discard fixtures after use.

## Local measurements

Windows 10.0.26300, i5-11400H (12 logical CPUs), 16107 MiB, Node 22.22.2, PostgreSQL 19.0 (pool 5), Redis 7.0.15 in WSL. API, load generator and worker share a process. Loopback development HTTP includes token and session checks, body parsing and client JSON decoding. Excludes TLS, production quotas, proxy, sign-in, setup and cleanup.

50 simultaneous users each start with ten six-node workflows. Four iterations per client without think time create, read, update, list five recent items and delete. Peak 50 requests. Final run took 4.129 s including 2.245 s for these journeys. Zero failures in 1008 API calls and four worker deliveries. Nearest-rank timings in milliseconds.

| Operation | Samples | p50 | p95 | p99 | Max |
|---|---:|---:|---:|---:|---:|
| CRUD combined | 800 | 107.21 | 213.32 | 311.64 | 443.50 |
| Create | 200 | 132.95 | 304.20 | 357.15 | 443.50 |
| Read | 200 | 113.02 | 160.82 | 180.20 | 187.83 |
| Update | 200 | 106.47 | 150.37 | 156.91 | 163.17 |
| Delete | 200 | 81.75 | 122.98 | 132.84 | 148.15 |
| Recent list API | 200 | 85.62 | 118.96 | 127.34 | 129.39 |
| Save 100 nodes | 4 | 29.06 | 32.07 | 32.07 | 32.07 |
| Accept 100 nodes | 4 | 67.30 | 92.18 | 92.18 | 92.18 |
| Worker processing | 4 | 757.16 | 897.82 | 897.82 | 897.82 |

CRUD met the 500 ms p95 target here. Four 100-node linear graphs use a fixture GET, 97 projections, a trigger and output. All 400 nodes completed. Both worker slots filled with two waiting. Process CPU time was 5093 ms, final RSS 239 MiB and event-loop delay p95 20.73 ms. This short burst establishes neither sustained throughput nor uptime.

EXPLAIN ANALYZE on the owner list used workflows_owner_id_updated_at_id_idx, nine shared buffer hits and a 26 KiB sort in 0.041 ms. No new list index warranted. The repeated checkpoint lock and Prisma follow-up reads were consolidated into one parameterized locked query. Lease checks remain after acquisition and before commit. Baseline worker median 882.86 ms and maximum 1147.84 ms fell in both subsequent samples. Four jobs per sample are insufficient for a general speedup claim.

### Browser target pending

Recovery now loads on demand. The main JS chunk is 499.25 kB before gzip. To test the two-second target, use current desktop Chromium on the above device, 1440×900, local production build with same-origin API, no throttling, a signed-in test account with ten workflows and disabled cache. Capture ten dashboard reloads with Performance screenshots. Measure navigation start to the first painted frame with the account and all five recent entries visible and loading indicators gone. Record each value and failures. The API sample excludes browser rendering.

### Restore smoke check

Following the [backup procedure](04-durable-execution.md), a custom PostgreSQL dump restored into a separate empty PostgreSQL 19 cluster. Both had seven migration rows, six request windows and eight foreign keys. The tests had cleaned up executions, so populated history and disaster recovery under load remain unverified.
