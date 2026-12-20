# LBI — Hackathon Live Demo Scenario Walkthrough

**Environment:** `http://localhost:3000` (Frontend) + `http://127.0.0.1:5000` (Backend on isolated `lbi_demo`)  
**Quick Start:**
- Backend: `$env:MONGOMS_VERSION='7.0.14'; npx tsx src/demo-server.ts`
- Frontend: `cd frontend; npm run dev`
- Verification script: `$env:LBI_DEMO_VERIFY_URL='http://127.0.0.1:5000'; npx tsx src/scripts/verify-demo-environment.ts`

---

## Scene 1 — DEMO LOGIN & Four-Portal Authentication (1 min)
1. Open **`http://localhost:3000/login`**.
2. Point out:
   - Zero verification-token prompt on Login or Register.
   - Clearly labeled **DEMO LOGIN — Local Hackathon Environment** (`SYNTHETIC DEMO DATA (lbi_demo)` badge), strictly disabled in production builds.
   - Clicking any role authenticates through the real `POST /api/v1/auth/login` endpoint with Argon2id verification, signed JWT, HttpOnly refresh cookie, and backend RBAC.
3. Click **Sign in as Owner 1** (`owner.manufacturing@lbi.demo`). Notice the top `SYNTHETIC DEMO DATA (lbi_demo)` banner and role badge `BUSINESS_OWNER`.

## Scene 2 — R1 Business Owner Portal, 24-Month Financials & Document Versioning (2 min)
1. In **`/owner`**, show the 3 preloaded Manufacturing businesses:
   - **Vizag Precision Hydraulics Pvt Ltd** (`approved`, Visakhapatnam)
   - **Vijayawada Auto Forgings LLP** (`approved`, Vijayawada)
   - **Kakinada Marine Valves & Castings** (`submitted`, pending Admin review)
2. Open **Finance / BI Analytics**: demonstrate 24 consecutive months of double-entry FY2024-26 revenue & expense history (`2024-04` to `2026-03`) in integer paise.
3. Open **Documents & AI Intelligence**:
   - Inspect **Vizag Precision Hydraulics GST Certificate** showing **v1 -> v2 version history** with SHA-256 checksums.
   - Click **Run AI Document Intelligence** to extract GSTIN (`37AABCV1001M1Z2`), PAN (`AABCV1001M`), CIN, completeness & consistency checks.
4. Open the **Master AI Assistant Drawer** and ask: `"Analyze my FY2025-26 revenue, margin, and risks"` — show grounded metrics and honest provider transparency.

## Scene 3 — R2 Explainable Risk Scoring & 100-Business ROC-AUC Benchmark (2 min)
1. Compare live computed R2 risk scores straight from the 24-month ledgers:
   - **Vizag Precision Hydraulics** -> `22.12` (**LOW**, 0 red flags, 3 top reasons)
   - **Kakinada Marine Valves** -> `49.38` (**MODERATE**, 2 red flags, 3 top reasons)
   - Switch to **Owner 3 — Healthcare** (`Nellore Generic Pharma`) -> `65.48` (**HIGH**, 4 red flags: revenue drop + overdue bills + cash burn)
2. Show the **R2 Model Validation Panel** (`GET /api/v1/ai/master/risk-validation`):
   - **100 synthetic businesses** with known labels & leak-free 60/40 calibration/held-out split:
   - **Held-Out ROC-AUC = `0.9740`** (`n = 40`), **Full 100 ROC-AUC = `0.9896`** (target `>= 0.75`), **Precision = `97.06%`**, **Recall = `82.50%`**.

## Scene 4 — R3 Investor Discovery, Deal Lifecycle, Milestones & Term Sheets (2 min)
1. Sign out and click **Sign in as Investor 1** (`investor.industrial@lbi.demo`).
2. In **`/investor`**:
   - Browse **11 verified, discoverable opportunities** across Manufacturing, Agriculture, Healthcare, Technology, and Retail; filter by sector/state.
   - Open **Watchlist** (3 shortlisted businesses), **Comparisons** (`AP Industrial Manufacturing Comparison`), and **Due Diligence** checklist.
   - Open **Deals Workspace**: show `DEAL-2026-IND-01` (**ACTIVE**), `DEAL-2026-IND-02` (**NEGOTIATION**), and `DEAL-2026-IND-03` (**CANCELLED**), each with **3 dated milestones**, **v1 -> v2 non-binding term sheets** (with PDF download), and **v1 -> v2 deal due-diligence packs**.
   - Optionally sign in as **Investor 2** (`COMPLETED`, `TERM_SHEET_DRAFT`, `INTERESTED`) and **Investor 3** (`APPROVED`, `DISCUSSION`, `DUE_DILIGENCE`, `REJECTED`) to prove all lifecycle stages and strict cross-investor isolation.

## Scene 5 — R4 Admin Governance, Security Isolation & Customer Portal (2 min)
1. Click **Sign in as Super Admin** (`demo.admin@lbi.demo`):
   - Show live DB KPIs: **16 registered businesses**, **11 verified**, **2 pending verification** (`Kakinada Marine Valves`, `Nellore Generic Pharma`), plus rejected & resubmission examples (`Warangal Edge Robotics`, `Kurnool Drip Irrigation`).
   - Open **Audit Logs**: show persisted admin actions (`15+`) and security events (`35+`).
2. Click **Sign in as Customer 1** (`demo.customer@lbi.demo`):
   - Browse `/directory` (11 published public business websites) and open `/b/vizag-precision-hydraulics`.
   - Demonstrate R4 backend enforcement: navigating to `/admin` or calling private financial APIs returns **`403 Forbidden`**; unauthenticated API calls return **`401 Unauthorized`**.
