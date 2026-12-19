# LBI Team Integration Checklist & Contract Readiness (Phase 13 Update)

**Repository:** `capital-connect` (`lbi-capital-connect-backend`)  
**Current Branch:** `lasya-backend`  
**Scope:** Business Owner Backend (Phases 1–13) integration status with Srinu (Auth), Vijay Raju (Investor Backend), and Suprajah (React + TypeScript + Vite Frontend).

---

## 1. Repository & Module Availability Status

| Component | Owner | Status in `capital-connect` (`lasya-backend`) | Notes |
|---|---|---|---|
| Shared Foundation (`src/app.ts`, `src/config/`, `src/core/`, `src/routes/`) | Shared | Implemented & Verified | Includes Phase 11 security hardening (`nosqlSanitizer`, `redactLogMeta`, Helmet headers, production env fail-safe). |
| Business Owner Backend (`src/modules/business-owner/`) | Lasya | Phase 13 financial foundation accepted for Phase 14 implementation; production readiness remains unverified | Final tests: 29 files / 122 tests pass in bounded batches (unit 14/63, integration 15/59). See `LASYA_PHASE13_FINANCIAL_INTELLIGENCE_REPORT.md`. Investor HTTP contract/runtime integration remains pending. |
| Authentication & Security (`src/modules/auth/`) | Srinu | Integrated and JWT-verified locally | Active server mounts the shared JWT auth contract and protects Business Owner routes. Cross-business and 401/403 tests pass; production secrets/infrastructure still require verification. |
| Investor Backend (`src/modules/investor/`) | Vijay Raju | Not integrated on `lasya-backend` | Active tree has a README placeholder and reserved route only. A separate Investor implementation exists on `origin/srinu-backend` with different routes/data contracts; it is not connected to the active Business Owner APIs. |
| Frontend (`React + TypeScript + Vite`) | Suprajah | Not integrated on `lasya-backend` | Sibling `LBI` repo branches contain only `.gitattributes`. A separate frontend exists on `origin/srinu-backend`, matches that branch's monolith APIs, and is not wired to the active Business Owner contract. Its tests/typecheck/build pass; see final audit report. |

---

## 2. Srinu — Authentication & Security Backend Checklist

- [x] Adapt the shared auth implementation to export the active `AuthMiddlewareContract` (`src/core/types/auth-contract.ts`):
  - `authenticate`: verifies JWT (`Authorization: Bearer <token>`), sets `req.user = { userId, role, email, roles?, permissions?, sessionId? }`, returns `401` on missing/expired/invalid tokens.
  - `authorizeRoles(...roles)`: checks `req.user.role` against `['business_owner', 'investor', 'admin', 'super_admin']`, returns `403` on role mismatch.
- [x] Wire the shared auth contract into the active Business Owner router through `createIntegratedApp()`.
- [x] Mount `/api/v1/auth` router in `buildModuleRegistrations()`.
- [x] Keep test-header authentication confined to integration test helpers; application code does not trust `x-test-*` headers.
- [ ] Correct candidate production environment isolation before any deployment: its production defaults currently select `lbi_dev` and it has no `lbi_prod` database option.

---

## 3. Vijay Raju — Investor Backend Checklist

- [ ] Coordinate the Investor API contract and mount a compatible `/api/v1/investor` router in the active app. An unmerged candidate Investor module exists on `origin/srinu-backend`; it is not yet a confirmed contract for this backend.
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
- [ ] Align the separate `origin/srinu-backend` frontend paths (`/api/v1/businesses`, `/api/v1/owner`, `/api/v1/industrial`, `/api/v1/investors`) with the active `/api/v1/business-owner` contract before treating it as integrated.

---

## 5. Pre-Deployment Infrastructure Checklist

- [ ] Provision production secrets/config with `NODE_ENV=production`, Atlas `MONGODB_URI`, `MONGODB_DB_NAME=lbi_prod`, and exact HTTPS `CORS_ORIGINS`.
- [ ] Verify Atlas connectivity, replica-set transactions, and schema indexes with `autoIndex=false`.
- [ ] Replace `LocalDocumentStorageProvider` with a selected private cloud provider implementing `DocumentStorageProvider`; add authorized short-lived downloads where appropriate.
- [ ] Configure a real `EMAIL_PROVIDER` (`smtp` or `api`) implementing `NotificationDeliveryProvider`, provider idempotency, and durable retry/outbox recovery.
- [ ] Configure `AI_PROVIDER` (`openai` or `grok`) and provider API key if AI chat/insights LLM responses are enabled.
- [x] Add an optional MongoDB lease-lock helper and test concurrent acquisition/release on the isolated replica-set test database.
- [ ] Provision/verify the production `background_job_locks.lockName` unique index, register scheduled jobs, and validate lease duration against job runtime.
- [x] Upgrade Multer to 2.5.0 and verify file-size/type upload regressions.
- [ ] Integrate Srinu's real authentication module; retain fail-closed behavior until then.

## 6. Phase 12 Final Execution Status (2026-12-19)

- [x] Latest E2E test inspected and diff reviewed.
- [x] Initial complete Phase 12 run captured: 6 passed / 1 failed.
- [x] Verified E2E-4 implementation defect fixed; duplicate receipt idempotency now precedes PO status validation.
- [x] E2E-4 rerun: 1 passed, 6 skipped, exit code `0`.
- [x] Complete Phase 12 suite: 7 passed, exit code `0`.
- [x] Complete backend Vitest suite on `lbi_test`: 27 files passed, 111 tests passed, exit code `0`.
- [x] Backend typecheck: exit code `0`.
- [x] Backend production build: exit code `0`.
- [ ] Frontend typecheck/build: blocked because frontend source is unavailable in this workspace.
- [x] Production dependency audit: remediation report records `npm audit --omit=dev --json` with 0 vulnerabilities, exit code `0`; this does not establish overall production readiness.
- [ ] Real authentication module: pending integration by Srinu; test middleware is explicitly test-only and production remains fail-closed.
- [ ] Investor module: pending Vijay Raju integration.
- [ ] Frontend runtime integration: pending separate frontend repository and CORS/JWT/backend contract verification.

## 7. Business Owner–Investor Integration Preparation (2026-12-19)

- [x] Added opt-in safe business profile, financial summary, and eligible-document disclosure/read surfaces on the Business Owner side.
- [x] Primary-owner-only disclosure routes use strict validation and existing audit logging.
- [x] Targeted disclosure/security/E2E run: 3 files / 16 tests passed, exit code `0`.
- [x] Suite at the integration-preparation checkpoint: 24 files / 92 tests passed on `lbi_test` using `--pool=vmForks --maxWorkers=1`, exit code `0`; the later Phase 12 run is recorded in section 6.
- [x] Backend typecheck and production build passed, exit code `0` each.
- [ ] Investor endpoints, funding requirements, inquiries, notifications, and status contracts: pending Vijay's API contract; none were invented.
- [ ] Real JWT integration: pending Srinu's module; application remains fail-closed and test-only auth is not JWT evidence.
- [ ] Production runtime integration: blocked until auth and Investor contracts are available.

## 8. Frontend–Business Owner API Integration Preparation (2026-12-19)

- [x] Inspected the sibling frontend repository and available branches; all tracked branch trees contain only `.gitattributes`.
- [x] Also inspected the unmerged `origin/srinu-backend` tree; it contains a separate frontend/API system, not an integration into `lasya-backend`.
- [x] Mapped all 17 requested feature areas to verified Business Owner routes in `LBI-FRONTEND-BUSINESS-OWNER-API-MAPPING.md`.
- [x] Reviewed response envelopes, validation status mapping, creation statuses, pagination limits, financial formats, and file transfer behavior; no verified backend defect warranted a behavior change.
- [x] Backend Phase 12 E2E rerun: 1 file / 7 tests passed on `lbi_test`, exit code `0` (not browser-level frontend coverage).
- [ ] Frontend API service/screen wiring and browser E2E against the active Business Owner APIs: blocked until a compatible frontend source/branch is agreed and integrated.
- [ ] Browser validation of the 12 requested end-to-end flows: blocked until frontend source and real auth are available.

## 9. Infrastructure Readiness (Task 5)

- [x] Reviewed environment/database, storage/uploads, email, scheduler, health, logging, shutdown, build/start configuration, and existing infrastructure documentation.
- [x] Added production database/CORS validation and bounded retry for transient initial MongoDB connection failures.
- [x] Multer 2.5.0 migration and oversized-file regression verified.
- [x] In-app notification persistence is isolated from email failures; three attempts share an idempotency key and delivery status is recorded.
- [x] Added MongoDB lease-lock code with unique-index verification and an integration concurrency/failure-release test.
- [x] `npm run typecheck`: exit 0; `npm run build`: exit 0.
- [x] Active branch: 13 unit files / 57 tests passed and 13 integration files / 48 tests passed on `lbi_test`; Phase 12 E2E 7/7 passed.
- [x] Active branch: backend typecheck/build passed, exit 0; `npm audit --json` and `npm audit --omit=dev --json` both reported 0 advisories, exit 0.
- [x] Separate candidate branch: frontend 6 files / 14 tests passed, frontend typecheck/build passed. Candidate backend typecheck/build passed; full tests incomplete (3 suites timed out, 38 passed / 11 skipped) and full dependency audit reported 2 critical + 1 moderate dev advisories.
- [ ] Live Atlas configuration/connectivity, replica-set transaction support, and production index migrations: blocked; no credentials or deployment access available.
- [ ] Cloud storage adapter/credentials and configured email provider/durable outbox: pending provider selection and credentials.
- [ ] Multi-instance production scheduler operation: not established; scheduler is not wired to run automatically and production index is not deployed.
- [ ] Production readiness: **not established**. Real auth/RBAC remains pending and external infrastructure has not been verified.

See `LBI-INFRASTRUCTURE-AUDIT.md` and `LBI-INFRASTRUCTURE-IMPLEMENTATION-REPORT.md` for detailed findings, test results, and blockers.

## 10. Final System Integration Audit (2026-12-19)

- [x] Inspected current and remote branch refs without switching or overwriting the active worktree.
- [x] Corrected the Phase 3 disclosure integration fixture that reused a unique PAN; targeted test passed 5/5, and the full integration set passed 48/48 after the correction.
- [ ] **Final decision: NOT READY.** The active app remains fail-closed without integrated JWT auth; Investor and frontend systems are on a separate unmerged branch with incompatible API contracts; production database/storage/email/backup and deployment setup are unverified.
- [ ] Candidate branch production isolation is unsafe until it defaults/validates `lbi_prod`; do not deploy it as-is.

See `LBI-FINAL-SYSTEM-INTEGRATION-REPORT.md`, `LBI-PRODUCTION-READINESS-CHECKLIST.md`, and `LBI-REMAINING-ISSUES-AND-OWNERS.md`.

## 11. Phase 13 Financial Intelligence Foundation (2026-12-19)

- [x] Verified active JWT auth mounting, Business Owner route protection, business-access middleware, 401/403 behavior, and cross-business denial.
- [x] Verified reconciliation is read-only and trial balance detects per-transaction imbalance in addition to aggregate differences.
- [x] Added reusable ledger-backed receivable/payable balances with business, currency, cutoff, duplicate-ID, and configuration-availability handling; no HTTP endpoint was added.
- [x] Excluded missing/mismatched account lines from categorized P&L totals and exposed incomplete-data indicators.
- [x] Applied the same account-mapping validation and completeness indicators to financial summary/overview responses.
- [x] Validated ledger account types against the business chart in P&L, summary, balance-sheet retained earnings, dashboard series, and BI balance trends.
- [x] Net cash-equivalent legs per transaction so internal account transfers do not inflate cash inflows/outflows.
- [x] Reported uncertain cash movements as unclassified instead of defaulting them to operating activity.
- [x] Replaced the potentially double-counted combined obligation amount with an explicit unavailable value until source records can be linked.
- [x] Aligned month/quarter comparisons to the equivalent prior period; kept full-FY comparisons on the prior FY.
- [x] Final typecheck and production build passed. Unit suites: 14 files / 63 tests passed. Integration suites: 15 files / 59 tests passed across two bounded batches. A concurrent fork-worker exit and successful isolated retries are documented in the Phase 13 report.

## 12. Funding Requirements & Financial Disclosure Follow-up

- [x] Added Business Owner funding drafts, updates, history, submission, cancellation, and admin-only review/open/close transitions; business ownership is checked in route middleware and service queries.
- [x] Stored request amounts as `Decimal128` after decimal-string validation and exact integer-paise conversion.
- [x] Recorded funding creation, draft updates, submission, cancellation, and status changes through the existing audit log in the same transaction when supported.
- [x] Added primary-owner-only paginated disclosure history; existing financial-summary and per-document permissions remain opt-in and revocable.
- [x] Added an in-process Investor read helper limited to OPEN requests for active, approved, profile-discoverable businesses.
- [x] Focused verification: 2 integration files / 9 tests passed; typecheck, production build, and `git diff --check` passed.
- [ ] Vijay's Investor HTTP routes/auth contract and frontend integration remain pending; the helper is not a mounted Investor endpoint.
- [x] Final Phase 13 QA acceptance supports proceeding to Phase 14 implementation; this is not production-readiness approval.
- [ ] Production identity secrets and external database, storage, email, scheduler, and deployment readiness remain unverified.

See `LASYA_PHASE13_FINANCIAL_INTELLIGENCE_REPORT.md` for methodology, API response changes, test results, and remaining data limitations.
