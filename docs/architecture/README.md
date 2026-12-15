# FlowForge — System design

**Status:** Proposed architecture, initial design baseline (Module 4).

FlowForge is a visual workflow automation application with a custom graph-based execution engine. This documentation is a living engineering specification, not evidence that all described capabilities are implemented.

## Reading order

| Document | Scope |
|---|---|
| [01 — High-level design](01-high-level-design.md) | System boundaries, topology, requirements and rollout |
| [02 — Component architecture](02-component-architecture.md) | Modules, dependencies and responsibilities |
| [03 — Low-level design](03-low-level-design.md) | Domain model, types, states and execution contracts |
| [04 — Workflow engine design](04-workflow-engine-design.md) | Graph rules, validation, execution and complexity |
| [05 — API contracts](05-api-contracts.md) | REST endpoints, responses, authorization and lifecycle |
| [06 — Architecture decisions](06-architecture-decisions.md) | ADRs, scaling, reliability, security and verification |

## Implementation status at this baseline

The project owner reports that Modules 1–3 are complete: requirements, technical foundations, React/TypeScript and Express/TypeScript scaffolding, development API proxy, health endpoint, environment configuration, middleware and initial API tests. The repository, test output and deployment have not been independently inspected for this document.

Module 4 defines the planned architecture. PostgreSQL, Prisma, authentication, workflow persistence, editor, graph engine, background queues, recovery and deployment remain to be implemented and verified.

## Design conventions

- MVP means the initial functional release with bounded direct execution; background processing is a later release.
- Drafts can be structurally incomplete. Only fully validated definitions may execute.
- PostgreSQL will be the source of truth for workflow and execution records.
- Examples use illustrative identifiers, payloads and timings, not actual production measurements.
- Update these documents when implementation changes a decision. Track significant changes as ADRs rather than silently rewriting the rationale.

## Next implementation milestone

Module 5: PostgreSQL setup, schema design, Prisma integration, migrations, seed data, database operations and tests.
