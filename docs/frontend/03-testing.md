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

## Module 9 verification

The 2026-12-20 run passed 129 Node frontend tests and 55 Vitest UI tests. Use the commands above from frontend. Focus on the editor with `npm run test:ui -- ui-test/WorkflowEditorPage.test.tsx`. Page tests use a memory data router, real editor reducer, forms and API decoders with controlled transport and canvas events. jsdom modal methods only model open/close. Browser checks cover actual dialogs and canvas behavior.

To repeat the manual check, confirm a disposable PostgreSQL cluster, apply the repository migrations there and point the API and Vite proxy only to that isolated setup. Use a synthetic account.

1. Register, sign in, inspect dashboard, create a named draft with a description and open the empty editor.
2. Drop a trigger and add HTTP, transform, condition and two outputs. Configure an approved product GET with 5000 ms timeout, select id and stock, compare stock numerically against 10 and connect both branches.
3. Cancel navigation with edits. Save and validate. Reopen and compare metadata, IDs, labels, positions, typed configs and edges. Expect six nodes, five connections and READY. No HTTP action is executed.
4. Sign into a second tab, edit and save there, then save a stale change in the first. Check preservation, Keep editing, explicit reload confirmation and latest values. Move a node and use Save and leave.
5. Check keyboard alternatives, Cancel focus, Escape, canvas and panel dimensions, overflow and dialog visibility. The in-app browser was checked at 1366×900, 768×1024 and 390×844. Other browsers and physical devices remain unverified.

Full automated browser journeys remain future work. Module 11 automated tests exercise direct execution, transformation, both branches, failure outcomes and persisted history with controlled HTTP fixtures. The owner manual execution checklist is in the [direct execution guide](../backend/02-direct-execution.md).

## UI-2 owner verification checklist

Use a disposable workflow in the existing manual stack. Avoid recording signing keys. The prior browser results above predate UI-2.

1. Check 1920×1080, 1536×864, 1366×768, 1280×720, 1024×768, 768×1024, 390×844 and 360×800. Check long names, focus, the rail, drawer, secondary actions, touch controls and reduced motion.
2. Filter and page through cards. Create a draft, edit metadata and confirm version, timestamps, graph preview and counts. Cancel deletion.
3. Add all five node types by keyboard and drag. Configure an approved product URL, select fields and use a typed condition with two outputs. Test invalid connections, Apply, Reset, minimize, close, pending edits and the leave prompt.
4. Test zoom, fit, minimap, multi-selection, deletion and auto layout including disconnected nodes. Save custom positions, reopen and compare. Validate an incomplete draft, locate a problem, fix it and run a clean READY workflow. Open execution history.
5. Check webhook copy and one-time key handling, cancellation and confirmation for rotation and revocation. Verify schedule validation, zone, next due, pause and removal. Disable test automation and delete only your test workflow.
