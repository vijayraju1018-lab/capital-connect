# LBI Master AI Agent Integration Contracts

**Document Status:** Phase 1 Interface Specification (Design Only — No Code Implemented Yet)  
**Author / Owner:** Srinu (Master AI Agent Lead)  
**Baseline Branch:** `integration/lbi-unified-frontend` (commit `930f11a`)

---

## 1. Purpose

The Master AI Agent orchestrates specialized intelligence owned by different team members without duplicating their business logic, database schemas, or authorization checks. Every specialized capability connects to `MasterAiOrchestrator` through a uniform TypeScript adapter interface (`MasterAiAgentContract`).

---

## 2. Shared Orchestration & Agent Contract (`src/modules/master-ai/contracts/agent.contract.ts`)

```ts
export type PortalType = 'BUSINESS_OWNER' | 'INVESTOR' | 'ADMIN' | 'CUSTOMER';

export type MasterAiAgentId =
  | 'business_intelligence'    // Owner: Lasya
  | 'investor_intelligence'    // Owner: Vijay (+ Srinu foundation)
  | 'document_intelligence'    // Owner: Sahithi (External / Pending)
  | 'identity_authorization'   // Owner: Supraja (+ Srinu core auth)
  | 'customer_discovery'       // Owner: Srinu (public-website module)
  | 'admin_governance'         // Owner: Srinu (admin-governance module)
  | 'statistical_ml';          // Owner: Srinu (explainable ML engine)

export type AgentExecutionStatus =
  | 'SUCCESS'
  | 'PARTIAL_DATA'
  | 'INSUFFICIENT_DATA'
  | 'FORBIDDEN'
  | 'INTEGRATION_PENDING'
  | 'FAILED';

export interface VerifiedActorContext {
  userId: string;
  role: string;                // Canonical RBAC Role from src/modules/auth/permissions.ts
  permissions: readonly string[];
  portal: PortalType;
  accountStatus: string;
  scopedBusinessId?: string;   // Verified owned or disclosed businessId
}

export interface AgentInput {
  requestId: string;
  intent: string;              // One of 22 canonical Master AI intents
  userMessage: string;
  actor: VerifiedActorContext;
  parameters: {
    businessId?: string;
    compareBusinessIds?: string[];
    documentId?: string;
    financialYear?: string;    // e.g., "FY2026-27"
    quarter?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
    month?: string;            // "YYYY-MM"
    fromDate?: string;
    toDate?: string;
    currency?: 'INR';
    horizonMonths?: number;
    filters?: Record<string, unknown>;
  };
  timeoutMs: number;
}

export interface AgentEvidenceRef {
  sourceCollection: string;    // e.g., "revenue_records", "projects", "investment_opportunities"
  serviceName: string;         // Exact backend function invoked
  recordIds?: string[];
  reportingPeriod?: string;
  computedAt: string;          // ISO-8601
}

export interface AgentWarning {
  code: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface AgentError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface AgentOutput {
  agentId: MasterAiAgentId;
  status: AgentExecutionStatus;
  summaryText: string;                     // Deterministic, fact-only summary
  facts: Record<string, unknown>;          // Exact DB/statistical values (money in minor units or formatted decimal strings)
  evidence: AgentEvidenceRef[];
  charts?: unknown[];                      // ChartPayloadDto[] from src/modules/business-owner/utils/chart-response.util.ts
  dataGaps?: string[];
  warnings?: AgentWarning[];
  suggestedFollowUps?: string[];
  disclaimer?: string;
  error?: AgentError;
  durationMs: number;
}

export interface MasterAiAgentContract {
  readonly agentId: MasterAiAgentId;
  readonly owner: string;
  readonly supportedPortals: readonly PortalType[];
  readonly supportedIntents: readonly string[];
  readonly requiredPermissions: readonly string[];
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  execute(input: AgentInput): Promise<AgentOutput>;
}
```

---

## 3. Specialized Agent Bindings

### Agent 1 — Business Intelligence Agent (Owner: Lasya)

- **Status:** `READY FOR INTEGRATION` (Verified present in `src/modules/business-owner/services/`).
- **Supported Portals:** `BUSINESS_OWNER` (full owned scope); `INVESTOR` (strictly read-only disclosed summary only when business is verified & disclosure-approved).
- **Required Permissions:** `PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN`, `PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN`, `PERMISSIONS.BUSINESS_FINANCE_READ_OWN`, `PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN`.
- **Ownership Guard:** Mandatory `BusinessModel.findOne({ _id: businessId, ownerId: actor.userId })` before execution.
- **Exact Existing Services Reused (Zero Duplication):**

| Capability | Existing File | Exported Service Function(s) |
| --- | --- | --- |
| Executive KPI Overview | `src/modules/business-owner/services/bi-financial-analytics.service.ts` | `getExecutiveDashboardOverview` |
| Financial Analytics & FY Comparison | `src/modules/business-owner/services/bi-financial-analytics.service.ts` | `getFinancialAnalytics`, `getRevenueAnalytics`, `getExpenseAnalytics`, `getCashFlowAnalytics` |
| Double-Entry Financial Statements | `src/modules/business-owner/services/financial-statements.service.ts` | `getProfitAndLossStatement`, `getBalanceSheetStatement`, `getCashFlowStatement` |
| Financial Dashboard & Reconciliation | `src/modules/business-owner/services/financial-dashboard.service.ts`, `financial-reconciliation.service.ts` | `getFinancialDashboard`, `runFinancialReconciliation` |
| Industrial & Inventory Analytics | `src/modules/business-owner/services/bi-industrial-analytics.service.ts` | `getInventoryAnalytics`, `getOperationsAnalytics`, `getProductionAnalytics`, `getProjectsAnalytics` |
| Cross-Domain Scorecard | `src/modules/business-owner/services/bi-performance-analytics.service.ts` | `getBusinessPerformanceAnalytics` |
| Structured AI Context Builder | `src/modules/business-owner/services/ai-context.service.ts` | `buildBusinessAiContext` |
| Deterministic Root-Cause Engine | `src/modules/business-owner/services/ai-root-cause.service.ts` | `evaluateRootCauseRules`, `getBusinessInsights`, `runRootCauseAnalysis` |
| Industrial & Phase 7 Operational Reports | `src/modules/business-owner/services/industrial-reports.service.ts`, `phase7-reports.service.ts` | `getLowStockAlertsReport`, `getStockSummaryReport`, `getSupplierPurchaseSummaryReport`, `getPurchaseOrderStatusReport`, `getProjectBudgetVsActualReport`, `getMachineryUtilizationReport`, `getMaintenanceHistoryAndUpcomingReport`, `getProductionEfficiencyReport`, `getScrapAndWastageReport` |
| PDF Report Generation | `src/modules/business-owner/services/pdf-report.service.ts` | `generateBusinessReport`, `listGeneratedReports`, `downloadGeneratedReport` |

- **Known Gaps to Coordinate with Lasya:**
  - `src/modules/business-owner/services/ai-chat.service.ts` should remain intact for existing `/api/v1/business-owner/businesses/:businessId/ai/*` endpoints while optionally accepting the centralized `CentralAiProviderGateway` via the existing `AiProviderContract` DI hook.

---

### Agent 2 — Investor Intelligence Agent (Owner: Vijay + Srinu Foundation)

- **Status:** `PARTIALLY AVAILABLE — REQUIRES INTEGRATION & SERVICE EXTRACTION`.
- **What Exists Today (`src/modules/investor/investor-foundation.module.ts`):**
  - Opportunity discovery & verified snapshot builder (`buildDiscoverableBusinessSnapshot`),
  - Side-by-side business comparison (`POST /api/v1/investor/compare`, `InvestorComparisonModel`),
  - Watchlists (`InvestorWatchlistModel`),
  - Investment interests / EOI (`InvestorBusinessInterestModel`),
  - Portfolio summary (`GET /api/v1/investor/portfolio`),
  - Due diligence notes (`InvestorDueDiligenceNoteModel`),
  - Investor AI Research & persisted reports (`POST /api/v1/investor/opportunities/:businessId/ai-research`, `InvestorResearchReportModel`),
  - Investor preferences & financial suitability (`InvestorPreferenceModel`, `InvestorFinancialProfileModel`).
- **What Is Preserved Reference-Only / Missing from `vijay-backend`:**
  - `capital-connect-investor/` contains only a 122-line FastAPI shell (16 `GET/POST` placeholder endpoints returning empty arrays/strings; no real ML/valuation/paper-trading engine).
  - `docs/LBI_AI_MASTER_ARCHITECTURE.md` and companion `docs/LBI_AI_*.md` documents describe Vijay's planned Investor AI roadmap, but executable backend services for **business valuation models**, **market intelligence benchmarks**, and **simulated paper-trading portfolio intelligence** are **NOT YET IMPLEMENTED**.
- **Required Permissions:** `PERMISSIONS.INVESTOR_DISCOVERY_READ`, `PERMISSIONS.INVESTOR_AI_ANALYST_USE_OWN`, `PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN`, `PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN`.
- **Integration Plan:**
  1. Extract pure reusable service functions from `src/modules/investor/investor-foundation.module.ts` (non-breaking refactor keeping all existing HTTP routes identical) for: discovery filtering, snapshot & risk assessment, comparison matrix, portfolio aggregation, and due-diligence compilation.
  2. Replace the inline `fetch(.../chat/completions)` call in `/opportunities/:businessId/ai-research` (lines 1282–1340) with `CentralAiProviderGateway`.
  3. Expose clean extension points (`InvestorValuationHook`, `MarketIntelligenceHook`) so Vijay's future valuation/market modules plug in without altering `MasterAiOrchestrator`.
  4. Enforce strict investor isolation (`investorUserId === actor.userId`) and mandatory non-advisory disclaimer on every response.

---

### Agent 3 — Document Intelligence Agent (Owner: Sahithi)

- **Status:** `MISSING / EXTERNAL DEPENDENCY` (No Sahithi branch exists on `origin`; no OCR, invoice extraction, financial statement extraction, agreement clause analysis, vector/keyword knowledge base, or RAG retrieval exists anywhere in the repository).
- **What Exists Today (Metadata & Storage Only):**
  - `src/modules/business-owner/models/business-document.model.ts` (`BusinessDocumentModel` with SHA-256 checksum, mimeType, verification status, disclosure flags),
  - `src/modules/business-owner/services/document.service.ts` (upload, list, download, delete, ownership check),
  - `src/modules/admin/admin-governance.module.ts` (`DocumentReviewAuditModel`, admin document review queue),
  - `src/modules/agreements/agreements.module.ts` (`AgreementTemplateModel`, `AgreementVersionModel`, `UserAgreementModel`, `ConsentRecordModel`).
- **Contract Prepared for Sahithi (Drop-In Interface):**

```ts
export interface DocumentIntelligenceServiceContract {
  classifyDocument(params: { documentId: string; actor: VerifiedActorContext }): Promise<{
    documentType: 'invoice' | 'financial_statement' | 'gst_filing' | 'agreement' | 'registration' | 'other';
    confidence: number;
  }>;
  extractInvoiceFields(params: { documentId: string; actor: VerifiedActorContext }): Promise<{
    vendorName?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    totalMinorUnits?: number;
    gstAmountMinorUnits?: number;
    lineItems: Array<{ description: string; quantity?: number; amountMinorUnits?: number }>;
    sourcePages: number[];
  }>;
  extractFinancialStatement(params: { documentId: string; actor: VerifiedActorContext }): Promise<{
    statementType: 'profit_and_loss' | 'balance_sheet' | 'cash_flow' | 'unknown';
    reportingPeriod?: string;
    extractedMetrics: Record<string, string>;
    sourcePages: number[];
  }>;
  analyzeAgreement(params: { documentId: string; actor: VerifiedActorContext }): Promise<{
    keyClauses: Array<{ title: string; summary: string; riskFlag?: 'low' | 'medium' | 'high'; page?: number }>;
    disclaimer: string;
  }>;
  retrieveKnowledge(params: {
    query: string;
    scope: { businessId?: string; investorUserId?: string; publicOnly?: boolean };
    topK: number;
  }): Promise<Array<{ documentId: string; chunkId: string; excerpt: string; score: number; page?: number }>>;
}
```

- **Interim Honesty Behavior (Until Sahithi Delivers):**
  - When a user invokes `document_analysis`, the adapter verifies document ownership/disclosure permissions via `BusinessDocumentModel`, returns verified document metadata (filename, category, upload date, verification status, SHA-256 checksum), and explicitly returns `status: 'INTEGRATION_PENDING'` explaining that automated OCR/content extraction is pending Sahithi's Document Intelligence integration. **Never simulates or fabricates extracted invoice/agreement text.**

---

### Agent 4 — Identity & Authorization Services (Owner: Supraja + Srinu Core Auth)

- **Status:** `COMPLETED & INTEGRATED` (`src/modules/auth/`).
- **Important Repository Note:** The live auth/RBAC implementation in `src/modules/auth/` was built in Phases 1–5 by Srinu and is wired to all backend routers and frontend portals; Supraja's UI/UX Stitch designs are in `frontend/suprajah-uix-desgin/` (already integrated into `frontend/`). No separate `supraja` backend branch exists on `origin`.
- **Exact Existing Services Reused:**

| Security Check | Existing File | Exported Symbol(s) |
| --- | --- | --- |
| JWT Access Verification & Account Status Enforcement | `src/modules/auth/auth.middleware.ts` | `createAuthenticateMiddleware`, `createContractAuthMiddleware` |
| RBAC Roles & 50+ Granular Permissions | `src/modules/auth/permissions.ts` | `ROLES`, `ADMIN_ROLES`, `PERMISSIONS`, `isAdminRole`, `roleHasPermission`, `requirePermissions` |
| Account, Session & Email Verification Services | `src/modules/auth/auth.service.ts` | `registerUser`, `loginUser`, `verifyEmailToken`, `refreshAuthTokens`, `revokeSession`, `getUserProfile` |
| Business Ownership Enforcement | `src/modules/business-owner/models/business.model.ts` | Query filter `{ _id: businessId, ownerId: req.auth.userId }` |
| Investor Verification & KYC Status | `src/modules/investor/investor-foundation.module.ts` | `InvestorVerificationModel`, `InvestorProfileModel` |
| Customer Isolation | `src/modules/public-website/public-website.module.ts` | Query filter `{ customerUserId: req.auth.userId }` + published-only public filter |

- **New Permissions Proposed for Phase 2 (Additive Only, Non-Breaking):**
  - `PERMISSIONS.MASTER_AI_USE_CUSTOMER` (granted to `CUSTOMER` — public discovery AI only)
  - `PERMISSIONS.MASTER_AI_METRICS_READ_ADMIN` (granted to `SUPER_ADMIN`, `ADMIN`)
  - Existing `BUSINESS_AI_ANALYST_USE_OWN`, `INVESTOR_AI_ANALYST_USE_OWN`, and `ADMIN_AI_ANALYST_USE` are reused directly.

---

## 4. Security & Failure Isolation Guarantees Across All Adapters

1. **Zero Trust Between Agents:** `AgentRouter` passes `VerifiedActorContext` derived exclusively from `req.auth` (JWT + DB status check) — never from request body fields like `role`, `userId`, or `ownerId`.
2. **Per-Agent Timeout & Fault Containment:** Every adapter runs inside a bounded `Promise.race` timeout (default 8s for DB/ML adapters, 25s for LLM synthesis). If one secondary adapter fails or returns `INTEGRATION_PENDING`, the orchestrator still returns valid primary facts and surfaces a structured warning.
3. **Cross-Tenant Leakage Prevention:**
   - Business Owner adapter enforces `ownerId === actor.userId`.
   - Investor adapter enforces `investorUserId === actor.userId` for private data and `verificationStatus === 'approved'` + approved opportunity/disclosure flags for business data.
   - Customer adapter queries ONLY `BusinessWebsiteModel` with `status === 'published'` and `BusinessModel` with `isActive === true` and `verificationStatus === 'approved'`; financial/ledger/document collections are never imported into the customer adapter.
   - Admin adapter strips raw PII, credentials, and private investor notes before sending aggregates to any LLM.
