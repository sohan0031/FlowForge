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

## Current Implementation Status

Modules 1–10 are implemented, including:

- PostgreSQL persistence and Prisma migrations.
- Authentication and resource authorization.
- Workflow CRUD and graph validation.
- Execution history retrieval.
- Authenticated React workspace.
- Atomic optimistic concurrency control.

The [React Flow editor](../frontend/04-visual-editor.md) keeps applied edits separate from the server revision.
The direct engine processes bounded linear workflows and persists their outcomes. Transform and condition handlers, workers, durable recovery and deployment remain upcoming.

## Design conventions

- MVP means the initial functional release with bounded direct execution; background processing is a later release.
- Drafts can be structurally incomplete. Only fully validated definitions may execute.
- PostgreSQL will be the source of truth for workflow and execution records.
- Examples use illustrative identifiers, payloads and timings, not actual production measurements.
- Update these documents when implementation changes a decision. Track significant changes as ADRs rather than silently rewriting the rationale.

## Next implementation milestone

Module 11 — Conditional branching and transformation.