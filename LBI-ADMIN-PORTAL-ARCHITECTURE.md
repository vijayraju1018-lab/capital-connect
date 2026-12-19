# LBI Phase 5 — Admin Portal & Platform Governance Architecture

**Workspace:** `C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect`  
**Status:** Implemented & verified against isolated `lbi_test` (Backend: 11 files / 44 tests PASS; Frontend: 5 files / 12 tests PASS).

## 1. Architecture Overview

Phase 5 extends the existing Express/TypeScript/Mongoose backend and React/TypeScript/Vite frontend without duplicating authentication, RBAC, or domain models:

- **Backend Governance Modules:**
  - `backend/src/modules/rbac/permissions.ts` — Expanded to all 6 administrative roles (`SUPER_ADMIN`, `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN`) plus per-user `customPermissions` evaluated at request time.
  - `backend/src/modules/admin/governance.models.ts` — 5 indexed Mongoose collections: `investment_opportunities`, `document_review_audits`, `compliance_cases`, `support_tickets`, `platform_configs`.
  - `backend/src/modules/admin/adminGovernance.routes.ts` — Mounted on `/api/v1/admin` alongside existing Phase 1–2 admin endpoints (`admin.routes.ts`).
  - `backend/src/modules/admin/adminAnalyticsAi.service.ts` — MongoDB aggregation pipelines for Dashboard KPIs, BI Analytics, and PII-minimized advisory Admin AI Analyst.
  - `backend/src/modules/support/support.routes.ts` — Participant-isolated user support ticket endpoints mounted on `/api/v1/support`.
- **Frontend Admin Portal:**
  - `frontend/src/api/adminApi.ts` — Typed HTTP client for all admin governance endpoints.
  - `frontend/src/features/admin-portal/AdminPortalPage.tsx` & `AdminGovernanceSections.tsx` — Responsive Admin Sidebar with permission-gated navigation across 12 workspaces preserving both **Midnight Crisis** and **Barely Working** design tokens.

## 2. Database Collections & Safety

- Databases remain strictly isolated: `lbi_dev`, `lbi_test`, `lbi_demo`.
- Automated tests execute exclusively against isolated `lbi_test`.
- Non-secret platform configuration lives in `platform_configs` (`configKey: 'GLOBAL'`); database URIs, JWT secrets, and AI API keys are never stored in MongoDB or exposed via API responses.

## 3. Pending External Integrations — Configuration Instructions

> None of the external integrations below are claimed as live-verified until credentials/binaries are provisioned and tested. Never commit `.env` files or secrets to Git.

### A. MongoDB Atlas (`lbi_dev` / `lbi_test` / `lbi_demo`)
1. Copy `backend/.env.development.example` to `backend/.env` (gitignored).
2. Set `LBI_ENV=development`, `MONGODB_DB_NAME=lbi_dev`, and `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/lbi_dev?retryWrites=true&w=majority`.
3. For isolated Atlas testing, set `LBI_TEST_MONGODB_URI` pointing strictly to `lbi_test` (never `lbi_dev` or `lbi_demo`).
4. Run `npm.cmd run db:sync-indexes` in `backend/` to apply additive indexes and system role/permission definitions.

### B. OpenAI API (Admin / Owner / Investor AI Analyst)
1. In `backend/.env`, set:
   - `AI_PROVIDER=openai`
   - `OPENAI_API_KEY=<server-side-key>`
   - `OPENAI_MODEL=gpt-4o-mini` (or approved model)
2. Keys remain server-side only (`backend/src/modules/ai/aiProvider.ts`). Only aggregate, PII-minimized JSON facts are sent.

### C. Grok (xAI) API
1. In `backend/.env`, set:
   - `AI_PROVIDER=grok`
   - `GROK_API_KEY=<server-side-key>`
   - `GROK_MODEL=grok-2-latest`
2. If unconfigured or unreachable, all AI Analyst endpoints automatically return `aiStatus: "UNAVAILABLE"` alongside deterministic database-backed findings.

### D. Playwright Browser E2E Testing
1. Install Playwright and Chromium in `testing/` or root dev toolchain:
   - `npm.cmd install -D @playwright/test`
   - `npx.cmd playwright install chromium`
2. Start backend against `lbi_test` (`http://localhost:5000`) and frontend (`http://localhost:3000`).
3. Provide isolated test credentials via `LBI_E2E_ADMIN_EMAIL` / `LBI_E2E_ADMIN_PASSWORD` and run:
   - `npx.cmd playwright test testing/e2e/admin-portal.spec.ts`
