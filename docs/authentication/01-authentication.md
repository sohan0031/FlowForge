# Authentication and Authorization

## Overview

FlowForge implements JWT-based authentication and
resource-level authorization to protect user accounts,
workflows, and execution history.

## Authentication Features

- User registration
- User login
- Authenticated user profile
- Password hashing using asynchronous scrypt
- Common-password screening
- JWT access tokens
- Authentication rate limiting
- Request validation
- Resource ownership enforcement
- Centralized error handling

## Architecture

```mermaid
flowchart TD
    A[Client] --> B[Express API]
    B --> C[Authentication Routes]
    C --> D[Auth Controller]
    D --> E[Auth Service]
    E --> F[Password Service]
    E --> G[User Repository]
    G --> H[(PostgreSQL)]
    D --> I[JWT Token Service]
    B --> J[Authentication Middleware]
    J --> K[Protected Workflow APIs]
    J --> L[Protected Execution APIs]
```

## Authentication Endpoints

| Method | Endpoint | Authentication | Success |
|---|---|---|---|
| POST | `/api/auth/register` | Public | 201 |
| POST | `/api/auth/login` | Public | 200 |
| GET | `/api/auth/me` | Required | 200 |

## Password Security

Passwords are stored as versioned scrypt hashes.

| Parameter | Value |
|---|---|
| Algorithm | scrypt |
| Cost parameter N | 32768 |
| Block size r | 8 |
| Parallelization p | 3 |
| Salt length | 16 bytes |
| Derived key length | 32 bytes |
| Minimum registration password length | 15 Unicode code points |
| Maximum password size | 1024 UTF-8 bytes |

Additional controls include:

- Cryptographically generated salts.
- Asynchronous password hashing.
- Bounded hashing concurrency.
- Common-password screening during registration.
- Constant-time comparison of derived keys.
- Dummy password verification for nonexistent accounts.
- Password hashes excluded from public API responses.

The common-password dataset and its attribution
are maintained in `backend/resources/passwords/`.

## JWT Configuration

| Property | Value |
|---|---|
| Algorithm | HS256 |
| Issuer | flowforge-api |
| Audience | flowforge-client |
| Token type | Bearer |
| Access token lifetime | 30 minutes |
| Signing secret size | 32 bytes |

Protected requests must include the following header:

```http
Authorization: Bearer YOUR_ACCESS_TOKEN
```

The authentication middleware validates the token
before establishing the authenticated user identity.

Client-supplied user and owner identifiers are not
trusted as authentication credentials.

## Rate Limiting

| Scope | Limit | Window |
|---|---|---|
| Shared authentication budget | 300 requests | 15 minutes |
| Registration | 5 requests per IP | 15 minutes |
| Login | 15 requests per IP | 15 minutes |

Exceeded limits return HTTP 429.

Rate limiter state is currently maintained in memory
and is local to each backend process.

## Resource-Level Authorization

Workflow and execution repositories enforce ownership
using the authenticated user identifier.

Users can access only their own:

- Workflows
- Workflow definitions
- Execution history
- Individual execution details
- Node execution results

Missing or inaccessible resources return HTTP 404.

## Error Responses

| HTTP Status | Purpose |
|---|---|
| 400 | Invalid input or weak password |
| 401 | Missing or invalid authentication |
| 404 | Missing or inaccessible resource |
| 409 | Duplicate registration email |
| 429 | Rate limit exceeded |
| 500 | Unexpected internal error |
| 503 | Temporarily unavailable password processing |

## Production Application Composition

`backend/src/productionApp.ts` creates the complete
application using the real authentication middleware,
application services, rate limiters, and routers.

The server initializes this application before accepting
HTTP requests.

The application factory also supports isolated HTTP tests.

## Automated Testing

Authentication coverage includes:

- Authentication configuration validation
- Password hashing and verification
- Password policy enforcement
- User repository integration
- Registration and login services
- JWT issuance and verification
- Authentication middleware
- Rate limiting
- Authentication routes
- Production route integration
- Database-backed authentication integration
- Cross-user resource isolation

Database-backed authentication tests create uniquely
identified fixtures and attempt targeted cleanup after
the test suite completes.

## Current Limitations and Deployment Considerations

Frontend registration, login, protected routes, and
logout are implemented.

The access token is currently stored in memory.
Refreshing the page clears the session and requires
the user to sign in again.

### Module 15 Security Hardening

Before public deployment, implement and verify:

- Secure HttpOnly refresh-token cookies.
- Automatic session restoration.
- Refresh-token rotation and revocation.
- Appropriate cookie, CSRF, and HTTPS protections.
- Session expiration and secure logout.
- Deployment-aware authentication rate limiting.
- Reverse-proxy configuration.
- Secure production secret management.

These session-restoration features are planned and
are not part of the current implementation.