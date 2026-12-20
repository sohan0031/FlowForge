# FlowForge handover

2026-12-20 · Branch `main` · Inspected HEAD `053459d8bdde626e34c6d2ac8a9bbead2c7ca6a0` · Target V0.5 functional workflow automation MVP

FlowForge is a private visual workflow builder and execution platform. Current work is **9.4 — Node configuration and validation**. See [roadmap](ROADMAP.md) for scope through V1.0.

## Implementation baseline

- Present in source through Module 8 — PostgreSQL/Prisma persistence, JWT registration/login, owner-scoped CRUD, soft deletion, keyset pagination, draft/readiness validation, atomic versioned updates, React workspace, metadata conflicts and existing execution history with node results. Backend behavior was not reverified in this frontend task.
- Committed editor foundation — authenticated graph loading, React Flow mapping, palette buttons, movement, selection, connections, cycle prevention and deletion. Palette drag onto canvas remains open. The editor only changes local state. Browser unload protection covers applied graph edits. Selecting another node discards unapplied fields.
- Working tree at handoff — modified frontend/package.json, WorkflowEditorSession.tsx and editor.css, plus untracked NodeConfigPanel.tsx, editor.config.ts, test/editorConfig.test.ts and ui-test/NodeConfigPanel.test.tsx under frontend. Editor sources live in [the editor directory](frontend/src/features/workflows/editor). Preserve all seven and the three new root Markdown files.
- Pending — editor persistence and full navigation protection, runtime handlers, run creation, workers, retries, recovery, triggers, hardening, monitoring and deployment. History reads existing rows. The proposed execute endpoint is absent.

## Verification

Historical only — README Module 8 baseline 132 backend, 29 database, 100 frontend and 26 UI (287). Pre-fix inventory 132 + 29 + 127 + 41 = 329 declarations. Previously reported UI result 38 passed and 3 failed.

**9.4 implementation and frontend verification complete in the working tree, 2026-12-20.** No outstanding frontend test failures. No commit or deployment. Module 9.5 has not started.

From `frontend/` using npm.cmd on Windows:

| Command | Observed result |
|---|---|
| `npm run test:ui -- ui-test/NodeConfigPanel.test.tsx --reporter=verbose` | Before 2 passed, 3 failed. After 7 passed including new trigger and transform cases |
| `npm run test:typecheck` and `npm run test:ui:typecheck` | Both passed |
| `npm test` | 127/127 passed |
| `npm run test:ui` | 43/43 passed across 8 files |
| `npm run lint` | Passed |
| `npm run build` | Passed with a bundler warning about the "use no memo" directive in react-compiler-runtime |

Both HTTP tests failed exact Request URL lookup and Reset failed Output message lookup. Nested guidance and the character counter contributed to label text. Five fields now use explicit labels and unique React IDs with separate aria-describedby text. Exact lookups remain in place. No changes to parsing, ownership or HTTP rules.

Browser smoke check with the real output panel and an isolated in-memory draft verified exact label lookup, counter, Apply and Reset back to the last applied value. Full authenticated editor, keyboard and responsive journeys remain for 9.6. No backend or database tests run. Git diff whitespace check passed with an existing frontend/package.json line-ending advisory.

## Constraints and decisions

- [Schema](backend/prisma/schema.prisma) and [migration files](backend/prisma/migrations) include core schema and workflow version. Applied status unknown. No database operations authorized for this task. Integration tests currently expect a specifically named local development database. Confirm isolation before any future run.
- Tokens live in memory and refresh requires login. Protect drafts on session loss. Preserve owner checks, version conflicts and HTTP restrictions. Runtime SSRF enforcement, payload limits, redaction and retention are pending.
- Decide unapplied-field navigation policy, conflict recovery, execution deadlines, missing-field semantics, retry safety, trigger verification, session restoration, retention and hosting before their respective milestones.

## Resume

Read [AGENTS](AGENTS.md), [roadmap](ROADMAP.md), [SRS](FlowForge-SRS-v0.1.md), [architecture](docs/architecture/README.md), [API contracts](docs/architecture/05-api-contracts.md), [database](docs/database/01-database-design.md), [authentication](docs/authentication/01-authentication.md) and [frontend testing](docs/frontend/03-testing.md) as relevant. Check HEAD, status and untracked files before editing. Next milestone is 9.5 after 9.4 review and authorization. Reuse workflow.api.ts and WorkflowDetailsPage.tsx for versioned save semantics.
