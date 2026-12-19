# LBI Team Integration Checklist & Contract Readiness (Phase 12)

**Repository:** `capital-connect` (`lbi-capital-connect-backend`)  
**Current Branch:** `lasya-backend`  
**Scope:** Business Owner Backend (Phases 1–12) ready for integration with Srinu (Auth), Vijay Raju (Investor Backend), and Suprajah (React + TypeScript + Vite Frontend).

---

## 1. Repository & Module Availability Status

| Component | Owner | Status in `capital-connect` (`lasya-backend`) | Notes |
|---|---|---|---|
| Shared Foundation (`src/app.ts`, `src/config/`, `src/core/`, `src/routes/`) | Shared | Implemented & Verified | Includes Phase 11 security hardening (`nosqlSanitizer`, `redactLogMeta`, Helmet headers, production env fail-safe). |
| Business Owner Backend (`src/modules/business-owner/`) | Lasya | Phase 12 backend verification complete | `23` Vitest suites and `87` tests pass on `lbi_test`; frontend and cross-team runtime integration remain separate blockers. |
| Authentication & Security (`src/modules/auth/`) | Srinu | Pending (`README.md` only on `lasya-backend`) | Remote branch `origin/srinu-backend` exists; not yet merged into `lasya-backend`. Fail-closed `503 AUTH_DEPENDENCY_MISSING` active. |
| Investor Backend (`src/modules/investor/`) | Vijay Raju | Pending (`README.md` only) | Route slot `/api/v1/investor` reserved in `src/routes/index.ts`. |
| Frontend (`React + TypeScript + Vite`) | Suprajah | Source unavailable in this workspace | No frontend source, JSX/TSX entrypoint, Vite config, or frontend package manifest was found; frontend typecheck/build could not run. API contract coverage is backend integration-tested. |

---

## 2. Srinu — Authentication & Security Backend Checklist

- [ ] Merge/implement `src/modules/auth` exporting an `AuthMiddlewareContract` (`src/core/types/auth-contract.ts`):
  - `authenticate`: verifies JWT (`Authorization: Bearer <token>`), sets `req.user = { userId, role, email, roles?, permissions?, sessionId? }`, returns `401` on missing/expired/invalid tokens.
  - `authorizeRoles(...roles)`: checks `req.user.role` against `['business_owner', 'investor', 'admin', 'super_admin']`, returns `403` on role mismatch.
- [ ] Wire `auth` into `createApiRouter({ auth })` in `src/routes/index.ts`.
- [ ] Mount `/api/v1/auth` router in `buildModuleRegistrations()`.
- [ ] Never accept or trust test headers (`x-test-user-id`, `x-test-user-role`) in production or application code.

---

## 3. Vijay Raju — Investor Backend Checklist

- [ ] Mount `/api/v1/investor` router in `src/routes/index.ts` without modifying `src/modules/business-owner/*` or `businesses` write ownership.
- [ ] Consume read-only business financial summaries via `businessFinancialReadService.getApprovedBusinessFinancialSummary()` (`BusinessFinancialSummaryContract` in `src/core/types/financial-contract.ts`).
- [ ] Use `AuthMiddlewareContract` with `authorizeRoles('investor')` so `investor` tokens cannot access `/api/v1/business-owner/*` (`403 FORBIDDEN_ROLE`) and `business_owner` tokens cannot access investor-only routes.
- [ ] Preserve standard `{ success, data, meta, error, requestId }` response envelope (`src/core/utils/response.ts`).

---

## 4. Suprajah — React + TypeScript + Vite Frontend Checklist

- [ ] **Base URL & Environment:** Configure `VITE_API_BASE_URL` pointing to `/api/v1` (e.g., `http://localhost:5000/api/v1` in local dev); never hardcode production URLs or secrets.
- [ ] **Centralized API Client:**
  - Attach `Authorization: Bearer <jwt>` from secure memory/session management (never store JWTs in insecure long-lived plaintext if avoidable; never send `x-test-*` headers).
  - Support `AbortController` signal for request cancellation on unmount/filter changes.
  - Parse standard envelope `{ success: boolean, data?, meta?, error?: { code, message, details? }, requestId? }`.
  - Handle `401` (expired/missing session -> redirect to login), `403` (role/ownership denied), `422` (field validation errors), `429` (AI rate limit), and `503` (`AUTH_DEPENDENCY_MISSING` / `AI_PROVIDER_UNCONFIGURED` unavailable state).
- [ ] **File Uploads (`multipart/form-data`):**
  - Upload documents via `POST /api/v1/business-owner/businesses/:businessId/documents` using `FormData` with field name `file` and allowed extensions/MIME types (`.pdf`, `.jpg`/`.jpeg`, `.png`, `.webp`, max `5MB` default).
- [ ] **PDF Downloads:**
  - Generate via `POST /api/v1/business-owner/businesses/:businessId/reports/generate`, then fetch binary stream via `GET .../reports/:reportId/download` with `responseType: 'blob'` and `Authorization` header.
- [ ] **Data Integrity & Honest UI States:**
  - Send monetary values as decimal strings (e.g., `"120000.00"`), never floats.
  - Render `null` BI/financial ratios as `"N/A"` / unavailable (never `0%` or fabricated numbers).
  - Use backend pagination (`page`, `limit <= 100`) and Indian Financial Year (`FY2026-27`, April–March) filters.

---

## 5. Pre-Deployment Infrastructure Checklist

- [ ] Provision `.env` with `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB_NAME=lbi_prod`, and `CORS_ORIGINS`.
- [ ] Replace `LocalDocumentStorageProvider` with cloud storage (`S3`/`GCS`) implementing `DocumentStorageProvider`.
- [ ] Configure `EMAIL_PROVIDER` (`smtp` or `api`) implementing `NotificationDeliveryProvider`.
- [ ] Configure `AI_PROVIDER` (`openai` or `grok`) and provider API key if AI chat/insights LLM responses are enabled.
- [ ] Add distributed locking / job queue for multi-instance scheduled reminders.

## 6. Phase 12 Final Execution Status (2026-12-19)

- [x] Latest E2E test inspected and diff reviewed.
- [x] Initial complete Phase 12 run captured: 6 passed / 1 failed.
- [x] Verified E2E-4 implementation defect fixed; duplicate receipt idempotency now precedes PO status validation.
- [x] E2E-4 rerun: 1 passed, 6 skipped, exit code `0`.
- [x] Complete Phase 12 suite: 7 passed, exit code `0`.
- [x] Complete backend Vitest suite on `lbi_test`: 23 files passed, 87 tests passed, exit code `0`.
- [x] Backend typecheck: exit code `0`.
- [x] Backend production build: exit code `0`.
- [ ] Frontend typecheck/build: blocked because frontend source is unavailable in this workspace.
- [ ] Production-readiness gate: blocked by unresolved production advisories (`2` critical, `1` high). `npm audit --omit=dev` exits `1`.
- [ ] Real authentication module: pending integration by Srinu; test middleware is explicitly test-only and production remains fail-closed.
- [ ] Investor module: pending Vijay Raju integration.
- [ ] Frontend runtime integration: pending separate frontend repository and CORS/JWT/backend contract verification.
