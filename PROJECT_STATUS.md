# FlowForge handover

2026-12-20 · branch main · V0.8 reliability and automation in progress

Module 11 commit 8d906b9 was pushed to GitHub origin/main by fast-forward. Module 12 is implemented and verified locally, awaiting review. See git log and git status for exact HEAD.

## Current capabilities

- Modules 1–9 provide authenticated workflow CRUD, versioned persistence, the five-type visual editor, graph validation and navigation protection.
- Modules 10–11 support manual runs for all five node types. The server captures the validated owned graph, persists run/node lifecycle and outcomes, and executes only the selected path. Invalid graphs return 422. The editor can run clean READY graphs.
- Module 11 selects top-level own JSON fields into a copied object, performs strict compatible scalar comparisons for all six operators, preserves condition input and records unselected subtrees as SKIPPED with Branch not selected. Missing fields and incompatible operands fail explicitly. No database migration or dependency was added.
- The [direct execution guide](docs/backend/02-direct-execution.md) records destination checks, payload and time bounds, concurrency limits, startup interruption reconciliation and the single-API database lock. No schema migration was required.
- [Module 12](docs/backend/03-background-execution.md) adds optional queued 202 acceptance, a PostgreSQL outbox migration, BullMQ 5.81.6, independent workers, guarded claims, interruption handling and progress polling. Direct 201 remains the default. No workflow retries or resumable checkpoints.

## Verification

All 383 tests passed. Module 11 baseline was 373.

| Suite | Command | Result |
|---|---|---|
| Backend | npm test | 147 passed |
| Isolated database | npm run test:db | 29 existing + 10 direct execution passed |
| Queue integration | npm run test:queue | 7 passed |
| Frontend unit/API | npm test | 131 passed |
| Frontend UI | npm run test:ui | 59 passed |
| Backend | npm run db:deploy, db:validate, db:status, npm run build, npx tsc -p test/tsconfig.json | Passed |
| Frontend | npm run test:typecheck, npm run test:ui:typecheck, npm run lint, npm run build | Passed |

All three migrations applied on an isolated PostgreSQL 19 cluster (56442). Verified its actual data directory before database suites. Queue tests used real Redis 7.0.15 (56443), deterministic HTTP fixtures, forced publication failure and reconnection, duplicate deliveries, worker drain, API reconciliation and orphan handling. Both temporary services stopped and the PostgreSQL password file was removed. Existing databases were untouched. Frontend build retains the dependency directive warning. Browser and live HTTP checks remain manual under AGENTS.md. See the [checklist](docs/backend/03-background-execution.md#verification).

## Resume

Read [AGENTS](AGENTS.md), [roadmap](ROADMAP.md), [SRS](FlowForge-SRS-v0.1.md), [engine design](docs/architecture/04-workflow-engine-design.md) and [API contracts](docs/architecture/05-api-contracts.md). Inspect Git status before editing.

Module 13 is next after review. Preserve the distinction between safe publication of pending work and replay of started external effects. Durable retries and recovery are outstanding.
