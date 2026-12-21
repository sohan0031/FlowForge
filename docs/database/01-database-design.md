# FlowForge — Database Design

**Module 5 | Core schema, migrations and database lifecycle**

This document describes the initial PostgreSQL schema and the Module 5.7 implementation target. Verify the migration status and test results locally before marking Module 5 complete. Future API, authentication and execution-engine features are not implied to be implemented.

## Storage architecture

FlowForge uses PostgreSQL with Prisma ORM 7 and the `@prisma/adapter-pg` adapter. The relational model stores ownership and execution history; JSONB stores graph definitions, execution snapshots and structured node data. The backend reuses one Prisma Client per process.

```mermaid
erDiagram
    USER ||--o{ WORKFLOW : owns
    WORKFLOW ||--o{ EXECUTION : has
    EXECUTION ||--o{ NODE_EXECUTION : contains
    USER {
        uuid id PK
        varchar name
        varchar email UK
        text password_hash
        timestamptz created_at
        timestamptz updated_at
    }
    WORKFLOW {
        uuid id PK
        uuid owner_id FK
        varchar name
        text description
        jsonb definition
        enum status
        int version
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }
    EXECUTION {
        uuid id PK
        uuid workflow_id FK
        jsonb workflow_snapshot
        enum status
        jsonb output
        jsonb error
        varchar idempotency_key
        timestamptz created_at
        timestamptz started_at
        timestamptz completed_at
    }
    NODE_EXECUTION {
        uuid id PK
        uuid execution_id FK
        text node_id
        enum node_type
        enum status
        jsonb input
        jsonb output
        jsonb error
        text skip_reason
        timestamptz started_at
        timestamptz completed_at
        int duration_ms
    }
```

## Physical schema

All primary identifiers are UUIDs generated through Prisma. All timestamps use `TIMESTAMPTZ(3)`. `@updatedAt` is maintained by Prisma; it is not a PostgreSQL trigger. The schema maps camelCase application fields to snake_case database columns.

### `users`

| Column | Type | Rules |
|---|---|---|
| id | UUID | PK |
| name | VARCHAR(100) | Required |
| email | VARCHAR(254) | Required, unique |
| password_hash | TEXT | Required; no plaintext passwords |
| created_at | TIMESTAMPTZ(3) | Required, default current time |
| updated_at | TIMESTAMPTZ(3) | Required, Prisma-maintained |

### `workflows`

| Column | Type | Rules |
|---|---|---|
| id | UUID | PK |
| owner_id | UUID | Required, FK to users.id |
| name | VARCHAR(150) | Required |
| description | TEXT | Nullable |
| definition | JSONB | Required; graph validated in application |
| status | WorkflowStatus | Required, defaults to DRAFT |
| version | INTEGER | Required, defaults to 1, CHECK version >= 1 |
| created_at | TIMESTAMPTZ(3) | Required, default current time |
| updated_at | TIMESTAMPTZ(3) | Required, Prisma-maintained |
| deleted_at | TIMESTAMPTZ(3) | Nullable; soft deletion marker |


### `executions`

| Column | Type | Rules |
|---|---|---|
| id | UUID | PK |
| workflow_id | UUID | Required, FK to workflows.id |
| workflow_snapshot | JSONB | Required; captured definition |
| status | ExecutionStatus | Required, defaults to PENDING |
| output | JSONB | Nullable |
| error | JSONB | Nullable |
| idempotency_key | VARCHAR(128) | Nullable; unique with workflow_id |
| created_at | TIMESTAMPTZ(3) | Required, default current time |
| started_at | TIMESTAMPTZ(3) | Nullable |
| completed_at | TIMESTAMPTZ(3) | Nullable |

### `node_executions`

| Column | Type | Rules |
|---|---|---|
| id | UUID | PK |
| execution_id | UUID | Required, FK to executions.id |
| node_id | TEXT | Required; unique with execution_id |
| node_type | NodeType | Required |
| status | NodeExecutionStatus | Required, defaults to PENDING |
| input | JSONB | Nullable |
| output | JSONB | Nullable |
| error | JSONB | Nullable |
| skip_reason | TEXT | Nullable |
| started_at | TIMESTAMPTZ(3) | Nullable |
| completed_at | TIMESTAMPTZ(3) | Nullable |
| duration_ms | INTEGER | Nullable, non-negative when present |

## Enums and integrity rules

- `WorkflowStatus`: DRAFT, READY.
- `ExecutionStatus`: PENDING, RUNNING, COMPLETED, FAILED.
- `NodeExecutionStatus`: PENDING, RUNNING, COMPLETED, FAILED, SKIPPED.
- `NodeType`: TRIGGER, HTTP, TRANSFORM, CONDITION, OUTPUT.
- All three foreign keys use `ON DELETE RESTRICT` and `ON UPDATE CASCADE`.
- The initial migration contains CHECK constraints `node_executions_duration_nonnegative`, `executions_timestamp_order` and `node_executions_timestamp_order`. Timestamp checks compare start and completion when both exist.
- PostgreSQL allows multiple NULL idempotency keys under the ordinary composite unique constraint. The application must atomically handle non-null key reuse; uniqueness alone does not guarantee exactly-once external effects.
- `node_id` refers to a graph node inside the snapshot, not a separate relational table. Application validation enforces membership.
- Graph validity, authorization, state transitions, snapshot immutability, normalized email policy, secret redaction and retention are application responsibilities; the schema alone does not enforce them.

## Index strategy

| Index columns | Query pattern |
|---|---|
| Primary key on each table | Entity lookup |
| users(email), unique | Account lookup and uniqueness |
| workflows(owner_id, updated_at DESC, id DESC) | Owner dashboard and pagination |
| executions(workflow_id, created_at DESC, id DESC) | Execution history |
| executions(workflow_id, idempotency_key), unique | Duplicate request protection |
| node_executions(execution_id, node_id), unique | Node result lookup |

PostgreSQL can choose a sequential scan for small tables. Index effectiveness must be assessed using representative data and `EXPLAIN (ANALYZE, BUFFERS)` for read queries. No performance benchmark is claimed. JSONB GIN and partial indexes are deferred until query patterns justify them.

## Migrations and environment

- `flowforge`: local application database.
- `flowforge_shadow`: separate development migration database; never point its URL to the application database.
- `flowforge_app`: dedicated non-superuser role; owns the local databases.
- `backend/prisma/schema.prisma` defines models; `backend/prisma/migrations/` records version-controlled SQL.
- Keep applied migration files immutable. Use a new migration for subsequent schema changes.
- Keep `.env` private; commit only `.env.example` with placeholders.
- `npm run db:deploy` applies committed migrations in deployment environments. Development fixtures must not be seeded into production.

## Connection lifecycle

The existing shared client is in `backend/src/config/database.ts`. The PostgreSQL adapter has a provisional maximum of five pooled connections per backend process and a 5,000 ms connection timeout. Pool capacity is not equivalent to concurrent HTTP user capacity.

Module 5.7 connects and verifies PostgreSQL before listening for HTTP traffic, and closes the HTTP listener before disconnecting Prisma during graceful shutdown. The health endpoint remains an application-liveness check, not a database-readiness probe. See [background worker lifecycle](../backend/03-background-execution.md). Cloud connection sizing remains future work.

## Verification and development fixtures

From `backend/`:

```sh
npm ci
npm run db:validate
npm run db:status
npm run db:check
npm run typecheck
npm test
npm run test:db
```

For a new local database with pending migrations, apply `npm run db:deploy` before database tests. `npm run db:seed` creates a development-only demonstration user, workflow, simulated execution and two simulated node results. Its disabled hash placeholder is not a usable login credential. Do not treat simulated durations as engine benchmarks.

Database integration tests are intended to verify the actual migrated database, unique email enforcement, foreign-key restrictions, transaction rollback, snapshot preservation and presence of custom CHECK constraints. The test suite uses local-only guards and transaction rollback for fixture writes. A separate disposable test database, CI integration and full constraint-behavior coverage are deferred to the security/testing module.

## References

- [Prisma 7 connection management](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-management)
- [Prisma 7 connection pooling](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool)
- [PostgreSQL indexes](https://www.postgresql.org/docs/current/indexes.html)
- [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)

## Workflow Versioning

Module 8.9 introduced a positive integer version column
on the workflows table through a separate database migration.

Existing workflows retain their data and start at version 1.
New workflows also default to version 1.

The repository uses an atomic conditional update scoped
by workflow ID, owner ID, soft-deletion state, and the
expected version.

Successful updates increment the version in the same
database operation. Concurrent requests using the same
version cannot both succeed.

The database enforces the workflows_version_positive
CHECK constraint.

Concurrency regression tests use independent database
operations and targeted cleanup of temporary fixtures.

## Execution durability (Modules 12–13)

The optional execution_outbox record identifies queued runs. Execution generation and lease expiry fence worker transactions. The checkpoint stores the last completed node and its selected successor. Completed output stays in node_executions. The execution_attempts table records each claim and node attempt, timing, failure code and scheduled delay. A unique request digest scopes submission keys across workflows by owner and operation. A unique retry_of column allows one child per original execution. See [backup, recovery and upgrade procedures](../backend/04-durable-execution.md).

## Automatic triggers (Module 14)

One versioned automations row per workflow holds an optional webhook salt and schedule. A null next_at disables scheduling. Trigger changes and admission serialize on the workflow row. An execution stores its origin, optional UTC occurrence and a unique scoped request digest. See [trigger operations](../backend/05-automatic-triggers.md).
