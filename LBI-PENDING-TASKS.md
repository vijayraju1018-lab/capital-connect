# LBI — Remaining Tasks & External Blockers

**Active Branch:** `integration/lbi-unified-frontend`  
**`main` Status:** Unchanged (`16940bb`)

---

## 1. External Environment Blockers (Require Manual User Action)

| Blocker | Status | Action Required |
| --- | --- | --- |
| **Live MongoDB Atlas (`lbi_dev` / `lbi_demo`)** | **BLOCKED** | Copy `.env.example` to `.env`, add your real `MONGODB_URI`, allowlist your IP in Atlas Network Access, and verify `http://localhost:5000/api/v1/health/ready` returns `200`. |
| **Live OpenAI / Grok External LLM Calls** | **BLOCKED** | Add server-side `AI_PROVIDER` + `OPENAI_API_KEY` or `GROK_API_KEY` to local `.env` (all deterministic analytics fallbacks are verified). |
| **Vijay FastAPI Shell Unit Tests (`capital-connect-investor/`)** | **BLOCKED** | Python 3.11+ is not installed on this Windows machine (only the WindowsApps stub exists). Preserved as reference; active Investor APIs run on Node/Express `src/server.ts`. |

---

## 2. Optional Post-Integration Enhancements

1. **Retire Transitional `backend/` Directory:** Keep `backend/` until you approve final removal (all 4 frontend portals now run against root `src/server.ts` and passed Playwright Chromium E2E).
2. **Additional Stitch Screen Expansions:** All 76 Stitch screens in `frontend/suprajah-uix-desgin/` are preserved and the design system tokens + 4 functional portals are live; individual secondary sub-screens (e.g., What-If Scenarios, Financial Forecasting, Electronic Signature UI) can be expanded incrementally as needed.
3. **Pre-Production Hardening:** TOTP MFA + recovery codes, SMTP transactional email adapter, Multer 2.x upgrade (`0` current runtime audit advisories), and qualified Indian legal/SEBI/RBI/DPDP regulatory sign-off prior to production launch.
