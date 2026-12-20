# LBI — SRINU PHASE 3: DEAL INTELLIGENCE AI & INVESTMENT DECISION ENGINE REPORT

**Project:** Local Business Investor (LBI) — *One Platform. Every Local Business. More Opportunities.*  
**Owner:** Srinu (Backend, Master AI, Risk Intelligence, Database & Integration)  
**Active Teammate:** Lasya (Frontend, UI/UX & API Integration — **zero frontend files modified in Phase 3**)  
**Branch:** `feature/srinu-master-ai` (`main` untouched at `16940bb`; `vijay-backend` untouched at `cf20354`)  
**Phase Status:** **COMPLETE (Code, Tests & Localhost Verified)** | **External Gemini Live & Atlas Cloud: BLOCKED (`.env` not saved on disk)**

---

## 1. Implemented Features (Phase 3 Task Breakdown)

| Task | Scope | Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **Task 1 — Existing Deal Audit** | Audited `deals.module.ts`, 13-stage deal statuses, versioned term sheets + PDF export, due diligence notes, milestone tracking, and `deal_intelligence_agent` | **PASS** | Reused all existing Deal models, PDF generator, lifecycle transitions, and `deal_intelligence_agent` with zero duplication |
| **Task 2 — Complete Deal Intelligence AI** | Attractiveness score (`0–100`), Investment Readiness band + checklist, Financial Health + Debt Exposure + Liquidity, Funding Requirement Analysis, Risk Classification, strictly illustrative non-guaranteed return scenarios (`CONSERVATIVE`/`BASE`/`UPSIDE`), Negotiation Insights, Due Diligence Gaps, Red Flags, Milestone Delays, Recommended Next Actions, `unavailableInformation`, `aiInterpretation`, canonical `chartData` | **PASS** | `analyzeAuthorizedDeal()` verified by unit + `lbi_test` integration + live `lbi_demo` check (`HTTP 200`) |
| **Task 3 — Investor Opportunity Deal Analysis** | Approved & discoverable opportunity analysis covering Business Overview, Revenue & Profit Trends, Debt Exposure, Cash-Flow Stability, Project Performance, Funding Requirements, Investment Risks, Supporting Financial Evidence, Due Diligence Checklist, Deal Recommendation with reasoning | **PASS** | `analyzeInvestorOpportunity()` strictly requires `verificationStatus === 'approved'` and `investorDisclosure.profileDiscoverable === true`; never exposes `OWNER_PRIVATE` documents |
| **Task 4 — Multi-Opportunity Deal Comparison** | Side-by-side comparison of 2–5 authorized opportunities across revenue growth, profit margin, liquidity, debt exposure, funding requirements, risk score, project performance, and investment readiness with transparent weighted ranking (`deal-compare-v1`), `rankingReasons[]`, and 2 canonical `ChartPayloadDto` comparison charts | **PASS** | `compareAuthorizedOpportunities()` verified on `lbi_test` + live `lbi_demo` (`phase3DealComparisonActive: true`) |
| **Task 5 — Term-Sheet Intelligence** | Version history retrieval, field-by-field version diffing across 9 commercial/legal clauses, implied post-money & revenue-multiple implications, missing information, negotiation considerations, risk warnings, explicit non-execution approval status, and hard draft-only safeguards (`draftOnly: true`, `autoAccepted: false`, `autoSigned: false`, `autoApproved: false`, `autoExecuted: false`) | **PASS** | `diffTermSheetVersions()` + `analyzeDealTermSheets()` verified by unit + integration + live `lbi_demo` (`phase3TermSheetIntelligenceDraftOnly: true`) |
| **Task 6 — Deal Milestone Intelligence** | Deterministic evaluation of completed/verified, pending, overdue/delayed milestones, sequential downstream `delayedDependencies`, per-milestone `fundingReleaseConditions`, tranche-vs-deal reconciliation, completion percentage, follow-up actions, and chart payload — preserving all deal lifecycle rules | **PASS** | `evaluateMilestonesDeterministic()` + `analyzeDealMilestones()` verified by unit + integration + live `lbi_demo` (`phase3MilestoneIntelligenceActive: true`) |
| **Task 7 — Master AI Integration** | Upgraded `DEAL_ANALYSIS` multi-agent plan in `TaskPlannerService` to coordinate `deal_intelligence_agent`, `investor_intelligence_agent`, `financial_analysis_agent`, and `risk_assessment_agent`; mounted 5 rate-limited `/api/v1/ai/master/deals/*` endpoints wired to `orchestrator.providerService` with deterministic fallback | **PASS** | 10-agent registry + `DEAL_ANALYSIS` multi-agent plan + fallback verified in unit & integration tests |
| **Task 8 — Lasya Integration Contract** | Full documented REST contract (headers, Zod validation schemas, response shapes, error codes, `ChartPayloadDto`) | **PASS** | Section 9 below |
| **Task 9 — Data Protection & Audit Logging** | RBAC + deal participant checks (`INVESTOR` participant / `BUSINESS_OWNER` owner / `ADMIN`), `CUSTOMER` blocked (`403`), cross-investor & cross-owner blocked (`403`), unapproved business blocked (`403`), non-mutation of deal records, and `SecurityEventModel` audit events on every intelligence call | **PASS** | Verified in `phase3-deal-intelligence.integration.test.ts` & `r4-backend-security.integration.test.ts` on isolated `lbi_test` |
| **Task 10 — Automated & Localhost Testing** | `typecheck`, `build`, all unit tests, targeted `lbi_test` integration suites, secret scan, live `:5000` + `:3000` verification | **PASS** | Section 7 & Section 8 below |

---

## 2. Reused Existing Modules (Zero Duplication)

Phase 3 deliberately avoided creating parallel deal models, auth layers, risk calculators, or PDF exporters. The following existing modules were directly reused:

- **Deal Lifecycle & Persistence:** `DealModel`, `DealDoc`, `DealTermSheetVersion`, `DealMilestone`, `assertDealParticipant`, PDF generation, and 13-stage workflow in `src/modules/deals/deals.module.ts`.
- **Auth, RBAC & Audit Logging:** `createAuthenticateMiddleware`, `SrinuAuthContext`, `isAdminRole` (`src/modules/auth/auth.middleware.ts`, `src/modules/auth/permissions.ts`), and `SecurityEventModel` (`src/modules/auth/auth.models.ts`).
- **Master AI Orchestration & Providers:** `MasterAiOrchestratorService`, `MasterAiProviderService` (`completeStructured()` with Gemini/OpenAI/Grok/deterministic fallback), `TaskPlannerService`, `computeDetailedRiskBreakdown` in `src/modules/master-ai/agents/specialist-agents.ts`, and `aiRateLimiter` in `src/modules/master-ai/routes/master-ai.routes.ts`.
- **Business Owner Financial & Operational Models:** `BusinessModel`, `RevenueRecordModel`, `ExpenseRecordModel`, `BusinessLiabilityModel`, `FundingRequirementModel`, `ProjectModel`, `WorkOrderModel`, `BusinessDocumentRecordModel` (`src/modules/business-owner/models/`).
- **Investor Domain Models:** `InvestmentOpportunityModel` (`src/modules/investor/investment-opportunity.model.ts`) and `InvestorDueDiligenceNoteModel` (`src/modules/investor/investor-foundation.module.ts`).
- **Shared Utilities & Chart Schema:** `ChartPayloadDto` (`src/modules/business-owner/utils/chart-response.util.ts`) and `getFinancialYearForDate()` (`src/modules/business-owner/utils/financial-year.util.ts`).

---

## 3. New and Modified Files (Phase 3 Scope Only)

### Created Files
1. `src/modules/master-ai/services/deal-intelligence.service.ts` — Core Deal Intelligence & Investment Decision Engine (1,776 lines: `analyzeAuthorizedDeal`, `analyzeInvestorOpportunity`, `compareAuthorizedOpportunities`, `diffTermSheetVersions`, `analyzeDealTermSheets`, `evaluateMilestonesDeterministic`, `analyzeDealMilestones`).
2. `tests/unit/master-ai/deal-intelligence.unit.test.ts` — Pure unit tests for term-sheet field diffing and milestone overdue/dependency/tranche evaluation.
3. `tests/integration/master-ai/phase3-deal-intelligence.integration.test.ts` — End-to-end `lbi_test` integration suite covering Tasks 2–7, RBAC, cross-account isolation, unapproved-business blocking, non-mutation guarantees, and audit logs.
4. `LBI_PHASE_3_DEAL_INTELLIGENCE_REPORT.md` — This report.

### Modified Files
1. `src/modules/deals/deals.module.ts` — Added 3 read-only deal intelligence routes (`GET /:dealId/ai-analysis`, `GET /:dealId/term-sheet/intelligence`, `GET /:dealId/milestones/intelligence`).
2. `src/modules/master-ai/routes/master-ai.routes.ts` — Added 5 rate-limited Master AI Deal Intelligence routes (`POST /master/deals/*`) wired to `orchestrator.providerService`.
3. `src/modules/master-ai/services/task-planner.service.ts` — Upgraded `DEAL_ANALYSIS` intent to coordinate `deal_intelligence_agent`, `investor_intelligence_agent` (for investors), `financial_analysis_agent`, and `risk_assessment_agent`.
4. `src/modules/master-ai/index.ts` — Re-exported `./services/deal-intelligence.service`.
5. `src/scripts/verify-demo-environment.ts` — Added 4 live Phase 3 verification checks (`phase3DealAiAnalysisActive`, `phase3TermSheetIntelligenceDraftOnly`, `phase3MilestoneIntelligenceActive`, `phase3DealComparisonActive`).

> **Frontend Preservation:** Zero files inside `frontend/` were modified during Phase 2 or Phase 3.

---

## 4. API Endpoints

### Newly Added Phase 3 Deal Intelligence Endpoints (8 Routes)

| Method | Path | Auth & RBAC | Rate Limit | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/deals/:dealId/ai-analysis` | Bearer JWT; Deal Participant (`INVESTOR` / `BUSINESS_OWNER`) or `ADMIN` | Global API limiter | Complete Deal Intelligence AI analysis (Task 2) |
| `GET` | `/api/v1/deals/:dealId/term-sheet/intelligence` | Bearer JWT; Deal Participant or `ADMIN` | Global API limiter | Versioned term-sheet diff, implications, missing info & draft-only safeguards (Task 5) |
| `GET` | `/api/v1/deals/:dealId/milestones/intelligence` | Bearer JWT; Deal Participant or `ADMIN` | Global API limiter | Completed/pending/overdue milestones, delayed dependencies & tranche release conditions (Task 6) |
| `POST` | `/api/v1/ai/master/deals/analyze` | Bearer JWT; Deal Participant or `ADMIN` | `aiRateLimiter` | Master AI Deal Intelligence analysis using `orchestrator.providerService` (Tasks 2 & 7) |
| `POST` | `/api/v1/ai/master/deals/opportunity-analysis` | Bearer JWT; `INVESTOR` or `ADMIN` (approved & discoverable businesses only) | `aiRateLimiter` | Investor Opportunity Deal Analysis (Task 3) |
| `POST` | `/api/v1/ai/master/deals/compare` | Bearer JWT; `INVESTOR` or `ADMIN` | `aiRateLimiter` | Multi-opportunity deal comparison for 2–5 approved opportunities (Task 4) |
| `POST` | `/api/v1/ai/master/deals/term-sheet-intelligence` | Bearer JWT; Deal Participant or `ADMIN` | `aiRateLimiter` | Master AI Term-Sheet Intelligence with optional `fromVersion` / `toVersion` (Tasks 5 & 7) |
| `POST` | `/api/v1/ai/master/deals/milestone-intelligence` | Bearer JWT; Deal Participant or `ADMIN` | `aiRateLimiter` | Master AI Deal Milestone Intelligence (Tasks 6 & 7) |

### Preserved Reused Deal & Master AI Routes (Unchanged Contracts)
- `POST /api/v1/deals`, `GET /api/v1/deals`, `GET /api/v1/deals/:dealId`, `PATCH /api/v1/deals/:dealId/status`
- `POST /api/v1/deals/:dealId/term-sheet`, `GET /api/v1/deals/:dealId/term-sheet/:version/pdf`
- `POST /api/v1/deals/:dealId/milestones`, `PATCH /api/v1/deals/:dealId/milestones/:milestoneId`
- `POST /api/v1/deals/:dealId/documents`, `GET /api/v1/deals/:dealId/documents/versions`
- `GET /api/v1/deals/notifications`, `PATCH /api/v1/deals/notifications/:notificationId/read`
- `POST /api/v1/ai/master/query` (now executes multi-agent `DEAL_ANALYSIS` plan), `POST /api/v1/ai/master/conversations/:id/messages`, `GET /api/v1/ai/master/providers/status`

---

## 5. Database Changes & Isolation

- **Zero New Collections / Zero Destructive Migrations:** All Phase 3 analytics query existing MongoDB collections read-only (`deals`, `businesses`, `revenue_records`, `expense_records`, `business_liabilities`, `funding_requirements`, `projects`, `work_orders`, `business_documents`, `investment_opportunities`, `investor_due_diligence_notes`).
- **Audit Persistence:** Appends structured audit records to the existing `SecurityEventModel` (`security_events`) with event types:
  - `DEAL_AI_ANALYZED`
  - `TERM_SHEET_INTELLIGENCE_VIEWED`
  - `DEAL_MILESTONE_INTELLIGENCE_VIEWED`
  - `INVESTOR_OPPORTUNITY_AI_ANALYZED`
  - `DEAL_OPPORTUNITIES_COMPARED`
- **Database Environment Isolation:**
  - `lbi_test`: Exclusively used by automated Vitest integration suites (`mongodb-memory-server` / isolated test runner).
  - `lbi_dev`: Untouched; zero synthetic seeding.
  - `lbi_demo`: Preserved intact (including Deccan Industrial Engineering and all 15 synthetic demo businesses + 10 demo accounts); verified live read-only on `localhost:5000`.
- **Non-Mutation Guarantee:** Verified in automated tests that calling Deal Analysis, Term-Sheet Intelligence, and Milestone Intelligence never modifies `deal.status`, `deal.termSheets`, or `deal.milestones`.

---

## 6. AI Analysis Capabilities & Safety Guardrails

1. **Clear Separation of Deterministic Math, AI Interpretation & Missing Data:**
   - Every response separates `calculatedMetrics` (or deterministic blocks), `aiInterpretation` (`{ available, provider, model, fallbackUsed, summary, narrative, note }`), and `unavailableInformation: string[]`.
   - Monetary values remain integer minor units (`*Paise`) at API boundaries; INR display formatting occurs only in prose narratives.
2. **Illustrative Non-Guaranteed Return Scenarios:**
   - `expectedReturnScenarios` (`CONSERVATIVE`, `BASE`, `UPSIDE`) are strictly derived from observed historical revenue/profit margins and carry `illustrativeOnly: true`, `guaranteed: false`, and an explicit non-guarantee disclaimer. When financial history is missing, `available: false` and `scenarios: []` are returned honestly.
3. **Draft-Only Term-Sheet Safeguards:**
   - Compares any two versions across 9 fields (`instrumentType`, `investmentAmountPaise`, `preMoneyValuationPaise`, `equityPercentage`, `expectedReturnTerms`, `governingLaw`, `status`, `conditionsPrecedent`, `investorRightsAndObligations`), reconciles implied post-money equity vs stated equity, checks tranche sum vs deal amount, flags expired/missing clauses, and enforces `approvalStatus.isLegallyExecuted: false`, `requiresHumanApproval: true`, and `safeguards: { draftOnly: true, autoAccepted: false, autoSigned: false, autoApproved: false, autoExecuted: false }`.
4. **Milestone Dependency & Tranche Release Intelligence:**
   - Classifies milestones into `completedMilestones`, `pendingMilestones`, and `overdueMilestones`; detects downstream pending milestones blocked by earlier overdue sequential prerequisites (`delayedDependencies`); evaluates per-milestone `fundingReleaseConditions`; and reconciles sum of tranches against `deal.investmentAmountPaise`.
5. **Transparent Multi-Opportunity Ranking (`deal-compare-v1`):**
   - Weighted composite score (`0–100`): Risk Safety `28%`, Profit Margin `22%`, Investment Readiness `18%`, Project Performance `14%`, Revenue Growth `10%`, Liquidity `4%`, Debt Safety `4%`, accompanied by per-business `rankingReasons[]` and 2 canonical `ChartPayloadDto` bar charts.
6. **Multi-Agent Orchestration & Provider Fallback:**
   - `DEAL_ANALYSIS` intent in `TaskPlannerService` coordinates `deal_intelligence_agent` + `investor_intelligence_agent` (for investors) + `financial_analysis_agent` + `risk_assessment_agent`.
   - When `GEMINI_API_KEY` / external provider keys are absent, `MasterAiProviderService` cleanly degrades to `deterministic_fallback` without failing requests or fabricating provider calls.

---

## 7. Actual Test Results (Executed Fresh After Phase 3 Code)

All checks below were executed after the final Phase 3 code changes:

| Check | Exact Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Backend TypeScript Typecheck** | `npm.cmd run typecheck` (`tsc --noEmit`) | **PASS** | Exit `0`, `0` errors |
| **Backend Production Build** | `npm.cmd run build` (`tsc -p tsconfig.json`) | **PASS** | Exit `0`, `0` errors |
| **All Backend Unit Tests** | `npm.cmd run test:unit` | **PASS** | **19/19 files, 86/86 tests PASS** (`20.13s`), including `deal-intelligence.unit.test.ts` (2/2), `master-ai-core.unit.test.ts` (6/6), `gemini-provider.unit.test.ts` (5/5), `phase3-forecasting-anomalies.unit.test.ts` (6/6), `financial-intelligence.service.test.ts` (5/5) |
| **Phase 3 Deal Intelligence Integration (`lbi_test`)** | `npx.cmd vitest run --fileParallelism=false tests/integration/master-ai/phase3-deal-intelligence.integration.test.ts ...` | **PASS** | **1/1 test PASS** (`15.5s`) — covers Tasks 2–7, cross-investor `403`, cross-owner `403`, customer `403`, unapproved business `403`, non-mutation, overdue/dependency detection, multi-agent `DEAL_ANALYSIS`, audit events |
| **Hackathon R1–R4 + Risk Model Validation (`lbi_test`)** | (same run) `tests/integration/hackathon-phase2-r1-r4.integration.test.ts` | **PASS** | **1/1 test PASS** (`11.1s`) — ROC-AUC `0.9896`, Precision `0.9706`, Recall `0.825`, F1 `0.8919`, Accuracy `0.92` |
| **Unified Agents, Market & Docs Integration (`lbi_test`)** | (same run) `tests/integration/master-ai/unified-agents-market-docs.integration.test.ts` | **PASS** | **3/3 tests PASS** (`17.3s`) |
| **Master AI Core Integration (`lbi_test`)** | (same run) `tests/integration/master-ai/master-ai.integration.test.ts` | **PASS** | **1/1 test PASS** (`10.1s`) |
| **R4 Backend Security Integration (`lbi_test`)** | (same run) `tests/integration/security/r4-backend-security.integration.test.ts` | **PASS** | **1/1 test PASS** (`11.6s`) |
| **Phase 3 Secret Scan** | Regex scan across all Phase 3 source & test files | **PASS** | `0` hardcoded API keys or DB URIs (`PHASE3_SECRET_SCAN_CLEAN`) |

> **Scope Note:** All 19 unit suites (86/86) and the 5 integration suites directly covering Deals, Master AI, R1–R4, Documents, Market, and R4 Backend Security (7/7) were executed fresh and passed 100%. Unrelated legacy Phase 0–6 integration suites outside the Deal/AI/Security scope were not re-run in this pass.

---

## 8. Localhost Verification (`http://localhost:5000` & `http://localhost:3000`)

The live demo backend (`npm.cmd run dev:demo` -> `src/demo-server.ts` on `lbi_demo`) was restarted with Phase 3 code and verified alongside the live Vite frontend (`http://localhost:3000`) via `npx.cmd tsx src/scripts/verify-demo-environment.ts`:

- **Frontend (`http://localhost:3000`):** `HTTP 200`
- **Backend Health (`http://localhost:5000/api/v1/health`):** `HTTP 200` (`dbName: "lbi_demo"`)
- **Demo Accounts Login & Portal Access:** **10/10 PASS** (Super Admin, 5 Business Owners, 3 Investors, 1 Customer; `auditLogsHttp: 200`, `centralDocsVisible: 18`, `publicDirectoryHttp: 200`)
- **Live Feature & Phase 3 Checks:** **18/18 PASS**, including:
  - `phase3DealAiAnalysisActive: 200` (`GET /api/v1/deals/:dealId/ai-analysis`)
  - `phase3TermSheetIntelligenceDraftOnly: true` (`POST /api/v1/ai/master/deals/term-sheet-intelligence`)
  - `phase3MilestoneIntelligenceActive: true` (`GET /api/v1/deals/:dealId/milestones/intelligence`)
  - `phase3DealComparisonActive: true` (`POST /api/v1/ai/master/deals/compare`)

---

## 9. Lasya Frontend Integration Contract (Phase 3 Deal Intelligence APIs)

### Common Request Headers & Response Envelope
- **Auth Header (all endpoints):** `Authorization: Bearer <accessToken>`
- **Content-Type (POST endpoints):** `application/json`
- **Standard Success Envelope:**
```json
{
  "success": true,
  "message": "<human-readable status>",
  "data": { "...endpoint payload..." },
  "meta": { "requestId": "..." }
}
```
- **Standard Error Responses:**
  - `400 Bad Request` — Validation error (`INVALID_DEAL_ID`, `INVALID_BUSINESS_ID`, `INVALID_COMPARISON_COUNT`, `INVALID_VERSION`, `TERM_SHEET_VERSION_NOT_FOUND`, `DEAL_ANALYSIS_VALIDATION_ERROR`, `OPPORTUNITY_ANALYSIS_VALIDATION_ERROR`, `DEAL_COMPARE_VALIDATION_ERROR`, `TERM_SHEET_INTELLIGENCE_VALIDATION_ERROR`, `MILESTONE_INTELLIGENCE_VALIDATION_ERROR`)
  - `401 Unauthorized` — Missing/expired/invalid JWT
  - `403 Forbidden` — Role or participant restriction (`DEAL_ACCESS_DENIED`, `INVESTOR_ROLE_REQUIRED`, `FORBIDDEN_INVESTOR_BUSINESS_ACCESS`)
  - `404 Not Found` — Missing resource (`DEAL_NOT_FOUND`, `BUSINESS_NOT_FOUND`)
  - `429 Too Many Requests` — `aiRateLimiter` exceeded on `/api/v1/ai/master/deals/*`
  - `500 Internal Server Error` — Unexpected backend error (never exposes stack traces or keys)

### Shared Reusable Sub-Objects

**`AiInterpretationBlock`:**
```ts
{
  available: boolean;          // true only when external AI provider (Gemini/OpenAI/Grok) succeeded
  provider: string;            // 'gemini' | 'openai' | 'grok' | 'deterministic_fallback'
  model: string | null;
  fallbackUsed: boolean;
  summary: string;
  narrative: string;
  note: string;
}
```

**`ChartPayloadDto` (Canonical LBI Chart Schema):**
```ts
{
  metricName: string;
  chartType: 'line' | 'bar' | 'area' | 'pie' | 'donut';
  reportingPeriod: {
    financialYear: string;
    quarter: string | null;
    month: string | null;
    fromDate: string;          // ISO-8601
    toDate: string;            // ISO-8601
  };
  labels: string[];
  values: string[];
  series: Array<{ name: string; values: string[]; unit?: string }>;
  unit: string;
  currency?: string;           // e.g. 'INR'
  metadata: { source: string; calculationMethod: string; hasData: boolean };
}
```

---

### Endpoint 1 — Complete Deal Intelligence AI Analysis
- **Routes:**
  - `GET /api/v1/deals/:dealId/ai-analysis?financialYear=FY2025-26`
  - `POST /api/v1/ai/master/deals/analyze`
- **Allowed Roles:** Deal participant (`INVESTOR` or `BUSINESS_OWNER` on that deal) or `ADMIN`/`SUPER_ADMIN`. (`CUSTOMER` & non-participants receive `403`.)
- **POST Body:**
```json
{
  "dealId": "65f1...24hex",
  "financialYear": "FY2025-26"
}
```
- **`data` Response Shape:**
```ts
{
  dealId: string;
  dealCode: string;
  businessId: string;
  businessName: string;
  dealStatus: string;
  instrumentType: string;
  reportingPeriod: string;
  calculatedMetrics: {
    dealAttractivenessScore: number; // 0-100
    investmentReadiness: {
      score: number;                 // 0-100
      band: 'READY' | 'CONDITIONAL' | 'EARLY_STAGE' | 'NEEDS_REMEDIATION';
      completedChecks: string[];
      missingChecks: string[];
    };
    financialHealthAssessment: {
      monthsAnalyzed: number;
      totalRevenuePaise: number;
      totalExpensesPaise: number;
      netProfitPaise: number;
      profitMarginPct: number | null;
      revenueGrowthPct: number | null;
      annualizedRevenuePaise: number;
      overdueExpenseBills: number;
      liquidityRatioPct: number | null;
      totalOutstandingDebtPaise: number;
      debtToAnnualizedRevenuePct: number | null;
    };
    fundingRequirementAnalysis: {
      dealInvestmentAmountPaise: number;
      preMoneyValuationPaise: number | null;
      equityPercentage: number | null;
      businessTargetFundingPaise: number | null;
      capitalToAnnualizedRevenueRatio: number | null;
      trancheAllocationMatchesDealAmount: boolean;
    };
    riskClassification: {
      overallRiskScore: number;
      riskCategory: string;
      financialRiskScore: number;
      operationalRiskScore: number;
      documentationRiskScore: number;
      businessStabilityScore: number;
    };
    expectedReturnScenarios: {
      available: boolean;
      illustrativeOnly: true;
      guaranteed: false;
      basis: string;
      scenarios: Array<{
        scenario: 'CONSERVATIVE' | 'BASE' | 'UPSIDE';
        assumedAnnualGrowthPct: number;
        assumedMarginPct: number;
        illustrativeAnnualizedYieldRangePct: string;
        assumptions: string;
      }>;
      disclaimer: string;
    };
  };
  dealNegotiationInsights: string[];
  dueDiligenceGaps: string[];
  redFlags: string[];
  milestoneDelays: Array<Record<string, unknown>>;
  milestoneProgress: Record<string, unknown>;
  recommendedNextActions: string[];
  unavailableInformation: string[];
  aiInterpretation: AiInterpretationBlock;
  chartData: ChartPayloadDto[];
  safeguards: {
    draftOnly: true;
    autoAccepted: false;
    autoApproved: false;
    guaranteedReturns: false;
    disclaimer: string;
  };
  analyzedAt: string;
}
```

---

### Endpoint 2 — Investor Opportunity Deal Analysis
- **Route:** `POST /api/v1/ai/master/deals/opportunity-analysis`
- **Allowed Roles:** `INVESTOR` or `ADMIN`/`SUPER_ADMIN`. Target business MUST be `isActive: true`, `verificationStatus: 'approved'`, and `investorDisclosure.profileDiscoverable: true` (otherwise `403 FORBIDDEN_INVESTOR_BUSINESS_ACCESS`).
- **POST Body:**
```json
{
  "businessId": "65f1...24hex",
  "financialYear": "FY2025-26"
}
```
- **`data` Response Shape:**
```ts
{
  reportingPeriod: string;
  businessOverview: {
    businessId: string;
    businessName: string;
    industry: string;
    category: string;
    city: string;
    district: string;
    state: string;
    verificationStatus: string;
    publishedOpportunity: {
      id: string;
      title: string;
      targetAmountPaise: number;
      fundingPurpose: string;
      businessStage: string;
    } | null;
  };
  revenueAndProfitTrends: {
    financialSummaryDisclosed: boolean;
    monthsAnalyzed: number;
    totalRevenuePaise: number;
    totalExpensesPaise: number;
    netProfitPaise: number;
    profitMarginPct: number | null;
    revenueGrowthPct: number | null;
  };
  debtExposure: {
    available: boolean;
    activeLiabilitiesCount: number;
    totalOutstandingDebtPaise: number;
    weightedAvgInterestRateBps: number | null;
    debtToAnnualizedRevenuePct: number | null;
  };
  cashFlowStability: {
    netCashFlowPaise: number;
    liquidityRatioPct: number | null;
    paidExpenseRatioPct: number | null;
    overdueExpenseBills: number;
    stabilityBand: 'STABLE' | 'MODERATE' | 'STRESSED' | 'INSUFFICIENT_DATA';
  };
  projectPerformance: {
    totalProjects: number;
    activeProjects: number;
    delayedProjects: number;
    overBudgetProjects: number;
    averageBudgetVariancePct: number | null;
    performanceScore: number;
  };
  fundingRequirements: {
    targetFundingPaise: number | null;
    fundingPurpose: string | null;
    declaredRequirementsCount: number;
  };
  investmentRisks: {
    overallRiskScore: number;
    riskCategory: string;
    financialRiskScore: number;
    operationalRiskScore: number;
    documentationRiskScore: number;
    businessStabilityScore: number;
    warningIndicators: string[];
  };
  supportingFinancialEvidence: Array<{
    collection: string;
    metric: string;
    value: string;
    recordCount: number;
  }>;
  dueDiligenceChecklist: Array<{
    item: string;
    status: 'VERIFIED' | 'PENDING' | 'MISSING';
    evidence: string;
  }>;
  dealRecommendation: {
    stance: 'PROCEED_TO_TERM_SHEET' | 'CONDITIONAL_DILIGENCE' | 'HOLD_FOR_REMEDIATION';
    attractivenessScore: number;
    investmentReadinessScore: number;
    reasoning: string[];
    guaranteed: false;
    disclaimer: string;
  };
  unavailableInformation: string[];
  aiInterpretation: AiInterpretationBlock;
  chartData: ChartPayloadDto[];
  analyzedAt: string;
}
```

---

### Endpoint 3 — Multi-Opportunity Deal Comparison
- **Route:** `POST /api/v1/ai/master/deals/compare`
- **Allowed Roles:** `INVESTOR` or `ADMIN`/`SUPER_ADMIN` (2–5 unique approved, discoverable `businessIds`).
- **POST Body:**
```json
{
  "businessIds": ["65f1...24hex", "65f2...24hex", "65f3...24hex"],
  "financialYear": "FY2025-26"
}
```
- **`data` Response Shape:**
```ts
{
  reportingPeriod: string;
  comparedCount: number;
  rankingMethodology: {
    version: 'deal-compare-v1';
    weights: {
      riskSafety: '28%';
      profitMargin: '22%';
      investmentReadiness: '18%';
      projectPerformance: '14%';
      revenueGrowth: '10%';
      liquidity: '4%';
      debtSafety: '4%';
    };
  };
  comparisonRows: Array<{
    rank: number;
    businessId: string;
    businessName: string;
    industry: string;
    city: string;
    revenueGrowthPct: number | null;
    profitMarginPct: number | null;
    totalRevenuePaise: number;
    netProfitPaise: number;
    liquidityRatioPct: number | null;
    debtExposurePaise: number;
    debtToAnnualizedRevenuePct: number | null;
    fundingRequirementPaise: number | null;
    riskScore: number;
    riskCategory: string;
    projectPerformanceScore: number;
    investmentReadinessScore: number;
    recommendationStance: string;
    rankingScore: number;
    rankingReasons: string[];
  }>;
  chartData: ChartPayloadDto[]; // 2 bar charts: deal_comparison_scores & deal_comparison_margins_and_growth
  aiInterpretation: AiInterpretationBlock;
  safeguards: {
    informationalOnly: true;
    guaranteedReturns: false;
    disclaimer: string;
  };
  analyzedAt: string;
}
```

---

### Endpoint 4 — Term-Sheet Intelligence (Draft-Only Version Diff)
- **Routes:**
  - `GET /api/v1/deals/:dealId/term-sheet/intelligence?fromVersion=1&toVersion=2`
  - `POST /api/v1/ai/master/deals/term-sheet-intelligence`
- **Allowed Roles:** Deal Participant or `ADMIN`/`SUPER_ADMIN`.
- **POST Body:**
```json
{
  "dealId": "65f1...24hex",
  "fromVersion": 1,
  "toVersion": 2
}
```
*(Both `fromVersion` and `toVersion` are optional; defaults to comparing `v(N-1)` -> `v(N)` when 2+ versions exist.)*
- **`data` Response Shape:**
```ts
{
  dealId: string;
  dealCode: string;
  businessId: string;
  businessName: string;
  totalVersions: number;
  versions: Array<{
    version: number;
    title: string;
    instrumentType: string;
    investmentAmountPaise: number;
    preMoneyValuationPaise: number | null;
    equityPercentage: number | null;
    status: string;
    generatedAt: string;
    sha256Checksum: string;
    nonBindingNotice: string;
  }>;
  versionComparison: { fromVersion: number; toVersion: number; totalChanges: number } | null;
  changedTerms: Array<{
    field: string;
    label: string;
    previousValue: string | number | null;
    currentValue: string | number | null;
    financialImplication: string;
  }>;
  financialImplications: string[];
  missingInformation: string[];
  negotiationConsiderations: string[];
  riskWarnings: string[];
  approvalStatus: {
    dealStatus: string;
    latestVersion: number | null;
    latestTermSheetStatus: string | null;
    isLegallyExecuted: false;
    requiresHumanApproval: true;
  };
  aiInterpretation: AiInterpretationBlock;
  safeguards: {
    draftOnly: true;
    autoAccepted: false;
    autoSigned: false;
    autoApproved: false;
    autoExecuted: false;
    disclaimer: string;
  };
  analyzedAt: string;
}
```

---

### Endpoint 5 — Deal Milestone Intelligence
- **Routes:**
  - `GET /api/v1/deals/:dealId/milestones/intelligence`
  - `POST /api/v1/ai/master/deals/milestone-intelligence`
- **Allowed Roles:** Deal Participant or `ADMIN`/`SUPER_ADMIN`.
- **POST Body:**
```json
{
  "dealId": "65f1...24hex"
}
```
- **`data` Response Shape:**
```ts
{
  dealId: string;
  dealCode: string;
  businessId: string;
  businessName: string;
  dealStatus: string;
  completedMilestones: Array<Record<string, unknown>>;
  pendingMilestones: Array<Record<string, unknown>>;
  overdueMilestones: Array<Record<string, unknown>>;
  delayedDependencies: Array<{
    milestoneId: string;
    sequence: number;
    title: string;
    blockedBySequence: number;
    blockedByTitle: string;
    reason: string;
  }>;
  fundingReleaseConditions: Array<{
    milestoneId: string;
    sequence: number;
    title: string;
    trancheAmountPaise: number;
    releaseEligible: boolean;
    conditions: string[];
  }>;
  dealProgress: {
    totalMilestones: number;
    completedCount: number;
    verifiedCount: number;
    pendingCount: number;
    overdueCount: number;
    progressPercent: number;
    totalTranchePaise: number;
    completedTranchePaise: number;
    dealInvestmentAmountPaise: number;
    trancheAllocationMatchesDealAmount: boolean;
  };
  recommendedFollowUpActions: string[];
  chartData: ChartPayloadDto[];
  aiInterpretation: AiInterpretationBlock;
  safeguards: {
    lifecyclePreserved: true;
    autoApproved: false;
    autoDisbursed: false;
    disclaimer: string;
  };
  analyzedAt: string;
}
```

---

## 10. Remaining Blockers (Honest Status)

| Item | Status | Exact Reason & Resolution Needed |
| :--- | :--- | :--- |
| **Live Gemini Developer API Connectivity** | **BLOCKED (`BLOCKED_MISSING_API_KEY`)** | Root `.env` is still not saved on disk (`Test-Path .env === False`), so `GEMINI_API_KEY` is unavailable at runtime. All Gemini adapter unit tests (5/5) pass and deterministic fallback operates seamlessly on every Phase 3 endpoint. Save root `.env` with `AI_PROVIDER=gemini` and `GEMINI_API_KEY=<key>` to activate live Gemini synthesis. |
| **Live MongoDB Atlas Cloud Connectivity** | **BLOCKED (`MONGODB_URI` absent)** | Root `.env` is not saved on disk, so live cloud `lbi_dev` / `lbi_demo` Atlas URIs are not configured yet. Isolated local `lbi_demo` (`localhost:5000`) and `lbi_test` (Vitest) run and verify cleanly. |
| **Frontend UI Binding for Phase 3 Deal Intelligence Panels** | **DEFERRED TO LASYA** | Per Phase 3 boundaries, zero frontend files were modified. Lasya can bind the Business Owner & Investor Deal Intelligence panels directly using Section 9 above. |

---

*End of Phase 3 Report — Awaiting user review and approval before starting Phase 4.*
