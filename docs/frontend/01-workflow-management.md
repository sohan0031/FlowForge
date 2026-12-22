# FlowForge — Workflow Management

## Overview

The workflow management module provides authenticated users
with the ability to create, retrieve, update, validate,
list, and delete their workflows.

All workflow operations are integrated with the backend
REST API and PostgreSQL persistence.

## UI-2 management

Library cards use the existing owner-scoped cursor page. Summaries do not contain graph data. Counts and the SVG preview appear on details, avoiding a detail request per card. Details and editor share saved-run polling and the automatic trigger dialog. Metadata changes still require the loaded version. See the [manual checklist](03-testing.md#ui-2-owner-verification-checklist).

## Implemented Features

- Authenticated workflow management.
- Cursor-based pagination.
- Workflow status filtering.
- Recent workflows on the dashboard.
- Workflow creation with an empty draft definition.
- Workflow details retrieval.
- Workflow metadata editing.
- Backend-driven execution-readiness validation.
- Soft deletion with confirmation.
- Responsive workflow management interface.
- Loading, empty, success, and error states.
- Request cancellation and duplicate submission prevention.

## API Integration

| Method | Endpoint | Purpose |
| ------ | -------- | ------- |
| GET | /api/workflows | List workflows |
| POST | /api/workflows | Create workflow |
| GET | /api/workflows/:id | Retrieve workflow |
| PUT | /api/workflows/:id | Update workflow |
| POST | /api/workflows/:id/validate | Validate workflow |
| DELETE | /api/workflows/:id | Soft-delete workflow |

## Frontend Routes

| Route | Purpose |
| ----- | ------- |
| /dashboard | Workspace dashboard |
| /workflows | Workflow management |
| /workflows/new | Create workflow |
| /workflows/:workflowId | Workflow details and management |

All workflow management routes require authentication.

## Workflow Lifecycle

1. An authenticated user creates a workflow.
2. The workflow is initially stored as a draft.
3. The user can retrieve and update workflow metadata.
4. The backend validates the saved workflow definition.
5. Validation results are displayed in the frontend.
6. The user can soft-delete the workflow.

Validation does not execute the workflow.

## Security and Reliability

- Authentication is enforced by protected frontend routes
  and backend authentication middleware.
- Backend authorization enforces workflow ownership.
- API responses are validated before use.
- Workflow metadata is validated on the client and server.
- Requests support cancellation.
- Duplicate form submissions are prevented.
- Deletion requires explicit user confirmation.
- Unexpected internal errors are not exposed to users.

## Data Consistency

FlowForge uses optimistic concurrency control to prevent
lost workflow updates.

- Each workflow starts at version 1.
- Workflow details include the current version.
- PUT requests require expectedVersion.
- The backend atomically checks the stored version
  and increments it during a successful update.
- Stale updates return HTTP 409 with error code
  WORKFLOW_VERSION_CONFLICT.
- The frontend preserves unsaved edits and blocks
  additional saves until the user explicitly reloads.

Soft-deleted workflows are excluded from normal workflow
management operations while historical execution records
are retained.

Optimistic concurrency control protects workflow updates.
It does not provide execution checkpointing or collaborative
real-time editing.

## Testing

Automated frontend tests cover:

- HTTP API client.
- Authentication.
- Authentication form validation.
- Workflow listing and pagination.
- Workflow CRUD API integration.
- Workflow metadata validation.
- Error handling.

Manual verification covers:

- Workflow creation and editing.
- Validation results.
- Deletion confirmation and cancellation.
- Dashboard and workflow list updates.
- Responsive layouts.

Run frontend verification:

```bash
npm run test:typecheck
npm test
npm run lint
npm run build
```

## Current Limitations

- The [visual editor](04-visual-editor.md) saves applied drafts explicitly. There is no autosave.
- Run saved workflow supports clean READY graphs using all five MVP node types.
- Execution history displays existing persisted records.
- Authentication sessions are currently stored in memory.
- Session restoration follows the [Module 15 session policy](../authentication/02-session-security.md).