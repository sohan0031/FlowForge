# FlowForge handover

2026-12-21 · branch main · V0.8 reliability and automation in progress

After fetch, main was one commit ahead of origin/main with no incoming commits. Module 12 commit d5d3185 was pushed by fast-forward. Divergence was then zero in both directions. Module 13 is verified locally and awaits review.

## Current capabilities

- Modules 1–9 provide authenticated workflow CRUD, versioned persistence, the five-type visual editor, graph validation and navigation protection.
- Modules 10–11 support manual runs for all five node types. The server captures the validated owned graph, persists run/node lifecycle and outcomes, and executes only the selected path. Invalid graphs return 422. The editor can run clean READY graphs.
- Module 11 selects top-level own JSON fields into a copied object, performs strict compatible scalar comparisons for all six operators, preserves condition input and records unselected subtrees as SKIPPED with Branch not selected. Missing fields and incompatible operands fail explicitly. No database migration or dependency was added.
- The [direct execution guide](docs/backend/02-direct-execution.md) records destination checks, payload and time bounds, concurrency limits, startup interruption reconciliation and the single-API database lock. No schema migration was required.
- [Module 12](docs/backend/03-background-execution.md) adds optional queued 202 acceptance, a PostgreSQL outbox migration, BullMQ 5.81.6, independent workers, guarded claims, interruption handling and progress polling. Direct 201 remains the default.
- [Module 13](docs/backend/04-durable-execution.md) adds renewable leases, generation checks, checkpoints, persistent attempts, bounded GET retries and an owner-only manual retry. An interrupted HTTP attempt blocks replay. PostgreSQL sessions use UTC after a local-time regression exposed incorrect backoff timing.
- [Module 14](docs/backend/05-automatic-triggers.md) adds authenticated owner controls, one-time webhook signing keys, durable event deduplication, worker schedule scans, IANA time zones and origin history. Apply migration 20261223000000_automatic_triggers before upgrading. Use a private independent WEBHOOK_MASTER_KEY for webhook ingress.

- [Module 15](docs/authentication/02-session-security.md) adds session restoration, rotation and revocation, reset, production security and quotas. Both npm audits reported zero after dependency overrides.

## Verification

All 419 tests passed. Module 14 baseline was 413.

| Suite | Command | Result |
|---|---|---|
| Backend | npm test | 148 passed |
| Isolated database | npm run test:db | 29 existing + 10 direct execution passed |
| Queue integration | npm run test:queue | 31 passed |
| Frontend unit/API | npm test | 134 passed |
| Frontend UI | npm run test:ui | 67 passed |
| Backend | npm run db:deploy, db:validate, db:status, npm run build, npx tsc -p test/tsconfig.json | Passed |
| Frontend | npm run test:typecheck, npm run test:ui:typecheck, npm run lint, npm run build | Passed |

Six migrations applied on the verified disposable PostgreSQL 19 cluster (56472) with dedicated Redis 7.0.15 (56473). Session races, reset expiry and single use, shared limits and keyboard recovery passed. No external email, live HTTP or interactive browser checks. Frontend build warned about bundle size and a dependency directive.

## V0.8 acceptance

SRS §§2 and 7 functional coverage includes queues, checkpoints, bounded retries, scoped idempotency, recovery and automatic trigger stories US-11–13. The automated feature checks passed. Browser and live HTTP checks remain with the owner. No external webhook provider was contacted. Formal release acceptance under §8 remains open pending clean-environment build reproducibility and verified deployment readiness. No deployment was performed.

## Resume

Read [AGENTS](AGENTS.md), [roadmap](ROADMAP.md), [SRS](FlowForge-SRS-v0.1.md), [engine design](docs/architecture/04-workflow-engine-design.md) and [API contracts](docs/architecture/05-api-contracts.md). Inspect Git status before editing.

Module 16 follows the local Module 15 checkpoint. Keep both commits local.
