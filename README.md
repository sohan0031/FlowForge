# FlowForge

### Visual Workflow Automation & Execution Engine

FlowForge is a full-stack workflow automation platform being developed around a custom graph-based execution engine, persistent execution history, and reliable background processing.

## Current Status

Modules 1–17A include an authenticated [React Flow editor](docs/frontend/04-visual-editor.md)
with versioned graph saves, server readiness validation and navigation protection.
Direct and [queued execution](docs/backend/03-background-execution.md) support manual trigger, restricted product GET, field selection, typed conditional branching and output.
See [verified webhooks and scheduled execution](docs/backend/05-automatic-triggers.md), [retries and recovery](docs/backend/04-durable-execution.md), the [handover](PROJECT_STATUS.md) and [roadmap](ROADMAP.md).

For the production-mode Docker stack, CI and operational procedures, see the [deployment guide](docs/backend/07-deployment.md).

## Implemented Features

- User registration, login, and JWT authentication.
- Password hashing, common-password screening, and rate limiting.
- Protected routes and resource-level authorization.
- Responsive React dashboard.
- Workflow creation, retrieval, editing, and soft deletion.
- Cursor pagination and status filtering.
- Strongly typed workflow definitions and DAG validation.
- Automatic workflow readiness calculation.
- PostgreSQL persistence with Prisma migrations.
- Atomic optimistic concurrency control.
- Frontend version-conflict handling.
- Execution history and node-level result inspection.
- Historical workflow snapshot preservation.
- Centralized error handling and request validation.
- Automated backend, database, frontend, and UI tests.

The editor can run a supported saved workflow and link to its persisted execution. See [direct execution](docs/backend/02-direct-execution.md).

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Validation | Zod |
| Authentication | JWT |
| Testing | Node.js Test Runner, Vitest, React Testing Library |
| Version control | Git, GitHub |

The editor uses React Flow. Queued and automatic runs use Redis and BullMQ. See [worker setup and verification](docs/backend/03-background-execution.md).

## System Architecture

```mermaid
flowchart TD
    UI[React Frontend] --> API[Express REST API]
    API --> AUTH[Authentication and Authorization]
    AUTH --> SERVICES[Application Services]
    SERVICES --> REPO[Repositories]
    REPO --> PRISMA[Prisma ORM]
    PRISMA --> DB[(PostgreSQL)]
    SERVICES --> ENGINE[Workflow Execution Engine]
    DB --> PUBLISHER[Outbox publisher]
    PUBLISHER --> QUEUE[Redis and BullMQ]
    QUEUE --> WORKERS[Workers]
    WORKERS --> ENGINE
    WORKERS --> DB
```

FlowForge follows a modular monolith architecture with
separated API, business logic, persistence, and presentation
layers.

## Repository Structure

```text
FlowForge/
├── backend/
│   ├── prisma/
│   ├── resources/
│   ├── src/
│   │   ├── common/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── modules/
│   │   ├── routes/
│   │   └── scripts/
│   └── test/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── features/
│   │   ├── layouts/
│   │   ├── pages/
│   │   └── services/
│   ├── test/
│   └── ui-test/
├── docs/
└── FlowForge-SRS-v0.1.md
```

## Getting Started

### Prerequisites

- Node.js 22.13+ within the Node.js 22 release series
- npm
- PostgreSQL
- Git

### Clone the Repository

```bash
git clone https://github.com/sohan0031/FlowForge.git
cd FlowForge
```

### Database Setup

Create a dedicated PostgreSQL application role named
`flowforge_app` and two local databases owned by that role:

- `flowforge`
- `flowforge_shadow`

The shadow database is reserved for development migrations.

### Backend Setup

```bash
cd backend
npm ci
```

Create `.env` using `.env.example` as a reference.

```env
PORT=5000
NODE_ENV=development

DATABASE_URL="postgresql://flowforge_app:YOUR_PASSWORD@127.0.0.1:5432/flowforge"

SHADOW_DATABASE_URL="postgresql://flowforge_app:YOUR_PASSWORD@127.0.0.1:5432/flowforge_shadow"

JWT_SECRET=YOUR_GENERATED_SECRET
```

Generate a JWT signing secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Never commit actual credentials or secrets.
URL-encode database password characters where necessary.

Apply migrations, generate the Prisma Client, and start
the backend:

```bash
npm run db:deploy
npm run db:generate
npm run db:check
npm run dev
```

Backend: http://127.0.0.1:5000

Optional development-only demonstration data:

```bash
npm run db:seed
```

The demonstration account is not a usable login account.
Register through the application to create your own account.

### Frontend Setup

In a separate terminal from the project root:

```bash
cd frontend
npm ci
npm run dev
```

Frontend: http://localhost:5173

Vite proxies API requests to the local Express server.

## API Health Check

```http
GET /api/health
```

## Automated Testing

See [private readiness, metrics and benchmark instructions](docs/backend/06-operations.md).

Module 17A verification with isolated PostgreSQL and Redis

| Suite | Test cases |
|---|---:|
| Backend | 150 |
| PostgreSQL integration | 39 |
| Queue integration | 33 |
| Frontend | 134 |
| React component tests | 67 |
| Total | 423 |

### Backend Verification

Run from `backend/`:

```bash
npm run db:validate
npm run db:status
npm run typecheck
npm run build
npx tsc -p test/tsconfig.json
npm test
npm run test:db
# Requires dedicated test Redis and PostgreSQL
npm run test:queue
```

Run database integration tests only against a confirmed isolated test instance.
The local host, database and role guards alone do not establish isolation. Set FLOWFORGE_TEST_DATA_DIRECTORY to the independently verified temporary cluster data directory for the direct execution integration suite.

### Frontend Verification

Run from `frontend/`:

```bash
npm run test:typecheck
npm test
npm run test:ui:typecheck
npm run test:ui
npm run lint
npm run build
```

## Documentation

- [Software Requirements Specification](FlowForge-SRS-v0.1.md)
- [Architecture Documentation](docs/architecture/README.md)
- [API Contracts](docs/architecture/05-api-contracts.md)
- [Database Design](docs/database/01-database-design.md)
- [REST API Implementation](docs/backend/01-rest-api-implementation.md)
- [Authentication](docs/authentication/01-authentication.md)
- [Frontend Documentation](docs/frontend/README.md)

## Development Roadmap

- [x] Module 1 - Product Planning and Requirements
- [x] Module 2 - Technical Foundations
- [x] Module 3 - Project Setup and Environment
- [x] Module 4 - System Design and Architecture
- [x] Module 5 - PostgreSQL and Prisma
- [x] Module 6 - Backend REST API Development
- [x] Module 7 - Authentication and Authorization
- [x] Module 8 - React Frontend Development
- [x] Module 9 - Visual Workflow Editor
- [x] Module 10 - Graph-Based Execution Engine
- [x] Module 11 - Conditional Branching and Data Transformation
- [x] Module 12 - Background Workers and Job Queues
- [x] Module 13 - Durable Execution and Failure Recovery
- [x] Module 14 - Webhooks and Scheduled Workflows
- [x] Module 15 - Security Hardening and Automated Testing
- [x] Module 16 - Performance and Monitoring (browser timing pending)
- [x] Module 17A - Containerization, CI and deployment preparation
- [ ] Module 17B - Authorized external deployment
- [ ] Module 18 - Final Documentation and Interview Preparation

## Known Limitations

- [Session restoration and recovery](docs/authentication/02-session-security.md) require same-origin access and a configured reset delivery adapter.
- Automatic triggers require a running worker. Interrupted external requests require manual investigation.
- Direct execution supports a single API process per database.
- The application is not yet publicly deployed.

## Author

**Sohan Patil**

[GitHub Profile](https://github.com/sohan0031)
