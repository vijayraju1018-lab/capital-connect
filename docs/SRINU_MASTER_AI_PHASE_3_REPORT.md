# Srinu Master AI Agent — Phase 3 Implementation Report (Explainable Forecasting & Anomaly Detection)

**Date:** 2026-12-19  
**Developer:** Srinu (Master AI Agent Lead)  
**Branch:** `feature/srinu-master-ai` (uncommitted Phase 2 & Phase 3 changes preserved; `main` untouched)  
**Scope:** Phase 3 ONLY — Explainable monthly statistical forecasting, explainable anomaly & risk-signal detection, Master AI routing activation (`business_forecasting`), and isolated `lbi_test` validation. Conversation persistence, frontend redesign, and teammate module rewrites remain out of scope.

---

## 1. Starting-Point Verification & Phase 2 Mismatch Notes

- **Branch & Test Isolation Verified:** Working on `feature/srinu-master-ai` with `NODE_ENV=test` strictly locked to `MONGODB_DB_NAME=lbi_test` (`src/config/env.ts`) via isolated `MongoMemoryReplSet` — zero writes to `lbi_dev` or `lbi_demo`.
- **Reused Existing Services:**
  - Lasya's `RevenueRecordModel`, `ExpenseRecordModel`, `PurchaseOrderModel`, `InventoryItemModel`, `SupplierModel`, `getProjectsAnalytics`, `getLowStockAlertsReport`, `getSupplierPurchaseSummaryReport`, `decimal128ToMinorUnits`, `minorUnitsToDecimalString`, `ChartPayloadDto`, and Indian April–March financial year utilities.
  - Vijay/Srinu's `InvestorResearchReportModel` (existing persisted `riskBand` / `riskScore` research distributions used by `GET /api/v1/investor/analytics`) — now also surfaced in `InvestorIntelligenceAgent`'s `investor_portfolio_analysis` without inventing any new risk score.
- **Minor Phase 2 Report vs. Code Mismatches Documented Honestly:**
  1. Phase 2's `InvestorIntelligenceAgent` (`investor_portfolio_analysis`) read watchlists, EOIs, and due diligence notes, but had not yet surfaced `InvestorResearchReportModel` risk distributions already aggregated by `GET /api/v1/investor/analytics`. Reused and resolved in Phase 3.
  2. Phase 2's Deccan integration fixture seeded 2 months of data; Phase 3 added a dedicated 6-month consecutive synthetic Deccan fixture in `tests/integration/master-ai/phase3-forecasting-anomalies.integration.test.ts` while leaving the Phase 2 test file untouched.

---

## 2. Explainable Statistical Forecasting Methods (`forecasting.service.ts`)

All forecasting methods are **explainable statistical estimators** (`methodType: "EXPLAINABLE_STATISTICAL_ESTIMATOR"`, `version: "1.0.0-statistical"`) — never labeled as trained ML models. All monetary calculations use integer minor units (paise) with explicit half-away-from-zero rounding (`roundToMinorUnits`).

| Method ID | Formula / Behavior | Eligibility |
| --- | --- | --- |
| `naive_last_value` | Baseline: $\hat{y}_{t+h} = y_t$ | Always evaluated as benchmark |
| `damped_linear_trend` | OLS linear trend with explicit damping factor $\phi = 0.85$: $\hat{y}_{n-1+h} = \text{level}_{n-1} + \text{slope}\sum_{k=1}^{h} \phi^k$ | ≥ 4 consecutive months |
| `additive_seasonal_trend` | Linear trend + per-calendar-month additive seasonal residuals computed strictly on training history | ≥ 24 consecutive months ONLY (2 full annual cycles) |

### Data Requirements & Honesty Rules
- **Short-horizon forecast (`1–6` months):** Minimum **4 consecutive monthly observations**.
- **Annual forecast (`12` months):** Minimum **12 consecutive monthly observations**.
- **Missing calendar months:** `findMissingCalendarMonths` detects internal month gaps and returns `INSUFFICIENT_DATA` — **missing months are NEVER silently filled with zero**.
- **Chronological Walk-Forward Evaluation (Zero Future Leakage):** For each evaluation origin $t = \text{minTrain} \dots n-1$, models fit strictly on `[0 .. t-1]` and predict $t$ out-of-sample. MAE and RMSE are computed in integer minor units for all candidates; a model is selected over `naive_last_value` only if its walk-forward RMSE (tie-breaking on MAE) is strictly lower.
- **Uncertainty Intervals:** Approximate 80% (`±1.2816σ√h`) and 95% (`±1.96σ√h`) bounds are emitted ONLY when ≥ 3 out-of-sample residuals exist and residual standard error `> 0`; otherwise `intervalsAvailable: false` with explicit `intervalUnavailableReason`.
- **Chart Separation:** `ChartPayloadDto` explicitly labels historical buckets `(Actual)` and forecast buckets `(Forecast)` across separate `Historical ... (Actual)` and `Forecast ... (Statistical)` datasets.

---

## 3. Explainable Anomaly & Risk Signal Detection (`anomaly-detection.service.ts`)

| Anomaly / Signal Type | Method / Threshold Rule | Source Collection(s) |
| --- | --- | --- |
| `revenue_decline` | Robust MAD Modified Z-Score `<= -2.0` vs prior baseline OR `<= -15%` decline | `revenue_records` |
| `expense_increase` | Robust MAD Modified Z-Score `>= 2.0` vs prior baseline OR `>= +20%` spike | `expense_records` |
| `profit_margin_deterioration` | Net profit margin drop `>= 500 bps` (`5.00 pp`) vs prior median OR flip to negative net profit / zero-revenue loss | `revenue_records,expense_records` |
| `material_price_escalation` | Robust MAD Modified Z-Score `>= 2.0` OR `>= +10%` unit-price rise across POs | `purchase_orders` |
| `project_cost_overrun` | Actual work-order cost exceeds project `budgetAmount` (via `getProjectsAnalytics`) | `projects,work_orders` |
| `project_delay` | Active project past `targetEndDate` with incomplete milestones (via `getProjectsAnalytics`) | `projects` |
| `inventory_shortage` | `availableQuantity <= minimumStockQuantity` (via `getLowStockAlertsReport`) | `inventory_items` |
| `supplier_concentration` | Single supplier accounts for `>= 60%` of total PO spend across `>= 2` POs | `suppliers,purchase_orders` |
| `supplier_payment_delay` | Overdue/past-due unpaid vendor expenses OR unpaid POs past `expectedDeliveryDate` | `expense_records,purchase_orders,supplier_payments` |

Every anomaly finding explicitly sets `isProvenRootCause: false` and carries `observedValue`, `comparisonBaseline`, `methodOrRule`, `affectedPeriod`, `sourceRecordIds`, `limitations`, and a clear non-causation disclaimer.

---

## 4. Actual Evaluation Metrics & API Examples (Isolated `lbi_test` Deccan Fixture)

Fixture: **Deccan Industrial Engineering Pvt Ltd** (`[DEMO]` synthetic tag in isolated `lbi_test`), 6 consecutive months (`2026-04` to `2026-09`), steady revenue growth (`₹4,20,000` → `₹5,45,000`), September expense spike (`₹4,85,000`), steel PO unit price spike (`₹78 → ₹80 → ₹81 → ₹108/kg`), and over-budget project `PRJ-HYD-01` (`₹3,00,000` budget vs `₹3,85,000` work-order labour cost).

### A. `"Forecast my revenue for the next three months."` (`POST /api/v1/ai/master/chat`)
- **Intent:** `REVENUE_FORECAST` | **Status:** `SUCCESS` | **Provider:** `deterministic_fallback` (after simulated OpenAI outage)
- **Selected Method:** `damped_linear_trend` (`v1.0.0-statistical`) — **Beats Naive Baseline (`true`)**
  - Chronological Walk-Forward (`2026-07` to `2026-09`, `3` steps):
    - `damped_linear_trend`: **MAE ₹5,316.67** (`531667` paise), **RMSE ₹6,120.15** (`612015` paise)
    - `naive_last_value`: **MAE ₹25,000.00** (`2500000` paise), **RMSE ₹25,331.14** (`2533114` paise)
- **3-Month Projected Revenue (Q3 FY2026-27):** **₹17,45,998.25** (`174599825` paise)
  - `2026-10`: `₹5,64,938.10` (80% interval: `₹5,55,331.71` – `₹5,74,544.49`)
  - `2026-11`: `₹5,82,897.38` (80% interval: `₹5,69,311.89` – `₹5,96,482.87`)
  - `2026-12`: `₹5,98,162.77` (80% interval: `₹5,81,524.01` – `₹6,14,801.53`)
- **Data Quality:** `SYNTHETIC_DEMO` (`syntheticData: true`)

### B. `"What is my expected profit next quarter?"`
- **Intent:** `PROFIT_FORECAST` | **Status:** `SUCCESS`
- **Selected Method:** `naive_last_value` (`v1.0.0-statistical`) — **Honest Selection (`beatsNaiveBaseline: false`)** because the abrupt September expense shock gave `damped_linear_trend` RMSE `₹63,099.44` vs `naive_last_value` RMSE `₹58,665.72`.
- **3-Month Projected Profit:** **₹1,80,000.00** (`18000000` paise; `₹60,000.00`/month with wide 80% band reflecting volatility).

### C. `"Which material prices increased unusually?"`
- **Intent:** `SUPPLIER_ANALYSIS` | **Status:** `SUCCESS`
- **Finding:** `Unusual material price increase: MS Steel Plate 10mm (STL-MS-10MM)`
  - `observedValue`: `INR 108.00 / kg` (`10800` paise)
  - `comparisonBaseline`: `INR 80.00 / kg (prior 3-order median)` (`8000` paise)
  - `methodOrRule`: `Robust MAD Modified Z-Score (18.89) >= 2.0 and +35.00% over prior median unit price`
  - `isProvenRootCause`: `false` | `evidenceRefs`: all 4 persisted PO IDs

### D. `"Which projects are over budget?"`
- **Intent:** `PROJECT_ANALYSIS` | **Status:** `SUCCESS`
- **Finding:** `Project Port Crane Hydraulic Cylinder Line (PRJ-HYD-01) is over budget` (`INR 385000.00 actual cost` vs `INR 300000.00 approved budget`, variance `₹85,000.00`, linked to exact `projectId`).

### E. `"Is there enough data to forecast annual revenue?"`
- **Intent:** `REVENUE_FORECAST` (`horizonMonths: 12`) | **Status:** `INSUFFICIENT_DATA`
- **Response:** Explains that at least **12 consecutive monthly observations** are required for a 12-month annual revenue forecast, while only 6 observed months exist. Zero fabricated extrapolation.

---

## 5. Files Created & Modified in Phase 3

### Created
- `src/modules/master-ai/services/forecasting.service.ts`
- `src/modules/master-ai/services/anomaly-detection.service.ts`
- `tests/unit/master-ai/phase3-forecasting-anomalies.unit.test.ts`
- `tests/integration/master-ai/phase3-forecasting-anomalies.integration.test.ts`
- `docs/SRINU_MASTER_AI_PHASE_3_REPORT.md`

### Modified
- `src/modules/master-ai/contracts/master-ai.types.ts` (added optional structured anomaly fields to `MasterAiFinding` and `horizonMonths` to `extractedEntities`)
- `src/modules/master-ai/services/intent-classifier.service.ts` (added horizon extraction for `next three months` / `next quarter` / `annual` and natural-language forecast/material-price patterns)
- `src/modules/master-ai/services/task-planner.service.ts` (routed `REVENUE_FORECAST` & `PROFIT_FORECAST` directly to `business_forecasting` with `horizonMonths` and `forecastMetric`)
- `src/modules/master-ai/agents/business-intelligence.agent.ts` (activated `business_forecasting` and wired `detectAuthorizedBusinessAnomalies` into supplier, project, risk, and root-cause workflows)
- `src/modules/master-ai/agents/investor-intelligence.agent.ts` (reused `InvestorResearchReportModel` persisted risk distributions in `investor_portfolio_analysis`)
- `src/modules/master-ai/index.ts` (exported forecasting and anomaly detection services)

---

## 6. Actual Test & Build Results

| Check | Exact Command | Result | Evidence |
| --- | --- | --- | --- |
| **Backend Typecheck** | `npm.cmd run typecheck` | `PASS` | `tsc --noEmit` exit `0` |
| **Backend Build** | `npm.cmd run build` | `PASS` | `tsc -p tsconfig.json` exit `0` |
| **Backend Full Test Suite** | `$env:MONGOMS_VERSION='7.0.14'; npm.cmd test` | `PASS` | **31/31 test files passed, 106/106 tests passed** (`197.51s`) — 27 baseline suites + 2 Phase 2 suites + 2 Phase 3 suites |
| **Frontend Typecheck** | `frontend\npm.cmd run typecheck` | `PASS` | `tsc -b --noEmit` exit `0` |
| **Frontend Lint** | `frontend\npm.cmd run lint` | `PASS` | `eslint .` exit `0` |
| **Frontend Tests** | `frontend\npm.cmd test` | `PASS` | **6/6 test files passed, 15/15 tests passed** (`7.87s`) |
| **Frontend Production Build** | `frontend\npm.cmd run build` | `PASS` | `vite build` succeeded (`73 modules`, `423.29 kB`) |

---

## 7. Limitations & Remaining Work

1. **Seasonality requires ≥ 24 consecutive months:** With fewer than 24 months, seasonality is intentionally skipped rather than overfitted.
2. **Unavailable Teammate Capabilities Unchanged:** Sahithi Document Intelligence (`UNAVAILABLE`) and Vijay valuation/paper-trading (`UNAVAILABLE`) remain honestly marked unavailable.
3. **External Credentials & Live `lbi_demo`:** Live OpenAI/Grok/Atlas credentials remain unconfigured locally; all forecasting & anomaly validations ran on isolated `lbi_test`.
4. **Deferred to Later Phases (Intentionally Out of Phase 3 Scope):** Multi-turn conversation persistence (`master_ai_conversations`), user feedback (`master_ai_feedback`), persisted forecast cache (`ml_forecast_results`), `lbi_demo` Deccan seeder script, and unified 4-portal AI Assistant frontend.
