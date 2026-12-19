# LBI Business Owner Backend — Security Audit & Hardening Report (Phase 11)

**Date:** 2026-12-19  
**Scope:** Business Owner Backend (`src/modules/business-owner/`) & shared Express/core security middleware (`src/app.ts`, `src/config/env.ts`, `src/core/middlewares/`, `src/core/utils/logger.ts`) in `capital-connect` (`lasya-backend`).  
**Database Isolation:** All automated security and performance checks executed strictly against `lbi_test` (`MongoMemoryReplSet`); `lbi_dev` and `lbi_demo` were not touched.

---

## 1. Executive Summary

Phase 11 audited and hardened the Phase 2–10 Business Owner Backend across authentication integration, multi-tenant isolation, financial/inventory data integrity, API input sanitization, file/document upload safety, database indexing, logging redaction, and dependency vulnerabilities.

All Phase 2–10 capabilities were preserved without rewriting working modules or creating competing authentication/RBAC implementations.

---

## 2. Vulnerabilities & Gaps Identified and Fixes Implemented

| ID | Severity | Area | Finding | Fix Implemented |
|----|----------|------|---------|-----------------|
| SEC-01 | High | API Input / NoSQL Injection | Express JSON body, query parameters, and route params lacked recursive MongoDB `$` operator and prototype-pollution (`__proto__`, `constructor`, `prototype`) rejection. | Added `src/core/middlewares/nosqlSanitizer.ts` and mounted it globally in `src/app.ts` after body parsing; rejects unsafe keys with HTTP `400 NOSQL_INJECTION_BLOCKED`. |
| SEC-02 | High | Logging / Secret Redaction | `src/core/utils/logger.ts` serialized `meta` objects unredacted, risking exposure of `authorization`, `password`, `token`, `secret`, `apiKey`, `MONGODB_URI`, Bearer JWTs, or `sk-`/`xai-` credentials if passed in error metadata. | Implemented recursive `redactLogMeta()` in `src/core/utils/logger.ts` redacting sensitive keys and regex credential patterns (`Bearer`, `sk-`, `xai-`, MongoDB URI user:pass). |
| SEC-03 | Medium | Document Upload Validation | `document-upload.middleware.ts` checked MIME type and `document.service.ts` checked magic bytes, but did not enforce filename extension matching, null-byte/path-separator blocking, or filename normalization. | Added `validateAndNormalizeDocumentFilename()` in `document-upload.middleware.ts` and enforced it in both `multer.fileFilter` and `uploadBusinessDocument()` (`UNSUPPORTED_FILE_EXTENSION`, `INVALID_FILE_NAME`). |
| SEC-04 | Medium | Environment Fail-Safe | `src/config/env.ts` allowed `NODE_ENV=production` to start without `MONGODB_URI` or with `MONGODB_DB_NAME` set to `lbi_test` / `lbi_demo`. | Hardened `envSchema.superRefine` in `src/config/env.ts` to require `MONGODB_URI` in production and reject `lbi_test` / `lbi_demo`. |
| SEC-05 | Medium | HTTP Security Headers & Error Logs | `helmet()` used defaults without explicit `frameguard: deny` and `referrerPolicy: no-referrer`; `errorHandler.ts` logged raw `req.originalUrl` (including query string) and stack traces regardless of env. | Configured explicit `helmet` headers in `src/app.ts`; stripped query strings from `req.originalUrl` in `errorHandler.ts` and suppressed stack traces in `production`. |
| PERF-01 | Low | Database Indexing | `RevenueRecordModel` and `ExpenseRecordModel` lacked `{ businessId, status, revenueDate/expenseDate }` compound indexes for `status: 'posted'` analytics/statement scans. | Added `{ businessId: 1, status: 1, revenueDate: -1 }` and `{ businessId: 1, status: 1, expenseDate: -1 }` compound indexes. |

---

## 3. Authentication & Authorization Integration Contract (Srinu)

- **Current State:** `src/modules/auth` is owned by Srinu and is not yet integrated into `capital-connect`.
- **Fail-Closed Behavior:** `createBusinessOwnerRouter` defaults to `createFailClosedAuthContract()` (`503 AUTH_DEPENDENCY_MISSING`), never trusting test headers (`x-test-user-id`, `x-test-user-role`) in application code.
- **Integration Contract (`AuthMiddlewareContract`):**
  - `authenticate`: verifies JWT, populates `req.user = { userId, role, email }`, fails closed with `401`.
  - `authorizeRoles(...roles)`: enforces RBAC (`business_owner`, `admin`, `super_admin`), blocking `investor` and other unauthorized roles with `403`.
  - `requireBusinessAccess`: verifies `businessId` ownership (`business.ownerId === req.user.userId`) or active authorized representative permissions on every business-scoped route.

---

## 4. Multi-Tenant, Financial & Inventory Integrity Findings

- **Multi-Tenant Isolation:** Verified via automated cross-business IDOR tests across business profiles, documents, PDF reports, notifications, ledger transactions, inventory, projects, and AI endpoints (`403 CROSS_BUSINESS_ACCESS_DENIED` or `404` for cross-business resource IDs).
- **Financial Integrity:** Double-entry `LedgerTransactionModel` pre-validate hooks, `BigInt` minor-unit arithmetic (`money.util.ts`), `Decimal128` persistence, immutable posted entries with reversal-only corrections, idempotency keys, and closed financial period guards remain intact.
- **Inventory & Concurrency Integrity:** Optimistic concurrency (`version` + atomic MongoDB transactions) prevents negative stock under concurrent stock-out requests (`Promise.all`), blocks duplicate GRNs/supplier payments, and enforces reminder sweep idempotency (`dedupeKey`).

---

## 5. Dependency Security Audit (`npm audit --json`)

`npm audit --json` exited with code `1` reporting **8 advisories** across **309** dependencies (**6 critical, 1 high, 1 moderate**). Uncontrolled major-version upgrades were **not** performed per Phase 11 rules:

| Package | Scope | Severity | Advisory / Issue | Upgrade Path |
|---------|-------|----------|------------------|--------------|
| `mongoose` (`^8.9.0`) | Production | Critical | Transitive `mongodb` driver advisories (`GHSA-qmhq-mh7j-xr7c`, `GHSA-77w5-j825-v4qm`, `GHSA-c5cf-gf4q-92vj`) | Major upgrade to `mongoose@9.x` (requires regression testing) |
| `zod` (`^3.24.1`) | Production | High | `GHSA-mrhx-c7xc-m3w5` | Major upgrade to `zod@4.x` (requires schema API migration) |
| `multer` (`^1.4.5-lts.1`) | Production | Deprecation | `multer@1.x` deprecated upstream | Major migration to `multer@2.x` |
| `vitest` (`^3.0.5`) / `mongodb-memory-server` (`^10.1.4`) | Dev-only | Critical | `@vitest/mocker` / `tinypool` / dev `mongodb` driver | Dev-only; upgrade when updating toolchain |

---

## 6. Performance & Index Verification

Verified in `tests/integration/business-owner/phase11-performance.integration.test.ts` on `lbi_test`:
- Bounded workload (15 revenue records, 15 expense records, 10 inventory items + stock-in movements, 25 notifications) executed concurrently across Dashboard Overview, P&L Statement, Paginated Ledger, Inventory Stock Summary, Production Analytics, Notifications, and PDF Report Generation within `< 5000ms` per endpoint.
- MongoDB `.explain('executionStats')` confirmed `IXSCAN` index usage on `LedgerTransactionModel`, `RevenueRecordModel`, `ExpenseRecordModel`, `StockMovementModel`, and `NotificationModel`.

---

## 7. Remaining Infrastructure Dependencies & Production Blockers

1. **Srinu's Auth Module (`src/modules/auth`):** Real JWT/RBAC middleware must be wired into `createApiRouter({ auth })`.
2. **Production Secrets & MongoDB Atlas:** `.env` with `MONGODB_URI`, `MONGODB_DB_NAME=lbi_prod`, and `CORS_ORIGINS` must be provisioned securely in deployment secrets.
3. **Cloud Document/Report Storage:** `LocalDocumentStorageProvider` stores files on local disk; production multi-instance deployment requires an S3/GCS `DocumentStorageProvider` implementation.
4. **Email Delivery Provider:** `UnconfiguredEmailDeliveryProvider` is active (`EMAIL_PROVIDER=none`); SMTP/API provider credentials are required for external email delivery.
5. **Distributed Scheduler Locking:** `reminder-scheduler.service.ts` is idempotent via DB `dedupeKey`, but multi-instance cron triggers require an external distributed lock or dedicated job queue.
6. **Major Dependency Upgrades:** `mongoose@9.x`, `zod@4.x`, and `multer@2.x` remain scheduled major migrations.
