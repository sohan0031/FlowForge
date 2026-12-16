# FlowForge

### Visual Workflow Automation & Durable Execution Engine

FlowForge is a full-stack workflow automation platform designed to allow users to visually create, configure, execute, and monitor automated workflows.

The project is being developed around a custom graph-based execution engine, with conditional branching, persistent execution history, background processing, and failure recovery as core architectural objectives.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React.js, TypeScript, Vite |
| Backend | Node.js, Express.js, TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Testing | Node.js Test Runner |
| Version Control | Git, GitHub |
| Runtime Validation | Zod |

**Planned Technologies:** React Flow, Redis, BullMQ, Docker, and GitHub Actions.

---

## Current Implementation

- Modular frontend and backend foundation
- REST API health endpoint
- Frontend-backend communication
- Environment configuration and validation
- Centralized error handling
- HTTP request logging
- Automated API integration tests
- PostgreSQL and Prisma integration
- Database connection pooling
- Database connectivity verification
- Software Requirements Specification (SRS)
- Comprehensive system design documentation
- Version-controlled database migrations and seed data
- Graceful backend startup and shutdown
- Strongly typed workflow and node schemas
- Graph validation using three-color DFS
- Draft and executable workflow validation
- Owner-scoped workflow CRUD operations
- Workflow and execution history cursor pagination
- Automatic workflow readiness calculation
- Soft deletion and historical snapshot preservation
- Workflow management REST API components
- Execution history REST API components
- Centralized structured API error responses
- 84 automated test cases across application and database suites
- Workflow CRUD APIs and graph validation
- Execution history and node execution APIs
- JWT-based authentication and authorization
- Secure password hashing and common-password screening
- Authentication rate limiting
- Resource ownership enforcement
- Production API route integration
- Database-backed authentication integration tests

Protected resource routers are implemented and tested in isolated
test applications. Production registration awaits Module 7 authentication.

---

## Planned Core Features

- Visual drag-and-drop workflow builder
- User authentication and authorization
- Graph-based workflow validation
- Custom workflow execution engine
- HTTP request nodes
- JSON data transformation nodes
- Conditional branching
- Persistent execution history
- Node-level execution monitoring
- Background job processing
- Durable execution and failure recovery
- Retry mechanisms
- Scheduled workflow execution
- Webhook-triggered workflows

---

## System Architecture

```mermaid
flowchart TD
    A[React Frontend] --> B[Express REST API]
    B --> C[Application Services]
    C --> D[Prisma ORM]
    D --> E[(PostgreSQL)]
    C -. Planned .-> F[Workflow Execution Engine]
    F -. Planned .-> G[Redis and BullMQ]
    G -. Planned .-> H[Background Workers]
    H -. Planned .-> E
```

The application follows a modular monolith architecture, with separation between the presentation layer, API layer, business logic, database access, and workflow execution components.

---

## Project Structure

```text
FlowForge/
├── backend/
│   ├── prisma/
│   │   └── schema.prisma
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── scripts/
│   │   ├── app.ts
│   │   └── server.ts
│   ├── test/
│   ├── prisma.config.ts
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── services/
│   │   └── App.tsx
│   ├── package.json
│   └── vite.config.ts
├── docs/
│   └── architecture/
├── FlowForge-SRS-v0.1.md
├── .gitignore
└── README.md
```

---

## System Design & Architecture Documentation

Detailed documentation covering the requirements, architecture, component responsibilities, workflow engine design, and API contracts.

| Document | Description |
|---|---|
| [Software Requirements Specification](FlowForge-SRS-v0.1.md) | Functional and non-functional requirements |
| [High-Level Design](docs/architecture/01-high-level-design.md) | Overall system architecture |
| [Component Architecture](docs/architecture/02-component-architecture.md) | Component responsibilities |
| [Low-Level Design](docs/architecture/03-low-level-design.md) | Internal models and interfaces |
| [Workflow Engine Design](docs/architecture/04-workflow-engine-design.md) | Graph validation and execution |
| [API Contracts](docs/architecture/05-api-contracts.md) | REST API specifications |
| [Architecture Decisions](docs/architecture/06-architecture-decisions.md) | Engineering decisions and trade-offs |
| [Database Design](docs/database/01-database-design.md) | PostgreSQL schema, ER diagram, indexing, migrations and connection management |
| [REST API Implementation](docs/backend/01-rest-api-implementation.md) | Implemented endpoints, validation, pagination, security and testing |
| [Authentication and Authorization](docs/authentication/01-authentication.md) | Authentication architecture, password security, JWT, rate limiting, authorization and testing |

[View Complete Architecture Documentation](docs/architecture/README.md)

---

## Getting Started

### Prerequisites

Ensure the following tools are installed:

- Node.js 22.13+ within the Node.js 22 release series
- npm
- PostgreSQL
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/sohan0031/FlowForge.git
cd FlowForge
```

### 2. Database Setup

Create a dedicated PostgreSQL application user and two databases:

- `flowforge`
- `flowforge_shadow`

The shadow database is used by Prisma during development migrations.

### 3. Backend Setup

```bash
cd backend
npm ci
```

Create a `.env` file using `.env.example` as a reference.

```env
PORT=5000
NODE_ENV=development

DATABASE_URL="postgresql://flowforge_app:YOUR_PASSWORD@127.0.0.1:5432/flowforge"

SHADOW_DATABASE_URL="postgresql://flowforge_app:YOUR_PASSWORD@127.0.0.1:5432/flowforge_shadow"

JWT_SECRET=YOUR_64_CHARACTER_HEXADECIMAL_SECRET

```
Generate a cryptographically random JWT signing secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy the generated value into the local `.env` file.
Never commit the actual signing secret.

Replace the password placeholders with your PostgreSQL application user password. URL-encode special characters where necessary.

Generate Prisma Client:

```bash
npm run db:generate
```
Apply committed database migrations:

```bash
npm run db:deploy
```

Optionally create demonstration data in the local development database:

```bash
npm run db:seed
```

Verify database connectivity:

```bash
npm run db:check
```

Start the backend development server:

```bash
npm run dev
```

The backend runs at:

http://127.0.0.1:5000

### 4. Frontend Setup

Open a separate terminal from the project root.

```bash
cd frontend
npm ci
npm run dev
```

The frontend runs at:

http://localhost:5173

---

## API Health Check

### Endpoint

```http
GET /api/health
```

### Example Response

```json
{
    "success": true,
    "message": "FlowForge API is running"
}
```

---

## Testing and Verification

### Backend

```bash
npm run db:validate
npm run db:status
npm run db:check
npm run typecheck
npm run build
npx tsc -p test/tsconfig.json
npm test
npm run test:db
```

### Frontend

```bash
npm run lint
npm run build
```

---

## Engineering Principles

FlowForge is being developed with the following principles:

- Separation of concerns
- Modular architecture
- Type safety
- Secure environment configuration
- Database integrity
- Reusable components
- Centralized error handling
- Automated testing
- Reproducible builds
- Version-controlled database migrations
- Comprehensive technical documentation

---

## Development Roadmap

- [x] Module 1 - Product Planning and Requirements
- [x] Module 2 - Technical Foundations
- [x] Module 3 - Project Setup and Environment
- [x] Module 4 - System Design and Architecture
- [x] Module 5 - PostgreSQL and Prisma
- [x] Module 6 - Backend REST API Development
- [x] Module 7 - Authentication and Authorization
- [ ] Module 8 - React Frontend Development
- [ ] Module 9 - Visual Workflow Editor
- [ ] Module 10 - Graph-Based Execution Engine
- [ ] Module 11 - Conditional Branching and Data Transformation
- [ ] Module 12 - Background Workers and Job Queues
- [ ] Module 13 - Durable Execution and Failure Recovery
- [ ] Module 14 - Webhooks and Scheduled Workflows
- [ ] Module 15 - Security and Automated Testing
- [ ] Module 16 - Performance and Monitoring
- [ ] Module 17 - Docker, CI/CD and Cloud Deployment
- [ ] Module 18 - Final Documentation and Interview Preparation

---

## Development Status

## Development Status

Modules 1–7 have been implemented, covering product
planning, technical foundations, system architecture,
PostgreSQL integration, backend REST APIs, authentication
and resource-level authorization.

The backend currently exposes workflow management,
workflow validation, execution history, and authentication
APIs.

The visual workflow editor, workflow execution engine,
background processing, advanced reliability features,
and cloud deployment are still under development.

---

## Author

**Sohan Patil**

- [GitHub Profile](https://github.com/sohan0031)

---