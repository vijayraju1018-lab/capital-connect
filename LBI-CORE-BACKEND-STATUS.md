# LBI — Core Backend Status Report

**Authoritative Backend Root:** `src/` (`src/server.ts`, `src/app.ts`, `src/routes/index.ts`)  
**Verification Database:** Isolated `lbi_test` (MongoDB 7.0.14 replica set)  
**Latest Verification:** 26 test files / **91/91 tests PASS**, `tsc --noEmit` PASS, `tsc -p tsconfig.json` PASS, `0` runtime audit vulnerabilities.

---

## Module-by-Module Verification Matrix

| Core Backend Module | Source Location | Verification Status | Evidence |
| --- | --- | --- | --- |
| **Authentication & JWT** | `src/modules/auth/` | **PASS** | Argon2id password hashing, HS256 access/refresh JWTs, `HttpOnly` refresh cookie, refresh rotation + family reuse revocation, email verification + resend, non-enumerating password reset, session visibility & revocation. |
| **Role-Based Access Control (RBAC)** | `src/modules/auth/permissions.ts`, `auth.middleware.ts` | **PASS** | 9 canonical roles (`SUPER_ADMIN`, `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN`, `BUSINESS_OWNER`, `INVESTOR`, `CUSTOMER`), centralized permission checks, `SUPER_ADMIN` boundary enforcement, self-action guards. |
| **Business Registration & Documents** | `src/modules/business-owner/` | **PASS** | Canonical `businesses` & `business_documents` schemas, Indian identifiers (`GSTIN`, `CIN`, `LLPIN`, `Udyam`, `PAN`), owner isolation, MIME/size/SHA-256 document checks. |
| **Business Verification** | `src/modules/business-owner/` + `src/modules/admin/` | **PASS** | Owner submit workflow + Admin review (`VERIFIED`/`ACTION_REQUIRED`/`REJECTED`/`UNDER_REVIEW`), disclosure tier control, suspend/reactivate, immutable `AdminActionLog`. |
| **Financial Management (Double-Entry)** | `src/modules/business-owner/` | **PASS** | Chart of accounts, balanced double-entry `LedgerTransaction`, immutable posted history + reversals, `Decimal128` precision + integer-paise BI reporting, P&L, Balance Sheet, Cash Flow, Trial Balance, Indian FY (Apr–Mar). |
| **Industrial Operations** | `src/modules/business-owner/` | **PASS** | Inventory & WAC valuation, negative-stock prevention, suppliers, POs, goods receipts, supplier payments, projects, work orders, machinery/maintenance, production plans & batches. |
| **Investor Management (Foundation)** | `src/modules/investor/investor-foundation.module.ts` | **PASS** | Investor profile, hashed PAN KYC, verified-business opportunity discovery, Lasya financial/document disclosure read facades, watchlists, non-binding expressions of interest, cross-investor isolated due-diligence notes. |
| **Admin Governance** | `src/modules/admin/admin-governance.module.ts` | **PASS** | Full 12-area governance engine: Dashboard KPIs, User Directory/RBAC/Sessions, Business & Document Review, Investor KYC & Compliance Flags, Opportunity Disclosure Governance, Compliance Cases, Support Queue, BI Analytics, Advisory AI Analyst, Config, Immutable Audit Stream. |
| **Customer Portal & Public Websites** | `src/modules/public-website/public-website.module.ts` | **PASS** | Public directory, SEO `/b/:slug` pages, XML sitemap, draft/publish/unpublish website builder, customer saved businesses & enquiries, participant isolation, zero financial leakage. |
| **Agreements & Consent** | `src/modules/agreements/agreements.module.ts` | **PASS** | 12 agreement categories, SHA-256 version integrity, role-based acceptance evidence, revocable consent records. |
| **AI Business Analyst & Root-Cause** | `src/modules/business-owner/ai/` + `src/modules/admin/` | **PASS (Deterministic) / BLOCKED (Live LLM)** | Prompt safety blocking, secret redaction, read-only enforcement, rate limiting, deterministic analytics fallback verified; live OpenAI/Grok network calls blocked by missing API keys. |
| **Audit Logs & Notifications** | `src/modules/auth/`, `src/modules/admin/`, `src/modules/business-owner/` | **PASS** | Append-only `admin_action_logs`, `login_security_events`, `document_review_audits`, `business_audit_logs`, `business_notifications`. |
