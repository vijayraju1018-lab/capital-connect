# LBI Master AI Agent Architecture

**Document Status:** Phase 1 Architecture Plan (Design Only — No Code Implemented Yet)  
**Author / Owner:** Srinu (Master AI Agent Lead)  
**Target Codebase:** `C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect` (`src/` authoritative backend, `frontend/` React+Vite frontend)  
**Baseline Branch:** `integration/lbi-unified-frontend` (commit `930f11a`)

---

## 1. Architectural Principles

1. **Single Authoritative Backend:** All Master AI orchestration lives in a new cohesive backend module `src/modules/master-ai/` mounted under `/api/v1/ai/*` via `src/routes/index.ts`. No separate microservice or duplicate server is introduced.
2. **Reuse Before Build:** Every specialized domain computation calls existing verified services (Lasya's `src/modules/business-owner/services/*`, Vijay/Srinu's `src/modules/investor/investor-foundation.module.ts`, Srinu's `src/modules/admin/admin-governance.module.ts`, and `src/modules/public-website/public-website.module.ts`) through typed adapter contracts.
3. **Zero Fabricated Data:** Neither LLMs nor ML estimators may invent revenue, profit, risk scores, valuations, or business listings. Every numerical claim must carry a verified database evidence reference or be explicitly tagged as an explainable statistical forecast with confidence intervals and sample size.
4. **Backend-Enforced RBAC & Data Isolation:** Every request passes `createAuthenticateMiddleware`, permission checks (`src/modules/auth/permissions.ts`), and resource ownership verification before any sub-agent runs. Customer AI is strictly constrained to published public business disclosures.
5. **Deterministic-First Resilience:** When OpenAI and Grok keys are unconfigured, rate-limited, or unavailable, the Master AI Agent still executes intent classification, sub-agent queries, statistical computations, charts, and structured deterministic summaries—clearly flagging `aiNarrativeMode: "deterministic_fallback"`.
6. **Regulatory & Honesty Guardrails:** All investor insights carry non-advisory disclaimers. Real-money securities execution, brokerage, custody, and withdrawals remain strictly disabled.

---

## 2. Central Master AI Agent Architecture

```mermaid
flowchart TD
    UI["Unified 4-Portal AI Assistant (React + Vite)"] --> API["/api/v1/ai/* Express Router"]
    API --> AUTH["Auth, RBAC & Tenant Guard (Supraja/Srinu Auth)"]
    AUTH --> ORCH["MasterAiOrchestrator"]

    ORCH --> IC["IntentClassifier (Rule + LLM Hybrid, 22 Intents)"]
    ORCH --> CM["ContextManager (Portal Scope, History, FY Window)"]
    ORCH --> TP["TaskPlanner (Single & Multi-Intent DAG)"]

    TP --> ROUTER["AgentRouter (Permission-Filtered Dispatch)"]
    ROUTER --> BI["BusinessIntelligenceAdapter (Lasya Services)"]
    ROUTER --> INV["InvestorIntelligenceAdapter (Vijay/Srinu Services)"]
    ROUTER --> DOC["DocumentIntelligenceAdapter (Sahithi - External/Pending)"]
    ROUTER --> PUB["CustomerDiscoveryAdapter (Public Website Module)"]
    ROUTER --> ADM["AdminGovernanceAdapter (Admin Analytics Module)"]
    ROUTER --> ML["StatisticalMlEngine (Forecasting, Anomalies, Scoring)"]

    BI --> AGG["ResponseAggregator & Numeric Verifier"]
    INV --> AGG
    DOC --> AGG
    PUB --> AGG
    ADM --> AGG
    ML --> AGG

    AGG --> PROV["CentralAiProviderGateway (OpenAI / Grok + Fallback)"]
    AGG --> CHART["ChartIntelligenceEngine (ChartPayloadDto)"]
    AGG --> REP["UnifiedReportCoordinator (pdf-renderer.util.ts)"]

    PROV --> MEM["ConversationMemory & ExecutionAudit (MongoDB)"]
    CHART --> MEM
    REP --> MEM
    MEM --> UI
```

### Core Components (`src/modules/master-ai/`)

| Component | Responsibility |
| --- | --- |
| `MasterAiOrchestrator` | Coordinates end-to-end execution lifecycle (`requestId`, `traceId`, auth context, timeout budget, partial-failure recovery). |
| `IntentClassifier` | Maps user messages to one or more of the 22 canonical intents with confidence score (`0.0–1.0`), extracted entities (`businessId`, `financialYear`, `quarter`, `month`, `compareIds`), and ambiguity detection. |
| `TaskPlanner` | Builds a deterministic execution plan (parallel read steps + optional ML enrichment + synthesis step) so multi-part queries execute cleanly without unbounded agent loops. |
| `ContextManager` | Loads active portal role, scoped `businessId` or `investorUserId`, last `N` conversation turns from `master_ai_conversations`, and resolves Indian FY (`April–March`) windows via `resolveBiPeriod`. |
| `AgentRouter` | Enforces role/permission compatibility per target agent, invokes specialized adapters with per-agent timeouts, and normalizes outputs into `AgentOutput`. |
| `ResponseAggregator` | Merges multi-agent metrics, evidence citations, warnings, and chart payloads; verifies LLM narrative figures against raw agent facts (numeric grounding guard). |
| `CentralAiProviderGateway` | Unified OpenAI/Grok gateway with timeout, bounded retry, provider failover, token/cost telemetry, prompt-injection sanitization, and deterministic fallback. |
| `ChartIntelligenceEngine` | Converts agent/ML series into canonical `ChartPayloadDto` payloads (`line`, `bar`, `pie`, `donut`, `area`, plus forecast confidence band metadata). |
| `UnifiedReportCoordinator` | Extends `pdf-report.service.ts` (`renderStructuredReportPdf`) to produce 17 structured PDF/JSON executive reports across Business Owner, Investor, and Admin portals. |
| `MasterAiAuditLogger` | Persists sanitized execution traces (zero PII/secrets/raw prompts with credentials) into `master_ai_executions` and links sensitive actions to `admin_action_logs` / `business_audit_logs`. |

### End-to-End Trace Example: `"Why did my profits decrease in Q3?"`

1. **Authenticate & Authorize:** Validate JWT via `createAuthenticateMiddleware`, confirm `BUSINESS_OWNER` role (`PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN`), verify `ownerId === req.auth.userId` for the active `businessId`.
2. **Load Context:** `ContextManager` loads recent thread context from `master_ai_conversations` and resolves `Q3` using Indian FY rules (`Oct–Dec` of the active FY via `src/modules/business-owner/utils/financial-year.util.ts`) plus prior baseline (`Q2` and prior-FY `Q3`).
3. **Classify Intent:** `IntentClassifier` identifies primary intent `root_cause_analysis` (confidence `0.94`) and secondary intent `profit_analysis` (`0.88`), extracting `{ quarter: 'Q3', metric: 'net_profit' }`.
4. **Plan Tasks:** `TaskPlanner` schedules parallel calls:
   - `BusinessIntelligenceAdapter.getFinancialAnalytics(Q3 vs Q2)`
   - `BusinessIntelligenceAdapter.runRootCauseAnalysis(Q3)`
   - `BusinessIntelligenceAdapter.getExpenseAnalytics(Q3)` & `getRevenueAnalytics(Q3)`
   - `BusinessIntelligenceAdapter.getOperationsAndProjectsSnapshot(Q3)` (material variance, project overruns, machine downtime)
   - `StatisticalMlEngine.detectFinancialAnomalies(businessId, Q3)`
5. **Dispatch & Collect Facts:** `AgentRouter` executes all tasks in parallel with isolated error boundaries; each returns exact paise/decimal strings and database record IDs.
6. **Verify & Rank Drivers:** `ResponseAggregator` ranks quantified profit-drop contributors (e.g., raw material expense spike, revenue contraction in a category, project budget overrun, scrap/downtime cost) and detects any missing data gaps (e.g., incomplete expense records).
7. **Build Chart Payloads:** `ChartIntelligenceEngine` constructs:
   - Monthly Revenue vs Expense vs Net Profit trend (`line`/`bar`),
   - Expense Category Variance breakdown (`bar`),
   - Profit Bridge / Driver Impact summary (`bar`).
8. **Synthesize Narrative:** `CentralAiProviderGateway` sends *only* structured JSON facts (never raw DB dumps or secrets) to OpenAI/Grok with strict numeric-grounding instructions; if unconfigured/unavailable, builds a clean deterministic explanation from the ranked root-cause rules.
9. **Numeric Guardrail Check:** Post-processor verifies every currency/percentage figure cited in the response aligns with `AgentOutput.facts` or flags/falls back on mismatch.
10. **Persist Memory & Execution Trace:** Saves user message + assistant reply + chart payloads + citations to `master_ai_conversations` and latency/provider/token/cost metrics to `master_ai_executions`.
11. **Return Response:** Returns structured response containing executive answer, ranked root causes with evidence, interactive charts, data gaps, and 3 actionable follow-ups (e.g., *"Generate Q3 Root-Cause PDF Report"*, *"Forecast Q4 Net Profit"*, *"Show top expense spikes"*).

---

## 3. Intent Classification & Routing Design (22 Canonical Intents)

### Hybrid Two-Stage Classifier

- **Stage 1 (Deterministic Lexical + Pattern Scorer — Always Available, <5 ms):** Weighted domain keyword, entity, and portal-prior scoring handles clear single-intent queries and provides 100% offline/no-API-key operation.
- **Stage 2 (LLM Structured Classifier — Optional Escalation):** Triggered only when Stage 1 top confidence `< 0.78`, top-2 gap `< 0.12`, or multi-clause conjunctions are detected, *and* an external AI provider is configured.
- **Ambiguity Handling:** If final top confidence `< 0.55`, the orchestrator does not guess; it returns a clarifying question with 2–3 portal-valid intent options.
- **Multi-Intent Support:** Queries like *"Compare Business A and B and generate an investor report"* decompose into ordered steps (`business_comparison` -> `investor_report`) capped at 3 sub-intents per turn.

### Complete 22-Intent Routing Matrix

| # | Intent ID | Allowed Portals / Roles | Target Agent(s) | Primary Reused Backend Service(s) |
| --- | --- | --- | --- | --- |
| 1 | `financial_summary` | `BUSINESS_OWNER`, `ADMIN` (scoped) | Business Intelligence | `getExecutiveDashboardOverview`, `getFinancialDashboard`, `getProfitAndLossStatement`, `getBalanceSheetStatement`, `getCashFlowStatement` |
| 2 | `profit_analysis` | `BUSINESS_OWNER` | Business Intelligence + ML | `getFinancialAnalytics`, `getProfitAndLossStatement`, `detectFinancialAnomalies` |
| 3 | `revenue_analysis` | `BUSINESS_OWNER` | Business Intelligence + ML | `getRevenueAnalytics`, `getRevenueSummary` |
| 4 | `expense_analysis` | `BUSINESS_OWNER` | Business Intelligence + ML | `getExpenseAnalytics`, `getExpenseSummary`, `detectFinancialAnomalies` |
| 5 | `root_cause_analysis` | `BUSINESS_OWNER` | Business Intelligence + ML | `runRootCauseAnalysis`, `getBusinessInsights`, `getOperationsAnalytics`, `getProjectsAnalytics` |
| 6 | `business_health` | `BUSINESS_OWNER`, `INVESTOR` (disclosed) | Business Intelligence + ML | `getBusinessPerformanceAnalytics`, `getFinancialAnalytics`, `scoreBusinessHealth` |
| 7 | `inventory_risk` | `BUSINESS_OWNER` | Business Intelligence + ML | `getInventoryAnalytics`, `getLowStockAlertsReport`, `predictInventoryShortage` |
| 8 | `supplier_analysis` | `BUSINESS_OWNER` | Business Intelligence | `getSupplierPurchaseSummaryReport`, `getPurchaseOrderStatusReport`, `listPurchaseOrders` |
| 9 | `project_analysis` | `BUSINESS_OWNER` | Business Intelligence + ML | `getProjectsAnalytics`, `getProjectBudgetVsActualReport`, `getProjectProgressReport`, `predictProjectDelayAndCost` |
| 10 | `business_forecast` | `BUSINESS_OWNER` | Statistical ML + BI | `forecastTimeSeries` (Revenue, Expense, Profit, Cash Flow) over persisted monthly ledger/revenue/expense records |
| 11 | `business_report` | `BUSINESS_OWNER` | Unified Report Coordinator | `pdf-report.service.ts` (`generateBusinessReport`) + extended AI/forecast PDF templates |
| 12 | `investor_risk` | `INVESTOR` | Investor Intelligence + ML | `buildDiscoverableBusinessSnapshot`, `InvestorResearchReportModel`, `scoreInvestorRisk` |
| 13 | `opportunity_matching` | `INVESTOR` | Investor Intelligence + ML | `InvestmentOpportunityModel`, `InvestorPreferenceModel`, `InvestorFinancialProfileModel`, `rankOpportunityMatches` |
| 14 | `business_comparison` | `INVESTOR` | Investor Intelligence | `POST /api/v1/investor/compare` logic + `InvestorComparisonModel` + side-by-side chart specs |
| 15 | `portfolio_analysis` | `INVESTOR` | Investor Intelligence | `GET /api/v1/investor/portfolio`, `InvestorBusinessInterestModel`, `InvestorWatchlistModel` |
| 16 | `investment_recommendation` | `INVESTOR` | Investor Intelligence + ML | Preference-weighted suitability ranking over verified/approved opportunities ONLY (strictly informational, non-advisory disclaimer) |
| 17 | `due_diligence` | `INVESTOR` | Investor Intelligence + Doc Adapter | `InvestorDueDiligenceNoteModel`, `buildDiscoverableBusinessSnapshot`, disclosed `BusinessDocumentModel` metadata (+ Sahithi adapter when integrated) |
| 18 | `investor_report` | `INVESTOR` | Unified Report Coordinator | `InvestorResearchReportModel` + `renderStructuredReportPdf` investor memo PDF |
| 19 | `document_analysis` | `BUSINESS_OWNER`, `INVESTOR` (disclosed), `ADMIN` | Document Intelligence Adapter (Sahithi) | Existing `BusinessDocumentModel` metadata + graceful `INTEGRATION_PENDING` response until Sahithi's extraction/RAG service is integrated (never fabricated) |
| 20 | `customer_discovery` | `CUSTOMER`, Public | Customer Discovery Adapter | `BusinessWebsiteModel` (`status: 'published'`), verified public `BusinessModel` fields ONLY — zero financial/investor/private data |
| 21 | `admin_analytics` | `ADMIN_ROLES` (`ADMIN_AI_ANALYST_USE` / `ADMIN_ANALYTICS_READ`) | Admin Governance Adapter + ML | `computePlatformAnalytics`, `runAdminAiAnalyst`, verification queue & compliance aggregations (PII-free) |
| 22 | `general_help` | All Portals | Master AI Help Router | Portal-scoped capability guide, onboarding checklist status, and suggested example prompts |

**Strict Role Enforcement Rule:** If a `CUSTOMER` asks `"Show me profit margins for Deccan Industrial"`, intent classifies as `profit_analysis`, `AgentRouter` rejects access against `CUSTOMER` permissions (`403` / safe refusal inside chat), logs a security telemetry event, and redirects to permitted public discovery actions.

---

## 4. Machine Learning & Statistical Intelligence Architecture

### Epistemic Honesty: Statistical Models vs. Deterministic Rules vs. LLM Narratives

Every Master AI output explicitly labels its source layer:
- **`deterministic_db_fact`:** Direct MongoDB aggregations and double-entry ledger sums (paise-exact).
- **`deterministic_rule`:** Explicit threshold rules (e.g., existing `ai-root-cause.service.ts` 8 rule categories, low-stock threshold alerts).
- **`statistical_ml_model`:** Pure TypeScript/Node.js explainable mathematical models running on real persisted business series, returning parameters, `sampleSize`, `confidenceInterval`, and validation error (`MAE`, `RMSE`, `MAPE` when non-zero).
- **`llm_narrative`:** Natural-language synthesis from OpenAI/Grok grounded exclusively on the layers above.

No pretrained black-box model is falsely claimed; no unverified Python microservice is required in Phase 2–4 (a future Python ML worker can plug into the same `MlModelContract` if dataset scale warrants it).

### Planned Explainable Statistical Models (`src/modules/master-ai/ml/`)

| Capability | Method / Algorithm | Minimum Persisted Data Required | Evaluation & Explainability Output |
| --- | --- | --- | --- |
| **Revenue, Expense, Profit & Cash-Flow Forecasting** | Holt's Linear Trend (damped) for 4–11 months; Holt-Winters additive seasonality for ≥12 months; damped linear regression fallback for 3 months | ≥3 monthly buckets (`<3` returns `insufficientData: true`, never fabricates) | Point forecast + 80%/95% prediction bands, walk-forward backtest `MAE`, `RMSE`, `MAPE`, trend slope, seasonality factors |
| **Financial Anomaly Detection** | Rolling Modified Z-Score (Median Absolute Deviation) + IQR fence per expense/revenue category | ≥4 periods or ≥6 category transactions | Anomaly flag, observed vs expected baseline, deviation σ/IQR multiple, exact contributing record IDs |
| **Business Health Scoring** | Weighted transparent composite index (Profit Margin, Liquidity/Cash Ratio, Receivable Aging, Inventory Turnover, Production Yield, Maintenance Compliance) | ≥1 closed or active financial period | `0–100` score + per-pillar breakdown + missing-pillar adjustments (re-normalized weights, never zero-filled falsely) |
| **Business Risk Scoring** | Multi-factor transparent risk matrix (Loss/Margin Erosion, Cash Flow Pressure, Debt/Liability Ratio, Overdue Maintenance, Low-Stock Criticality, Project Overruns) | Business record + ≥1 operational/financial domain | `0–100` risk score, band (`LOW`/`MODERATE`/`HIGH`), top quantified risk drivers |
| **Inventory Shortage Prediction** | Daily consumption burn-rate (EWMA over `stock_movements` outbound/consumption) + supplier lead-time buffer | ≥14 days of stock movement history | Estimated days-to-stockout, projected reorder date, recommended reorder quantity (`unit` preserved) |
| **Project Delay & Material Escalation** | Earned-Value Schedule Performance Index (`SPI = milestoneCompletion / elapsedTimeRatio`), Cost Performance Index (`CPI = plannedCost / actualCost`), and unit-price trend slope on `purchase_orders` | Active project with target dates & budget / ≥2 POs per raw material | Projected completion slip (days), projected cost-at-completion (`EAC`), material unit-price % drift |
| **Investor Opportunity Matching** | Cosine / weighted-attribute affinity score over `InvestorPreferenceModel` (sectors, states/cities, ticket range, risk appetite) vs verified `InvestmentOpportunityModel` | Saved investor preferences + published opportunities | `0–100` match score + explicit matched/unmatched criteria list |
| **Investor Risk Scoring** | Combines disclosed financial health, verification completeness, missing document gaps, and operational risk indicators | Verified business with authorized disclosure | `0–100` risk score, band, data-gap penalties, and non-advisory disclaimer |

---

## 5. Database Architecture for Master AI

### Reuse of Existing 60 Canonical Collections
The Master AI Agent reads from (and never destructively alters) existing collections:
- **Auth & Security:** `users`, `sessions`, `login_security_events`, `admin_action_logs`
- **Business Owner (29):** `businesses`, `business_documents`, `financial_accounts`, `ledger_transactions`, `revenue_records`, `expense_records`, `business_assets`, `business_liabilities`, `inventory_items`, `stock_movements`, `suppliers`, `purchase_orders`, `projects`, `work_orders`, `machinery_equipment`, `maintenance_records`, `production_plans`, `production_batches`, `ai_conversations` (kept backward-compatible for existing `/business-owner/businesses/:businessId/ai/*`), `generated_reports`, `business_notifications`
- **Investor (12):** `investment_opportunities`, `investor_profiles`, `investor_verifications`, `investor_preferences`, `investor_financial_profiles`, `investor_watchlists`, `investor_business_interests`, `investor_due_diligence_notes`, `investor_comparisons`, `investor_research_reports`, `investor_notifications`
- **Public & Customer (4):** `business_websites`, `website_visit_events`, `customer_activities`, `customer_enquiries`
- **Admin & Governance (8):** `agreement_templates`, `agreement_versions`, `user_agreements`, `consent_records`, `support_tickets`, `document_review_audits`, `compliance_cases`, `platform_configs`

### 6 Proposed New Master AI Collections (`src/modules/master-ai/models/`)

> **Why not force everything into `ai_conversations`?**  
> `src/modules/business-owner/models/ai-conversation.model.ts` enforces `businessId: { type: ObjectId, required: true }` and is owned by Lasya's Business Owner module. Investor, Admin, and Customer conversations do not belong to a single owned business. Introducing `master_ai_conversations` preserves 100% backward compatibility with Lasya's existing endpoints and tests.

| Collection | Purpose | Key Fields & Indexes |
| --- | --- | --- |
| `master_ai_conversations` | Multi-turn portal-aware chat memory | `userId`, `portal` (`BUSINESS_OWNER \| INVESTOR \| ADMIN \| CUSTOMER`), `role`, `businessId?`, `title`, `messages[]` (role, content, intent, charts[], citations[], followUps[], aiNarrativeMode, timestamp), `isArchived`; indexes: `{ userId: 1, portal: 1, updatedAt: -1 }`, `{ businessId: 1, updatedAt: -1 }` |
| `master_ai_executions` | End-to-end orchestration & provider telemetry | `requestId` (unique), `conversationId?`, `userId`, `portal`, `role`, `businessId?`, `primaryIntent`, `secondaryIntents[]`, `intentConfidence`, `agentsInvoked[]` (agentId, status, durationMs), `provider` (`openai \| grok \| deterministic_fallback`), `model`, `promptTokens`, `completionTokens`, `estimatedCostUsd`, `latencyMs`, `numericCheckPassed`, `errorCode?`, `createdAt`; indexes: `{ userId: 1, createdAt: -1 }`, `{ primaryIntent: 1, createdAt: -1 }`, `{ createdAt: 1 }` (90-day retention option) |
| `master_ai_feedback` | User thumbs-up/down & issue tags | `executionId`, `conversationId`, `userId`, `portal`, `rating` (`helpful \| unhelpful`), `reasonTag?`, `comment?`, `createdAt`; index: `{ executionId: 1, userId: 1 }` (unique) |
| `ml_model_versions` | Registry of explainable statistical models | `modelKey`, `version`, `algorithm`, `targetMetric`, `hyperparameters`, `minSampleSize`, `status` (`active \| deprecated`), `metricsSummary` (`avgMae`, `avgRmse`), `createdAt`; index: `{ modelKey: 1, version: 1 }` (unique) |
| `ml_forecast_results` | Persisted forecasts & anomaly outputs | `businessId`, `requestedByUserId`, `modelKey`, `modelVersion`, `metric`, `financialYear`, `horizonMonths`, `insufficientData`, `sampleSize`, `series[]` (period, predicted, lower80, upper80, lower95, upper95), `backtestMetrics` (`mae`, `rmse`, `mape`), `explanation`, `expiresAt`, `createdAt`; indexes: `{ businessId: 1, metric: 1, createdAt: -1 }`, TTL on `expiresAt` |
| `master_ai_evaluations` | Offline evaluation & regression benchmarks | `runId`, `suiteName`, `totalCases`, `intentAccuracy`, `routingAccuracy`, `numericGroundingRate`, `rbacRefusalRate`, `avgLatencyMs`, `failures[]`, `createdAt`; index: `{ suiteName: 1, createdAt: -1 }` |

### Strict Environment Isolation
- **`lbi_dev`:** Local development only. Never seeded by automated tests or demo scripts.
- **`lbi_test`:** Automated unit, integration, RBAC isolation, and Playwright tests (using isolated `mongodb-memory-server` or dedicated `lbi_test` Atlas DB).
- **`lbi_demo`:** Dedicated demo database where `Deccan Industrial Engineering Pvt Ltd` synthetic industrial data may be seeded via an explicit opt-in script with a hard guard checking `dbName === 'lbi_demo'`.

---

## 6. Unified AI Assistant (4 Portals & Frontend Integration)

### Proposed Backend API Surface (`/api/v1/ai/*`)

| Method & Endpoint | Auth & Permissions | Purpose |
| --- | --- | --- |
| `POST /api/v1/ai/chat` | Authenticated (portal-matched AI permission or `CUSTOMER_PUBLIC_BROWSE`) | Unified conversational entrypoint (routes through `MasterAiOrchestrator`) |
| `GET /api/v1/ai/conversations` | Authenticated (own only) | Paginated conversation history filtered by `portal` and optional `businessId` |
| `GET /api/v1/ai/conversations/:id` | Authenticated (owner verified) | Fetch full thread with messages, charts, and citations |
| `DELETE /api/v1/ai/conversations/:id` | Authenticated (owner verified) | Soft-archive or delete own conversation |
| `POST /api/v1/ai/feedback` | Authenticated | Submit helpful/unhelpful feedback tied to an `executionId` |
| `POST /api/v1/ai/forecast` | `BUSINESS_ANALYTICS_READ_OWN` | Direct statistical forecast endpoint (Revenue, Expense, Profit, Cash Flow, Inventory) |
| `POST /api/v1/ai/reports/generate` | Portal-specific report permission | Unified report trigger delegating to existing PDF/JSON report generators |
| `GET /api/v1/ai/capabilities` | Authenticated | Returns portal-allowed intents, active AI provider availability (`openai \| grok \| deterministic_fallback`), and suggested starter prompts |
| `GET /api/v1/ai/admin/metrics` | `ADMIN_ANALYTICS_READ` | Admin telemetry: intent volumes, fallback rate, latency percentiles, estimated token cost, feedback score (PII-free) |

### Frontend Unified AI Assistant (`frontend/src/features/ai-assistant/`)

- **Shared Reusable Component:** `<UnifiedAiAssistantDrawer />` + embeddable `<UnifiedAiAssistantPanel />` mounted across all 4 portals while preserving existing portal tabs and **Midnight Crisis** / **Barely Working** theme tokens (`frontend/src/styles/themes.css`).
- **Portal Adaptation:**
  - **Business Owner Portal:** Passes active `businessId` + selected FY; supports financial/root-cause/forecast Q&A, inline charts, and one-click PDF generation.
  - **Investor Portal:** Passes investor context + optional selected opportunity/comparison IDs; supports opportunity matching, side-by-side comparison, risk/due-diligence Q&A, and non-advisory disclaimer banner.
  - **Admin Portal:** PII-free platform governance summary, verification bottlenecks, compliance risk flags, and AI telemetry.
  - **Customer Portal:** Public-only local business discovery assistant (search by city/district/category/service, compare published services & hours, open public business website link). Zero access to financials, investor info, or unpublished businesses.
- **UX Components:** Conversation history sidebar, intent & source-badge pills (`Database Fact`, `Statistical Forecast`, `AI Narrative`, `Deterministic Fallback`), inline interactive chart renderer reusing `ChartPayloadDto`, evidence citation accordion, feedback buttons, and suggested follow-up chips.

---

## 7. Centralized AI Provider Management

### Current Problem Identified in Audit
Currently, AI provider logic is fragmented across three places:
1. `src/modules/business-owner/ai/openai-compatible-ai.provider.ts` (`OpenAiCompatibleAiProvider` + `UnconfiguredAiProvider` — well-structured, supports OpenAI & Grok).
2. `src/modules/investor/investor-foundation.module.ts` (lines 1282–1340) — duplicates raw `fetch(.../chat/completions)` inline.
3. `src/modules/admin/admin-governance.module.ts` — duplicates raw `fetch(.../chat/completions)` inline.

### Unified Gateway Design (`src/modules/master-ai/providers/`)
- **Single Interface:** Extends `AiProviderContract` (keeping backward compatibility with `src/modules/business-owner/ai/ai-provider.interface.ts`) with `usage` (`promptTokens`, `completionTokens`, `totalTokens`), `latencyMs`, `estimatedCostUsd`, and `fallbackUsed`.
- **Provider Resolution Order:**
  1. Primary configured provider (`AI_PROVIDER=openai` or `grok`) if its API key is present.
  2. Optional secondary failover provider if `AI_FALLBACK_PROVIDER` is configured and primary fails with 429/5xx/timeout.
  3. Guaranteed deterministic fallback (`deterministic_fallback`) — never crashes the user workflow.
- **Resilience & Cost Controls:**
  - Per-request `AbortController` timeout (`AI_REQUEST_TIMEOUT_MS`, default 25s).
  - Bounded exponential backoff retry (max 1 retry on transient 429/502/503/504, never retry 400/401/403).
  - Per-user and per-business sliding-window rate limits + daily token budget cap (`AI_DAILY_TOKEN_BUDGET`).
  - Prompt-injection guardrails (system-role isolation, JSON-only context payloads, control-char stripping, output length bounds).
  - Strict secret hygiene: keys read server-side only via `src/config/env.ts`; error sanitizer strips bearer tokens, URLs, and raw provider stack traces before logging or responding.

---

## 8. AI Report Generation & Chart Intelligence (17 Target Reports)

Existing infrastructure in `src/modules/business-owner/services/pdf-report.service.ts` and `src/modules/business-owner/utils/pdf-renderer.util.ts` ALREADY generates persisted, checksummed PDF reports (`generated_reports`) for 18 business-owner report types. The Master AI Report Coordinator reuses `renderStructuredReportPdf` and `ChartPayloadDto` to cover all 17 Master AI report types:

| # | Target AI Report Type | Portal | Reuse Status | Implementation Plan |
| --- | --- | --- | --- | --- |
| 1 | Executive Business Report | Owner | `PARTIAL` (`ai_business_insights`) | Compose executive KPIs + P&L + ops + AI narrative |
| 2 | Monthly Financial Report | Owner | `EXISTS` (`financial_year_summary` / `profit_and_loss` w/ month) | Reuse directly with AI executive commentary |
| 3 | Annual Financial Report | Owner | `EXISTS` (`financial_year_summary`) | Reuse directly for April–March FY |
| 4 | Profit & Loss Report | Owner | `EXISTS` (`profit_and_loss`) | Reuse directly + variance commentary |
| 5 | Cash Flow Report | Owner | `EXISTS` (`cash_flow`) | Reuse directly + liquidity notes |
| 6 | Revenue Analysis Report | Owner | `EXISTS` (`revenue_report`) | Reuse directly + source concentration insights |
| 7 | Expense Analysis Report | Owner | `EXISTS` (`expense_report`) | Reuse directly + anomaly highlights |
| 8 | Root Cause Analysis Report | Owner | `EXISTS` (`ai_root_cause_analysis`) | Reuse directly + statistical anomaly appendix |
| 9 | Inventory & Procurement Report | Owner | `EXISTS` (`inventory_summary`, `inventory_valuation`, `supplier_purchase_summary`) | Combine into unified procurement & stockout-risk PDF |
| 10 | Project Performance Report | Owner | `EXISTS` (`project_progress`, `work_order_summary`) | Reuse + SPI/CPI variance forecast section |
| 11 | Production & Operations Report | Owner | `EXISTS` (`production_report`, `machinery_maintenance`) | Reuse + yield/downtime breakdown |
| 12 | Business Forecast Report | Owner | `MISSING` | New template using `ml_forecast_results` + confidence bands |
| 13 | Investor Due Diligence Report | Investor | `PARTIAL` (`InvestorResearchReportModel` JSON only) | Add PDF rendering via `renderStructuredReportPdf` |
| 14 | Investment Risk Assessment Report | Investor | `PARTIAL` (risk JSON in discovery/research) | Dedicated risk matrix + data-gaps PDF |
| 15 | Business Comparison Report | Investor | `PARTIAL` (`InvestorComparisonModel` JSON only) | Multi-business side-by-side comparison PDF + charts |
| 16 | Portfolio Summary Report | Investor | `MISSING` | Persistable PDF over watchlists, EOIs, sector mix |
| 17 | Admin Platform Governance Report | Admin | `PARTIAL` (`runAdminAiAnalyst` JSON only) | PII-free governance, verification & compliance PDF |

### Chart Intelligence Engine
Standardizes all AI visual payloads on `ChartPayloadDto` (`src/modules/business-owner/utils/chart-response.util.ts`), supporting `line`, `bar`, `pie`, `donut`, `area` plus optional `annotations` (anomalies, threshold lines) and `confidenceBand` (`lower`, `upper`) for forecasts.

---

## 9. Demo Dataset Strategy (`Deccan Industrial Engineering Pvt Ltd`)

### Audit Finding
A repository-wide search confirmed **0 occurrences** of `Deccan Industrial Engineering Pvt Ltd`, and `database/` is currently empty. **No demo dataset exists yet.**

### Planned `lbi_demo`-Only Synthetic Seeder (Future Phase 6)
- **Strict Environment Guard:** Seeder script (`src/scripts/seed-demo-deccan.ts`) MUST refuse to run unless `NODE_ENV === 'demo'` OR `LBI_ALLOW_DEMO_SEED === 'true'` **AND** the resolved MongoDB database name is strictly `lbi_demo` (hard abort on `lbi_dev`, `lbi_test`, or any production DB name).
- **Idempotent & Clearly Tagged:** Every seeded record carries `metadata.isSyntheticDemo: true` and uses deterministic natural keys so reruns never duplicate data.
- **Realistic Mechanical/Industrial Coverage (15 Months across FY2025-26 & FY2026-27):**
  - Company: **Deccan Industrial Engineering Pvt Ltd** (Vijayawada / Visakhapatnam Industrial Estate, Andhra Pradesh — precision CNC fabrication, hydraulic assemblies, industrial valves).
  - Double-entry `financial_accounts` + `ledger_transactions`, 15 months of `revenue_records` and `expense_records` (with an intentional Q3 raw-material price spike + machine downtime dip so `"Why did my profits decrease in Q3?"` produces real, verifiable root-cause & anomaly findings!).
  - `inventory_items` (MS Steel Plates in `kg`, Alloy Bars in `tonnes`, Hydraulic Oil in `litres`, Precision Bolts in `pieces`), `suppliers`, `purchase_orders`, `stock_movements`.
  - `projects` & `work_orders`, `machinery_equipment` (CNC Lathe, Hydraulic Press, Welding Bay), `maintenance_records`, `production_plans`, `production_batches`.
  - Approved `investment_opportunities` and published `business_websites` for end-to-end 4-portal demo walkthroughs.
