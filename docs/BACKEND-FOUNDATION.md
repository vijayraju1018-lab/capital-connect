# LBI Backend Foundation (`capital-connect`)

Shared modular monolith foundation for the **LBI (Local Business Investor)** backend built with **Node.js**, **Express.js**, **TypeScript**, **MongoDB Atlas**, and **Mongoose**.

---

## 1. Project Structure

```text
capital-connect/
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
├── docs/
│   └── BACKEND-FOUNDATION.md
└── src/
    ├── app.ts                              # Express app setup (security, CORS, parsing, routes, error handlers)
    ├── server.ts                           # MongoDB connection bootstrap + HTTP server + graceful shutdown
    ├── config/
    │   ├── env.ts                          # Zod-validated environment config & strict DB isolation
    │   ├── database.ts                     # Mongoose Atlas connector & health status reporter
    │   └── index.ts
    ├── core/
    │   ├── errors/
    │   │   ├── AppError.ts                 # Base AppError and HTTP error subclasses (400–503)
    │   │   └── index.ts
    │   ├── middlewares/
    │   │   ├── errorHandler.ts             # Centralized Express error-handling middleware
    │   │   ├── notFoundHandler.ts          # 404 handler forwarding NotFoundError
    │   │   ├── requestId.ts                # X-Request-Id correlation middleware
    │   │   └── index.ts
    │   ├── types/
    │   │   ├── auth-contract.ts            # Shared UserRole, JwtPayloadContract, AuthenticatedUser, AuthMiddlewareContract
    │   │   ├── ownership-contract.ts       # Shared BusinessOwnershipContext & BusinessOwnershipGuardContract
    │   │   ├── express.d.ts                # Express Request augmentation (requestId, user, businessContext)
    │   │   └── index.ts
    │   └── utils/
    │       ├── apiResponse.ts              # Standardized ApiSuccessResponse, ApiErrorResponse, sendSuccess, sendPaginated
    │       ├── asyncHandler.ts             # Promise rejection wrapper for Express handlers
    │       ├── logger.ts                   # Structured JSON logger respecting LOG_LEVEL
    │       └── index.ts
    ├── modules/
    │   ├── auth/
    │   │   └── README.md                   # Srinu — Authentication & Security boundary guide
    │   ├── business-owner/
    │   │   └── README.md                   # Lasya — Business Owner Backend boundary guide
    │   ├── investor/
    │   │   └── README.md                   # Vijay Raju — Investor Backend boundary guide
    │   └── health/
    │       ├── health.controller.ts        # Liveness (/health) & readiness (/health/ready) handlers
    │       ├── health.routes.ts
    │       └── index.ts
    └── routes/
        └── index.ts                        # Central ModuleRouteRegistration registry mounted at API_PREFIX (/api/v1)
```

---

## 2. Team Module Boundaries

| Module | Owner | Planned Mount Path | Responsibility |
|---|---|---|---|
| `src/modules/auth/` | **Srinu** | `/api/v1/auth` | User registration/login, JWT issuance & verification, RBAC middleware, security hardening |
| `src/modules/business-owner/` | **Lasya** | `/api/v1/business-owner` | Business registration, owner profile, documents, verification, accounting, ledger, ops, AI, PDF reports, notifications |
| `src/modules/investor/` | **Vijay Raju** | `/api/v1/investor` | Investor profile/KYC, business discovery, pledges/deals, portfolio tracking, payouts |
| `src/modules/health/` | Shared | `/api/v1/health` | Service liveness and MongoDB readiness checks |

### Integration Rules & Shared Contracts
- All modules reuse `src/config`, `src/core/errors`, `src/core/middlewares`, `src/core/types`, and `src/core/utils`.
- **Identity & RBAC (`src/core/types/auth-contract.ts`):**
  - `USER_ROLES`: `'business_owner' | 'investor' | 'admin' | 'super_admin'`
  - `JwtPayloadContract` & `AuthenticatedUser` (`req.user`)
  - `AuthMiddlewareContract` (`authenticate`, `authorizeRoles`, optional `authorizePermissions`) — implemented by Srinu (`src/modules/auth`), consumed by Lasya and Vijay Raju.
- **Business Ownership (`src/core/types/ownership-contract.ts`):**
  - `UserOwnedReference` (`ownerId`), `BusinessScopedReference` (`businessId`, `ownerId`)
  - `BusinessOwnershipContext` (`req.businessContext`) & `BusinessOwnershipGuardContract` (`requireBusinessAccess`)
- **Module Route Registration (`src/routes/index.ts`):**
  - Modules register via `ModuleRouteRegistration` and `registerModuleRoutes(apiRouter, moduleRegistrations)`.
- Cross-module reads must go through exported read-only module service interfaces rather than mutating another module's collections directly.

---

## 3. Environment & Database Isolation

Copy `.env.example` to `.env` before running locally (`cp .env.example .env`).

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | One of `development`, `demo`, `test`, `production` |
| `PORT` | `5000` | HTTP port (`1–65535`) |
| `API_PREFIX` | `/api/v1` | Base prefix for all API routes |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Comma-separated allowed browser origins |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, or `error` |
| `MONGODB_URI` | *(required at startup)* | MongoDB Atlas URI (`mongodb://` or `mongodb+srv://`) |
| `MONGODB_DB_NAME` | Per-env default | `lbi_dev`, `lbi_demo`, `lbi_test`, or `lbi_prod` |
| `MONGODB_MAX_POOL_SIZE` | `10` | Mongoose connection pool size (`1–100`) |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | `10000` | Atlas server selection timeout in ms (`1000–60000`) |
| `MONGODB_CONNECT_MAX_RETRIES` | `3` | Maximum retries for transient initial connection failures (`0–5`) |
| `MONGODB_CONNECT_RETRY_DELAY_MS` | `1000` | Initial exponential retry delay in ms (`100–10000`; capped at 30 seconds per attempt) |
| `UPLOAD_DIR` | `uploads/business-documents` | Private local storage fallback directory; not served as static content |
| `MAX_DOCUMENT_SIZE_MB` | `5` | Maximum uploaded document size (`1–25 MB`) |
| `AI_PROVIDER` | `none` | Active AI backend (`none` \| `openai` \| `grok`) |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI credentials & model (blank by default) |
| `GROK_API_KEY`, `GROK_BASE_URL`, `GROK_MODEL` | `grok-2-latest` | Grok (xAI) credentials & model (blank by default) |
| `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`, `AI_RATE_LIMIT_MAX_PER_MINUTE` | `15000`, `1024`, `20` | Bounded AI timeout, output token cap, and per-user rate limit |
| `REPORT_EXPIRY_HOURS`, `DEFAULT_BUSINESS_TIMEZONE` | `72`, `Asia/Kolkata` | PDF expiry TTL in hours and default IANA timezone for scheduled reminders |
| `EMAIL_PROVIDER` | `none` | Notification email transport mode (`none` \| `smtp` \| `api`; fail-honest `UnconfiguredEmailDeliveryProvider` by default) |

> **Database Isolation Guard:** When `NODE_ENV=test`, configuration and connection startup enforce `lbi_test`. Production requires `lbi_prod`, a MongoDB URI, and exact approved HTTPS CORS origins. Initial transient MongoDB connection failures use bounded retries; authentication/configuration failures fail immediately.

---

## 4. Standardized API Response Envelopes

### Success Envelope
```json
{
  "success": true,
  "message": "LBI backend service is healthy",
  "data": {},
  "requestId": "550e8400-e29b-41d4-a716-446655440000"
}
```

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "ROUTE_NOT_FOUND",
    "message": "Route not found: GET /api/v1/unknown",
    "details": []
  },
  "requestId": "550e8400-e29b-41d4-a716-446655440000"
}
```

Centralized error handling maps `AppError` subclasses, `ZodError` (`422`), Mongoose `ValidationError` (`400`), Mongoose `CastError` (`400`), MongoDB duplicate key `11000` (`409`), malformed JSON (`400`), JWT errors (`TokenExpiredError` → `401 TOKEN_EXPIRED`, `JsonWebTokenError` → `401 INVALID_TOKEN`, `NotBeforeError` → `401 TOKEN_NOT_ACTIVE`), and unexpected errors (`500`).

Paginated endpoints use `sendPaginated(res, { message, data, page, limit, total })`, which populates `meta.pagination` (`page`, `limit`, `total`, `totalPages`, `hasNextPage`, `hasPrevPage`).

---

## 5. Health-Check Endpoints

### `GET /api/v1/health` (Liveness)
- **Auth:** Public
- **Responses:**
  - `200 OK` — Service running; includes `environment`, `uptimeSeconds`, `timestamp`, and `database` status (`disconnected` | `connected` | `connecting` | `disconnecting`, `readyState`, `dbName`).

### `GET /api/v1/health/ready` (Readiness)
- **Auth:** Public
- **Responses:**
  - `200 OK` — MongoDB connection `readyState === 1`.
  - `503 Service Unavailable` (`SERVICE_UNAVAILABLE`) — MongoDB connection is not active yet.

---

## 6. Available Scripts

```bash
npm install        # Install dependencies
npm run dev        # Start development server with tsx watch
npm run typecheck         # Run TypeScript compiler checks without emitting files
npm run build             # Compile TypeScript to dist/
npm test                  # Run unit and integration test suites (Vitest, lbi_test)
npm run test:unit         # Run unit tests only
npm run test:integration  # Run integration tests only
npm start                 # Run compiled production server (dist/server.js)
npm run clean      # Remove dist/
```

---

## 7. Implementation Status (Implemented vs Pending)

| Component | Status | Notes |
|---|---|---|
| Express app, server, graceful shutdown | Implemented & verified | `src/app.ts`, `src/server.ts` |
| Zod env validation & DB isolation (`lbi_dev`/`lbi_demo`/`lbi_test`/`lbi_prod`) | Implemented & verified | `src/config/env.ts`, `src/config/database.ts` |
| MongoDB initial-connection retry policy | Implemented & unit-tested | Bounded exponential retries for transient selection/network failures only |
| Multer upload middleware | Multer 2.5.0; regression-tested | Memory storage, existing MIME/extension/signature checks, and configured size limit retained |
| Email notification delivery | Fail-honest abstraction; delivery failure isolated | In-app notification persists first; up to 3 attempts with provider idempotency key. No concrete provider or durable outbox configured. |
| Reminder scheduler locking | Optional MongoDB lease lock implemented/tested | Requires production unique `background_job_locks.lockName` index and explicit scheduler registration; distributed production readiness is pending. |
| Centralized errors, request ID, response & pagination helpers | Implemented & verified | `src/core/errors/*`, `src/core/middlewares/*`, `src/core/utils/*` |
| Phase 11 Security & Hardening (NoSQL/prototype-pollution sanitizer, Helmet headers, log secret redaction, production env fail-safe, upload extension validation, compound query indexes) | Implemented & verified | `src/core/middlewares/nosqlSanitizer.ts`, `src/core/utils/logger.ts`, `src/app.ts`, `src/config/env.ts`, `LBI-SECURITY-AUDIT-REPORT.md` |
| Health liveness & readiness endpoints (`/api/v1/health`, `/health/ready`) | Implemented & verified | `src/modules/health/*` |
| Shared Auth, RBAC, Ownership & Route Registry contracts | Implemented (types & registry) | `src/core/types/*`, `src/routes/index.ts` |
| Live MongoDB Atlas connection test | Pending | Requires `.env` with `MONGODB_URI` |
| `src/modules/auth` (JWT issuance/verification, RBAC middleware, User model) | Pending (Srinu) | Boundary guide only (`README.md`) |
| `src/modules/business-owner` (Phases 2–10: registration, profile, docs, verification, ledger, revenue, expenses, assets, liabilities, FY statements, reconciliation, period closing, industrial inventory/suppliers/POs, projects/work orders/machinery/production, BI dashboard/charts, AI Business Analyst, PDF reports, notifications & reminders) | Implemented & tested (Phases 2–10) | Tested against `lbi_test`; fails closed (`503 AUTH_DEPENDENCY_MISSING` until `src/modules/auth` wired; `503 AI_PROVIDER_UNCONFIGURED` when `AI_PROVIDER=none`); email delivery uses `UnconfiguredEmailDeliveryProvider`; local storage fallback |
| `src/modules/investor` (Investor profile, discovery, deals, portfolio) | Pending (Vijay Raju) | Boundary guide only (`README.md`) |
