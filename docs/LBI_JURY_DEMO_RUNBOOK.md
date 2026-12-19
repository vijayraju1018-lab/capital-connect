# LBI — Final Hackathon Jury Demonstration Runbook (R1 + R2 + R3 + R4)

**Project:** LBI – Local Business Investor (*"One Platform. Every Local Business. More Opportunities."*)  
**Branch:** `feature/srinu-master-ai` (`main` untouched; zero unmerged teammate commits)  
**Demo Database:** Isolated **`lbi_demo`** (never touches `lbi_dev` or `lbi_test`)  
**Date:** 2026-12-19  

---

## 1. Final R1–R4 Jury Readiness Matrix (Honest Status)

| Round | Verdict | What Is Live & Verified | Honest Limitations / Notes |
|---|---|---|---|
| **R1 — Master AI Orchestration** | **PASS** | All 5 specialized agents active (`business`, `investor`, `document`, `admin`, `customer`), 25 intents, DAG planner, persistent multi-turn conversations, 7 PDF exports, 4-portal `<MasterAIAssistantDrawer />`, deterministic fallback verified live | Current `GROK_API_KEY` in local `.env` returned xAI HTTP `400` (`Incorrect API key provided`); backend automatically degrades to `deterministic_fallback` until updated with a valid xAI Console key |
| **R2 — Risk Intelligence & Validation** | **PASS** | Live 0–100 deterministic 9-factor risk score (`29.2 / LOW` on Deccan `lbi_demo`, top 3 reasons, red flags, mitigations), Business Health Score (`78/100`), forecasting, anomaly detection, and leak-free 60/40 100-business synthetic benchmark (`Held-Out ROC-AUC = 0.9740`, `Full 100 ROC-AUC = 0.9896`, `Precision = 97.06%`, `Recall = 82.50%`, `TP/FP/TN/FN = 33/1/59/7`) | Validation is on an in-memory 100-business synthetic SME benchmark (not audited historical default records); supervised ML training deferred until real default data exists |
| **R3 — Investor & Deal Intelligence** | **PARTIAL** | **Live & Verified:** Investor portal, verified business discovery (`Deccan Industrial Engineering Pvt Ltd`), watchlists, business comparisons, due diligence notes, EOI + two-way messaging, Deal creation with ≥ 3 dated milestones (`DEAL-2026-DECCAN`), milestone updates + counterparty notifications, versioned **`DRAFT — NON-BINDING`** Term Sheet + `%PDF-1.4` download | **Not Implemented (Explicitly Flagged, Never Fabricated):** DCF/comparable automated valuation engine and simulated paper-trading execution remain unavailable and transparently reported as such |
| **R4 — Auth, RBAC, Security & Document Intelligence** | **PASS** | All 4 portal logins (`BUSINESS_OWNER`, `INVESTOR`, `SUPER_ADMIN`, `CUSTOMER`), JWT + HttpOnly refresh rotation, RBAC `403` denials (verified live: Customer financial access `403`, Investor admin access `403`), dedicated `429` rate limiters, audit stream (`200` for Admin), central `/api/v1/documents` with SHA-256 verification & concurrent versioning, real PDF text extraction (`gst_certificate`, GSTIN `36AABCD4521M1Z8`, confidence `0.95`), `requiresHumanReview` gating, 4-tier Human Approval queue, zero business verification tokens | Scanned image OCR uses honest fallback (`ocrRequired: true`, `requiresHumanReview: true`) without external OCR API; Admin UI buttons for `REQUIRES_RESUBMISSION` and approval queue are backend-ready (API verified) with frontend Admin UI panels deferred post-demo |

---

## 2. Application Startup Steps (Windows PowerShell)

### Terminal 1 — Backend Jury Demo Server (`http://localhost:5000`, Isolated `lbi_demo`)
```powershell
cd "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect"
$env:MONGOMS_VERSION = '7.0.14'
npx.cmd tsx src/demo-server.ts
```
- Starts Express on `http://127.0.0.1:5000` with isolated `lbi_demo` (auto-seeds `Deccan Industrial Engineering Pvt Ltd`, Hyderabad — 12 months FY2025-26 data, 3 projects, 2 low-stock items, 4 POs, verified GST PDF document, published website, published opportunity, and pre-seeded Deal `DEAL-2026-DECCAN` with 3 dated milestones & DRAFT Term Sheet v1).
- Verify health: `http://localhost:5000/api/v1/health` → `{"status":"ok","environment":"demo","database":{"status":"connected","dbName":"lbi_demo"}}`.

### Terminal 2 — Frontend Vite Server (`http://localhost:3000`)
```powershell
cd "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\frontend"
npm.cmd run dev
```
- Proxies `/api/v1/*` directly to `http://localhost:5000`.
- Verify live proxy: `http://localhost:3000/api/v1/health` → `200 OK`.

---

## 3. Demo Environment & Four Portal URLs

- **Environment:** `NODE_ENV=demo`, `MONGODB_DB_NAME=lbi_demo` (strictly isolated from `lbi_dev` and `lbi_test`).
- **Home & Health Status:** `http://localhost:3000/`
- **Login:** `http://localhost:3000/login`
- **Business Owner Portal:** `http://localhost:3000/owner`
- **Investor Portal:** `http://localhost:3000/investor`
- **Admin Portal:** `http://localhost:3000/admin`
- **Customer Portal:** `http://localhost:3000/customer`
- **Public Business Directory:** `http://localhost:3000/directory`
- **Published Demo Business Website:** `http://localhost:3000/b/deccan-industrial-engineering`

---

## 4. Demonstration Account Setup (Passwords Omitted From Report)

All four accounts are pre-seeded and email-verified in isolated `lbi_demo` by `src/demo-server.ts` / `src/scripts/seed-demo-deccan.ts` (override passwords via env vars `LBI_DEMO_ADMIN_PASSWORD` / `LBI_DEMO_CUSTOMER_PASSWORD` or consult `src/scripts/seed-demo-deccan.ts` & `src/demo-server.ts` locally — **never expose passwords in slides or Git commits**):

| Portal Role | Demo Account Email (`lbi_demo` only) | Seeded Context |
|---|---|---|
| **Business Owner** | `demo.owner@deccan-industrial.lbi.demo` | Owns verified `Deccan Industrial Engineering Pvt Ltd` (Hyderabad, FY2025-26 data, GST PDF, active Deal) |
| **Investor** | `demo.investor@deccan-industrial.lbi.demo` | Verified watchlist, eligible opportunity discovery, active Deal `DEAL-2026-DECCAN` |
| **Super Admin** | `demo.admin@deccan-industrial.lbi.demo` | Full governance dashboard, verification queues, immutable audit stream |
| **Customer** | `demo.customer@deccan-industrial.lbi.demo` | Public directory & website browsing; blocked (`403`) from private financials, deals, and admin APIs |

---

## 5. Exact Jury Demonstration Sequence

### R1 — Master AI Orchestration (2–3 min)
1. Sign in as **Business Owner** (`http://localhost:3000/login` → `/owner`).
2. Click the floating **Master AI Assistant** button (`MasterAIAssistantDrawer`) in the bottom-right corner.
3. Ask: `"Analyze my business performance and profit trend."`
4. Show the structured response: classified intent (`BUSINESS_ANALYSIS`), executed agent badges, grounded FY2025-26 revenue/margin metrics, source record IDs, and transparent provider/fallback disclosure.
5. Ask a multi-turn follow-up: `"Why did my profit decrease in Q4?"` — show server-side context continuity without re-entering the business ID.
6. Click **Export Business Health PDF** or **Financial Performance PDF** to download a real `%PDF-1.4` report with SHA-256 verification.

### R2 — Risk Intelligence & Benchmark Validation (2–3 min)
1. In **Owner Portal → BI Analytics & AI** tab (or **Investor Portal → Research & AI Analyst** tab):
   - Click **Compute R2 Risk Score** → displays live **`29.2 / 100 (LOW)`**, **Top 3 Contributing Reasons**, supporting financial metrics, red flags, and mitigations (`modelVersion: 2.0.0-deterministic-explainable`).
   - Show the **Business Health Score** (`78 / 100` for Deccan FY2025-26) alongside 10-domain risk, forecasting, and anomaly findings.
   - Click **Run 100-Business ROC-AUC Validation** → displays the exact leak-free 60/40 calibration vs held-out metrics (`Held-Out ROC-AUC = 0.9740`, `Full 100 ROC-AUC = 0.9896`, `Precision = 97.06%`, `Recall = 82.50%`, `Confusion Matrix: 33 / 1 / 59 / 7`) with honest synthetic-benchmark disclosure.

### R3 — Investor & Deal Intelligence (2–3 min)
1. Sign out and sign in as **Investor** (`/investor`).
2. Open **Discover Opportunities** → show verified `Deccan Industrial Engineering Pvt Ltd` (with verified badge and investor-disclosed summary).
3. Open **Research & AI Analyst** → show due diligence dossier, R2 risk score, and non-binding Expression of Interest form.
4. Open **Deals & Milestones** tab → show pre-seeded **`DEAL-2026-DECCAN`** (`INR 7,50,000`, Equity 10%, **3 dated milestones**).
5. Click **Download Term Sheet PDF** → downloads real `%PDF-1.4` explicitly stamped **`[DRAFT — NON-BINDING]`** (`NOT A LEGALLY EXECUTED AGREEMENT`).
6. Update Milestone #2 status (`In Progress` / `Complete`) → show live persisted counterparty notification count update.
7. Upload a new deal document version (`v1` → `v2`) → show **Document Version History** with SHA-256 checksums.

### R4 — Auth, RBAC, Security & Document Intelligence (2–3 min)
1. In **Owner Portal → Documents & AI** tab:
   - Show pre-seeded `Deccan Industrial GST Registration Certificate (FY2025-26)` (SHA-256 hash shown, zero internal storage paths).
   - Click **Analyze with AI** → shows live real PDF text extraction: `classifiedCategory: gst_certificate`, extracted `GSTIN: 36AABCD4521M1Z8`, `CIN: U28999TG2019PTC134521`, `confidence: 95%`, statutory completeness, and `autoApproved: false` safeguard.
2. Sign in as **Customer** (`/customer`):
   - Open `/directory` and `/b/deccan-industrial-engineering` → public info works cleanly.
   - Try navigating to `/owner` or `/admin` → immediately redirected to **`403 Forbidden`** screen; backend also returns HTTP **`403`** on `/revenues`, `/deals`, `/risk-score`, and `/documents` (verified live).
3. Sign in as **Admin** (`/admin`):
   - Open **Governance Dashboard** & **Compliance / Audit Stream** → show real persisted audit events (`DOCUMENT_ANALYZED`, `DEAL_CREATED`, `TERM_SHEET_GENERATED`, `FORBIDDEN_ROLE` / `DOCUMENT_ACCESS_DENIED`), with zero passwords or JWTs logged.

---

## 6. AI Provider Status (Verified Live)

- **Configuration:** `.env.example` contains **zero** real credentials (`GROK_API_KEY=` blank). Local gitignored `.env` has `AI_PROVIDER=grok`, `GROK_BASE_URL=https://api.x.ai/v1`, `GROK_MODEL=grok-2-latest`.
- **Live Probe Result:** Server read `GROK_API_KEY` from `.env` and called `https://api.x.ai/v1`, which returned HTTP `400` (`Incorrect API key provided`).
- **Fallback Verified Live:** `MasterAiProviderService` caught the `400`, logged a sanitized warning (zero key characters exposed), and served a complete grounded **`deterministic_fallback`** response without failing the user request.
- **To Enable Live Grok Responses Before Demo:** Replace `GROK_API_KEY` in local gitignored `.env` with a valid active xAI Console key (and check `GROK_MODEL`, e.g. `grok-3-mini` or `grok-2-latest`), then restart Terminal 1 (`npx.cmd tsx src/demo-server.ts`).

---

## 7. Verified Automated & Live Test Results

| Verification | Scope | Result |
|---|---|---|
| Backend `typecheck` & `build` | Full root TypeScript backend | **PASS** (exit `0`) |
| Backend Full Automated Suite (`npm.cmd test`, `lbi_test`) | All **37** backend test files | **37/37 PASS, 112/112 tests PASS** (`337.40s`) |
| Frontend `typecheck`, `lint`, `vitest`, `vite build` | All **10** frontend test files | **10/10 PASS, 23/23 tests PASS**, build exit `0` |
| Live Jury Server Probe (`http://localhost:5000` + `http://localhost:3000`, `lbi_demo`) | Health, 4 logins, R1 chat/fallback, R2 risk/health/ROC-AUC, R3 deals/PDF, R4 Doc AI + `403` denials + audit stream + Vite proxy | **PASS** (all endpoints live; Grok fallback cleanly verified) |

---

## 8. Known Limitations & Jury Fallback Plan

1. **If Grok Key Is Not Updated Before Demo:** `deterministic_fallback` is already live and returns full grounded FY2025-26 analytics, risk factors, and PDF reports seamlessly — explain transparently to judges that LBI is architected to degrade gracefully without hallucinating when an external LLM key is unavailable.
2. **Valuation & Paper Trading (R3):** Explicitly state to judges that real-money securities trading and automated DCF valuations are intentionally gated behind Indian legal/SEBI review; LBI provides non-binding term sheets, dated milestones, and evidence-based financial/risk dossiers.
3. **Scanned Image OCR (R4):** Text-based PDFs extract live (`95%` confidence on Deccan GST PDF); scanned image uploads intentionally trigger `ocrRequired: true` + `requiresHumanReview: true` rather than inventing text.
4. **Live Server Restart Recovery:** If `:5000` needs a clean reset during demo, press `Ctrl+C` in Terminal 1 and re-run `npx.cmd tsx src/demo-server.ts` (~8 seconds to full seeded `lbi_demo` readiness).
