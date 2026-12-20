# FlowForge handover

2026-12-20 · branch main · V0.8 reliability and automation in progress

After fetch, main was one commit ahead of origin/main with no incoming commits. Module 12 commit d5d3185 was pushed by fast-forward. Divergence was then zero in both directions. Module 13 is verified locally and awaits review.

## Current capabilities

- Modules 1–9 provide authenticated workflow CRUD, versioned persistence, the five-type visual editor, graph validation and navigation protection.
- Modules 10–11 support manual runs for all five node types. The server captures the validated owned graph, persists run/node lifecycle and outcomes, and executes only the selected path. Invalid graphs return 422. The editor can run clean READY graphs.
- Module 11 selects top-level own JSON fields into a copied object, performs strict compatible scalar comparisons for all six operators, preserves condition input and records unselected subtrees as SKIPPED with Branch not selected. Missing fields and incompatible operands fail explicitly. No database migration or dependency was added.
- The [direct execution guide](docs/backend/02-direct-execution.md) records destination checks, payload and time bounds, concurrency limits, startup interruption reconciliation and the single-API database lock. No schema migration was required.
- [Module 12](docs/backend/03-background-execution.md) adds optional queued 202 acceptance, a PostgreSQL outbox migration, BullMQ 5.81.6, independent workers, guarded claims, interruption handling and progress polling. Direct 201 remains the default.
- [Module 13](docs/backend/04-durable-execution.md) adds renewable leases, generation checks, checkpoints, persistent attempts, bounded GET retries and an owner-only manual retry. An interrupted HTTP attempt blocks replay. PostgreSQL sessions use UTC after a local-time regression exposed incorrect backoff timing.

## Verification

All 399 tests passed. Module 12 baseline was 383.

| Suite | Command | Result |
|---|---|---|
| Backend | npm test | 148 passed |
| Isolated database | npm run test:db | 29 existing + 10 direct execution passed |
| Queue integration | npm run test:queue | 18 passed |
| Frontend unit/API | npm test | 132 passed |
| Frontend UI | npm run test:ui | 62 passed |
| Backend | npm run db:deploy, db:validate, db:status, npm run build, npx tsc -p test/tsconfig.json | Passed |
| Frontend | npm run test:typecheck, npm run test:ui:typecheck, npm run lint, npm run build | Passed |

All four migrations applied on isolated PostgreSQL 19 (56452). Integration used real Redis 7.0.15 (56453) and deterministic HTTP. A worker subprocess exited after the trigger checkpoint. A second worker recovered the original run after controlled lease expiry. Tests cover stale writes, branch preservation, unknown HTTP outcomes, duplicate publications, retry budgets, idempotency and concurrent owner requests. A pg_dump restore into another isolated cluster (56454) matched counts for runs, nodes, attempts, outbox records and checkpoints. Both clusters and Redis stopped. The temporary credential file and backup were removed. The existing frontend dependency directive warning remains. [Browser and live HTTP checks](docs/backend/04-durable-execution.md#manual-checks) remain manual.

## Resume

Read [AGENTS](AGENTS.md), [roadmap](ROADMAP.md), [SRS](FlowForge-SRS-v0.1.md), [engine design](docs/architecture/04-workflow-engine-design.md) and [API contracts](docs/architecture/05-api-contracts.md). Inspect Git status before editing.

Module 14 is next after review. No deployment or Module 14 work was performed.
