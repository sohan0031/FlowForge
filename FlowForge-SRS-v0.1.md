# FlowForge — Software Requirements Specification

| Field | Value |
|---|---|
| Document version | 0.1 |
| Date | 2026-12-10 |
| Status | Draft baseline; subject to review and validation |
| Product | FlowForge — Visual Workflow Automation & Durable Execution Engine (working name) |
| Intended location | `docs/SRS.md` |
| Implementation status | Not started |

## 1. Introduction

### 1.1 Purpose
This document specifies the intended behavior, quality requirements, constraints and acceptance conditions for FlowForge. It is the baseline for development, testing and subsequent design decisions. It does not claim that any feature or performance target has already been implemented or achieved.

### 1.2 Problem statement
Repetitive integrations and data-processing tasks often require custom scripts or manual intervention. FlowForge allows technical users to visually assemble, configure, run and inspect automated workflows without writing a complete program for each automation.

### 1.3 Objectives
- Build an independently designed graph-based execution engine and a visual editor.
- Provide secure, usable workflow management and execution history.
- Progressively introduce durable execution, asynchronous jobs and failure recovery.
- Deliver a tested, documented, deployable portfolio application while learning professional software engineering.

### 1.4 Intended users
The MVP targets individual developers and technical users. Business users, organization administrators and platform administrators are potential later audiences; multi-tenant team workspaces are not required for the MVP.

## 2. Product scope and releases

| Release | Planned scope |
|---|---|
| V0.1 | Application foundation, authentication, private dashboard, workflow CRUD and persistence |
| V0.5 | Functional MVP: visual editor, graph validation, five node types, manual execution, branching, results and execution history |
| V0.8 | Queues and workers, checkpoints, bounded retries, idempotency where supported, webhook and scheduled triggers |
| V1.0 | Portfolio release: hardening, measured benchmarks, automated tests, monitoring, reproducible deployment and documentation |

Basic security, testing, maintainability and error handling apply from the beginning. Release labels are planned targets, not completed versions. Advanced features such as parallel execution, team workspaces, workflow version management and live progress updates are optional after the MVP. Enterprise SSO, marketplaces, arbitrary user-provided executable code, hundreds of integrations and multi-region deployment are excluded from the initial scope.

## 3. System concepts and behavior

- **Workflow:** saved definition of connected nodes and directed edges.
- **Node:** operation or trigger with configuration.
- **Edge:** directed relationship defining permitted flow and dependencies; not an operation itself.
- **Execution:** a single run of a workflow with its own status and input/output records.
- **Node execution:** one node's operation within a run; conditional nodes can cause other nodes to be skipped.
- **Execution engine:** validates the graph, selects eligible nodes, passes data, applies branching and records outcomes.
- **Durable execution:** persistence and recovery of execution state across failures, subject to external side-effect limitations.

### 3.1 MVP node catalog
| Node type | Behavior |
|---|---|
| Manual trigger | Initiates a run when an authorized user requests it |
| HTTP request | Calls an approved external HTTP endpoint with bounded time and response size |
| Data transformation | Applies predefined JSON field selection/mapping operations; no arbitrary code |
| Condition | Evaluates a configured predicate and selects a true or false branch |
| Output | Records or displays a result |

### 3.2 Proposed graph restrictions (design baseline to validate)
- Exactly one manual trigger per executable MVP workflow; no incoming edges to the trigger.
- Unique node IDs, valid edge endpoints, no self-loops or directed cycles.
- Executable nodes must be reachable from the trigger and have valid configurations.
- For the MVP, disallow joins (multiple incoming edges) and restrict non-condition nodes to at most one outgoing edge; condition nodes have one labeled true and one labeled false edge. Terminal output nodes have no outgoing edges. More general DAG scheduling and join semantics are deferred.
- Draft graphs can be incomplete; execution requires successful server-side validation.
- Capture an immutable graph/configuration snapshot for each run, so edits to a saved workflow do not change the meaning of an existing execution. Secrets must not be copied into visible logs or snapshots.

## 4. Functional requirements

Priority labels: M = must for MVP, S = should in later reliability release, C = could in later release. IDs preserve the earlier requirements inventory; FR-31 onward add explicit behavior and security requirements. Release assignments are proposed and may be revised transparently.

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | Users shall be able to register an account. | M |
| FR-02 | Users shall be able to log in and log out. | M |
| FR-03 | Users shall be able to reset forgotten passwords through a secure mechanism. | S |
| FR-04 | Users shall be able to manage their profiles. | C |
| FR-05 | All private resources shall be accessible only to authorized users. | M |
| FR-06 | Users shall be able to create named workflows. | M |
| FR-07 | Users shall be able to edit their workflows. | M |
| FR-08 | Users shall be able to delete their workflows, with execution-history retention behavior defined before implementation. | M |
| FR-09 | Users shall be able to duplicate workflows. | C |
| FR-10 | Users shall be able to enable/disable automatic triggers. | S |
| FR-11 | Users shall be able to drag nodes onto a canvas. | M |
| FR-12 | Users shall be able to connect nodes using directed edges. | M |
| FR-13 | Users shall be able to configure nodes. | M |
| FR-14 | Users shall be able to remove nodes and connections. | M |
| FR-15 | The backend shall validate executable graph definitions. | M |
| FR-16 | The engine shall reject cyclic workflows. | M |
| FR-17 | Authorized users shall be able to execute valid workflows manually. | M |
| FR-18 | The engine shall determine a valid execution order for eligible nodes. | M |
| FR-19 | The engine shall pass node output to subsequent eligible nodes. | M |
| FR-20 | The engine shall support conditional branching and skip the non-selected branch. | M |
| FR-21 | The system shall persist workflow and node execution status. | M |
| FR-22 | The engine shall record failures and stop dependent operations when a required node fails. | M |
| FR-23 | The engine shall support bounded, configurable retry policies. | S |
| FR-24 | The engine shall support scheduled execution with an explicit time zone. | S |
| FR-25 | The engine shall support authenticated or verified webhook-based triggers. | S |
| FR-26 | Users shall be able to view their execution history. | M |
| FR-27 | Users shall be able to inspect permitted node inputs and outputs with sensitive values redacted. | M |
| FR-28 | Users shall be able to view actionable, sanitized execution errors. | M |
| FR-29 | Users shall be able to inspect execution progress; live updates are optional. | C |
| FR-30 | Users shall be able to retry eligible failed executions under an explicit duplicate-side-effect policy. | S |
| FR-31 | The system shall save workflow graph definitions and reload them in the editor. | M |
| FR-32 | The system shall support the five MVP node types described in Section 3.1. | M |
| FR-33 | The engine shall enforce outbound HTTP safety controls and resource limits. | M |
| FR-34 | Each execution shall have a unique identifier and a stable definition snapshot. | M |
| FR-35 | The later worker-based engine shall persist checkpoints and recover eligible unfinished work after crashes. | S |
| FR-36 | If external credentials are introduced, the system shall securely store and redact them and enforce access controls; MVP public demo may use approved credential-free endpoints. | S / M if credentials are supported |
| FR-37 | The dashboard shall list the authenticated user's workflows. | M |

## 5. Non-functional requirements

The performance values below are preliminary targets, not measurements or guarantees. Test environment, dataset, concurrency model, request mix and network conditions must be documented before benchmarking.

| ID | Quality attribute | Requirement / verification |
|---|---|---|
| NFR-01 | Performance | Target p95 latency <= 500 ms for specified CRUD API operations under a documented workload; exclude external workflow calls from this target. |
| NFR-02 | Usability/performance | Target dashboard load <= 2 seconds under defined browser, device and network conditions; define the measurement event before testing. |
| NFR-03 | Scalability | Test an initial target of 50 concurrent users under a defined workload; record latency and failures, and document the achieved capacity. |
| NFR-04 | Graph capacity | Test valid graphs up to 100 nodes using controlled/mock actions; enforce explicit graph and execution resource limits. |
| NFR-05 | Security | Hash passwords with a suitable password hashing algorithm, validate inputs, protect sessions, authorize every private resource, enforce HTTPS in public deployments and rate-limit abuse-sensitive endpoints. |
| NFR-06 | Outbound security | Default-deny/allowlisted external endpoints for public MVP; prohibit private, loopback, link-local, metadata and other disallowed targets; validate redirect targets and address resolution, and constrain requests, responses and execution time. Use controlled mock endpoints for security tests. |
| NFR-07 | Reliability | Record failures and execution outcomes; prevent silent successful status for failed or interrupted work. In MVP, interrupted work may be marked interrupted/failed rather than resumed. Later versions recover from checkpoints, with bounded retries and idempotency when available. |
| NFR-08 | Maintainability | Separate responsibilities, use typed interfaces, document node contracts, and test the engine independently. Adding a node type should primarily involve its handler/registration and tests rather than rewriting the engine. |
| NFR-09 | Observability | Record structured events with execution identifiers; never expose secrets in logs. Add health checks and measure uptime; no unsupported uptime guarantee. |
| NFR-10 | Accessibility | Provide labeled controls, readable contrast, keyboard-accessible essential interactions or an equivalent accessible alternative for editor operations. |
| NFR-11 | Portability | Document local setup, environment variables and database migrations; provide reproducible container-based setup by V1.0. |
| NFR-12 | Recoverability | Document backup and restore procedures; test restoration and later crash recovery. |
| NFR-13 | Compatibility | Target modern desktop browsers for the initial visual editor; document tested browsers. |
| NFR-14 | Testability | Maintain automated unit tests for graph validation/engine behavior, integration tests for authentication and resource ownership, and end-to-end tests for the principal user journey. |
| NFR-15 | Privacy/resource management | Define retention and deletion rules, redact sensitive data, bound execution payloads and limit per-user resource consumption before a public launch. |

## 6. External interfaces and data

### 6.1 User interface
- Registration/login screens, private dashboard, visual workflow editor with configuration controls, execution history and execution detail views.
- The primary journey is account access → create workflow → add/configure/connect nodes → save → run → inspect results.

### 6.2 Software interfaces
- Browser client communicates with backend through authenticated REST/JSON interfaces.
- Backend uses a persistent relational datastore; exact schema and endpoints are design deliverables.
- HTTP actions interact only with allowed external services. Public demonstration must not become an unrestricted outbound proxy.
- Later versions may add job queues, webhook ingress, scheduling and real-time status interfaces.

### 6.3 Logical data entities (not a physical database schema)
User, Workflow, Node, Edge, Workflow Execution, Node Execution. Credential references, workflow versions and organization memberships are later entities where justified. Logical nodes and edges may be stored as a graph document or normalized records; that choice is deferred to database design.

## 7. Acceptance criteria and traceability

| Story | Requirements | Acceptance scenario |
|---|---|---|
| US-01/02: Account access | FR-01,02,05 | Given valid credentials, a user can authenticate; invalid inputs receive a safe error; unauthorized requests cannot read private resources. |
| US-03/07: Create and save | FR-06,07,31,37 | Given an authenticated user, saving a valid named draft creates a persistent owner-scoped definition visible after reload. |
| US-04/05/06: Edit graph | FR-11–16,31 | Given an editable workflow, nodes and directed edges can be added, configured, removed and restored; invalid executable graphs are rejected on the server. |
| US-08: Run manually | FR-17–22,32–34 | Given a valid owned workflow, running creates a distinct execution and records eligible node results; the false/true branch not selected does not execute. |
| US-09/10: Inspect results | FR-26–28 | Given a prior run, the owner can inspect its status and permitted output/error details; another user cannot access them. |
| US-11: Recover | FR-23,30,35 | Given a retryable failure, the later engine retries within configured bounds and records attempts; non-idempotent actions are not automatically repeated without a defined policy. |
| US-12/13: Automatic triggers | FR-24,25 | Given a configured schedule or verified webhook, the later engine creates a run; invalid webhook requests are rejected. |

### 7.1 Critical failure and security scenarios
- Invalid graph (cycle, dangling edge or unsupported join): reject execution with an actionable error.
- Failed required HTTP action: mark node/run failed and do not execute dependent nodes.
- Conditional branch: execute only the selected path and record skipped nodes appropriately.
- Unauthorized access to another user's workflow or execution: deny without exposing private data.
- Disallowed URL or excessive response: reject safely; verify with local controlled test fixtures.
- Server interruption in MVP: do not mark an unfinished execution as successful; reconcile interrupted records after restart.
- Later crash after external side effect: recover only according to checkpoint and idempotency policy; document possible duplicates when the remote service does not support deduplication. Exactly-once external effects are not guaranteed.

## 8. Definition of Done
A feature is complete when applicable requirements and acceptance criteria are satisfied; relevant automated tests pass; input validation, authorization and failure handling are reviewed; no secrets are committed; code and documentation are understandable; and the change is committed to version control. A release additionally requires a reproducible build and verified deployment readiness.

## 9. Assumptions, constraints and open decisions
- Solo learner, roughly three hours per development day, with placement preparation continuing. Scope and estimates may change.
- JavaScript/TypeScript ecosystem; no Java Spring Boot. React/React Flow, Express, PostgreSQL/Prisma, and later Redis/BullMQ are proposed technologies, not finalized implementation contracts.
- Hosting provider, authentication/session architecture, database schema, API routes, resource limits, retention policy, test environment and exact retry policy remain design decisions.
- Public demos should use synthetic/test data and restricted integrations. Always-on workers and databases may incur hosting costs.
- No actual user adoption, performance benchmark, or production readiness has been verified yet.
- The name FlowForge is provisional; check name/package availability before public branding.

## 10. Revision history
| Version | Date | Description |
|---|---|---|
| 0.1 | 2026-12-10 | Initial requirements baseline, release scope, acceptance scenarios and provisional constraints |

Next deliverables: JavaScript/TypeScript foundations, project environment and Git setup, execution engine proof of concept, high-level design, database and API design.
