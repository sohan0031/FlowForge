# FlowForge — Execution History

## Overview

The execution history interface allows authenticated
users to review workflow executions and individual
node execution records.

## Implemented Features

- Paginated workflow selection.
- Cursor-based execution pagination.
- Execution status filtering.
- Execution details retrieval.
- Workflow execution progress.
- Individual node execution status.
- Node input and output inspection.
- Error inspection.
- Skipped-node reasons.
- Execution duration display.
- Responsive interface.
- Request cancellation.
- Loading, error, and empty states.
- Runtime API response validation.

## API Endpoints

| Method | Endpoint | Purpose |
| ------ | -------- | ------- |
| GET | /api/workflows/:id/executions | Execution history |
| GET | /api/executions/:id | Execution details |
| GET | /api/executions/:id/nodes | Node results |

## Frontend Routes

- /executions
- /executions?workflowId=:workflowId
- /executions/:executionId

All execution routes require authentication.

## Security and Reliability

- Backend authorization enforces execution ownership.
- Resource identifiers are validated.
- Responses are validated against frontend schemas.
- Stale requests are cancelled.
- Duplicate response identifiers are rejected.
- JSON results are rendered as plain text.
- JSON previews are limited to 30,000 characters.

## Important Behaviour

Execution progress represents completed, failed,
and skipped nodes relative to the saved workflow
snapshot. It is not the execution success rate.

Node results are displayed in backend response order.

Execution history currently uses manual refresh.

## Current Limitations

The execution engine has not yet been implemented.

The interface reads existing execution records from
the backend and does not initiate workflow runs.

Temporary development fixtures are used for manual
verification and removed after testing.