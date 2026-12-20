# LBI — SRINU PHASE 2: GEMINI INTEGRATION & MASTER AI COMPLETION REPORT

> **Project:** LBI — Local Business Investor (*One Platform. Every Local Business. More Opportunities.*)  
> **Phase:** Srinu Phase 2 — Gemini Integration & Master AI Completion  
> **Active Branch:** `feature/srinu-master-ai` (uncommitted working changes preserved for review; `main` untouched at `16940bb`; `vijay-backend` untouched at `cf20354`)  
> **Frontend Untouched:** Zero frontend files modified in Phase 2 (Lasya owns frontend; full API integration contract supplied in Section 11)  
> **Completed & Verified:** 2026-12-19

---

## 1. Completed Features

| Task | Scope Delivered | Status |
| :--- | :--- | :---: |
| **Task 1 — Fix Unit Test Failure** | Updated `tests/unit/master-ai/master-ai-core.unit.test.ts` to validate all **10 registered agents**, all specialist capabilities, duplicate registration prevention, role-filtered discovery across all 4 portals, `DEAL_ANALYSIS` intent classification, and multi-agent `TaskPlannerService` routing. All **18/18 unit test files (84/84 tests)** now pass. | **`COMPLETE`** |
| **Task 2 — Complete Gemini Integration** | Verified `@google/genai@3.12.0` server-side adapter (`gemini-ai.provider.ts`), configurable `GEMINI_MODEL=gemini-2.5-flash`, Windows IPv4 DNS fix, structured JSON (`responseMimeType: 'application/json'`), bounded timeouts with timer cleanup, retry logic (`429`/`502`/`503`/`504`/timeout), Zod schema validation, and key redaction (`gemini-provider.unit.test.ts` **5/5 PASS**). Live API call verified honestly via `smoke-test-gemini.ts` -> **`BLOCKED_MISSING_API_KEY`** (no `.env` file saved on disk). | **`COMPLETE` (Code/Tests) / `BLOCKED` (Live Key)** |
| **Task 3 — Master AI Orchestration (10 Agents + Planner)** | Implemented **`deal_intelligence_agent`** (`Deal Intelligence Agent`) analyzing authorized deals, non-binding term-sheet gaps, overdue/delayed milestones, and deal stage chart distribution. Upgraded `IntentClassifierService` (`DEAL_ANALYSIS`) and `TaskPlannerService` so conversational chat & conversations coordinate ALL 10 agents (`financial_analysis_agent`, `risk_assessment_agent`, `opportunity_matching_agent`, `decision_intelligence_agent`, `deal_intelligence_agent` alongside Business, Investor, Document, Admin, and Customer agents). | **`COMPLETE`** |
| **Task 4 — Provider Fallback & Status** | Hardened `MasterAiProviderService`: fixed secondary fallback discovery when primary key is unset (and `AI_PROVIDER !== 'none'`), added `finally` timer cleanup, unified `/master/workspace/analyze` onto `orchestrator.providerService.completeStructured(...)` with Zod schema validation, and added dedicated non-sensitive **`GET /api/v1/ai/master/providers/status`**. | **`COMPLETE`** |
| **Task 5 — Role-Aware AI** | Verified and enforced strict role-aware context & ownership isolation across Business Owner, Investor, Admin, and Customer (`context-builder.service.ts`, `specialist-agents.ts`, `master-ai.routes.ts`). Verified cross-owner `403`, non-discoverable investor `403`, and customer `403` on private business/deal analytics. | **`COMPLETE`** |
| **Task 6 — AI Conversation History** | Verified and tested full MongoDB-backed conversation lifecycle (`master_ai_conversations`): creation (`POST`), paginated listing (`GET ?page=&limit=&status=`), history retrieval (`GET /:id`), context-aware multi-turn messaging (`POST /:id/messages`), rename/archive (`PATCH /:id`), authorized deletion (`DELETE /:id`), and strict cross-user `403`/`404` isolation. | **`COMPLETE`** |
| **Task 7 — Structured AI Analytics** | Implemented dedicated **`POST /api/v1/ai/master/analytics/structured`** and enriched `POST /api/v1/ai/master/workspace/analyze` with `executiveSummary`, `keyFindings`, `financialInsights`, `riskIndicators`, `recommendedActions`, `supportingDataReferences`, `reportingPeriod`, `businessId`, `businessName`, and verified DB-derived `ChartPayloadDto[]` (`monthly_financial_trend` & `deal_stage_distribution`). Never invents financial values. | **`COMPLETE`** |
| **Task 8 — Localhost Verification** | Fixed stale route/field checks in `src/scripts/verify-demo-environment.ts` (`/admin/compliance/audit-stream`, `/public/directory`, `data.items`), added `"dev:demo"` in `package.json`, restarted live backend on `:5000` (`lbi_demo`) alongside live Vite frontend on `:3000`, and verified **10/10 demo accounts** and **14/14 live security/AI/market checks PASS**. | **`COMPLETE`** |
| **Task 9 — Automated Testing** | Executed backend `typecheck`, `build`, all **18 unit test files (84/84)**, and all **6 Master AI & R4 Security integration test suites (8/8)** on isolated `lbi_test`. Zero failures. | **`COMPLETE`** |
| **Task 10 — Lasya Integration Contract** | Delivered complete, copy-paste-ready API, schema, auth, error, conversation, chart, and provider-status contract in Section 11 below without overwriting frontend files. | **`COMPLETE`** |

---

## 2. Modified Files (Phase 2)

1. `src/modules/master-ai/contracts/master-ai.types.ts` — Added `'DEAL_ANALYSIS'` intent, `'specialist_deal_intelligence'` capability, and `'deal_intelligence_agent'` agent ID.
2. `src/modules/master-ai/agents/specialist-agents.ts` — Added `dealIntelligenceAgent` (strictly role/ownership-scoped over `DealModel` with canonical `ChartPayloadDto` stage distribution, readiness score, delayed milestones, term-sheet missing clauses, and non-binding notice).
3. `src/modules/master-ai/agents/index.ts` — Registered `dealIntelligenceAgent` in `createDefaultMasterAiRegistry()` (**10 total agents**).
4. `src/modules/master-ai/services/intent-classifier.service.ts` — Added deterministic `DEAL_ANALYSIS` intent rule.
5. `src/modules/master-ai/services/task-planner.service.ts` — Added `DEAL_ANALYSIS` role authorization and upgraded blueprints so `FINANCIAL_ANALYSIS`, `BUSINESS_RISK`, `BUSINESS_RECOMMENDATION`, `REPORT_GENERATION`, `OPPORTUNITY_DISCOVERY`, `INVESTMENT_RECOMMENDATION`, `DUE_DILIGENCE`, `DEAL_ANALYSIS`, and `INVESTOR_ANALYSIS` coordinate the full 10-agent registry.
6. `src/modules/master-ai/providers/master-ai-provider.service.ts` — Fixed secondary fallback preservation when primary key is unset, added `finally { clearTimeout(timer) }` cleanup, and enriched `ProviderAvailabilitySnapshot` (`configuredPrimaryProvider`, `timeoutMs`, per-provider `providers` map).
7. `src/modules/master-ai/routes/master-ai.routes.ts` — Added `GET /api/v1/ai/master/providers/status`, `POST /api/v1/ai/master/analytics/structured`, `DEAL_INTELLIGENCE` workspace mode, unified `orchestrator.providerService.completeStructured(...)` synthesis, and verified DB-derived `ChartPayloadDto[]`.
8. `src/scripts/verify-demo-environment.ts` — Fixed stale admin audit (`/admin/compliance/audit-stream`), public directory (`/public/directory`), and documents (`data.items`) checks; added live verification for 10 agents, `/providers/status`, and `/analytics/structured`.
9. `package.json` — Added `"dev:demo": "tsx src/demo-server.ts"`.
10. `tests/unit/master-ai/master-ai-core.unit.test.ts` — Updated registry test from 5 to 10 agents and added assertions for specialist capabilities, `DEAL_ANALYSIS`, and multi-agent `TaskPlannerService` blueprints.
11. `tests/integration/master-ai/master-ai.integration.test.ts` — Updated expected `totalAgents` to `10`.
12. `tests/integration/master-ai/unified-agents-market-docs.integration.test.ts` — Expanded to verify 10 agents, `/providers/status`, `/analytics/structured`, `DEAL_INTELLIGENCE`, and full Conversation CRUD + pagination + cross-user isolation + deletion.

---

## 3. Newly Created Files (Phase 2)

- `LBI_PHASE_2_MASTER_AI_REPORT.md` (this report). *(Zero unnecessary new backend files created; existing Master AI modules were cleanly extended.)*

---

## 4. Agent Registry Status (10 Registered Agents — 100% Active)

Verified in unit tests, `lbi_test` integration tests, and live `GET http://127.0.0.1:5000/api/v1/ai/master/agents`:

| # | Agent ID | Agent Name | Owner | Primary Capabilities | Allowed Roles |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `business_intelligence_agent` | Business Intelligence Agent | Lasya | `business_financial_analysis`, `business_revenue_analysis`, `business_expense_analysis`, `business_profit_analysis`, `business_health_analysis`, `business_risk_analysis`, `business_project_performance`, `business_inventory_intelligence`, `business_supplier_intelligence`, `business_root_cause_analysis`, `business_forecasting`, `business_report_generation` | `BUSINESS_OWNER` |
| 2 | `investor_intelligence_agent` | Investor Intelligence Agent | Vijay + Srinu | `investor_analysis`, `investor_business_comparison`, `investor_opportunity_matching`, `investor_investment_risk`, `investor_portfolio_analysis`, `investor_due_diligence`, `investor_business_valuation`, `investor_watchlist_analysis`, `investor_paper_trading_analysis` | `INVESTOR` |
| 3 | `financial_analysis_agent` | Financial Analysis Agent | Srinu + Lasya | `specialist_financial_statement_analysis`, `business_financial_analysis` | `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |
| 4 | `risk_assessment_agent` | Risk Assessment Agent | Srinu | `specialist_risk_assessment`, `business_risk_analysis`, `investor_investment_risk` | `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |
| 5 | `document_intelligence_agent` | Document Intelligence Agent | Srinu (Sahithi scope) | `document_analysis`, `document_invoice_analysis`, `document_agreement_analysis`, `document_financial_analysis`, `document_summarization`, `document_knowledge_retrieval`, `document_source_attribution` | `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |
| 6 | `opportunity_matching_agent` | Business Opportunity Matching Agent | Srinu + Vijay | `specialist_opportunity_matching`, `investor_opportunity_matching` | `INVESTOR`, Admin Roles |
| 7 | `decision_intelligence_agent` | Decision Intelligence Agent | Srinu | `specialist_decision_synthesis`, `business_recommendation`, `investment_recommendation` | `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |
| 8 | `deal_intelligence_agent` | **Deal Intelligence Agent (NEW)** | Srinu + Vijay | `specialist_deal_intelligence` | `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |
| 9 | `admin_intelligence_agent` | Admin Governance Intelligence Agent | Srinu | `admin_platform_analytics`, `admin_registration_trends`, `admin_verification_summaries`, `admin_platform_activity`, `admin_operational_statistics` | Admin Roles |
| 10 | `customer_intelligence_agent` | Customer Discovery Intelligence Agent | Srinu | `customer_public_business_discovery`, `customer_service_discovery`, `customer_business_information`, `customer_public_business_comparison`, `customer_general_assistance` | `CUSTOMER`, `BUSINESS_OWNER`, `INVESTOR`, Admin Roles |

---

## 5. Gemini Connectivity Status

- **Implementation & Unit Verification:** **`COMPLETE`** — `@google/genai@3.12.0` adapter verified via `tests/unit/master-ai/gemini-provider.unit.test.ts` (**5/5 PASS**: multi-turn roles, `systemInstruction`, `responseMimeType: 'application/json'`, 429/401/403/404/503/timeout classification, retry + fallback, and API key redaction).
- **Live External Gemini API Connectivity:** **`BLOCKED` (`BLOCKED_MISSING_API_KEY`)** — Executed `npx.cmd tsx src/scripts/smoke-test-gemini.ts` and received:
  ```json
  {
    "status": "BLOCKED_MISSING_API_KEY",
    "aiProvider": "none",
    "configuredModel": "gemini-2.5-flash",
    "geminiApiKeyConfigured": false
  }
  ```
- **Why Blocked:** Root `.env` has not yet been saved on disk (`DOTENV_EXISTS=false`). Once saved locally with `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<your-key>`, and `GEMINI_MODEL=gemini-2.5-flash`, run `npx.cmd tsx src/scripts/smoke-test-gemini.ts` to verify live Gemini responses.

---

## 6. Provider Fallback Status

- **Primary -> Secondary -> Deterministic Chain (`COMPLETE`):**
  - Primary provider selected via `AI_PROVIDER` (`gemini` | `openai` | `grok` | `none`).
  - Automatic bounded retries (`maxRetries`, backoff) on transient `429`, `502`, `503`, `504`, and timeouts (`AI_REQUEST_TIMEOUT_MS=15000`).
  - Automatic failover to configured secondary provider (`openai` / `grok` / `gemini`) on auth error, exhaustion, or invalid Zod schema JSON.
  - Guaranteed safe **`deterministic_fallback`** when no external provider succeeds — transparently marked with `provider: "deterministic_fallback"`, `model: null`, `fallbackUsed: true`, and explicit `limitations[]` (never silently fabricates fake LLM answers).
- **Live Status Endpoint:** `GET /api/v1/ai/master/providers/status` verified `HTTP 200` on localhost `:5000` (`healthStatus: "DETERMINISTIC_FALLBACK_ONLY"`, `deterministicFallbackAvailable: true`).

---

## 7. Master AI API Endpoints (`/api/v1/ai/master/*`)

All endpoints require `Authorization: Bearer <accessToken>` and enforce server-side RBAC + rate limiting (`AI_RATE_LIMIT_MAX_PER_MINUTE`, default `20/min`):

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/ai/master/providers/status` | Non-sensitive Gemini/OpenAI/Grok/fallback availability, timeout & rate limit |
| `GET` | `/api/v1/ai/master/capabilities` | Role-filtered agent capabilities + provider availability |
| `GET` | `/api/v1/ai/master/agents` | Full 10-agent registry descriptor (Admin roles only) |
| `POST` | `/api/v1/ai/master/chat` | Single-turn Master AI conversational orchestration (all 4 portals) |
| `POST` | `/api/v1/ai/master/plan` | Dry-run intent classification & DAG execution plan preview |
| `POST` | `/api/v1/ai/master/workspace/analyze` | Unified multi-agent Workspace orchestration (`COMPREHENSIVE`, `FINANCIAL_HEALTH`, `RISK_ASSESSMENT`, `DOCUMENT_INTELLIGENCE`, `OPPORTUNITY_MATCHING`, `DEAL_INTELLIGENCE`, `MONTHLY_REPORT`) |
| `GET` | `/api/v1/ai/master/workspace/history` | User's persisted Workspace execution report history (last 15) |
| `POST` | `/api/v1/ai/master/analytics/structured` | Dedicated Task 7 Structured AI Analytics payload with verified `ChartPayloadDto[]` |
| `POST` | `/api/v1/ai/master/conversations` | Create persistent multi-turn conversation (scoped to user & portal) |
| `GET` | `/api/v1/ai/master/conversations` | Paginated conversation list (`?page=1&limit=20&status=active|archived`) |
| `GET` | `/api/v1/ai/master/conversations/:id` | Retrieve full message history of an owned conversation |
| `POST` | `/api/v1/ai/master/conversations/:id/messages` | Send context-aware follow-up message in an owned conversation |
| `PATCH` | `/api/v1/ai/master/conversations/:id` | Rename or archive/unarchive an owned conversation |
| `DELETE` | `/api/v1/ai/master/conversations/:id` | Permanently delete an owned conversation |
| `POST` | `/api/v1/ai/master/feedback` | Record `helpful` / `not_helpful` message feedback |
| `GET` | `/api/v1/ai/master/feedback/summary` | PII-free aggregate feedback stats (Admin only) |
| `POST` | `/api/v1/ai/master/reports/export` | Download checksummed PDF report (`7` report types) |
| `POST` | `/api/v1/ai/master/risk-score` | Fast-track R2 explainable 0–100 risk score |
| `GET` | `/api/v1/ai/master/risk-validation` | 100-business synthetic ROC-AUC validation benchmark (`0.9896` / `0.9740`) |
| `POST` | `/api/v1/ai/master/risk-analysis` | 10-domain Master Risk Intelligence analysis |
| `POST` | `/api/v1/ai/master/business-health` | 0–100 Business Health Score with historical snapshot comparison |
| `POST` | `/api/v1/ai/master/investor-research` | Investor decision intelligence dossier for disclosed business |
| `POST` | `/api/v1/ai/master/compare-businesses` | Side-by-side multi-business investor comparison |
| `GET` | `/api/v1/ai/master/insights` | Role-aware quick decision insights |

---

## 8. Database Changes

- **Zero destructive changes** and **zero new collections required** in Phase 2 — reused existing MongoDB collections:
  - `master_ai_conversations` (persistent conversations & messages)
  - `master_ai_executions` (execution traces & workspace history — now also accepts `'DEAL_ANALYSIS'` intent and `'deal_intelligence_agent'` steps)
  - `master_ai_feedback`, `business_health_snapshots`, `master_ai_approval_tasks`
  - Read-only authorized reads against `deals`, `businesses`, `revenue_records`, `expense_records`, `business_documents`, `projects`, `inventory_items`, `purchase_orders`, `work_orders`
- Strict separation preserved: `lbi_dev` and `lbi_test` untouched by demo seeds; Deccan Industrial Engineering preserved intact in `lbi_demo`.

---

## 9. Actual Test Results (All Executed Fresh After Phase 2 Changes)

| Check / Suite | Database / Target | Result | Exact Evidence |
| :--- | :--- | :---: | :--- |
| `npm.cmd run typecheck` | TypeScript (`src/`) | **PASS** | Exit `0`, 0 errors |
| `npm.cmd run build` | `tsc -p tsconfig.json` -> `dist/` | **PASS** | Exit `0`, clean build |
| `npm.cmd run test:unit` (ALL 18 unit test files) | Isolated unit tests | **PASS** | **18/18 files, 84/84 tests PASS** (`19.65s`), incl. `master-ai-core.unit.test.ts` (6/6), `gemini-provider.unit.test.ts` (5/5), `phase3-forecasting-anomalies.unit.test.ts` (6/6), `vijay-investor-profile-validation.unit.test.ts` (4/4) |
| Master AI & R4 Integration Suite (6 files, `--fileParallelism=false`) | Isolated `lbi_test` | **PASS** | **6/6 files, 8/8 tests PASS** (`88.43s`): `unified-agents-market-docs` (3/3), `master-ai` (1/1), `phase3-forecasting-anomalies` (1/1), `phase4-decision-intelligence` (1/1), `phase5-conversations-feedback-pdf-demo` (1/1), `r4-backend-security` (1/1) |
| `npx.cmd tsx src/scripts/smoke-test-gemini.ts` | Live Gemini API | **BLOCKED** | Honest `BLOCKED_MISSING_API_KEY` (`.env` not saved on disk yet) |
| Live Localhost Verification (`verify-demo-environment.ts`) | Live `:5000` (`lbi_demo`) + `:3000` (`HTTP 200`) | **PASS** | **10/10 demo accounts PASS**, **14/14 live security/AI/market checks PASS** (`auditLogsHttp: 200`, `centralDocsVisible: 18`, `publicDirectoryHttp: 200`, `masterAiTenAgentsRegistered: 10`, `masterAiProviderStatusActive: true`, `masterAiStructuredAnalyticsActive: true`, `masterAiWorkspaceActive: true`) |

---

## 10. Remaining Blockers

1. **Live Gemini API Key (`.env`):** Save root `.env` (gitignored) with `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<your-key>`, and `GEMINI_MODEL=gemini-2.5-flash`, restart backend (`npm.cmd run dev:demo` or `npm.cmd run dev`), and execute `npx.cmd tsx src/scripts/smoke-test-gemini.ts` to verify live Gemini responses.
2. **Live MongoDB Atlas URI (`.env`):** Save `MONGODB_URI` and `MONGODB_DB_NAME=lbi_dev` in root `.env` when ready to connect `src/server.ts` to MongoDB Atlas (local demo currently uses isolated embedded `MongoMemoryReplSet` on `lbi_demo`).

---

## 11. Integration Instructions & API Contract for Lasya (Frontend)

All Master AI endpoints are served under `/api/v1/ai/master/*` (proxied automatically by Vite on `http://localhost:3000` -> `http://localhost:5000`).

### 11.1 Authentication & Standard Headers
- **Required Header:** `Authorization: Bearer <accessToken>`
- **Credentials:** Include `credentials: 'include'` so refresh cookies stay synchronized.
- **Content-Type:** `application/json` for all `POST` / `PATCH` requests.

### 11.2 Standard Response & Error Envelopes
Success (`200` / `201`):
```json
{ "success": true, "message": "...", "data": { ... }, "requestId": "..." }
```
Error (`400` Validation, `401` Unauthenticated, `403` Forbidden role/ownership, `404` Not Found, `429` Rate Limited `MASTER_AI_RATE_LIMITED`, `500` Internal Error):
```json
{
  "success": false,
  "error": { "code": "MASTER_AI_RATE_LIMITED", "message": "Too many Master AI requests..." },
  "requestId": "..."
}
```
> **UI Handling Rule:** On `401`, trigger refresh/re-login; on `403`, show an unauthorized banner; on `429`, show a retry-after cooldown notice; whenever `data.fallbackUsed === true`, display a transparent `"Deterministic Fallback Active"` badge.

### 11.3 Provider Availability Status Contract
- **Endpoint:** `GET /api/v1/ai/master/providers/status`
- **Response `data`:**
```json
{
  "configured": false,
  "configuredPrimaryProvider": "none",
  "primaryProvider": "deterministic_fallback",
  "fallbackProvider": null,
  "primaryModel": null,
  "deterministicFallbackAvailable": true,
  "configuredProviders": [],
  "timeoutMs": 15000,
  "rateLimitMaxPerMinute": 20,
  "healthStatus": "DETERMINISTIC_FALLBACK_ONLY",
  "providers": {
    "gemini": { "status": "NOT_CONFIGURED", "model": "gemini-2.5-flash" },
    "openai": { "status": "NOT_CONFIGURED", "model": "gpt-4o-mini" },
    "grok": { "status": "NOT_CONFIGURED", "model": "grok-2-latest" },
    "deterministicFallback": { "status": "CONNECTED" }
  },
  "checkedAt": "2026-12-19T21:58:40.000Z"
}
```

### 11.4 Structured AI Analytics Contract (Task 7)
- **Endpoint:** `POST /api/v1/ai/master/analytics/structured`
- **Request Body:**
```json
{
  "businessId": "65f000000000000000000001",
  "reportingPeriod": "FY2025-26",
  "focus": "OVERVIEW" // "OVERVIEW" | "FINANCIAL" | "RISK" | "DEALS" | "DOCUMENTS"
}
```
- **Response `data`:**
```json
{
  "requestId": "sa_...",
  "businessId": "65f000000000000000000001",
  "businessName": "Vizag Precision Hydraulics Pvt Ltd",
  "reportingPeriod": "FY2025-26",
  "focus": "OVERVIEW",
  "executiveSummary": "...",
  "keyFindings": ["..."],
  "financialInsights": [
    { "key": "total_revenue_paise", "label": "Total Revenue", "value": "₹1,55,00,000", "unit": null, "minorUnits": 1550000000, "currency": "INR" }
  ],
  "riskIndicators": [
    { "domain": "overall", "label": "Overall Risk", "score": 28, "level": "LOW" },
    { "domain": "financial", "label": "Financial Risk", "score": 14, "level": "LOW" },
    { "domain": "operational", "label": "Operational Risk", "score": 20, "level": "LOW" },
    { "domain": "documentation", "label": "Documentation Risk", "score": 10, "level": "LOW" },
    { "domain": "stability", "label": "Business Stability", "score": 72, "level": "STRONG" }
  ],
  "recommendedActions": ["..."],
  "supportingDataReferences": [
    { "collection": "revenue_records", "service": "FinancialAnalysisAgent", "recordCount": 10, "reportingPeriod": "FY2025-26", "syntheticData": true }
  ],
  "chartData": [ /* Canonical ChartPayloadDto[] below */ ],
  "provider": "deterministic_fallback",
  "model": null,
  "fallbackUsed": true,
  "limitations": ["..."],
  "generatedAt": "2026-12-19T21:58:40.000Z"
}
```

### 11.5 Canonical Structured Chart Format (`ChartPayloadDto`)
Returned inside `chartData[]` on `/master/chat`, `/master/workspace/analyze`, and `/master/analytics/structured`:
```json
{
  "metricName": "monthly_financial_trend",
  "chartType": "line", // "line" | "bar" | "pie" | "donut" | "area"
  "reportingPeriod": {
    "financialYear": "FY2025-26",
    "quarter": null,
    "month": null,
    "fromDate": "2025-12-01T00:00:00.000Z",
    "toDate": "2026-11-28T23:59:59.999Z"
  },
  "labels": ["2025-12", "2026-01", "..."],
  "values": ["620000.00", "645000.00", "..."],
  "series": [
    { "name": "Revenue", "values": ["620000.00", "..."], "unit": "INR" },
    { "name": "Expenses", "values": ["430000.00", "..."], "unit": "INR" },
    { "name": "Net Profit", "values": ["190000.00", "..."], "unit": "INR" }
  ],
  "unit": "INR",
  "currency": "INR",
  "metadata": {
    "source": "revenue_records,expense_records",
    "calculationMethod": "authorized_monthly_ledger_aggregation",
    "hasData": true
  }
}
```

### 11.6 Unified Multi-Agent Workspace Contract
- **Analyze:** `POST /api/v1/ai/master/workspace/analyze`  
  Body: `{ question, businessId?, analysisType: 'COMPREHENSIVE' | 'FINANCIAL_HEALTH' | 'RISK_ASSESSMENT' | 'DOCUMENT_INTELLIGENCE' | 'OPPORTUNITY_MATCHING' | 'DEAL_INTELLIGENCE' | 'MONTHLY_REPORT', financialYear? }`  
  Returns all Workspace fields (`agentExecutionTrace`, `conflictingFindings`, `riskProfile`, `verifiedFacts`, `aiInterpretation`) **plus** all Task 7 structured fields (`executiveSummary`, `keyFindings`, `financialInsights`, `riskIndicators`, `recommendedActions`, `supportingDataReferences`, `reportingPeriod`, `chartData`).
- **History:** `GET /api/v1/ai/master/workspace/history` -> `{ reports: [{ requestId, intent, selectedAgents, providerUsed, modelUsed, durationMs, summaryPreview, createdAt }] }`

### 11.7 Persistent Conversation History Contract (Task 6)
- `POST /api/v1/ai/master/conversations` -> Body: `{ title?, businessId?, compareBusinessIds?, financialYear? }` -> `201` `{ conversation }`
- `GET /api/v1/ai/master/conversations?page=1&limit=20&status=active` -> `{ conversations: [...], pagination: { page, limit, total, totalPages } }`
- `GET /api/v1/ai/master/conversations/:id` -> `{ conversation }` (returns `403` for another user's conversation)
- `POST /api/v1/ai/master/conversations/:id/messages` -> Body: `{ query, businessId?, compareBusinessIds?, financialYear? }` -> `{ httpStatus, conversation, response }`
- `PATCH /api/v1/ai/master/conversations/:id` -> Body: `{ title?, status?: 'active' | 'archived' }` -> `{ conversation }`
- `DELETE /api/v1/ai/master/conversations/:id` -> `{ deleted: true, conversationId }`

---

**Phase 2 Complete — Standing By for Your Approval Before Proceeding to Phase 3.**
