# LBI — Investor Portal & Vijay Integration Report

**Date Verified:** 2026-12-19  
**Canonical Branch:** `feature/srinu-master-ai`  
**Vijay Source Branch:** `vijay-backend` @ `cf203545322af8c7a28409cfa8f341434b076e91` (preserved untouched)

---

## 1. Forensic Audit of Vijay's `vijay-backend` (`cf20354`)

| File Group in `cf20354` | Count / Lines | Finding & Architectural Decision |
|---|---|---|
| `capital-connect-investor/backend/app/**/*.py` | 29 files (0 lines each) | Empty placeholder scaffolds (confirmed by Vijay's own `docs/HYBRID_BACKEND_INTEGRATION_AUDIT.md`). **Not imported** into canonical Express codebase. |
| Extensionless root files (`Connect investor routes`, `Install dependencies`, `Investor model`, `Investor service`, `Investor controller`, `Investor routes`, `app.ts`) | 7 files | Unconnected prototype snippets proposing `POST/GET /api/v1/investors/profile`. Superseded by canonical 31-route `src/modules/investor/investor-foundation.module.ts`. Validation rules unified into canonical module. |
| `package.json` & `package-lock.json` | 2 conflicting files | Vijay's `package.json` contained only 16 lines (`express ^5.3.0`, `typescript ^7.1.2`) and omitted all LBI scripts, `@google/genai`, `helmet`, `vitest`, `multer`, and `express-rate-limit`. **Resolved:** Retained canonical `feature/srinu-master-ai` `package.json` & `package-lock.json`. |
| `docs/HYBRID_BACKEND_INTEGRATION_AUDIT.md` & `LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md` | 2 docs (373 lines) | **Integrated** cleanly into `docs/HYBRID_BACKEND_INTEGRATION_AUDIT.md` and `docs/LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md`. |
| `tests/investor-validation.test.ts` | 81 lines | **Integrated & Ported** to Vitest as `tests/unit/investor/vijay-investor-profile-validation.unit.test.ts` testing canonical `investorProfileUpdateSchema` and `investorPreferencesUpdateSchema` (`4/4` PASS). |

---

## 2. Express vs. FastAPI Architecture Contract

- **Canonical Application API Gateway:** Express (`src/`, port `5000`). All four portals authenticate exclusively via `src/modules/auth/` (JWT + HttpOnly refresh + RBAC + Mongoose `User` model).
- **FastAPI (`capital-connect-investor/app/main.py`):** Legacy standalone demo service (`GET /`, `/investor/dashboard`, `/health/live`, `/health/ready`) with no DB or auth integration. It is **not** started and **not** exposed to the frontend, ensuring zero duplicate user/role models and zero authorization bypass paths.

---

## 3. Canonical Investor Portal Capabilities (`/api/v1/investor/*` + `/api/v1/deals/*`)

| Capability | Endpoint(s) | Status |
|---|---|---|
| Onboarding, Profile & Ticket-Range Preferences | `GET /onboarding-status`, `GET/PUT /profile`, `GET/PUT /preferences`, `GET/PUT /financial-profile` | **COMPLETED** (unified Srinu + Vijay Zod bounds: `minTicketPaise >= 0`, `maxTicketPaise > 0`, `max >= min`) |
| KYC Verification Workflow | `POST /kyc` + Admin review | **COMPLETED** |
| Business Discovery, Filtering & Disclosures | `GET /opportunities`, `/opportunities/:businessId/{dossier,risk-assessment,financial-summary,documents}` | **COMPLETED** |
| Watchlist & Business Comparisons | `GET/POST/DELETE /watchlist`, `GET/POST/DELETE /comparisons` | **COMPLETED** |
| Expressions of Interest & Participant Messaging | `GET/POST /interests`, `PATCH /interests/:id/withdraw`, `GET/POST /interests/:id/messages` | **COMPLETED** |
| Due Diligence & Notifications | `GET/POST/PATCH /due-diligence`, `GET/PATCH /notifications` | **COMPLETED** |
| Deal Lifecycle, ≥ 3 Milestones & Term-Sheet PDFs | `/api/v1/deals/*`, milestone updates + notifications, non-binding versioned `%PDF-1.4` term sheets | **COMPLETED** |
| Investor AI Research & Master AI | `POST /opportunities/:businessId/ai-research` (unified Gemini/OpenAI/Grok/fallback) + `/api/v1/ai/master/*` | **COMPLETED** (adapter & fallback verified; live Gemini awaits `.env` key) |
| Automated DCF Valuation & Paper Trading | N/A | **NOT_IMPLEMENTED** (honestly excluded; not fabricated) |
