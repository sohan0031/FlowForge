# FlowForge handover

2026-12-21 · branch main · V1.0 preparation

Reviewed Modules 15 (c7b7c12) and 16 (004aabf) synchronized with origin/main by fast-forward, confirmed zero divergence. Module 17A and CI corrections synchronized through 3869d95. UI-1 (ae5fbdd) was owner-approved and synchronized before this session. UI-2 is local for review.

## CI security follow-up after UI-2

The UI-1 run at ae5fbdd failed the backend audit and image gates. The [dependency maintenance notes](docs/backend/07-deployment.md#dependency-security-follow-up) cover the Prisma-scoped mysql2 correction, remaining BullMQ advisory and reviewed action pins. Neither UI implementation changed.

Clean npm installs passed in an isolated source copy. Backend audit changed from two high and two moderate entries to two moderate entries. Plain audit still exits 1. The high gate passes and frontend audit is clean. All 439 tests passed (150 backend, 39 database, 33 queue, 134 frontend unit/API, 83 UI). Prisma generation, validation, seven existing migrations, schema status, TypeScript checks, frontend lint and both builds passed. An early validation attempt ran before npm finished installing Prisma. The complete rerun used fresh disposable PostgreSQL 17 and Redis 7.4 containers with temporary storage. Both stopped after testing.

Compose configuration and actionlint passed. Local AMD64 API, worker and migration rebuilds each contained one mysql2 3.25.0 and passed the workflow Trivy gate. The five existing manual services remained healthy. New hosted runs, native ARM64, full-stack smoke and restore remain unverified for this commit. Both UI-2 and this correction await review before push.

## UI-2 · workflow management and visual editor

Inspected all four approved references read-only, using 02-Visual-Editor as the primary guide. Redesigned workflow cards, creation, metadata, details, editor and trigger settings. The editor uses a compact rail, floating controls, measured opt-in layout, contextual inspection, SVG edges and a responsive minimap. List summaries omit graph data, so details provide previews and counts without per-card requests. No backend, schema, package or deployment changes.

Passed 134 frontend unit/API tests and 83 UI tests across 13 files, both test TypeScript checks, lint and production build. A new pagination fixture initially recreated a mock client function on render. Matching the stable provider resolved the extra request with the original call-count assertion intact. Lazy details loading reduced the initial JS chunk from 510.93 to 484.70 kB. Vite retains a dependency directive warning. Compose configuration was checked without starting services.

[Owner browser checklist](docs/frontend/03-testing.md#ui-2-owner-verification-checklist) remains open. Rendered layout, touch behavior, real browser performance, live HTTP and a container rebuild were not verified for UI-2. Full regression including queues remains scheduled for UI-3. See [design conventions](docs/ui-design-system.md) and the [editor guide](docs/frontend/04-visual-editor.md).

## UI-1 · dashboard, authentication and shared shell

All four approved external PNGs were inspected read-only. Dashboard and authentication use React, SVG and CSS, with shared branding, responsive navigation, reduced motion and visibility handling. The [design guide](docs/ui-design-system.md) records conventions. The [dashboard endpoint](docs/backend/01-rest-api-implementation.md#dashboard-summary) uses an owned snapshot and bounded activity. Success rate excludes pending and running runs. No dependency or migration changes.

UI-1 checks passed 134 frontend unit/API, 74 UI, 150 backend and 39 database integration tests (397 total). Seven existing migrations applied to a fresh loopback PostgreSQL 19 cluster on port 58741, verified by data directory and stopped after testing. The dashboard integration covers cross-account isolation, archived history and totals beyond recent rows. The first new UI hook returned a pending mock as cleanup. Correcting the hook fixed the timeout without changing assertions. Frontend lint, application and test TypeScript checks, both builds and Compose configuration passed. Vite still warns about a dependency directive.

The owner subsequently reviewed and approved UI-1. Docker Desktop was offline for UI-1. No existing services or data changed. Queue tests were outside this focused pass. Run the full regression at UI-3.

## Current capabilities

- Modules 1–9 provide authenticated workflow CRUD, versioned persistence, the five-type visual editor, graph validation and navigation protection.
- Modules 10–11 support manual runs for all five node types. The server captures the validated owned graph, persists run/node lifecycle and outcomes, and executes only the selected path. Invalid graphs return 422. The editor can run clean READY graphs.
- Module 11 selects top-level own JSON fields into a copied object, performs strict compatible scalar comparisons for all six operators, preserves condition input and records unselected subtrees as SKIPPED with Branch not selected. Missing fields and incompatible operands fail explicitly. No database migration or dependency was added.
- The [direct execution guide](docs/backend/02-direct-execution.md) records destination checks, payload and time bounds, concurrency limits, startup interruption reconciliation and the single-API database lock. No schema migration was required.
- [Module 12](docs/backend/03-background-execution.md) adds optional queued 202 acceptance, a PostgreSQL outbox migration, BullMQ 5.81.6, independent workers, guarded claims, interruption handling and progress polling. Direct 201 remains the default.
- [Module 13](docs/backend/04-durable-execution.md) adds renewable leases, generation checks, checkpoints, persistent attempts, bounded GET retries and an owner-only manual retry. An interrupted HTTP attempt blocks replay. PostgreSQL sessions use UTC after a local-time regression exposed incorrect backoff timing.
- [Module 14](docs/backend/05-automatic-triggers.md) adds authenticated owner controls, one-time webhook signing keys, durable event deduplication, worker schedule scans, IANA time zones and origin history. Apply migration 20261223000000_automatic_triggers before upgrading. Use a private independent WEBHOOK_MASTER_KEY for webhook ingress.
- [Module 15](docs/authentication/02-session-security.md) adds session restoration, rotation and revocation, reset, production security and quotas. Both npm audits reported zero after dependency overrides.
- [Module 16](docs/backend/06-operations.md) adds correlated logs, private probes, worker pulses and a repeatable benchmark. Set an independent OPS_TOKEN. With 50 concurrent clients CRUD p95 was 213.32 ms. All 400 nodes completed across four runs. Recent list API p95 was 118.96 ms. The two-second browser target is unverified.
- [Module 17A](docs/backend/07-deployment.md) packages the application and TLS data services in isolated Compose networks. It adds a private exact-proxy setting, one-shot migration, service probes, CI and a future VM release script.

## Module 17A verification baseline

All 423 regression tests passed after fresh lockfile installations in a temporary source copy. Module 16 had 421.

| Suite | Command | Result |
|---|---|---|
| Backend | npm test | 150 passed |
| Isolated database | npm run test:db | 29 existing + 10 direct execution passed |
| Queue integration | npm run test:queue | 33 passed |
| Frontend unit/API | npm test | 134 passed |
| Frontend UI | npm run test:ui | 67 passed |
| Backend | npm run db:deploy, db:validate, db:status, npm run build, npx tsc -p test/tsconfig.json | Passed |
| Frontend | npm run test:typecheck, npm run test:ui:typecheck, npm run lint, npm run build | Passed |

Seven migrations applied on the verified disposable PostgreSQL 19 cluster (56482) with dedicated Redis 7.0.15 (56483). Session races, reset expiry and single use, shared limits, keyboard recovery and proxy configuration passed. One initial webhook integration case failed; two subsequent full queue runs passed all 33 cases. Both npm audits reported zero vulnerabilities. The native temporary services were stopped. No external email, live HTTP or interactive browser checks. Frontend build warned about a dependency directive.

Docker Desktop 29.10.2 and Compose 5.8.1, Linux AMD64: all production-mode images built successfully, PostgreSQL 17.12 and Redis 7.4.12 used private authenticated TLS, and Node 22.24.0 and Caddy 2.11.9-flowforge served the application. The complete smoke passed on the final images. All four disposable container projects and their synthetic volumes were removed after verification. Local Trivy 0.69.3 scans found zero fixable high or critical vulnerabilities after upgrading the runtime and rebuilding the two upstream Go components. Secret scans found zero high or critical findings in the API, migration, proxy and PostgreSQL images. The initial fixable findings were addressed without exclusions. GitHub workflow syntax passed actionlint. Both Go components cross-built successfully for ARM64. The full ARM64 image build could not execute target Linux binaries on this Docker Desktop host (exec format error). Native hosted checks below supersede this local limitation. External deployment remains pending.

## V0.8 acceptance

SRS §§2 and 7 functional coverage includes queues, checkpoints, bounded retries, scoped idempotency, recovery and automatic trigger stories US-11–13. Clean locked installs, real isolated regression infrastructure and Dockerized HTTPS smoke runs provide reproducibility evidence. The container smoke verifies queued, direct, webhook and scheduled execution, persistence across restart, graceful API and worker shutdown, and a restore of four runs and eight nodes with matching history digests. Browser journeys, browser timing, live HTTP and actual target deployment remain open. No external webhook or email provider was contacted. Formal release acceptance under §8 remains pending.

## Resume

Read [AGENTS](AGENTS.md), [roadmap](ROADMAP.md), [SRS](FlowForge-SRS-v0.1.md), [engine design](docs/architecture/04-workflow-engine-design.md) and [API contracts](docs/architecture/05-api-contracts.md). Inspect Git status before editing.

Module 17A synchronization is complete. Module 17B awaits authorization and the outstanding platform and release checks.

## Module 17A hosted verification checkpoint

GitHub API confirmed the repository is public. The workflow now verifies regression and full Compose smoke on both native Linux architectures using standard public-repository runners, with image-platform checks. A local review of deployment contexts added defensive exclusions for nested credentials and limited the PostgreSQL helper build context to its Dockerfile. No external deployment or image publication is enabled.

The original intermittent webhook failure did not retain assertion diagnostics. Review identified shared Redis namespaces and retained database fixtures across test cases, allowing subsequent workers to interact with prior cases. Each case now has a separate namespace, checks for outstanding execution contamination, cleans only its own records, and awaits the TCP fault proxy shutdown. Six concurrent webhook deliveries must produce one 202 and five 409 responses. The execution wait reports terminal failure or timeout state without exposing payloads. The type check, clean PostgreSQL migrations, and three full isolated queue suites passed all 33 tests each. The historical failure did not reproduce, so its exact trigger remains unconfirmed.

[Initial CI](https://github.com/sohan0031/FlowForge/actions/runs/50770142217) passed both container jobs. The regression database guard caught an incorrect CI role. Aligning the fixture with flowforge_app preserved the guard. Local reruns passed 39 database and 33 queue tests. [Corrected CI](https://github.com/sohan0031/FlowForge/actions/runs/50771236924) passed all four native AMD64 and ARM64 regression and container jobs at 3869d95, before UI-1.
