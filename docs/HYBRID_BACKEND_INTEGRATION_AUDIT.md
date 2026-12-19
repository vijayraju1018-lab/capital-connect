# Hybrid Backend Integration Audit

## Workspace inventory

### FastAPI application

- Entrypoint: `capital-connect-investor/app/main.py`
- Framework: FastAPI
- Existing public routes:
  - `GET /`
  - `GET /investor/dashboard`
  - `GET /health/live`
  - `GET /health/ready`
- Dependencies: no database or authentication integration is implemented.
- Responsibilities: demo investor status and dashboard response.

### Secondary FastAPI scaffold

- Entrypoint: `capital-connect-investor/backend/app/main.py`
- Current state: empty package and route/service modules.
- Responsibilities: not implemented; do not treat the empty modules as active services.

### Express/TypeScript investor snippets

- Entrypoint: no complete Express application entrypoint exists.
- Existing snippets:
  - `Investor controller`
  - `Investor routes`
  - `Investor service`
  - `Investor model`
  - `Investor validation`
  - `capital-connect-investor/app/investor-1.ts`
- Existing responsibilities: investor profile validation, creation, lookup and model shape.
- Missing integration dependencies:
  - Express app construction and startup
  - existing authentication middleware implementation
  - MongoDB connection ownership and configuration
  - route registration module under `modules/investor`
  - Express-to-FastAPI or FastAPI-to-Express contract

## Current service ownership

The FastAPI app owns the current investor demo endpoints. The Express snippets contain an incomplete investor profile implementation, but they are not connected to a running application and must not be assumed to own database or authentication.

No active Business Owner Backend calculation engine or MongoDB Atlas integration is present in the inspected workspace. Financial calculations must remain blocked until an authoritative implementation and ownership contract are provided.

## API compatibility

Existing routes `/` and `/investor/dashboard` remain unchanged. The proposed Express profile contract is `POST /api/v1/investors/profile` and `GET /api/v1/investors/profile`, but it is blocked until the existing authentication and database owners are identified.

## Integration contracts

No service-to-service contract may be declared as implemented until both applications expose verified base URLs and authentication propagation rules.

Required contract definitions before integration:

1. FastAPI route inventory and response schemas.
2. Express route inventory and response schemas.
3. Shared authentication issuer, audience, claims and authorization policy.
4. Database owner and collection/document ownership.
5. Network names, TLS requirements and timeout policy.
6. Retry and idempotency keys for sensitive operations.
7. Financial calculation owner, reporting periods, currency and rounding policy.

## Blockers

- No complete Express startup entrypoint.
- No existing shared authentication middleware in the workspace.
- No MongoDB Atlas connection or database ownership configuration.
- No active financial calculation engine.
- No external error/performance monitoring configuration.
- No deployment, backup, migration or rollback configuration.

## Production status

### Verified

- FastAPI liveness endpoint.
- Explicit FastAPI readiness state for missing database/authentication configuration.
- Structured JSON request logging.
- Request IDs for requests and responses.
- Centralized unexpected-error JSON shape.
- Existing FastAPI route and dashboard test coverage.

### Blocked

- Express service startup and route integration.
- Authentication reuse.
- MongoDB integration.
- Financial calculations and actual/in-simulated data separation.
- Idempotency and concurrency protection.
- Rate limiting and retry policies.
- External monitoring.
- Backup, retention and deletion policies.
- CI/CD, migration and rollback procedures.
