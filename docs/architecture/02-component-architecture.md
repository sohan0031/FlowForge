# 02 — Application component architecture

**Status:** Proposed. [Architecture index](README.md)

## Responsibilities

| Component | Responsibility |
|---|---|
| React UI | Editor, dashboard, configuration, execution display |
| Routes | Map HTTP methods and paths to handlers |
| Middleware | Common request processing, authentication, validation, logging and errors |
| Controllers | Extract validated request data, call services, return HTTP responses |
| Services | Business rules, ownership checks, execution lifecycle coordination |
| Repositories | Centralize reusable persistence operations through Prisma |
| Graph validator | Check graph semantics and node configuration |
| Graph builder | Construct node map, adjacency list and in-degree map |
| Execution engine | Select path, propagate data and record logical outcomes |
| Executor registry | Dispatch each node type to its compatible executor |
| Node executors | Implement the individual operation, not graph scheduling |
| Queue and worker (later) | Accept and process background jobs |
| PostgreSQL | Persist users, definitions, snapshots and execution records |

## Dependency direction

```mermaid
flowchart LR
    Routes --> Middleware[Route middleware]
    Middleware --> Controller
    Controller --> Service
    Service --> Repository
    Repository --> Prisma --> DB[(PostgreSQL)]
    Service --> Validator[Graph validator]
    Service --> Engine
    Engine --> Registry[Executor registry]
    Registry --> Executors
    Worker[Future worker] --> Runner[Execution coordinator]
    Runner --> Engine
    Runner --> Repository
```

Global middleware may run before routing. The graph engine should remain independent of HTTP, queue and ORM-specific objects. A coordinating service or injected persistence port handles persistence; tests can substitute in-memory implementations. Authorization is enforced server-side, not merely through UI controls.

## Proposed source layout

```text
backend/
  prisma/
    schema.prisma
  src/
    config/
      env.ts
      database.ts
    middleware/
      requestLogger.ts
      notFound.ts
      errorHandler.ts
      authenticate.ts
    routes/
      health.routes.ts
    modules/
      auth/
        auth.routes.ts
        auth.controller.ts
        auth.service.ts
      users/
        user.repository.ts
      workflows/
        workflow.routes.ts
        workflow.controller.ts
        workflow.service.ts
        workflow.repository.ts
        workflow.schema.ts
      executions/
        execution.routes.ts
        execution.controller.ts
        execution.service.ts
        execution.repository.ts
    engine/
      types/
      graph/
        graphBuilder.ts
        graphValidator.ts
      executors/
        trigger.executor.ts
        http.executor.ts
        transform.executor.ts
        condition.executor.ts
        output.executor.ts
      executorRegistry.ts
      executionContext.ts
      workflowEngine.ts
    queues/                 # later
    workers/                # later
    app.ts
    server.ts
  test/
    app.test.ts
frontend/
  src/
    components/
    services/
    features/               # proposed feature-specific UI
```

Create files as functionality is implemented; the tree is a design, not a requirement to scaffold empty files.

## Saving a workflow

```mermaid
sequenceDiagram
    participant UI as React
    participant API as Route / middleware / controller
    participant S as Workflow service
    participant V as Validator
    participant DB as Repository / PostgreSQL
    UI->>API: POST /api/workflows
    API->>S: Authenticated user + request data
    S->>V: Basic validation and readiness check
    V-->>S: DRAFT or READY (or reject malformed data)
    S->>DB: Store owner and definition
    DB-->>S: Saved workflow
    S-->>API: Public response DTO
    API-->>UI: 201 Created
```

Saving is not execution. It does not invoke external APIs. The service decides readiness after validation; the client cannot declare a workflow ready by setting a request field.
