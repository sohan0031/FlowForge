# FlowForge Frontend

React and TypeScript frontend for the FlowForge workflow
automation platform.

## Features

- Registration and login.
- Protected workspace navigation.
- Dashboard and recent workflows.
- Workflow management and validation.
- Optimistic concurrency control.
- Execution history and node result inspection.
- Responsive layouts and structured error handling.

## Development

```bash
npm ci
npm run dev
```

The frontend uses Vite to proxy `/api` requests to the
local backend at `http://127.0.0.1:5000`.

## Verification

```bash
npm run test:typecheck
npm test
npm run test:ui:typecheck
npm run test:ui
npm run lint
npm run build
```

## Documentation

See the [frontend documentation](../docs/frontend/README.md).

## Upcoming Work

- Visual workflow editor.
- Execution controls and live progress.
- Secure authentication session restoration.