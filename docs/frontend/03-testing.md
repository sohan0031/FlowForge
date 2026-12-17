# FlowForge — Frontend Testing

## Overview

FlowForge uses multiple testing approaches to verify
frontend functionality and reliability.

## API and Utility Tests

The Node.js test runner and tsx are used to test:

- HTTP request handling.
- Authentication API integration.
- Authentication state management.
- Authentication redirects.
- Authentication form validation.
- Workflow API integration.
- Workflow metadata validation.
- Execution API response validation.
- Resource identifier validation.
- Cursor pagination.
- Error handling.

Test directory:

```text
frontend/test/
```

## React Component Tests

Vitest and React Testing Library are used to verify
component behaviour.

Test directory:

```text
frontend/ui-test/
```

Coverage includes:

- Password input and visibility.
- Disabled authentication form controls.
- Password validation errors.
- JSON rendering and preview limits.
- Workflow validation success and failure.
- Duplicate validation request prevention.
- Request cancellation.
- Execution history loading and empty states.
- Execution detail links.
- Execution status filtering.
- Execution pagination.
- Request failure and retry.

Component tests use mocked API dependencies.

## Manual Integration Testing

Manual verification covers real frontend-to-backend
communication and PostgreSQL persistence.

Scenarios include:

- Registration and login.
- Protected page navigation.
- Workflow CRUD operations.
- Workflow validation.
- Workflow ownership enforcement.
- Execution history retrieval.
- Execution detail and node inspection.
- Responsive layouts.

Temporary development database fixtures are removed
after verification.

## Verification Commands

Run from the frontend directory:

```bash
npm run test:typecheck
npm test
npm run test:ui:typecheck
npm run test:ui
npm run lint
npm run build
```

## Testing Limitations

Current component tests do not replace full browser
end-to-end testing.

Additional execution engine, workflow editor,
and end-to-end testing will be implemented in
later project modules.