# LBI — Pending Tasks, Blockers & Next Integration Phases

**Current Branch:** `integration/srinu-lasya-backend`  
**`main` Status:** Unchanged (`16940bb`)

---

## 1. External Environment Blockers (Require Manual User Action)

| Blocker | Status | Action Required |
| --- | --- | --- |
| **Live MongoDB Atlas (`lbi_dev` / `lbi_demo`)** | **BLOCKED** | Add real `MONGODB_URI` to local `.env` (never commit `.env`), allowlist IP in Atlas Network Access, and run live connectivity check (`GET /api/v1/health/ready`). |
| **Live OpenAI / Grok External LLM Verification** | **BLOCKED** | Add server-side `AI_PROVIDER=openai` + `OPENAI_API_KEY` (or `grok` + `GROK_API_KEY`) to local `.env` to test live AI narratives beyond deterministic fallbacks. |
| **Full Browser Playwright E2E against Root `src/`** | **BLOCKED (Pending Frontend Path Alignment)** | Install/run Playwright E2E after Suprajah aligns `ownerApi.ts` and `investorApi.ts` to root `src/` paths and Atlas `lbi_test` or local replica set is started. |

---

## 2. Team Integration Tasks (Next Phases)

1. **Vijay Raju — Investor Backend Integration (Next Recommended Phase):**
   - Extend `src/modules/investor/investor-foundation.module.ts` on a dedicated branch off `integration/srinu-lasya-backend`.
   - Reuse Srinu's Auth/RBAC, Investor KYC, Watchlist, EOI, and Due Diligence models plus Lasya's `businessReadService`, `businessFinancialReadService`, and `businessInvestorReadService`.
   - Add side-by-side business comparisons, investor-owner messaging threads, portfolio summaries, and Investor AI research endpoints under `/api/v1/investor/*`.
   - Keep all investment workflows strictly informational / non-binding until Indian legal/SEBI/RBI review is completed.

2. **Suprajah — Frontend Migration to Unified Root Server (`src/server.ts`):**
   - Migrate `frontend/src/api/ownerApi.ts` from legacy `/api/v1/businesses` & `/api/v1/owner/:id/*` to authoritative Lasya `/api/v1/business-owner/businesses/*` endpoints.
   - Migrate `frontend/src/api/customerPublicApi.ts` owner website helpers from `/api/v1/owner/businesses/:id/*` to `/api/v1/business-owner/businesses/:id/*`.
   - Align `frontend/src/api/investorApi.ts` (`/api/v1/investors/*` -> `/api/v1/investor/*`) with Vijay's merged Investor Backend.
   - Once verified end-to-end, safely retire the transitional `backend/` directory.

3. **Security & Maintenance Backlog:**
   - Upgrade `multer@1.4.5-lts.2` in root `package.json` to Multer 2.x (currently `0` runtime audit advisories, deprecation warning only).
   - Add MFA (TOTP + hashed recovery codes) and SMTP/transactional email provider configuration before production launch.
   - Complete qualified Indian legal & regulatory review (IT Act 2000, DPDP Act 2023, SEBI/RBI applicability) prior to enabling any commercial onboarding or real-money workflows.
