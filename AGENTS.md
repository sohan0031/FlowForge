# FlowForge engineering guide

Start every session with [PROJECT_STATUS.md](PROJECT_STATUS.md), [ROADMAP.md](ROADMAP.md), Git status and the relevant diff, including untracked files. Preserve existing work. Check the [SRS](FlowForge-SRS-v0.1.md) and [architecture](docs/architecture/README.md) for the milestone. Respect release priorities, exclusions and optional features. Record discrepancies and never silently reduce scope.

FlowForge lets users visually build, save, run and inspect private workflows. Preserve the modular monolith unless a change has clear technical justification. Use strict TypeScript and existing dependencies. Avoid unrelated refactors and unnecessary frameworks. Never present placeholders, fabricated responses or hardcoded successes as production behavior.

## Boundaries

- In `backend/src`, Express routes and middleware enforce transport and authentication rules. Controllers translate HTTP, services own business rules, repositories own Prisma queries. Validate untrusted data with Zod. Preserve the [REST contracts](docs/backend/01-rest-api-implementation.md), centralized AppError handling and sanitized errors. Surface failures explicitly.
- In `frontend/src`, use React, Vite, React Router, feature APIs and the shared request client. Validate responses, cancel stale requests and preserve session isolation. Provide responsive layouts, keyboard alternatives, stable accessible names, associated descriptions and visible focus and errors.
- In `backend/prisma`, use reviewed forward migrations. Preserve PostgreSQL constraints including custom SQL checks, indexes, atomic version comparisons and soft-deleted history. Never reset or destructively modify a database without explicit authorization. Never expose real secrets or commit environment files.
- Never weaken authentication, ownership checks or other security controls. Derive identity from verified tokens, scope every private query to its owner and preserve private-resource 404s. Keep logs, snapshots, errors and results free of secrets.

## Graph invariants

- Keep the workflow document independent of React Flow view state. Apply immutable operations to the latest graph. Preserve IDs, positions, typed values, branch labels and unrelated nodes. Keep Apply and Reset explicit. Keep frontend and server schemas aligned. Incomplete drafts are allowed. The server decides readiness.
- Follow the [engine design](docs/architecture/04-workflow-engine-design.md). Enforce bounds, unique IDs, valid endpoints, one manual root, reachability, no cycles or joins, one ordinary successor, distinct true/false successors and terminal outputs. Validate a fixed snapshot before executing. Follow only the eligible path, record skips and failures and never report interrupted work as successful.
- Keep handlers independent of Express, Prisma and queues. Use predefined operations only. Preserve the approved HTTPS DummyJSON product GET policy. Recheck destinations at execution, including resolved and connected addresses. Block unsafe networks and redirects, bound time and bytes, and use controlled HTTP fixtures. Never blindly retry unsafe effects.

## Verification and completion

- Use the package scripts in [README](README.md) and the current status file. Add regression tests. Never remove, skip or weaken meaningful assertions to obtain a pass. Backend pre-scripts can generate Prisma files. Database integration tests require a **confirmed isolated test database**. Existing local development guards alone do not prove isolation. Never bypass them.
- Review tracked and untracked changes and run `git diff --check`. Never discard user work, force-push, commit, push or deploy without explicit authorization.
- Each implementation milestone needs acceptance evidence, relevant type checks, tests, lint/build checks, security and failure-path review and synchronized documentation. Update PROJECT_STATUS.md after meaningful milestones and ROADMAP.md when status changes. Distinguish implemented, automatically tested, manually verified, committed and deployed. Report pending checks and failures explicitly. Follow SRS §8 for formal completion.

## Working policy

- Skip agent-driven browser verification unless requested. The project owner performs manual browser verification. Preserve automated testing and engineering quality. Keep completion reports concise and avoid repeated repository audits or architecture explanations.
