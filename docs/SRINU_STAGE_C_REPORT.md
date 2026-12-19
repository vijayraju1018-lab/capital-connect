# LBI — Stage C Implementation Report: Central Document Management, Versioning & Secure Storage Hardening

**Project:** LBI – Local Business Investor  
**Branch:** `feature/srinu-master-ai` (`main` untouched; no commits, merges, or pushes performed)  
**Date:** 2026-12-19  
**Stage C Verdict:** **PASS**

---

## 1. Architecture Before & After

### Before Stage C
- Business Owner documents lived exclusively behind `/api/v1/business-owner/businesses/:businessId/documents/*` (`BusinessDocumentRecordModel`, `business_documents`), while deal documents lived as embedded metadata inside `deals.documents[]` without private binary storage.
- `uploadBusinessDocument()` incremented `version` via non-atomic `findOne` → `save` → `create`, exposing concurrent uploads to version-number race conditions.
- `downloadBusinessDocument()` read stored buffers without re-verifying SHA-256 integrity on read, and no sandboxed inline preview endpoint existed.
- `deleteBusinessDocument()` physically unlinked files from disk instead of offering non-destructive archival that preserves historical versions.

### After Stage C
- Introduced a centralized, reusable **Document Management module** (`src/modules/documents/`) mounted at **`/api/v1/documents`** while keeping 100% of Lasya's `/api/v1/business-owner/businesses/:businessId/documents/*` and Vijay's `/api/v1/deals/*` contracts intact and backward-compatible.
- Reused the canonical `BusinessDocumentRecordModel` (`business_documents` collection) with strictly additive fields (`logicalDocumentId`, `documentScope`, `dealId`, `accessClassification`, `changeSummary`, `archivedAt`, `archivedBy`, `archiveReason`) — zero duplicate or conflicting business document models created.
- Added atomic concurrency-safe version allocation (`document_version_counters` + unique sparse index `{ logicalDocumentId: 1, version: 1 }`), constant-time SHA-256 integrity verification on every binary read, hardened path-traversal guards, sandboxed inline preview headers, non-destructive archival, and full security audit logging.

---

## 2. Files Created & Modified

### Created
- `src/modules/documents/document-version-counter.model.ts` — Atomic `DocumentVersionCounterModel` (`document_version_counters`) & `allocateNextDocumentVersion()`.
- `src/modules/documents/document-storage.security.ts` — Constant-time SHA-256 verification (`verifyDocumentBufferIntegrity`, `assertDocumentIntegrityOrThrow`), inline preview MIME allowlist, and hardened download/preview header builder (`applySecureDocumentHeaders`).
- `src/modules/documents/central-document.service.ts` — Unified upload, atomic new-version upload, role-scoped listing, sanitized metadata retrieval, version history, SHA-256 verified binary download/preview, non-destructive archival, and security audit logging.
- `src/modules/documents/documents.routes.ts` — Express router for `/api/v1/documents`.
- `src/modules/documents/index.ts` — Module barrel exports.
- `tests/integration/documents/stage-c-central-documents.integration.test.ts` — Comprehensive 16-case Stage C security, concurrency, integrity, archival, and cross-tenant isolation integration test.
- `docs/SRINU_STAGE_C_REPORT.md` — This report.

### Modified
- `src/modules/business-owner/models/business-document.model.ts` — Additive schema fields (`logicalDocumentId`, `documentScope`, `dealId`, `accessClassification`, `changeSummary`, `archivedAt`, `archivedBy`, `archiveReason`) and additive indexes.
- `src/modules/business-owner/storage/local-document-storage.ts` — Hardened `resolveSafePath()` against null bytes, URL-encoded traversal (`%2e`, `%2f`, `%5c`), Windows drive letters (`C:\`), and UNC paths (`\\`).
- `src/modules/business-owner/services/document.service.ts` — Integrated `allocateNextDocumentVersion()` + `logicalDocumentId` into `uploadBusinessDocument()` and `assertDocumentIntegrityOrThrow()` into `downloadBusinessDocument()`.
- `src/routes/index.ts` — Mounted `/api/v1/documents` via `createDocumentsRouter()`.

### Frontend Impact
- Zero frontend files modified in Stage C (all existing frontend contracts remain 100% compatible; portal UI work remains scoped to Stage J).

---

## 3. API Endpoints Implemented (`/api/v1/documents`)

All endpoints require valid JWT authentication (`createAuthenticateMiddleware`) and enforce document-level authorization.

| Method & Path | Purpose | Security & Headers |
|---|---|---|
| `POST /api/v1/documents` | Upload a new `BUSINESS` or `DEAL` document (`multipart/form-data`, field `file`) | MIME + extension + magic-byte validation, size limit, ownership/participant check, SHA-256 computed, no `storageKey` in response |
| `GET /api/v1/documents` | List authorized documents (`businessId`, `dealId`, `scope`, `documentType`, `includeArchived`, `page`, `limit`) | Query-level role & tenant isolation (Owner own, Investor disclosed/participant deals, Admin all, Customer `PUBLIC_APPROVED` only) |
| `GET /api/v1/documents/:id` | Retrieve sanitized metadata for one document | Document-level access check; omits `storageKey` & filesystem path |
| `GET /api/v1/documents/:id/versions` | Retrieve full version history (`version DESC`) for a logical document | Includes superseded & archived versions for authorized callers |
| `POST /api/v1/documents/:id/versions` | Upload next version (`changeSummary` required, field `file`) | Atomic version allocation (`$inc` + unique index); preserves all prior versions and files |
| `GET /api/v1/documents/:id/download` | Download binary file (optional `?version=N` for historical version) | Re-verifies SHA-256 before streaming; `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `X-Document-SHA256`, `Cache-Control: private, no-store` |
| `GET /api/v1/documents/:id/preview` | Sandboxed inline preview (optional `?version=N`) | Re-verifies SHA-256; `inline` only for PDF/JPEG/PNG/WEBP + `Content-Security-Policy: default-src 'none'; sandbox; ...`, `X-Frame-Options: DENY` |
| `POST /api/v1/documents/:id/archive` | Non-destructive archival (`reason` required) | Marks archived & inactive while preserving historical DB records and stored files intact |

---

## 4. Database Schema Changes (Strictly Additive)

1. **Extended Collection `business_documents` (`BusinessDocumentRecordModel`):**
   - Added optional/defaulted fields: `logicalDocumentId`, `documentScope` (default `'BUSINESS'`), `dealId`, `accessClassification` (default `'OWNER_PRIVATE'`), `changeSummary`, `archivedAt`, `archivedBy`, `archiveReason`.
   - Added indexes:
     - `{ logicalDocumentId: 1, version: 1 }` (`unique: true, sparse: true`) — engine-level duplicate-version prevention.
     - `{ dealId: 1, isActive: 1, createdAt: -1 }` — fast deal-document queries.
     - `{ 'fileMetadata.sha256Checksum': 1, businessId: 1 }` — integrity & future duplicate-detection lookup.
   - **Migration Safety:** Zero destructive changes; existing documents without `logicalDocumentId` backfill lazily via `resolveLogicalDocumentId()`.
2. **New Collection `document_version_counters` (`DocumentVersionCounterModel`):**
   - `{ logicalDocumentId (unique), currentVersion, updatedAt }` — lightweight atomic counter guaranteeing strictly monotonic version numbers across both standalone MongoDB and replica sets.

---

## 5. Storage Security Improvements

- Private storage outside static routes with UUID filenames (`LocalDocumentStorageProvider`).
- Raw `storageKey`, `storedFileName`, and disk paths are **never returned** in `/api/v1/documents` DTOs.
- Hardened `resolveSafePath()` rejects `..`, `\0`, `%2e/%2f/%5c`, drive letters (`C:`), and UNC prefixes (`\\`).
- Upload pipeline validates MIME allowlist, extension-to-MIME match, filename traversal characters, configurable file size (`MAX_DOCUMENT_SIZE_MB`), and binary magic-byte signatures (`verifyFileMagicBytes`).
- Every download and preview recomputes SHA-256 in constant time (`crypto.timingSafeEqual`); corrupted or tampered blobs fail closed with HTTP `500 DOCUMENT_INTEGRITY_FAILED` and emit a `SecurityEvent` alert.
- Inline preview is restricted exclusively to `application/pdf`, `image/jpeg`, `image/png`, and `image/webp` with `Content-Security-Policy` sandboxing, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: private, no-store`.

---

## 6. Version-Management Implementation

- Logical documents share a stable `logicalDocumentId` across all versions.
- `allocateNextDocumentVersion()` performs an atomic MongoDB `findOneAndUpdate(..., { $inc: { currentVersion: 1 } }, { upsert: true, returnDocument: 'after' })` backed by the unique `{ logicalDocumentId: 1, version: 1 }` index.
- Under 5 simultaneous `Promise.all` version uploads in automated testing, MongoDB allocated unique sequential versions `[3, 4, 5, 6, 7]` with zero conflicts, preserved every historical file on disk, and kept `GET /api/v1/documents/:id/download?version=1` serving exact original v1 bytes.
- Archival (`POST /api/v1/documents/:id/archive`) hides documents from default active listings while retaining all version rows and underlying storage blobs intact.

---

## 7. Authorization & Audit Coverage

- **Authorization Matrix:**
  - `BUSINESS_OWNER`: Own business documents & deals where `deal.ownerId === userId`.
  - `INVESTOR`: Verified + investor-disclosed business documents & deals where `deal.investorUserId === userId`.
  - `ADMIN` / Governance roles: Full audited access across business & deal documents.
  - `CUSTOMER`: Strictly `PUBLIC_APPROVED` documents on approved businesses only; blocked (`403`) on all private business & deal documents.
- **Security Audit Events Persisted (`SecurityEventModel` + `BusinessAuditLogModel`):**
  - `DOCUMENT_UPLOADED`
  - `DOCUMENT_VERSION_CREATED`
  - `DOCUMENT_DOWNLOADED`
  - `DOCUMENT_PREVIEWED`
  - `DOCUMENT_ARCHIVED`
  - `DOCUMENT_ACCESS_DENIED` (`outcome: 'BLOCKED'`)
  - `DOCUMENT_INTEGRITY_FAILED` (`outcome: 'FAILURE'`)

---

## 8. Tests & Build Verification Results

All commands executed live on `feature/srinu-master-ai` using isolated `lbi_test` (`mongodb-memory-server` 7.0.14) and temporary OS temp directories (cleaned up in `afterAll`):

| Check | Command | Result | Details |
|---|---|---|---|
| Backend Typecheck | `npm.cmd run typecheck` | **PASS** | `tsc --noEmit` exit `0` |
| Backend Production Build | `npm.cmd run build` | **PASS** | `tsc -p tsconfig.json` exit `0` |
| Stage C 16-Case Suite + Platform Regressions | `npx.cmd vitest run tests/integration/documents/stage-c-central-documents.integration.test.ts tests/integration/business-owner/business-owner.integration.test.ts tests/integration/combined-srinu-lasya.integration.test.ts tests/integration/consolidated-platform.integration.test.ts tests/integration/vijay-investor-workflow.integration.test.ts tests/integration/hackathon-phase2-r1-r4.integration.test.ts` | **PASS** | **6 passed (6) test files**, **11 passed (11) tests** in `65.49s` — verified all 16 Stage C requirements (upload, unauthorized upload `403`, download, unauthorized download `403`, SHA-256 match, corrupted blob `500 DOCUMENT_INTEGRITY_FAILED`, invalid MIME & magic bytes `400`, path traversal blocked at validator/HTTP/storage, sandboxed preview headers, sequential v2, 5-way concurrent uploads `[3..7]`, historical v1 download, non-destructive archival, Lasya business-doc interop, Deal doc interop, cross-business & cross-investor isolation) |

---

## 9. Remaining Limitations (Intentionally Scoped to Subsequent Stages)

1. **Admin Review Route Upgrade (Stage D):** Existing `GET /api/v1/admin/documents/business/:documentId/download` and `POST /api/v1/admin/documents/business/:documentId/review` (`REQUIRES_RESUBMISSION`, per-document `reviewHistory[]`, binary streaming) remain untouched in Stage C and are scheduled for Stage D.
2. **Legacy Deal Document Metadata Migration (Stage E):** `POST /api/v1/deals/:dealId/documents` in `deals.module.ts` remains backward-compatible and will be wired to the central binary storage pipeline in Stage E.
3. **Cloud Object Storage Adapter:** `DocumentStorageProvider` interface is ready for S3/GCS/R2 drop-in; local filesystem storage remains the active development/test provider until cloud credentials are configured.

---

## 10. Git Branch & Working-Tree Status

- **Current Branch:** `feature/srinu-master-ai` (`main` untouched at `16940bb`; no commits, merges, or pushes performed).
- **Database Safety:** Zero records touched in `lbi_dev` or `lbi_demo`; all tests executed on isolated ephemeral `lbi_test`.

---

## 11. Explicit Stage C Verdict

**STAGE C STATUS: PASS**

*Stopping strictly after Stage C as instructed. Ready for Srinu's review and approval before starting Stage D (Owner Document Submission & Admin Document Review Lifecycle).*
