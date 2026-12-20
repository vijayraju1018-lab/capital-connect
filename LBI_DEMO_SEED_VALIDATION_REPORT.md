# LBI — Preloaded `lbi_demo` Seed Validation Report

**Date Verified:** 2026-12-19  
**Target Database:** `lbi_demo` (strictly isolated via `assertDemoSeedDatabaseAllowed()`; `lbi_dev` and `lbi_test` untouched)  
**Verification Script:** `src/scripts/verify-demo-environment.ts` executed live against `http://127.0.0.1:5000` (with Frontend verified `HTTP 200` on `http://localhost:3000`)

---

## 1. Seeded Dataset Summary (Live Server Startup Output)

| Entity | Seeded Count (`seed-demo-complete.ts`) | Total in `lbi_demo` (incl. Deccan fixture) | Status |
|---|---|---|---|
| Demo User Accounts (Argon2id hashed) | 10 primary accounts | 14 total users | **PASS** |
| Fictional Businesses across 5 Sectors | 15 businesses | 16 total businesses | **PASS** |
| Financial History per New Business | 24 consecutive months (`2024-04` -> `2026-03`) | 360+ revenue & 360+ expense double-entry pairs | **PASS** |
| Verification Status Coverage | 10 approved, 2 pending (`submitted`/`under_review`), 2 rejected, 1 `resubmission_required` | 11 approved + 5 non-approved | **PASS** |
| Published Investment Opportunities | 10 opportunities | 11 discoverable opportunities | **PASS** |
| Published Public Business Websites | 10 websites | 11 public directory listings | **PASS** |
| Real Stored PDF Documents (SHA-256) | 20 docs (incl. v1 -> v2 version history) | 18 active central docs + historical v1 revisions | **PASS** |
| Investor Profiles (KYC Verified) | 3 full investor portfolios | 4 investor accounts | **PASS** |
| R3 Deals Across All Lifecycle Stages | 10 deals (`INTERESTED`, `DISCUSSION`, `DUE_DILIGENCE`, `TERM_SHEET_DRAFT`, `NEGOTIATION`, `APPROVED`, `ACTIVE`, `COMPLETED`, `REJECTED`, `CANCELLED`) | 11 total deals (every deal has **3 dated milestones**, versioned term sheets & docs) | **PASS** |
| Admin Governance & Security Audit Logs | 15+ admin actions, 35+ security events | Verified via `/api/v1/admin/compliance/audit-stream` | **PASS** |

---

## 2. Live 10-Account Sign-In & Portal Verification Results

Every one of the 10 demo accounts was signed in separately via `POST /api/v1/auth/login` and verified against its permitted portal endpoints:

| # | Account | Login | Verified Live Records |
|---|---|---|---|
| 1 | `demo.admin@lbi.demo` (`SUPER_ADMIN`) | **PASS** | Dashboard `200` (`totalUsers=14`, `registeredBusinesses=16`, `verifiedBusinesses=11`, `pendingBusinessVerifications=2`), Central Docs `18` active, Audit Stream `200` (`adminActions=15`, `securityEvents=35`) |
| 2 | `owner.manufacturing@lbi.demo` (`BUSINESS_OWNER`) | **PASS** | `3` businesses (`submitted`, `approved`, `approved`), Financial Analytics `200`, Vizag GST Doc `latestVersion=2` (`totalVersions=2`), `2` deals |
| 3 | `owner.agriculture@lbi.demo` (`BUSINESS_OWNER`) | **PASS** | `3` businesses (`resubmission_required`, `approved`, `approved`), Financial Analytics `200`, `2` deals |
| 4 | `owner.healthcare@lbi.demo` (`BUSINESS_OWNER`) | **PASS** | `3` businesses (`under_review`, `approved`, `approved`), Financial Analytics `200`, `2` deals |
| 5 | `owner.technology@lbi.demo` (`BUSINESS_OWNER`) | **PASS** | `3` businesses (`rejected`, `approved`, `approved`), Financial Analytics `200`, `2` deals |
| 6 | `owner.retail@lbi.demo` (`BUSINESS_OWNER`) | **PASS** | `3` businesses (`rejected`, `approved`, `approved`), Financial Analytics `200`, `2` deals |
| 7 | `investor.industrial@lbi.demo` (`INVESTOR`) | **PASS** | Portfolio `200`, `11` opportunities, `3` watchlisted, `1` comparison, `1` DD note, `3` deals (`ACTIVE`, `NEGOTIATION`, `CANCELLED` — 3 milestones each, v1/v2 term sheets & docs), `1` AI conversation |
| 8 | `investor.agri@lbi.demo` (`INVESTOR`) | **PASS** | Portfolio `200`, `11` opportunities, `3` watchlisted, `1` comparison, `1` DD note, `3` deals (`COMPLETED`, `TERM_SHEET_DRAFT`, `INTERESTED` — 3 milestones each), `1` AI conversation |
| 9 | `investor.techhealth@lbi.demo` (`INVESTOR`) | **PASS** | Portfolio `200`, `11` opportunities, `3` watchlisted, `1` comparison, `1` DD note, `4` deals (`APPROVED`, `DISCUSSION`, `DUE_DILIGENCE`, `REJECTED` — 3 milestones each), `1` AI conversation |
| 10 | `demo.customer@lbi.demo` (`CUSTOMER`) | **PASS** | Customer Profile `200`, Public Directory `200` (`11` published businesses) |

---

## 3. Live R2 Risk Score & 100-Business Benchmark Validation

- **100-Business Reproducible Benchmark (`GET /api/v1/ai/master/risk-validation`):**
  - `sampleSize = 100`, **Full ROC-AUC = `0.9896`**, **Held-Out Split ROC-AUC = `0.9740`** (target `>= 0.75`), **Precision = `0.9706`**, **Recall = `0.8250`**.
- **Live Business Risk Scores Computed from 24-Month `lbi_demo` Ledgers (`POST /api/v1/ai/master/risk-score`):**
  - `Vizag Precision Hydraulics Pvt Ltd` -> **`22.12` (`LOW`)**, 3 top reasons, 0 red flags
  - `Vijayawada Auto Forgings LLP` -> **`28.35` (`LOW`)**, 3 top reasons, 1 red flag
  - `Kakinada Marine Valves & Castings` -> **`49.38` (`MODERATE`)**, 3 top reasons, 2 red flags
  - `Nellore Generic Pharma Distributors` -> **`65.48` (`HIGH`)**, 3 top reasons, 4 red flags
  - `Warangal Edge Robotics Systems` -> **`65.48` (`HIGH`)**, 3 top reasons, 4 red flags

---

## 4. Live R4 Backend Security Enforcement Verification (8/8 PASS)

| # | Security Scenario | Expected HTTP | Actual Live HTTP | Result |
|---|---|---|---|---|
| 1 | Business Owner 1 accessing own business | `200` | `200` | **PASS** |
| 2 | Business Owner 1 attempting to access Owner 2's business | `403` / `404` | `403` | **PASS** |
| 3 | Business Owner 1 attempting to access Owner 2's financials | `403` / `404` | `403` | **PASS** |
| 4 | Investor 1 attempting to access Investor 2's private deal | `403` / `404` | `403` | **PASS** |
| 5 | Investor 1 attempting an Admin dashboard action | `403` | `403` | **PASS** |
| 6 | Customer 1 attempting to access private business financials | `403` | `403` | **PASS** |
| 7 | Unauthenticated request to `/api/v1/deals` | `401` | `401` | **PASS** |
| 8 | Express rate-limiter headers (`ratelimit-limit`) enforced | `true` | `true` | **PASS** |

---

## 5. Build & UI Verification
- Backend `npm run typecheck`: **PASS** (0 errors)
- Frontend `typecheck`, `lint`, Vitest (**10/10 files, 23/23 tests PASS**), `vite build`: **PASS**
- Localhost live servers confirmed running: `http://localhost:3000` (`HTTP 200`) and `http://127.0.0.1:5000` (`dbName=lbi_demo`, `status=ok`).
