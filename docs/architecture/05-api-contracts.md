# 05 — API contracts and execution lifecycle

**Status:** Authentication, workflow management,
execution history retrieval, and versioned workflow
updates are implemented, along with direct and queued execution for all five MVP node types.

[Architecture index](README.md) | [Current REST API Implementation](../backend/01-rest-api-implementation.md)

## Common conventions

Resource APIs use JSON. Authenticated routes accept `Authorization: Bearer <access-token>` in the proposed JWT design. Verify the token and ownership on the server. Do not accept owner identity from request bodies. Return 404 for private resources outside the user's scope to avoid revealing their existence.

Success:

```json
{"success":true,"data":{"id":"wf_001","name":"Inventory Monitor"}}
```

Failure:

```json
{"success":false,"code":"INVALID_WORKFLOW","message":"Workflow validation failed","errors":[{"code":"CYCLE_DETECTED","message":"Workflow contains a directed cycle"}]}
```

Use stable error codes and sanitized messages. HTTP 204 has no body. Health and [operator probes](../backend/06-operations.md) return direct JSON objects. DTOs must exclude password hashes and sensitive credentials.

## Endpoint catalogue

| Method | Endpoint | Auth | Success |
|---|---|---|---|
| GET | `/api/health` | No | 200 |
| GET | `/api/ops/ready` | Independent operations bearer | 200 or 503 |
| GET | `/api/ops/metrics` | Independent operations bearer | 200 or 503 |
| POST | `/api/auth/register` | No | 201 |
| POST | `/api/auth/login` | No | 200 |
| GET | `/api/auth/me` | Yes | 200 |
| POST | `/api/workflows` | Yes | 201 |
| GET | `/api/workflows` | Yes | 200 |
| GET | `/api/workflows/:id` | Yes | 200 |
| PUT | `/api/workflows/:id` | Yes | 200 |
| DELETE | `/api/workflows/:id` | Yes | 204 |
| POST | `/api/workflows/:id/validate` | Yes | 200 |
| POST | `/api/workflows/:id/execute` | Yes | 201 direct; 202 queued |
| GET, PUT | `/api/workflows/:id/triggers` | Yes | 200 owner configuration, versioned changes |
| POST | `/api/webhooks/:id` | Signed | 202 queued, 409 duplicate event |
| POST | `/api/executions/:id/retry` | Yes | 201 direct or 202 queued for a new eligible child |
| GET | `/api/workflows/:id/executions` | Yes | 200 |
| GET | `/api/executions/:id` | Yes | 200 |
| GET | `/api/executions/:id/nodes` | Yes | 200 |

See [refresh, logout and recovery](../authentication/02-session-security.md). Register accepts name, email and password and returns public user data. Login accepts email and password and returns a signed access token and public user data. Password hashing, token expiry, secure storage and session management are finalized in Module 7.

## Workflow contracts

Create request (`POST /api/workflows`):

```json
{
  "name":"Inventory Monitor",
  "description":"Monitor product stock",
  "definition":{"nodes":[],"edges":[]}
}
```

Example response (201):

```json
{
  "success":true,
  "data":{
    "id":"wf_001","name":"Inventory Monitor",
    "description":"Monitor product stock","status":"DRAFT",
    "definition":{"nodes":[],"edges":[]}
  }
}
```

PUT replaces editable fields and recomputes readiness. List returns lightweight metadata; detail returns the complete definition. Delete is proposed as soft deletion: hide the workflow and reject new runs while preserving authorized historical execution access. Existing accepted runs use their snapshots. Resolve update/run/delete races through database consistency controls.

Validation of saved definitions returns 200 with `data.valid` and `data.errors` even when the graph is invalid. The validation request itself succeeded. Execution of an invalid graph instead returns 422 and does not start a run.

## Direct execution (MVP)

```mermaid
sequenceDiagram
    participant UI as React
    participant API as Express / service
    participant DB as PostgreSQL
    participant ENG as Engine
    UI->>API: POST /api/workflows/:id/execute
    API->>DB: Load authorized workflow revision
    API->>API: Validate executable definition
    API->>DB: Create PENDING run with snapshot
    API->>DB: Set RUNNING
    API->>ENG: Execute bounded selected path
    ENG-->>API: Node results and outcome
    API->>DB: Persist results and terminal status
    API-->>UI: 201 Created with execution resource
```

The request waits for bounded execution. A recorded node failure is a FAILED execution, not necessarily an HTTP server failure: return 201 if the run was successfully created and its outcome persisted. Infrastructure exceptions are handled separately. Set a total deadline that fits deployment request limits; do not run unbounded workflows in this mode. Avoid holding a DB transaction open during external calls.

The direct endpoint accepts an empty JSON object or no body and returns the same execution detail representation as GET with HTTP 201 for either terminal run status. Valid graphs using transform and condition nodes are accepted. Runtime missing fields or incompatible comparisons fail the corresponding node and run with persisted error details. Unselected subtrees are SKIPPED with reason Branch not selected. The server captures the latest owned saved revision at acceptance. See [bounds and recovery](../backend/02-direct-execution.md).

## Background execution (EXECUTION_MODE=queued)

The same POST accepts an empty object or no body. The API commits the execution, nodes and outbox row atomically before returning 202. See [queue limits and setup](../backend/03-background-execution.md). The outbox publisher dispatches the job, and the worker claims it, executes the saved snapshot, persists node outcomes and finalizes its state. Status may already have advanced by the time the client receives its response.

Example accepted response:

```json
{"success":true,"data":{"executionId":"exec_001","workflowId":"wf_001","status":"PENDING"}}
```

For both stages, the status endpoint is the authoritative source of run progress.

## Execution monitoring

`GET /api/executions/exec_001` returns, for example:

```json
{
  "success":true,
  "data":{
    "id":"exec_001","workflowId":"wf_001","status":"COMPLETED",
    "progress":{"completedNodes":5,"failedNodes":0,"skippedNodes":1,"totalNodes":6},
    "output":{"message":"Low stock alert","data":{"title":"Laptop","stock":5}},
    "error":null
  }
}
```

A failed run can still be retrieved with HTTP 200. Return a structured error with code, sanitized message and node ID when applicable. Node results include type, status, bounded/redacted input and output, timestamps and duration. Execution detail includes reliability with generation, maxAttempts, retryAt, retryOf, retryId, canRetry and chronological attempts. A null nodeId denotes a run claim. Each attempt includes generation, startedAt, endedAt, failure and delayMs.

Poll active runs two seconds after each response, with no overlapping requests. Stop on a terminal state or page departure; back off on repeated errors. SSE is a potential later improvement.

## Lists and idempotency

Example: `GET /api/workflows/wf_001/executions?limit=20&status=FAILED&cursor=example-cursor`. Return `data.items` and `data.nextCursor` (null at end). Validate limits and cursor scope, order stably by creation timestamp plus unique ID and use matching indexes.

Both execution submissions accept an optional Idempotency-Key of 1–128 ASCII letters, digits, dots, underscores or hyphens. A unique digest scopes the key to owner and operation for the lifetime of the record. Changing workflow, saved revision (ordinary run), parent (retry) or mode returns 409. Matching retries replay the existing direct terminal details or the queued acceptance ID and original PENDING response. Check GET for current status. In-flight direct submissions can return 429 or 409.

POST /api/executions/:id/retry accepts no body or an empty object. Missing, foreign and deleted workflow targets return 404. Ineligible or already retried executions return 409. The original execution and its snapshot remain unchanged. See [eligibility and recovery](../backend/04-durable-execution.md).

## Error/status mapping

| Code | Use |
|---|---|
| 400 | Malformed request or basic schema failure |
| 401 | Missing or invalid credentials |
| 403 | Forbidden action where disclosure is appropriate |
| 404 | Missing or inaccessible resource |
| 409 | Conflict, e.g. duplicate email or incompatible key reuse |
| 413 | Oversized request |
| 422 | Definition not executable |
| 429 | Rate limit |
| 500 | Unexpected internal failure |
| 503 | Required service temporarily unavailable |

See [trigger actions, webhook signature format and schedule policy](../backend/05-automatic-triggers.md). Execution summaries and details include origin (MANUAL, WEBHOOK or SCHEDULED) and scheduledAt (UTC ISO string for scheduled runs, otherwise null). Only webhook issuance and rotation return a signing key. See [session and recovery endpoints](../authentication/02-session-security.md). Cancellation remains deferred.


## Implemented Workflow Concurrency Contract

Workflow detail responses include a positive integer version.

PUT requests require expectedVersion and replace the
editable workflow fields atomically.

Successful updates return HTTP 200 and the incremented version.

Stale updates return HTTP 409 with code
WORKFLOW_VERSION_CONFLICT.

The backend does not automatically retry stale updates.
Clients must reload the latest workflow before resubmitting.

See the current REST API implementation documentation
for request and response examples.

## Editor revision consistency (Module 9)

The editor sends the last acknowledged version, metadata and the entire applied graph in the existing PUT. Only a matching workflow with the next version and matching definition advances the baseline. An ordinary save leaves newer local edits in the reducer. On 409 the editor requires an explicit reload to resume saving. No automatic retry or forced overwrite is available.

Validation operates on the stored definition. A successful POST can contain validation issues. Its body has no version, so the editor follows it with a GET to check the expected revision and graph before publishing results. A different revision signals conflict. Local pending or applied changes hide validation results. This is a point-in-time check, not a lock. Execution must independently validate its captured revision.
