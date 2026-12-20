# LBI API Documentation

## Status and source of truth

The integrated API is the root Node/Express application. Its version prefix is `/api/v1`; mounted router prefixes are registered in [`src/routes/index.ts`](./src/routes/index.ts), and startup is in [`src/server.ts`](./src/server.ts). The literal source scan for this report found **385 HTTP method/path registrations** across the mounted router source. This is a count of route-handler declarations, not a deduplicated count of externally unique URLs; nested routers can have overlapping paths.

The API is implemented in source, but this report does not imply every endpoint was live-tested. On 2026-12-19, local health and readiness returned 200 using the `lbi_demo` database. The shared authenticated owner page displayed synthetic demo data. The owner endpoint response bodies/statuses were not separately captured; no production API is deployed. See [`EVIDENCE.md`](./EVIDENCE.md#3-api-verification).

## Base URLs

| Environment | Base URL | Status |
|---|---|---|
| Local Express API | `http://localhost:5000/api/v1` | Local health/readiness returned 200 |
| Local Vite frontend | `http://localhost:3000` | SPA route returned 200 |
| Production API | `https://<render-service>.onrender.com/api/v1` | Planned placeholder; no Render service exists |

## Authentication and response conventions

- Protected routes use the integrated auth contract, bearer access JWTs, role/permission checks, and resource ownership checks where required.
- Login returns a short-lived access token and sets the refresh token as an HttpOnly cookie. The frontend client sends credentials and adds an access token where provided.
- Self-registration roles are `BUSINESS_OWNER`, `INVESTOR`, and `CUSTOMER`. Admin roles are provisioned/managed through authorized governance workflows.
- Email verification endpoints and configuration remain part of the current auth contract. Do not document registration as a direct, verification-free `Register → Login` flow.
- Most successful routes use a `{ success, data, ... }` envelope; validation and API errors use structured error codes/messages and a request ID.
- Business-owner endpoints must scope access to the authorized business. Never use an identifier supplied by a caller as proof of ownership.

Source: [`src/modules/auth/auth.routes.ts`](./src/modules/auth/auth.routes.ts), [`src/modules/auth/permissions.ts`](./src/modules/auth/permissions.ts), [`src/modules/business-owner/middlewares/business-ownership.middleware.ts`](./src/modules/business-owner/middlewares/business-ownership.middleware.ts), and [`frontend/src/api/client.ts`](./frontend/src/api/client.ts).

## Mounted API namespaces

All paths below are relative to `/api/v1`.

| Namespace | Mounted prefix | Main resource groups | Route source |
|---|---|---|---|
| Health | `/health` | Liveness, dependency snapshot, readiness | `src/modules/health/health.routes.ts` |
| Auth | `/auth` | Registration, email verification, login, refresh, logout, password recovery, sessions, users, permissions, audit | `src/modules/auth/auth.routes.ts` |
| Agreements | `/agreements` | Templates/versions, consent, active agreements, accept/revoke | `src/modules/agreements/agreements.module.ts` |
| Support | `/support` | Tickets and responses | `src/modules/support/support.module.ts` |
| Admin | `/admin` | Dashboard, users, businesses, investors, documents, compliance, opportunities, support and configuration governance | `src/modules/admin/admin-governance.module.ts`, auth router |
| Public | `/public` | Public directory and published business websites | `src/modules/public-website/public-website.module.ts` |
| Customer | `/customer` | Customer profiles, saved listings, enquiries/appointments, notifications and support | `src/modules/public-website/public-website.module.ts` |
| Investor | `/investor` | Investor profile/verification, discovery, watchlists, comparisons, interests, research, due diligence and paper-market functions | `src/modules/investor/investor-foundation.module.ts`, `investor-virtual-market.module.ts` |
| Business Owner | `/business-owner` | Business workspace, finance, operations, analytics, documents, AI, risk, reporting and investor relations | `src/modules/business-owner/routes/business-owner.routes.ts` |
| Documents | `/documents` | Central document upload, extraction, analysis, review, version and access operations | `src/modules/documents/documents.routes.ts` |
| Deals | `/deals` | Deal discovery, diligence, milestones, notices and bounded workflow transitions | `src/modules/deals/deals.module.ts` |
| Master AI | `/ai` | Agent discovery, planning, chat/conversations, task execution, reports, feedback and approvals | `src/modules/master-ai/routes/master-ai.routes.ts` |

Optional business-owner website, investor-relations, and intelligence-suite subrouters are mounted when the integrated auth contract is supplied.

## Key endpoint contracts

### Health

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/health` | No | Liveness plus non-secret dependency state |
| `GET` | `/api/v1/health/ready` | No | Readiness; returns 503 when MongoDB is not connected |
| `GET` | `/api/v1/health/dependencies` | No | Sanitized service dependency snapshot |

Sanitized local results are in [`docs/evidence/api-responses/local-health.json`](./docs/evidence/api-responses/local-health.json). The database name was `lbi_demo`; it was not Atlas production.

### Authentication

Representative implemented endpoints:

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | No | Create self-registerable user |
| `POST` | `/api/v1/auth/verify-email` | No | Verify email token |
| `POST` | `/api/v1/auth/resend-verification` | No | Request a verification message |
| `POST` | `/api/v1/auth/login` | No | Authenticate and create session |
| `POST` | `/api/v1/auth/refresh` | Refresh cookie/token | Rotate session tokens |
| `POST` | `/api/v1/auth/logout` | Authenticated | Revoke current session |
| `POST` | `/api/v1/auth/forgot-password` | No | Start password recovery |
| `POST` | `/api/v1/auth/reset-password` | No | Complete token-bound password reset |
| `GET` | `/api/v1/auth/me` | Authenticated | Read current user/permissions |
| `GET` | `/api/v1/auth/sessions` | Authenticated | List the caller's sessions |

The auth router also declares user governance, RBAC matrix, audit, and session revocation routes. Production email delivery is **not configured**; the current default auth email adapter is a safe no-op.

### Business Owner and financial analytics

Representative paths in `business-owner.routes.ts`:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/business-owner/businesses` | List the authenticated owner's businesses |
| `POST` | `/api/v1/business-owner/businesses` | Register a business |
| `GET` | `/api/v1/business-owner/businesses/:businessId` | Read an owned business |
| `GET` | `/api/v1/business-owner/businesses/:businessId/dashboard/overview` | Executive overview DTO, period filters and data availability |
| `GET` | `/api/v1/business-owner/businesses/:businessId/analytics/financial` | Financial analytics |
| `GET` | `/api/v1/business-owner/businesses/:businessId/analytics/revenue` | Revenue trends |
| `GET` | `/api/v1/business-owner/businesses/:businessId/analytics/expenses` | Expense analysis |
| `GET` | `/api/v1/business-owner/businesses/:businessId/analytics/cash-flow` | Cash-flow analytics |
| `GET` | `/api/v1/business-owner/businesses/:businessId/analytics/projects` | Project analytics |
| `POST` | `/api/v1/business-owner/businesses/:businessId/ai/financial-risk-assessment` | Risk assessment |
| `POST` | `/api/v1/business-owner/businesses/:businessId/ai/root-cause-analysis` | Root-cause analysis |
| `POST` | `/api/v1/business-owner/businesses/:businessId/ai/chat` | Owner-scoped AI chat |
| `GET` | `/api/v1/business-owner/businesses/:businessId/documents` | List business documents |

The overview DTO includes KPI values, period comparison, and data-availability flags; it does not promise every chart or historical series is available. Query filters are documented by the route validators and frontend `ExecutiveDashboardFilters` in [`frontend/src/api/ownerApi.ts`](./frontend/src/api/ownerApi.ts). Use the actual response's data-availability fields rather than filling missing values.

### Investor, public/customer, admin, documents, deals, Master AI

- Investor paths under `/investor` implement profile/verification, preferences, discovery, watchlist, comparison, research, due diligence, interests/messages, notifications, and a virtual paper market. Paper orders are simulations, not real-money transactions.
- Public and customer routes under `/public` and `/customer` implement public directory/website data and customer-facing saved-listing/enquiry flows.
- Admin routes under `/admin` and `/auth` implement permission-gated governance and audit operations.
- `/documents` provides centralized document operations; owner-scoped document endpoints also exist under `/business-owner/businesses/:businessId/documents`.
- `/deals` provides deal-oriented workflows; no real-money investment execution is represented.
- `/ai` exposes the Master AI orchestration surface. Exact request/response schemas are in the route validators and Master AI contracts; provider-dependent operations can be unavailable or fall back deterministically.

See each route source file in the namespace table for the exhaustive current method/path declarations; this reference intentionally highlights primary contracts rather than duplicating every handler.

## Error, retry, and availability notes

- The frontend API client applies a timeout, includes cookies, attaches access tokens, and retries some non-POST transport failures once. It does not retry POST by default.
- The server uses request IDs, centralized errors, API rate limiting, and CORS allowlisting.
- A deterministic AI fallback is not the same as a live Gemini response; output/provider state must be labeled.
- Health endpoint HTTP 200 confirms process/dependency snapshot only. It does not establish production deployment, external provider readiness, or business-data correctness.

## API verification evidence

| Check | Result | Meaning |
|---|---|---|
| `GET /api/v1/health` | HTTP 200 | Local Express health; `lbi_demo` connected; `AI_PROVIDER=none`; Gemini not configured |
| `GET /api/v1/health/ready` | HTTP 200 | Local backend readiness against `lbi_demo` |
| `GET http://localhost:3000/owner` | HTTP 200 | SPA route served; shared browser displayed an authenticated synthetic demo owner dashboard |
| Owner businesses/dashboard HTTP response capture | Not captured as a standalone sanitized response | Route and client implementation exist; do not call production/Atlas verified |
| Production endpoints | Not tested | No Render/Vercel services or production Atlas configuration exist |
