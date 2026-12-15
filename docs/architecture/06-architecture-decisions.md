# 06 — Architecture decisions, scaling and reliability

**Status:** Proposed decision baseline. [Architecture index](README.md)

## Architecture decision records (ADRs)

| ADR | Decision | Alternatives and consequences |
|---|---|---|
| 01 | Modular monolith | Microservices add network and deployment overhead; split workers later without splitting every feature. |
| 02 | Node.js, Express and TypeScript | Spring Boot is viable; asynchronous I/O and shared TypeScript suit this project. CPU-heavy work needs isolation. |
| 03 | PostgreSQL + JSONB | MongoDB is viable; relational constraints plus flexible JSON avoid a second primary database. Whole-document updates have trade-offs. |
| 04 | Prisma | Direct SQL offers control; ORM improves typed access and migrations, but SQL performance still matters. |
| 05 | Custom graph engine | Existing automation engines reduce development effort; custom execution exposes graph logic and gives control of semantics. |
| 06 | Adjacency lists | Matrix wastes space for sparse graphs; edge lists alone require repeated scanning. |
| 07 | Restricted DAG, one selected path | General DAG scheduling with joins and parallelism is more complex; defer until basic correctness. |
| 08 | Fixed snapshots | Reading mutable definitions mid-run breaks consistency; snapshots cost storage. |
| 09 | Direct execution first; Redis/BullMQ later | PostgreSQL queues are a viable alternative; dedicated queue infrastructure adds operational cost. |
| 10 | Polling first | SSE and WebSockets are alternatives; polling is simpler but adds repeated reads. |
| 11 | Restricted HTTP and predefined transformations | Arbitrary code and unrestricted destinations introduce unacceptable initial security exposure. |
| 12 | Checkpoints, idempotency, outbox (later) | Blind retries can duplicate effects; reliable coordination requires transactional state and controlled recovery. |
| 13 | Draft readiness and soft deletion | Support incomplete editing and retain history; requires explicit access and retention policies. |

## Scaling strategy

Start with one API deployment and a shared database. Scale vertically first if practical, then horizontally by adding stateless API instances behind a load balancer and scaling workers independently. Shared database state and compatible token verification allow requests to reach different instances. Temporary engine memory is not durable state.

For W workers with C concurrent slots and average execution duration S seconds, simplified ideal throughput is W × C / S executions per second. For 2 workers, 5 slots each and 2-second mean duration, ideal throughput is 5 runs/s. Actual throughput depends on external rate limits, CPU, database connections, payloads and variance. Load-test before making claims. Control per-user and global concurrency, queue depth and request limits.

## Database performance

Proposed indexes (final schema in Module 5): unique user email; workflow `(ownerId, updatedAt, id)` for owner-scoped lists; execution `(workflowId, createdAt, id)` for history; unique node result `(executionId, nodeId)`. Evaluate query plans and actual access patterns before adding indexes. Index writes and storage have costs.

Reuse database clients and bound connection pools. Across six processes with ten connections each the upper bound is 60 connections. Avoid transactions held open while awaiting external HTTP. Keep history paginated and bound payloads; define retention before production.

## Failure handling and durable processing (planned)

Direct MVP is fail-fast with persisted results but does not guarantee crash recovery. A crashed run may remain nonterminal until an explicit reconciliation mechanism is introduced. Later design includes atomic run claims, attempt tracking, leases or fencing to prevent stale workers from committing, transactional checkpoints and reconciliation of stranded runs.

Retry transient failures only when the operation is safe to repeat. Use bounded exponential backoff, jitter and appropriate Retry-After handling. Invalid configuration is not retryable. Do not blindly retry non-idempotent external requests.

### Transactional outbox

```mermaid
flowchart TD
    A[Create run] --> TX[Single PostgreSQL transaction]
    TX --> E[Execution record]
    TX --> O[Outbox record]
    O --> P[Retryable publisher]
    P --> Q[(BullMQ / Redis)]
    Q --> W[Idempotent worker]
    W --> C[Commit node result and checkpoint]
```

The execution and outbox records commit together. Publisher retries can duplicate jobs; the worker must handle duplicates. A crash after an external side effect but before committing its result creates uncertainty. Checkpoints and internal deduplication cannot generally guarantee exactly-once effects across external systems. Require external idempotency or safe reconciliation when available; otherwise report uncertain outcomes rather than automatically replaying unsafe effects.

## Security baseline

| Risk | Planned controls |
|---|---|
| Cross-user access | Authenticate, authorize every resource, owner-scoped queries |
| Password/token exposure | Secure hashing, expiration, protected credential handling, no secret logs |
| SQL injection | Parameterized access, avoid unsafe raw query construction |
| SSRF | Strict public destination allowlist, approved methods and headers, destination validation, redirect restrictions, network egress controls |
| Graph or resource abuse | Node, edge, JSON, request, response, execution-time and concurrency bounds |
| Arbitrary code | Predefined transforms and comparisons, no user-supplied executable code |
| Execution data leakage | Authorization, redaction, bounded stored payloads and retention |

Recheck HTTP destination safety at execution time, including DNS resolution and actual connection destination. Do not rely on a string prefix or UI validation. Start with approved public demo APIs. Secret-bearing integrations require a separate credential-management design.

## Observability and deployment

Track structured logs with request/execution correlation IDs, API latency percentiles, throughput, failures, queue age/depth, worker activity, memory, event-loop delay and database pool saturation. Logs must avoid sensitive payloads. Provisional performance targets are defined in [HLD](01-high-level-design.md); no benchmark has been run for this design.

Later deploy compiled React assets and Express behind HTTPS routing, with PostgreSQL, queue infrastructure and workers private to the deployment. Use Docker for reproducible environments and GitHub Actions for lint, type checks, tests and builds. Choose hosting and deployment limits in Module 17. Kubernetes and microservices are not required for the first release.

## Verification gates

Before describing a feature as implemented, confirm corresponding integration tests. Before claiming durability, inject process crashes, duplicate deliveries and publisher failures. Before claiming scalability, document the workload and measured latency/throughput. Before public deployment, verify authorization, request bounds, SSRF protections, redaction and operational recovery.

Open decisions: final database schema and deletion/retention rules; auth/session lifecycle; exact per-node and run limits; persistence/checkpoint interface; queue acceptance and recovery mechanics; hosting, deployment and load-test configuration. Record changes here as implementation progresses.
