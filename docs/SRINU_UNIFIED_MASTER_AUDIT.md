# LBI — Srinu Unified Master AI & Document Intelligence Audit (Stage A)

**Project:** LBI – Local Business Investor ("One Platform. Every Local Business. More Opportunities.")  
**Author / Owner:** Srinu (Master AI Lead, Risk Intelligence Lead, Absorbed Document Management & Document Intelligence Architect, Integration Lead)  
**Branch Audited:** `feature/srinu-master-ai` (based on `integration/lbi-unified-frontend` commit `930f11a`; `main` untouched)  
**Date:** 2026-12-19  
**Audit Scope:** Full read-only inspection of repository state, Master AI Phases 1–5, R2 Risk Engine, R3 Deals, Sahithi's absorbed Document Management / Document Intelligence scope, storage & PDF utilities, Admin/Owner/Investor/Customer portals, RBAC, audit logging, and test baseline.

---

## 1. Repository & Git Baseline

- **Current Branch:** `feature/srinu-master-ai` (uncommitted Phase 1–5 Master AI + HackWithAditya Phase 2 R2/R3 work preserved; `main` remains at `16940bb`).
- **Team Branches Audited:**
  - **Lasya (`origin/lasya-backend`, `93eae51`):** Merged and authoritative under `src/modules/business-owner/`.
  - **Vijay (`origin/vijay-backend`, `94c9e1d`):** Merged and authoritative under `src/modules/investor/`.
  - **Supraja (`origin/suprajah-auth`, `16940bb`):** Initial commit only on remote; Stitch UI is integrated under `frontend/` and shared Auth/RBAC/Audit is authoritative under `src/modules/auth/` and `src/modules/admin/`.
  - **Sahithi:** Unavailable; no remote branch exists. All document management, document intelligence, versioning, admin document review, deal document storage, and term-sheet responsibilities are absorbed by Srinu per directive.
- **Verified Automated Test Baseline (Executed on Isolated `lbi_test`):**
  - Backend: `tsc --noEmit` PASS, `tsc -p tsconfig.json` PASS, **34/34 test files / 109/109 tests PASS**.
  - Frontend: `tsc -b --noEmit` PASS, `eslint .` PASS, **9/9 test files / 21/21 tests PASS**, `vite build` PASS.
  - Playwright Live E2E: Pending restart of live `:5000`/`:3000` dev daemons with the latest routes.

---

## 2. Existing Completed Functionality (Preserve — Do Not Rebuild)

1. **Master AI Foundation (Phases 1–5) — `src/modules/master-ai/`:**
   - Agent registry (`agent-registry.ts`), 25-intent classifier (`intent-classifier.service.ts`), DAG task planner (`task-planner.service.ts`), plan executor (`plan-executor.service.ts`), OpenAI/Grok provider abstraction (`master-ai-provider.service.ts`) with deterministic fallback.
   - Phase 3 explainable forecasting (`forecasting.service.ts`) & anomaly detection (`anomaly-detection.service.ts`).
   - Phase 4 10-domain risk intelligence (`risk-intelligence.service.ts`), Business Health Score (`business-health.service.ts` + `business_health_snapshots`), Investor decision intelligence & comparison (`investor-decision.service.ts`).
   - Phase 5 persistent multi-turn conversations (`master_ai_conversations`), feedback (`master_ai_feedback`), PII-free admin feedback summary, 7 LBI PDF exports (`report-export.service.ts`), Deccan Industrial Engineering `lbi_demo`-only seeder (`src/scripts/seed-demo-deccan.ts`), and 4-portal `<MasterAIAssistantDrawer />`.
2. **R2 Deterministic Risk Engine & Validation — `risk-scoring-engine.ts`, `risk-validation.service.ts`:**
   - 9-factor transparent 0–100 risk score, top 3 contributing reasons, supporting metrics, red flags, mitigations, and missing-data policy.
   - Reproducible 100-business in-memory synthetic validation (`ROC-AUC = 0.9896`, `Precision = 97.06%`, `Recall = 82.50%`, `F1 = 89.19%`, `TP=33, FP=1, TN=59, FN=7`).
3. **Business Owner Document Foundation — `src/modules/business-owner/`:**
   - `BusinessDocumentRecordModel` (`business_documents` collection) with `version`, `isActive`, `fileMetadata` (`sha256Checksum`, `mimeType`, `sizeBytes`, `storageKey`), `verification`, and `investorDisclosure`.
   - `document-upload.middleware.ts` with MIME allowlist (`pdf`, `jpeg`, `png`, `webp`), filename sanitization, path-traversal blocking, and configurable `MAX_DOCUMENT_SIZE_MB` limit.
   - `verifyFileMagicBytes()` magic-byte signature verification.
   - `LocalDocumentStorageProvider` (`src/modules/business-owner/storage/local-document-storage.ts`) implementing `DocumentStorageProvider` with UUID filenames and safe path resolution outside static routes.
   - `GET /api/v1/business-owner/businesses/:businessId/documents/versions` returning active & historical business document versions.
4. **PDF Rendering Infrastructure — `src/modules/business-owner/utils/pdf-renderer.util.ts`:**
   - Zero-dependency `%PDF-1.4` structured renderer (`renderStructuredReportPdf`) supporting sections, key-values, tables, wrapped paragraphs, disclaimers, and INR/ASCII normalization.
5. **Deals & Term Sheet Foundation — `src/modules/deals/deals.module.ts`:**
   - Deal creation (`POST /api/v1/deals`) with ≥ 3 dated milestones, milestone status updates + counterparty notifications (`deal_notifications`), versioned term sheets + `%PDF-1.4` download, embedded deal document version metadata, and audit logging.
6. **Auth, RBAC, Rate Limiting & Audit — `src/modules/auth/`, `src/modules/admin/`, `src/app.ts`:**
   - JWT access/refresh tokens, refresh rotation, session revocation, `EmailVerificationTokenModel` (user email activation — unrelated to business verification), centralized permissions, `AdminActionLogModel`, `SecurityEventModel`, `DocumentReviewAuditModel`, global API rate limiter (`429`), auth limiter (`429`), and AI limiter (`429`).
7. **Business Verification-Token Audit (Stage B Pre-Check):**
   - Repo-wide scan across all `src/` and `frontend/src/` files confirmed **zero** business-verification-token generation, storage, endpoints, fields, or UI options. Business verification is strictly document-based + Admin review (`POST /api/v1/admin/businesses/:businessId/verification/review`).
   - Authentication tokens (`JWT`, refresh tokens, `EmailVerificationTokenModel`, password-reset tokens) are completely separate and must be preserved untouched.

---

## 3. Incomplete Features, Missing Capabilities & Duplicate Functionality

| Area | Status | Exact Finding in Current Code |
|---|---|---|
| **Central Document Service (Part 7 & 16)** | **INCOMPLETE / SPLIT** | Business documents live in `business_documents` (with disk blobs via `DocumentStorageProvider`), whereas Deal documents live embedded in `deals.documents[]` without persisting binary blobs in `DocumentStorageProvider` or offering binary download/preview. No unified `/api/v1/documents` façade exists yet. |
| **Admin Document Review Lifecycle (Part 8)** | **INCOMPLETE** | `POST /api/v1/admin/documents/business/:documentId/review` (`admin-governance.module.ts:1422`) only allows `['UNDER_REVIEW', 'APPROVED', 'REJECTED']` — missing `REQUIRES_RESUBMISSION` (`resubmission_required`). Also lacks persistent per-document `reviewHistory[]` array and internal review notes separation. |
| **Admin Document Binary Download / Preview (Part 8 & 13)** | **INCOMPLETE** | `GET /api/v1/admin/documents/business/:documentId/download` (`admin-governance.module.ts:1493`) returns JSON metadata including raw `authorizedStorageReference: doc.fileMetadata.storageKey` instead of streaming verified binary content or offering inline preview. |
| **Document Versioning Concurrency & Archival (Part 9)** | **INCOMPLETE** | `uploadBusinessDocument()` (`document.service.ts:119-130`) increments `version` in separate `findOne` → `save` → `create` calls without a unique version constraint or atomic/transactional protection against concurrent version collision. `deleteBusinessDocument()` deletes the file from disk instead of supporting non-destructive archival for historical versions. |
| **Term Sheet Completeness (Part 11 & 16)** | **INCOMPLETE** | `deals.module.ts` term sheets lack `fundingPurpose`, `investorRightsAndObligations[]`, `expiryDate`, `referencedDocumentIds[]`, explicit `missingInformation[]` reporting, explicit `DRAFT / PROPOSAL — NOT LEGALLY BINDING` watermark/status lifecycle, dedicated revision history endpoints (`/term-sheets`, `/term-sheets/:id/revisions`), and persistent PDF blob storage in `DocumentStorageProvider`. |
| **AI Document Intelligence (Part 12)** | **MISSING (`UNAVAILABLE` STUB)** | `src/modules/master-ai/agents/document-intelligence.agent.ts` returns `available: false, status: 'UNAVAILABLE'`. No PDF text extraction, classification, entity/financial extraction (GSTIN/PAN/CIN/dates/INR amounts), completeness/date/amount consistency checks, SHA-256 duplicate detection, confidence scoring, or `requiresHumanReview` gating exist yet. |
| **Autonomous AI Task Planning & Human Approval (Part 15)** | **MISSING** | `TaskPlannerService` builds validated DAGs with role checks, but lacks 4-tier action classification (`READ_ONLY`, `REVERSIBLE_INTERNAL`, `APPROVAL_REQUIRED`, `PROHIBITED`), persistent pending approval queue (`master_ai_approval_tasks`), human Approve/Reject endpoints, and retry/audit tracking for approval-gated tasks. |
| **R2 Risk Validation Split & Class Distribution (Part 6)** | **PARTIAL** | `risk-validation.service.ts` computes exact ROC-AUC (`0.9896`), precision, recall, F1, and confusion matrix on 100 synthetic businesses in memory, but does not yet report explicit train/calibration vs held-out evaluation split metrics, class-distribution breakdown by sector/outcome, or documented feature dictionary in the API output. |
| **Frontend Document & Approval UX (Part 14 & 16)** | **PARTIAL** | `OwnerPortalPage.tsx` lacks a Business Document Upload, Status, Reviewer Remarks, Resubmission, AI Summary, and Version History panel. `AdminPortalPage.tsx` lacks inline Document Preview, verified binary Download, Request Resubmission action, Review History view, and AI Document Analysis / Human Approval queue. |
| **Duplicate / Overlapping Code Check** | **MINOR OVERLAP** | Legacy `backend/` directory still exists alongside authoritative root `src/` (already documented in prior integration audits; do not delete destructively, keep `src/` authoritative). `deals.module.ts` implements deal document metadata separately from `BusinessDocumentRecordModel`; Stage C/E will unify storage & version helpers cleanly without breaking existing routes. |

---

## 4. Security Gaps Identified

1. **Raw Storage Key Disclosure in Admin Download Route:** `GET /api/v1/admin/documents/business/:documentId/download` returns `authorizedStorageReference: doc.fileMetadata.storageKey` in JSON instead of streaming the file securely.
2. **Missing Checksum Integrity Verification on Download:** `downloadBusinessDocument()` reads bytes from disk without recomputing SHA-256 and verifying against `doc.fileMetadata.sha256Checksum` before returning the file.
3. **Deal Documents Bypass Binary Storage & Magic-Byte Checks:** `POST /api/v1/deals/:dealId/documents` accepts JSON `contentText`/`contentBase64` without magic-byte verification or private `DocumentStorageProvider` storage.
4. **Missing Preview Security Headers:** No `inline` preview endpoint exists with `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`.
5. **Concurrent Version Race Condition:** Non-atomic version increment on `business_documents` could allow duplicate version numbers under concurrent uploads.
6. **Historical Version Loss on Delete:** `deleteBusinessDocument()` currently unlinks files on disk rather than archiving reviewed/historical records.

---

## 5. Additive Database Changes Required (Zero Destructive Changes)

All changes are strictly additive and preserve existing `lbi_dev`, `lbi_test`, and `lbi_demo` records:

1. **Extend `business_documents` (`BusinessDocumentRecordModel`):**
   - Add additive fields: `accessClassification` (`'OWNER_PRIVATE' | 'INVESTOR_DISCLOSED' | 'ADMIN_CONFIDENTIAL'`), `reviewHistory[]` (`{ status, comment, internalNotes?, reviewerUserId, reviewerRole, reviewedAt }`), `archivedAt?`, `archivedBy?`, `aiAnalysis?` (`{ documentClass, confidence, requiresHumanReview, extractedFields, consistencyWarnings, analyzedAt, checksumAtAnalysis }`).
   - Add indexes: `{ businessId: 1, documentType: 1, version: -1 }`, `{ 'fileMetadata.sha256Checksum': 1, businessId: 1 }` (for duplicate document detection).
2. **New Collection `platform_documents` (or unified `DocumentAssetModel` for Deal & Cross-Portal Documents):**
   - Stores deal & shared document binary references (`storageKey`, `storageProvider`, `sha256Checksum`, `mimeType`, `sizeBytes`), `scope` (`'BUSINESS' | 'DEAL'`), `businessId`, `dealId?`, `documentKey`, `documentCategory`, `version`, `isCurrent`, `reviewStatus`, `reviewHistory[]`, `accessClassification`, `aiAnalysis?`, `archivedAt?` — backed by `DocumentStorageProvider` with unique compound index `{ scope: 1, businessId: 1, dealId: 1, documentKey: 1, version: 1 }` to prevent concurrent duplicate versions!
3. **New Collection `master_ai_approval_tasks` (`MasterAiApprovalTaskModel`):**
   - Stores AI-proposed tasks requiring human approval (`taskId`, `executionId`, `conversationId?`, `requestedByUserId`, `requestedByRole`, `actionClass`, `targetType`, `targetId`, `proposedAction`, `rationale`, `payload`, `status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'EXECUTED' | 'FAILED'`, `decidedByUserId?`, `decidedByRole?`, `decisionReason?`, `decidedAt?`, `retryCount`, `auditRef`).
   - Indexes: `{ status: 1, createdAt: -1 }`, `{ requestedByUserId: 1, createdAt: -1 }`, `{ targetType: 1, targetId: 1 }`.
4. **Extend `deals` (`DealModel.termSheets[]`):**
   - Add optional additive fields: `proposalStatus` (`'DRAFT' | 'PROPOSAL' | 'REVISED' | 'SUPERSEDED'`), `fundingPurpose?`, `investorRightsAndObligations[]`, `expiryDate?`, `referencedDocumentIds[]`, `missingInformation[]`, `pdfStorageKey?`, `revisionNotes?`.

---

## 6. Team API & Integration Dependencies

- **Lasya (`src/modules/business-owner/`):** Keep all existing `/api/v1/business-owner/businesses/:businessId/documents*`, verification, and financial BI contracts backward-compatible; reuse `DocumentStorageProvider`, `BusinessDocumentRecordModel`, `verifyFileMagicBytes`, and `renderStructuredReportPdf`.
- **Vijay (`src/modules/investor/` & `src/modules/deals/`):** Preserve all `/api/v1/investor/*` and `/api/v1/deals/*` contracts; connect unified document storage, term-sheet revisions, and investor-facing R2 risk scores cleanly without duplicating deal lifecycle APIs.
- **Supraja (`src/modules/auth/` & `src/modules/admin/`):** Reuse `createAuthenticateMiddleware`, `requirePermissions`, `PERMISSIONS`, `AdminActionLogModel`, `SecurityEventModel`, `DocumentReviewAuditModel`, and rate limiters; never weaken auth or touch JWT/email verification tokens.

---

## 7. Proposed Controlled Implementation Sequence (Stages B–J)

| Stage | Scope | Verification Gate |
|---|---|---|
| **Stage B** | Business Verification-Token Audit & Guardrail Confirmation (verify zero business verification tokens across repo/docs/tests while preserving JWT/refresh/email auth tokens; add explicit negative security tests) | Auth + verification security tests pass |
| **Stage C** | Central Document Management Service, Unified `/api/v1/documents` Façade, Storage Hardening (SHA-256 read verification, inline preview sandbox headers, archival protection, atomic/unique version concurrency guard) | Document upload/download/preview/version/concurrency unit & integration tests pass |
| **Stage D** | Business Document Submission & Admin Review Lifecycle (`REQUIRES_RESUBMISSION`, mandatory rejection reason, `reviewHistory[]`, internal notes, secure binary admin download/preview, full audit trail) | Owner submit → Admin review/reject/resubmit → Owner v2 resubmit → Admin approve tests pass |
| **Stage E** | Investor Deal Documents Integration (store deal documents via `DocumentStorageProvider`, magic-byte validation, participant-only RBAC, version history via unified document layer) | Deal participant access + unauthorized investor `403` + version history tests pass |
| **Stage F** | Term Sheet Generation & Revisions (data-backed fields, explicit `DRAFT/PROPOSAL` non-binding notice, missing-field warnings, revision history endpoints, persisted PDF blob + download) | Term sheet v1/v2 revision + `%PDF-1.4` + missing-field warning tests pass |
| **Stage G** | AI Document Intelligence (activate `document_intelligence_agent` under Srinu: real PDF text extraction, classification, GSTIN/PAN/CIN/date/amount extraction, completeness/consistency/duplicate checks, calibrated confidence + `requiresHumanReview` gating, `POST /api/v1/documents/:id/analyze`) | Extraction, low-confidence human review gate, duplicate detection, and Master AI routing tests pass |
| **Stage H** | Risk Intelligence Validation Upgrade (reproducible 100-business synthetic benchmark with explicit calibration vs held-out split, class distribution, zero target leakage, feature documentation, actual ROC-AUC/precision/recall/confusion matrix) | Deterministic validation unit & API tests pass |
| **Stage I** | Autonomous AI Task Planning & Human Approval Workflows (4-tier action classification, `master_ai_approval_tasks`, human Approve/Reject endpoints, prohibited-action blocking, retry & audit logs) | Planner classification, approval queue, rejection, and prohibited-action tests pass |
| **Stage J** | Four-Portal Frontend Integration (Owner Documents/Resubmission/AI Summaries, Investor Deal Docs/Term Sheets/Risk, Admin Document Review/Preview/Approval Queue, Customer Public-Only Verification), Full Regression + Playwright E2E + `docs/SRINU_UNIFIED_MASTER_COMPLETION_REPORT.md` | Full backend build/tests, frontend typecheck/lint/tests/build, and live Playwright E2E pass |

---

*Stage A audit is complete. No implementation code has been modified during Stage A. Awaiting explicit user approval before starting Stage B.*
