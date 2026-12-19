# LBI — Pending Tasks & Blockers Before Suprajah Frontend Integration

**Current Branch:** `integration/srinu-lasya-vijay-backend`  
**`main` Status:** Unchanged (`16940bb`)

---

## 1. External Environment Blockers (Require Manual User Action)

| Blocker | Status | Action Required |
| --- | --- | --- |
| **Live MongoDB Atlas (`lbi_dev` / `lbi_demo`)** | **BLOCKED** | Add real `MONGODB_URI` to local `.env` (never commit `.env`), allowlist IP in Atlas Network Access, and verify `GET /api/v1/health/ready` returns `200`. |
| **Live OpenAI / Grok External LLM Calls** | **BLOCKED** | Add server-side `AI_PROVIDER=openai` + `OPENAI_API_KEY` (or `grok` + `GROK_API_KEY`) to local `.env` to verify live LLM narratives (all deterministic fallbacks pass). |
| **Vijay FastAPI Shell Unit Tests (`capital-connect-investor/`)** | **BLOCKED** | Python 3.11+ is not installed on this Windows host (only the WindowsApps stub exists). FastAPI shell is preserved untouched as reference only; all active Investor APIs run on Node/Express root `src/`. |
| **Full Browser Playwright Cross-Portal E2E** | **BLOCKED** | Execute after Suprajah aligns frontend Owner/Investor API paths to root `src/server.ts` and live DB startup is configured. |

---

## 2. Remaining Engineering Tasks (Suprajah Frontend Integration & Pre-Production)

1. **Suprajah Frontend Integration (Next Phase):**
   - Align `frontend/src/api/investorApi.ts` from `/api/v1/investors/*` -> `/api/v1/investor/*` and wire the new Onboarding, Risk Assessment, Research Reports, Investor Analytics, and Notifications endpoints.
   - Align `frontend/src/api/ownerApi.ts` and owner website helpers in `customerPublicApi.ts` to `/api/v1/business-owner/businesses/*` (including Owner Opportunity submission and Investor Interest response/messaging).
   - Once all 4 portals run end-to-end against `src/server.ts`, retire the transitional `backend/` directory safely.

2. **Optional / Deferred Product & Compliance Items:**
   - **Simulated Paper Trading:** Intentionally not implemented yet (absent on `vijay-backend`); requires explicit product approval and clear simulation guardrails before building.
   - **Security Hardening Backlog:** TOTP MFA + hashed recovery codes, SMTP email provider adapter, `multer@1.4.5-lts.2` -> 2.x upgrade (`0` current audit advisories).
   - **Legal & Regulatory Sign-Off:** Qualified Indian legal review (IT Act 2000, DPDP Act 2023, SEBI/RBI applicability) prior to public onboarding or any regulated financial workflows.
