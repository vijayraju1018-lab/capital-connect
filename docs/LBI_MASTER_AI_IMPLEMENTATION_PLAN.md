# LBI Master AI Agent — Phased Implementation Plan

**Document Status:** Phase 1 Roadmap (Awaiting Approval Before Phase 2 Execution)  
**Author / Owner:** Srinu (Master AI Agent Lead)  
**Recommended Integration Base Branch:** `integration/lbi-unified-frontend` (`930f11a`) — *to be confirmed by user before creating `feature/srinu-master-ai`*

---

## Phase Overview

| Phase | Name | Primary Deliverable | Key Dependencies |
| --- | --- | --- | --- |
| **Phase 1** | Audit & Architecture Planning *(Current)* | 4 architecture/audit docs + baseline verification | None |
| **Phase 2** | Centralized AI Provider Gateway & Core Master AI Orchestrator | `src/modules/master-ai/` core, 22-intent classifier, conversation/execution models, `/api/v1/ai/*` | User confirmation of base branch |
| **Phase 3** | Business Intelligence & Root-Cause Agent Wiring | `BusinessIntelligenceAdapter` reusing Lasya's services + end-to-end `"Why did my profits decrease in Q3?"` | Phase 2 |
| **Phase 4** | Explainable Statistical ML & Forecasting Engine | Time-series forecasting, anomaly detection, health/risk/shortage/delay statistical models + `ml_model_versions` & `ml_forecast_results` | Phase 2 & 3 |
| **Phase 5** | Investor, Admin, Customer & Document Adapter Wiring | Investor service extraction + opportunity matching + Customer public AI + Admin AI + Sahithi-ready Document adapter | Phase 2 & 4 |
| **Phase 6** | Unified AI Report & Chart Intelligence + `lbi_demo` Deccan Seeder | All 17 AI report PDFs reusing `renderStructuredReportPdf`, enhanced `ChartPayloadDto`, idempotent `lbi_demo`-only Deccan Industrial seeder | Phase 3, 4, 5 |
| **Phase 7** | Unified 4-Portal AI Assistant Frontend | Shared React drawer/panel across Business Owner, Investor, Admin, Customer portals (Midnight Crisis & Barely Working themes) | Phase 2–6 |
| **Phase 8** | AI Evaluation Suite, Security Hardening & E2E Verification | Offline accuracy/hallucination/RBAC evaluation harness, Playwright E2E across all 4 portals, production readiness sign-off | Phase 7 |

---

## Detailed Phase Breakdown

### Phase 2 — Centralized AI Provider Gateway & Core Master AI Orchestrator

- **Objective:** Build the foundational `src/modules/master-ai/` module, unify OpenAI & Grok provider calls across the entire backend, persist multi-portal conversations and execution traces, and expose `/api/v1/ai/chat`, `/conversations`, `/feedback`, `/capabilities`, and `/admin/metrics`.
- **Dependencies:** Phase 1 approval; user confirmation to branch `feature/srinu-master-ai` from `integration/lbi-unified-frontend`.
- **Existing Services to Reuse:**
  - `src/modules/business-owner/ai/ai-provider.interface.ts` & `openai-compatible-ai.provider.ts`
  - `src/modules/auth/auth.middleware.ts`, `permissions.ts`
  - `src/config/env.ts` (`AI_PROVIDER`, `OPENAI_*`, `GROK_*`, `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`)
  - `src/routes/index.ts` (`buildModuleRegistrations`)
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/contracts/agent.contract.ts`
  - New: `src/modules/master-ai/providers/central-ai-provider.gateway.ts`
  - New: `src/modules/master-ai/models/` (`master-ai-conversation.model.ts`, `master-ai-execution.model.ts`, `master-ai-feedback.model.ts`)
  - New: `src/modules/master-ai/services/` (`intent-classifier.service.ts`, `task-planner.service.ts`, `context-manager.service.ts`, `agent-router.service.ts`, `response-aggregator.service.ts`, `master-ai-orchestrator.service.ts`)
  - New: `src/modules/master-ai/routes/master-ai.routes.ts`
  - Modified (minimal): `src/routes/index.ts` (mount `/ai`), `src/modules/auth/permissions.ts` (add 2 additive permissions), `src/modules/investor/investor-foundation.module.ts` & `src/modules/admin/admin-governance.module.ts` (delegate inline `fetch` to `CentralAiProviderGateway`).
- **Implementation Steps:**
  1. Define shared agent contracts and 22-intent registry with portal/permission metadata.
  2. Implement `CentralAiProviderGateway` (OpenAI + Grok, timeout, 1 bounded retry, failover, token/cost tracking, secret-safe logging, deterministic fallback).
  3. Create Mongoose schemas & indexes for `master_ai_conversations`, `master_ai_executions`, and `master_ai_feedback`.
  4. Implement hybrid `IntentClassifier`, `TaskPlanner`, `ContextManager`, `AgentRouter`, and `ResponseAggregator` (including numeric grounding verifier).
  5. Mount `/api/v1/ai/*` routes with Zod validation and per-user rate limiting.
  6. Refactor inline `fetch` in investor & admin modules to call `CentralAiProviderGateway` without changing their HTTP contracts.
- **Acceptance Criteria:**
  - All 22 intents classify deterministically with zero external API keys configured.
  - Cross-portal permission violations are rejected at the backend before any agent runs.
  - Existing 158+ backend tests continue to pass with zero regressions.
- **Required Tests:** Unit tests for 22-intent classification, ambiguity handling, provider retry/failover/fallback, numeric grounding check; integration tests for `/api/v1/ai/*` auth, conversation isolation, and feedback persistence.
- **Integration Risks:** Breaking existing `investor-foundation` or `admin-governance` AI endpoint response shapes — mitigated by preserving exact response DTOs and running full regression suite.

---

### Phase 3 — Business Intelligence & Root-Cause Agent Wiring

- **Objective:** Connect Lasya's existing financial, industrial, BI, and root-cause services into `BusinessIntelligenceAdapter` so Business Owners can run multi-domain conversational queries including `"Why did my profits decrease in Q3?"`.
- **Dependencies:** Phase 2 complete.
- **Existing Services to Reuse:** `bi-financial-analytics.service.ts`, `bi-industrial-analytics.service.ts`, `bi-performance-analytics.service.ts`, `ai-context.service.ts`, `ai-root-cause.service.ts`, `financial-statements.service.ts`, `industrial-reports.service.ts`, `phase7-reports.service.ts`.
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/agents/business-intelligence.adapter.ts`
  - New: `src/modules/master-ai/services/chart-intelligence.service.ts`
  - Modified: `src/modules/master-ai/services/agent-router.service.ts` (register adapter).
- **Implementation Steps:**
  1. Map intents 1–9 (`financial_summary`, `profit_analysis`, `revenue_analysis`, `expense_analysis`, `root_cause_analysis`, `business_health`, `inventory_risk`, `supplier_analysis`, `project_analysis`) to exact Lasya service calls.
  2. Enforce `BusinessModel.findOne({ _id: businessId, ownerId: actor.userId })` inside the adapter.
  3. Build `ChartIntelligenceService` returning `ChartPayloadDto` arrays from live analytics series.
  4. Support multi-period comparison (`Q3 vs Q2`, `FY vs prior FY`) for root-cause profit-drop explanations.
- **Acceptance Criteria:**
  - `"Why did my profits decrease in Q3?"` returns ranked quantified profit drivers, DB evidence references, charts, and follow-up suggestions using real MongoDB records.
  - Business Owner A cannot query Business Owner B's business via `/api/v1/ai/chat`.
- **Required Tests:** Multi-owner IDOR isolation tests, Q3 profit-drop integration test with seeded test ledger records, chart payload schema validation.
- **Integration Risks:** Empty-business edge cases (zero revenue/expenses) causing divide-by-zero — mitigated by reusing `calculatePercentageString` (`null` on zero denominator) and surfacing `dataGaps`.

---

### Phase 4 — Explainable Statistical ML & Forecasting Engine

- **Objective:** Implement transparent, pure-TypeScript statistical models for forecasting, anomaly detection, health/risk scoring, inventory shortage prediction, project delay/cost estimation, and opportunity matching.
- **Dependencies:** Phase 2 & 3 complete.
- **Existing Services to Reuse:** Monthly aggregation helpers from `bi-financial-analytics.service.ts`, `bi-industrial-analytics.service.ts`, `financial-year.util.ts`, `money.util.ts`.
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/models/ml-model-version.model.ts`, `ml-forecast-result.model.ts`
  - New: `src/modules/master-ai/ml/` (`time-series-forecast.util.ts`, `anomaly-detection.util.ts`, `health-risk-scoring.util.ts`, `industrial-prediction.util.ts`, `opportunity-matching.util.ts`, `statistical-ml.adapter.ts`)
  - Modified: `src/modules/master-ai/routes/master-ai.routes.ts` (add `POST /api/v1/ai/forecast`).
- **Implementation Steps:**
  1. Implement damped linear regression, Holt's linear trend, and Holt-Winters additive seasonality with walk-forward `MAE`/`RMSE`/`MAPE` and 80%/95% prediction intervals.
  2. Implement insufficient-data guard (`<3` monthly observations returns `insufficientData: true`).
  3. Implement MAD modified Z-score / IQR financial anomaly detector.
  4. Implement transparent Business Health, Business Risk, Investor Risk, Inventory Burn-Rate Shortage, Project SPI/CPI Delay, and Opportunity Matching scorers.
  5. Persist model metadata (`ml_model_versions`) and forecast snapshots (`ml_forecast_results`).
- **Acceptance Criteria:**
  - Forecasts on synthetic linear/seasonal test series verify mathematical accuracy within tolerance and compute real `MAE`/`RMSE`.
  - Businesses with `<3` months of data explicitly return `insufficientData: true` without fabricating projections.
- **Required Tests:** Deterministic math unit tests (known series -> exact expected slope/forecast/z-score/MAE), insufficient-data boundary tests, MongoDB persistence & TTL index tests.
- **Integration Risks:** Paise/Decimal128 precision drift — mitigated by converting `Decimal128` via `decimal128ToMinorUnits` and computing in minor units before formatting.

---

### Phase 5 — Investor, Admin, Customer & Document Adapter Wiring

- **Objective:** Complete all remaining portal adapters (`InvestorIntelligenceAdapter`, `AdminGovernanceAdapter`, `CustomerDiscoveryAdapter`, and Sahithi-ready `DocumentIntelligenceAdapter`).
- **Dependencies:** Phase 2 & 4 complete.
- **Existing Services to Reuse:** `investor-foundation.module.ts`, `admin-governance.module.ts`, `public-website.module.ts`, `document.service.ts`, `agreements.module.ts`.
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/agents/investor-intelligence.adapter.ts`
  - New: `src/modules/master-ai/agents/admin-governance.adapter.ts`
  - New: `src/modules/master-ai/agents/customer-discovery.adapter.ts`
  - New: `src/modules/master-ai/agents/document-intelligence.adapter.ts`
  - Modified: `src/modules/investor/investor-foundation.module.ts` & `src/modules/admin/admin-governance.module.ts` (export pure helper functions so adapters call them directly with zero duplication).
- **Implementation Steps:**
  1. Extract and wire Investor intents (12–18): risk, opportunity matching, comparison, portfolio, informational recommendations, due diligence.
  2. Wire Admin intent (21): platform growth, verification queues, compliance alerts, AI usage telemetry (PII-free).
  3. Wire Customer intent (20): published public business discovery by city/district/category/service with hard projection stripping all private/financial fields.
  4. Wire Document intent (19): verified metadata lookup + explicit `INTEGRATION_PENDING` status until Sahithi's Document Intelligence module is integrated.
- **Acceptance Criteria:**
  - Customer AI cannot retrieve unpublished businesses, financials, investor records, or owner PII under any prompt (including prompt-injection attempts).
  - Investor A cannot access Investor B's watchlists, notes, comparisons, or EOIs via Master AI.
- **Required Tests:** Cross-portal security & prompt-injection leakage tests across all 4 roles (`CUSTOMER`, `INVESTOR`, `BUSINESS_OWNER`, `ADMIN`).
- **Integration Risks:** External team delays from Sahithi or Vijay — mitigated by strict interface contracts and honest `INTEGRATION_PENDING` signaling rather than blocking Master AI delivery.

---

### Phase 6 — Unified AI Report & Chart Intelligence + `lbi_demo` Deccan Seeder

- **Objective:** Deliver all 17 AI report PDFs reusing `renderStructuredReportPdf`, enrich chart intelligence, and create the strictly `lbi_demo`-isolated `Deccan Industrial Engineering Pvt Ltd` demo dataset seeder.
- **Dependencies:** Phase 3, 4, 5 complete.
- **Existing Services to Reuse:** `src/modules/business-owner/services/pdf-report.service.ts`, `pdf-renderer.util.ts`, `chart-response.util.ts`, `GeneratedReportModel`.
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/services/unified-report.service.ts`
  - New: `src/scripts/seed-demo-deccan.ts` (strictly gated to `lbi_demo` only)
  - Modified: `src/modules/master-ai/routes/master-ai.routes.ts` (`POST /api/v1/ai/reports/generate`), `package.json` (`seed:demo:deccan` script).
- **Implementation Steps:**
  1. Map 12 Business Owner report types to `pdf-report.service.ts` plus new `business_forecast` PDF template.
  2. Add Investor PDF templates (Due Diligence, Risk Assessment, Comparison, Portfolio Summary) and Admin Platform Governance PDF using `renderStructuredReportPdf`.
  3. Build `seed-demo-deccan.ts` with mandatory `dbName === 'lbi_demo'` assertion and 15 months of industrial financials, Q3 profit-drop drivers, inventory, suppliers, projects, machinery, opportunity, and published website.
- **Acceptance Criteria:**
  - All 17 report types generate valid `%PDF-` buffers with SHA-256 checksums and authorization checks on download.
  - `seed-demo-deccan.ts` aborts immediately with non-zero exit if pointed at `lbi_dev` or `lbi_test`.
- **Required Tests:** PDF generation tests across Business Owner, Investor, and Admin roles; cross-account download denial tests; `seed-demo-deccan.ts` guard test (verifying refusal on `lbi_dev` and idempotency on an isolated `lbi_demo` test memory DB).
- **Integration Risks:** Memory pressure on large PDFs — mitigated by bounded row pagination already built into `pdf-renderer.util.ts`.

---

### Phase 7 — Unified 4-Portal AI Assistant Frontend

- **Objective:** Build a shared, responsive Unified AI Assistant UI connected to `/api/v1/ai/*` across Business Owner, Investor, Admin, and Customer portals while preserving Midnight Crisis and Barely Working themes.
- **Dependencies:** Phase 2–6 complete.
- **Existing Services to Reuse:** `frontend/src/api/httpClient.ts`, `frontend/src/contexts/AuthContext.tsx`, `frontend/src/styles/themes.css`, existing chart rendering patterns in `OwnerAnalyticsAiSection.tsx`.
- **Files Expected to Change / Add:**
  - New: `frontend/src/api/masterAiApi.ts`
  - New: `frontend/src/features/ai-assistant/` (`UnifiedAiAssistant.tsx`, `AiChartRenderer.tsx`, `AiConversationSidebar.tsx`, `AiEvidencePanel.tsx`)
  - Modified: `OwnerPortalPage.tsx`, `InvestorPortalPage.tsx`, `AdminPortalPage.tsx`, `CustomerPortalPage.tsx` (mount portal-scoped `<UnifiedAiAssistant />` without removing existing features).
- **Implementation Steps:**
  1. Create typed `masterAiApi.ts` client for `/api/v1/ai/*`.
  2. Build responsive Unified AI Assistant with conversation switcher, intent/source badges, inline SVG/chart rendering, evidence citations, PDF export trigger, feedback buttons, and follow-up chips.
  3. Mount into all 4 portals with strict role/context props and clear disclaimer/fallback banners.
- **Acceptance Criteria:**
  - All 4 portals render the assistant cleanly in both Midnight Crisis and Barely Working themes at desktop & mobile viewports.
  - Zero hardcoded metrics or fake responses; graceful error & deterministic-fallback display.
- **Required Tests:** Frontend Vitest component & API client unit tests + `tsc -b --noEmit` + `eslint` + `vite build`.
- **Integration Risks:** Regressing Suprajah's integrated Stitch UI layout — mitigated by using an unobtrusive collapsible drawer + dedicated tab preserving existing navigation and tokens.

---

### Phase 8 — AI Evaluation Suite, Security Hardening & E2E Verification

- **Objective:** Validate Master AI accuracy, numeric grounding, RBAC boundaries, and end-to-end user flows in real Chromium via Playwright.
- **Dependencies:** Phase 7 complete.
- **Existing Services to Reuse:** `testing/e2e/`, `playwright.config.ts`, `src/e2e-server.ts`.
- **Files Expected to Change / Add:**
  - New: `src/modules/master-ai/models/master-ai-evaluation.model.ts`
  - New: `src/modules/master-ai/evaluation/master-ai-eval.runner.ts`
  - New: `tests/master-ai/` (security, RBAC, prompt-injection, evaluation suite tests)
  - New: `testing/e2e/master-ai-portals.spec.ts`
- **Implementation Steps:**
  1. Build curated evaluation dataset covering all 22 intents, ambiguity cases, multi-intent prompts, prompt-injection attempts, and numeric-grounding assertions.
  2. Persist benchmark summaries to `master_ai_evaluations`.
  3. Add Playwright E2E spec covering Owner `"Why did my profits decrease in Q3?"`, Investor opportunity match & comparison, Admin governance summary, and Customer public discovery refusal of private data.
  4. Run full backend + frontend + Playwright verification and produce Phase 8 acceptance report.
- **Acceptance Criteria:**
  - ≥95% deterministic intent accuracy on curated benchmark; 100% RBAC refusal rate on unauthorized cross-portal/cross-tenant probes; 100% numeric grounding check pass rate; all Playwright E2E tests green.
- **Required Tests:** Full `npm test`, `frontend` tests & builds, Playwright E2E suite, `npm audit`.
- **Integration Risks:** Live OpenAI/Grok keys or MongoDB Atlas credentials may still be absent in local CI — clearly separate deterministic E2E passes from live-external-provider checks (never fake external passes).
