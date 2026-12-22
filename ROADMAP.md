# FlowForge development roadmap

The [SRS §§2–8](FlowForge-SRS-v0.1.md) defines scope, priorities, user journeys and release gates. Follow the [architecture decisions](docs/architecture/06-architecture-decisions.md), [engine](docs/architecture/04-workflow-engine-design.md) and [API contracts](docs/architecture/05-api-contracts.md). See [current evidence](PROJECT_STATUS.md) before claiming completion. FR and NFR numbers below refer to the original SRS. Every milestone includes regression verification, documentation and security review.

## V0.1 — Application foundation

| Module | Evidence and status |
|---|---|
| 1 Product Planning and Requirements | SRS draft baseline present, including FR-01–37 and NFR-01–15 |
| 2 Technical Foundations | README marks complete. Learning results are not independently measurable from source |
| 3 Project Setup and Environment | npm projects, Git and setup instructions present. Database runtime unverified (NFR-11) |
| 4 System Design and Architecture | HLD, components, LLD, engine, API and decisions documented as design (NFR-08) |
| 5 PostgreSQL and Prisma | Schema, SQL migrations, indexes and checks present. Applied state unknown (FR-05–08, 21, 31, 34) |
| 6 Backend REST API Development | CRUD, validation and history reads implemented (FR-05–08, 15–16, 26–29, 31) |
| 7 Authentication and Authorization | JWT, password controls, rate limits and ownership implemented (FR-01–02, 05, NFR-05) |
| 8 React Frontend Development | Protected dashboard, CRUD, metadata conflicts, validation and historical inspection implemented (FR-01–02, 05–08, 26–29, 37) |

These are implementation milestones. Full release acceptance still requires evidence for the applicable SRS journeys. The SRS header predates implementation. Module 9 supersedes the earlier editor plans in the Module 8 documentation. Module 10 adds direct execution alongside history retrieval. Optimistic concurrency is distinct from optional version history.

## V0.5 — Functional workflow automation MVP

### 9 — Visual workflow editor

| Step and status | Objective, deliverables and dependencies | Requirements | Acceptance and tests |
|---|---|---|---|
| 9.1 Graph model · implemented | Map typed drafts to canvas data using workflow schemas | FR-11–14, 31–32, NFR-04, 08 | Model tests preserve IDs, positions and unassigned branches without mutating input |
| 9.2 Visual canvas · implemented | Load owned workflows into React Flow using 9.1 and authenticated API | FR-05, 11, 31, NFR-10, 13 | Render empty and five-type graphs. Test load, denial, retry and browser layout |
| 9.3 Interactive workflow builder · verified | Add, move, connect and delete via 9.2 and immutable operations. Palette drag and keyboard controls integrated | FR-11–12, 14–16, NFR-04, 10 | Test limits, cycles, branch ports, incident deletion and drag from palette with keyboard alternative |
| 9.4 Node configuration and validation · verified in 147b414 | Configure five types using 9.3 selection, local forms and draft schemas | FR-13, 32, NFR-05, 10, 14 | Test exact accessible names, descriptions, typed values, invalid inputs, Apply, Reset and preservation of latest position |
| 9.5 Persistence, validation and navigation protection · verified | Integrate existing versioned PUT, saved validation and router with 9.4 | FR-05, 07, 15–16, 31, NFR-07, 10, 14 | Reload saved graph and metadata. Test 409 without silent overwrite, failed saves, duplicate requests, back/exit, unapplied fields and expiry. Never label stale validation as current |
| 9.6 Editor integration and verification · verified | Verify palette drag, integrate 9.5 with API and document editor | FR-05–08, 11–16, 31–32, 37, NFR-04, 10, 13–14 | Browser journey from sign-in to graph reload, two-client conflict, ownership denial, keyboard and responsive checks, supported browser list and isolated DB verification |

9.5–9.6 verified on 2026-12-20 — 345 automated tests passed, plus an authenticated browser journey with isolated PostgreSQL, two sessions, conflict recovery and three viewport sizes. [Editor guide](docs/frontend/04-visual-editor.md). That checkpoint was pushed to origin/main before work on Module 10.

Historical 9.4 evidence on 2026-12-20 — 7 focused panel tests, 127 unit/API and 43 UI tests passed (focused cases included in UI total). Output panel browser smoke check passed. See [handover](PROJECT_STATUS.md) for boundaries and build warning.

### 10 — Graph-based workflow execution engine · implemented

Build on 9.6, validator and Prisma. Capture the validated owned revision, create run/node records, coordinate bounded typed handlers for trigger, restricted HTTP and output, expose manual run controls and persist sanitized results. Keep external calls outside transactions. Reconcile interrupted runs at restart.

**FR-05, 15–19, 21–22, 26–28, 31–34 · NFR-04–09, 14–15.** Test direct creation (201), invalid graph rejection (422), cross-owner denial, stable snapshots during edits, deterministic linear flow, timeout, blocked destinations, redirects and oversized responses using controlled fixtures. Failure stops dependents and never yields false success.

Module 10 implements the manual trigger, restricted product GET and output handlers. Module 11 completes the remaining two node handlers. See [execution implementation](docs/backend/02-direct-execution.md) and [verification evidence](PROJECT_STATUS.md).

### 11 — Conditional branching and transformation · implemented

Implements top-level JSON field selection, strict typed predicates for all six operators, preservation of condition input, deterministic branch traversal and persisted skips. The existing select contract covers the MVP. Broader mapping requires a future scoped configuration contract. See [runtime semantics](docs/backend/02-direct-execution.md).

**FR-18–22, 26–28, 32 · NFR-07–08, 14.** Test both paths, nested conditions, equality boundaries, incompatible operands and missing fields. Record skipped nodes with reasons. The complete five-type execute/inspect API journey is verified with controlled HTTP fixtures. Owner manual browser verification remains pending.

## V0.8 — Reliability and automation

### 12 — Background processing and queues · implemented

[Queued mode](docs/backend/03-background-execution.md) commits acceptance before 202. Redis/BullMQ workers claim snapshots atomically, bound concurrency and drain on shutdown. Active editor and history views refresh automatically. Direct mode retains 201.

**FR-17, 21–22, 26, 29, 34–35 · NFR-03, 07–09, 15.** Test publisher failure, API restart, duplicate delivery and worker shutdown. No accepted job disappears or creates duplicate logical runs. FR-29 remains optional beyond existing inspection.

### 13 — Durable execution, retries and failure recovery · implemented

[Recovery policy and operating procedures](docs/backend/04-durable-execution.md) cover generation-fenced leases, transactional checkpoints, execution and node attempts, scoped submission keys, bounded GET retries and one eligible manual child. Interrupted external requests require investigation.

**FR-21–23, 28, 30, 34–35 · NFR-07, 09, 12, 14.** Inject crashes around effects and commits. Test stale workers, key reuse conflicts, retry exhaustion and recovery. Resume eligible work only and never promise exactly-once external effects.

### 14 — Automatic triggers, webhooks and scheduling · implemented

[Automatic triggers](docs/backend/05-automatic-triggers.md) use versioned owner settings, signed and deduplicated events, explicit IANA schedules and the durable outbox. History includes origin and UTC occurrence. See [V0.8 acceptance](PROJECT_STATUS.md#v08-acceptance).

**FR-05, 10, 24–25, 34, 36 if applicable · NFR-05, 07, 09, 15.** Test invalid signatures, replays, disabled triggers, daylight-saving transitions and duplicate ticks. Each eligible event produces the intended owned run.

## V1.0 — Production-oriented portfolio release

### 15 — Security hardening and comprehensive testing · implemented, browser acceptance pending

[Session hardening](docs/authentication/02-session-security.md) adds rotating grants, revocation, reset delivery, production controls, quotas and regression coverage. Browser, proxy and provider verification remain open.

**FR-01–03, 05, 08, 27–28, 33, 36 · NFR-05–06, 10, 13–15.** Verify reset expiry and single use, session races, ownership matrix, controlled HTTP denial, sanitized storage/logs, keyboard access and principal browser journeys. Test all applicable SRS §7 failure scenarios.

### 16 — Performance, monitoring and operational readiness · implemented, browser timing pending

[Monitoring and measurements](docs/backend/06-operations.md) cover private readiness, structured correlation, metrics, alerts and repeatable benchmarks. At 50 concurrent users CRUD p95 was 213.32 ms. Four controlled 100-node workflows completed. Dashboard rendering and sustained availability remain unverified.

**FR-21, 26–29 · NFR-01–04, 07, 09, 12, 15.** Publish conditions, results and failures against provisional targets of CRUD p95 ≤500 ms excluding external calls, dashboard ≤2 s, 50 concurrent users and 100-node controlled graphs. Exercise alerts and saturation limits, record deviations.

### 17A — Docker, CI/CD preparation and deployment readiness · native AMD64 and ARM64 CI passed

The [deployment guide](docs/backend/07-deployment.md) covers TLS-enabled Compose, Caddy, private data networking, one-shot migration, worker and scheduler lifecycle, persistent storage, security scans, isolated CI and the VM release procedure. Local AMD64 integration and populated restoration are exercised. Review actual verification and remaining gates in the [handover](PROJECT_STATUS.md).

**NFR-05–07, 09, 11–12, 14–15.** Rebuild cleanly, run isolated CI, test migration and restore, exercise staging readiness, rollback and authorized deployment smoke checks.

### 17B — External deployment · pending authorization

Review CI results and target platform compatibility, configure the authorized host and secrets, perform staging and rollback checks, then verify the real HTTPS environment and release acceptance.

### 18 — Final documentation and portfolio presentation · partial documentation

Use Module 17 evidence to reconcile requirements, diagrams, APIs, setup, operations, recovery limits, measured results and a synthetic-data demo. Prepare interview walkthroughs.

**SRS §§4–9, all FR/NFR dispositions, especially NFR-08, 11–14.** Reproduce setup and demo from docs, trace each required journey to evidence, record remaining optional work and confirm formal release gates.

## Scope boundaries

Keep FR-04 profile management, FR-09 duplication and FR-29 enhanced progress optional. Retain later-priority FR-03, 10, 23–25, 30 and 35. FR-36 becomes mandatory if credentials are supported. Live updates, teams, parallel execution and full version management remain optional after MVP. Preserve SRS exclusions including enterprise SSO, marketplaces, arbitrary executable code, hundreds of integrations and multi-region deployment.
