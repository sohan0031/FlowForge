# 01 — High-level design (HLD)

**Status:** Proposed. [Architecture index](README.md)

## Purpose and scope

FlowForge allows authenticated users to create, edit, save, validate, run and inspect visual workflows. Its distinguishing technical component is a custom engine that interprets user-defined directed graphs instead of delegating orchestration to a third-party workflow engine.

Initial node types: manual trigger, restricted HTTP request, predefined JSON field selection, conditional comparison and output. Each execution follows one selected path. Loops, joins, parallel fan-out and arbitrary user code are outside the initial scope. [Webhooks and schedules](../backend/05-automatic-triggers.md) submit the saved workflow through the same durable execution path.

## Requirements and provisional targets

- Users own their workflows and can access only authorized records.
- Save incomplete drafts; reject invalid executable graphs before running.
- Preserve a fixed definition snapshot per execution and record node-level results.
- Bound workflow sizes (proposed maximum 100 nodes), payload sizes, HTTP timeouts, total execution duration and concurrency.
- Provisional load-test targets: 50 concurrent users; p95 workflow CRUD latency at most 500 ms; dashboard loading at most 2 seconds. These are targets, not measurements. Define hardware, workload and measurement method before evaluating them.

## MVP topology

```mermaid
flowchart TD
    U[User] --> UI[React + TypeScript editor and dashboard]
    UI -->|REST JSON| API[Node.js + Express API]
    subgraph Backend[Modular monolith]
        API --> S[Auth / workflow / execution services]
        S --> ENG[Custom graph execution engine]
        ENG --> EX[Node executors]
        S --> R[Repositories / Prisma]
    end
    R --> DB[(PostgreSQL)]
    EX -->|Restricted HTTPS| EXT[Approved public APIs]
```

The engine returns execution results to the coordinating service for persistence through repository contracts. It does not depend on Express request/response objects. During development, Vite proxies `/api` requests to Express. Production routing will be designed separately.

## Background execution topology

```mermaid
flowchart TD
    U[User] --> UI[React frontend]
    UI --> API[Express API]
    API -->|Atomic execution and outbox write| DB[(PostgreSQL)]
    DB --> PUB[Outbox publisher]
    PUB --> Q[(Redis / BullMQ)]
    Q --> W[Worker processes]
    W --> ENG[Custom graph engine]
    ENG --> EXT[Approved external APIs]
    W -->|Status and node outcomes| DB
    API -->|Status and history queries| DB
```

Background queues decouple execution duration from HTTP response time. The PostgreSQL outbox and idempotent consumer address dual-write and duplicate-delivery risks; the queue alone does not provide exactly-once external effects.

## Example workflow

```mermaid
flowchart TD
    T[Manual trigger] --> H[Fetch product JSON]
    H --> X[Select title and stock]
    X --> C{Stock below 10?}
    C -->|true| L[Output: Low stock alert]
    C -->|false| O[Output: Sufficient stock]
```

The example uses a public product API and illustrative stock values. It is not a live integration test.

## Release order

Foundation (reported complete) → persistence and authentication → editor and direct engine → queues and recovery → security, performance and deployment. Start with a modular monolith; introduce independently runnable workers only after validating the core engine.
