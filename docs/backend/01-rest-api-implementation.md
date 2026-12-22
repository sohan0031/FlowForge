# REST API Implementation

## 1. Implementation Status

Workflow management, execution history, authentication,
and resource authorization APIs are implemented and
mounted in the production application.

Module 8.9 adds database-compatible text validation
and atomic optimistic concurrency control.

The [direct execution engine](02-direct-execution.md) supports manual trigger, restricted HTTP GET, field selection, typed conditions and output.

## 2. Technology Stack

- Node.js
- Express 5
- TypeScript
- Zod 4
- Prisma
- PostgreSQL
- Node.js Test Runner

## 3. Backend Architecture

```mermaid
flowchart TD
    A[HTTP Request] --> B[Router]
    B --> C[Authentication Middleware]
    C --> D[Controller]
    D --> E[Service]
    E --> F[Request and Domain Validation]
    E --> G[Repository]
    G --> H[Prisma Client]
    H --> I[(PostgreSQL)]
    D --> J[HTTP Response]
    D -. Errors .-> K[Centralized Error Handler]
```

## 4. Implemented Endpoints

| Method | Endpoint | Auth | Success |
|---|---|---|---|
| GET | `/api/health` | No | 200 |
| POST | `/api/workflows` | Yes | 201 |
| GET | `/api/workflows` | Yes | 200 |
| GET | `/api/workflows/:id` | Yes | 200 |
| PUT | `/api/workflows/:id` | Yes | 200 |
| DELETE | `/api/workflows/:id` | Yes | 204 |
| POST | `/api/workflows/:id/validate` | Yes | 200 |
| POST | `/api/workflows/:id/execute` | Yes | 201 |
| GET | `/api/workflows/:id/executions` | Yes | 200 |
| GET | `/api/executions/:id` | Yes | 200 |
| GET | `/api/executions/:id/nodes` | Yes | 200 |

## 5. Response Contracts

Successful resource response:

```json
{
    "success": true,
    "data": {}
}
```

Error response:

```json
{
    "success": false,
    "code": "WORKFLOW_NOT_FOUND",
    "message": "Workflow not found"
}
```

Validation errors can include an errors array with
machine-readable codes, messages, field paths or node IDs.

HTTP 204 responses contain no body.

## 6. Workflow Management

### Create and Update

Example request:

```json
{
    "name": "Hello FlowForge",
    "description": "Sample workflow",
    "definition": {
        "nodes": [
            {
                "id": "n1",
                "type": "trigger",
                "label": "Start",
                "position": {
                    "x": 100,
                    "y": 100
                },
                "config": {
                    "mode": "manual"
                }
            },
            {
                "id": "n2",
                "type": "output",
                "label": "Output",
                "position": {
                    "x": 300,
                    "y": 100
                },
                "config": {
                    "message": "Hello FlowForge"
                }
            }
        ],
        "edges": [
            {
                "id": "e1",
                "source": "n1",
                "target": "n2"
            }
        ]
    }
}
```

Creation returns HTTP 201 and a Location header.

PUT replaces the editable workflow fields. An omitted
description is normalized to null.

Workflow status is calculated by the service:

- DRAFT: valid draft structure, but not executable.
- READY: complete configuration and valid graph topology.

Client-supplied owner IDs and statuses are rejected.

### Versioned Updates

PUT requests require an expectedVersion field.

Example:

```json
{
    "name": "Updated workflow",
    "description": null,
    "definition": {
        "nodes": [],
        "edges": []
    },
    "expectedVersion": 1
}
```

A successful update increments the workflow version
from 1 to 2.

If the workflow is accessible but its version no longer
matches, the API returns:

```json
{
    "success": false,
    "code": "WORKFLOW_VERSION_CONFLICT",
    "message": "Workflow has changed. Reload it before saving again."
}
```

The response status is HTTP 409.

Missing, deleted, and other users' workflows return HTTP 404.
Creation requests do not accept expectedVersion.

### Validation

Valid saved workflow:

```json
{
    "success": true,
    "data": {
        "valid": true,
        "errors": []
    }
}
```

An invalid saved workflow returns HTTP 200 with
valid set to false and structured validation errors.

### Graph Validation

The implemented validator supports:

- Five strongly typed node categories.
- Separate draft and executable schemas.
- Unique node and edge identifiers.
- Valid edge references.
- Exactly one trigger for executable workflows.
- In-degree and out-degree validation.
- Conditional branch validation.
- Three-color DFS cycle detection.
- Reachability analysis.
- Output-based termination.

Graph structural validation takes O(V + E) time
and O(V + E) auxiliary space, excluding configuration
parsing and assuming average-case Map and Set operations.

The current limits are 100 nodes and 200 edges.

### Deletion

Workflow deletion uses a deletedAt timestamp.

Deleted workflows are excluded from ordinary CRUD
operations and listings.

Authorized execution history remains accessible.

## 7. Pagination

Supported query parameters:

| Parameter | Rule |
|---|---|
| limit | Integer from 1 to 100; default 20 |
| cursor | Optional encoded pagination position |
| status | Optional resource-specific status filter |

Workflow statuses:

- DRAFT
- READY

Execution statuses:

- PENDING
- RUNNING
- COMPLETED
- FAILED

Example list response:

```json
{
    "success": true,
    "data": {
        "items": [],
        "nextCursor": null
    }
}
```

Workflows are ordered by updatedAt DESC and id DESC.
Executions are ordered by createdAt DESC and id DESC.

Repositories fetch one additional record to determine
whether another page exists.

Cursor validation checks the encoding, version, resource
scope, owner, status filter and applicable workflow ID.

Cursors are not signed authorization tokens.
Ownership is independently enforced by database queries.

Workflow pagination is not snapshot-isolated across
requests when records are concurrently updated.

## 8. Execution History

Execution summaries include:

- Execution ID
- Workflow ID
- Status
- Creation timestamp
- Start timestamp
- Completion timestamp

Execution details additionally include output, error
and progress calculated from the historical snapshot.

Example progress:

```json
{
    "completedNodes": 2,
    "failedNodes": 0,
    "skippedNodes": 1,
    "totalNodes": 3
}
```

Node execution responses include an items array with
node identifiers, types, statuses, input, output,
error, skip reason, timestamps and duration.

Node results are ordered by node ID.

The history APIs currently read stored records.
Actual execution creation and processing will be
implemented for direct runs by the execution engine.

## 9. Security Controls

Implemented:

- Runtime request validation.
- Strict request object schemas.
- UUID validation.
- Bounded request bodies and pagination.
- Owner-scoped repository operations.
- Consistent 404 responses for inaccessible resources.
- Trusted server-side authentication context requirement.
- Private response Cache-Control: no-store headers.
- Sanitized unexpected error responses.

HTTP node configuration currently permits GET requests
to approved DummyJSON product endpoints only.

Complete runtime SSRF protection, sensitive execution
payload redaction and output limits remain pending.

Production authentication, rate limiting and additional
deployment security controls are not yet implemented.

## 10. Automated Testing

Module 6 baseline:

| Test suite | Test cases |
|---|---:|
| Application HTTP tests | 4 |
| Request validation | 5 |
| Workflow graph validation | 11 |
| Workflow service and cursor | 15 |
| Workflow routes | 13 |
| Execution service and cursor | 11 |
| Execution routes | 8 |
| Database integrity | 5 |
| Workflow repository | 5 |
| Execution repository | 6 |
| Combined API integration | 1 |
| Total | 84 |

The application suite uses isolated repository substitutes
where appropriate.

Database integration tests use local PostgreSQL and
transaction rollback to isolate test records.

Combined integration testing connects the actual routers,
controllers, services, repositories and PostgreSQL using
test-only authentication.

Run from the backend directory:

```bash
npm run typecheck
npm run build
npx tsc -p test/tsconfig.json
npm test
npm run test:db
```

See [current test evidence](../../PROJECT_STATUS.md).

## 11. Execution

The authenticated workflow execute endpoint supports [direct 201](02-direct-execution.md) and [queued 202](03-background-execution.md) modes. The history and node endpoints expose progress in both modes. See [manual retry and idempotency contracts](../architecture/05-api-contracts.md#lists-and-idempotency) and [failure recovery](04-durable-execution.md). See [automatic triggers](05-automatic-triggers.md) for owner settings and signed ingress.

## Dashboard summary

Authenticated `GET /api/workflows/dashboard` returns a no-store success envelope. A repeatable-read snapshot counts active owned workflows and selects the most recently updated one (ID breaks ties), including its draft definition. The featured value is null when none exist. The executions count includes pending, running, completed and failed runs across all owned workflows, including retained history after soft deletion. Completed and failed counts cover the full history. Success rate is completed / (completed + failed), rounded to one decimal percent. Show an em dash with no terminal runs. Recent contains at most four rows ordered by creation time then ID descending, with the current workflow name, run ID, status, origin and creation time. No execution payloads are included. The dashboard refresh action reloads the snapshot.
