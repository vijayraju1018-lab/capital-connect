# LBI Agent Registry Specification (Phase 2)

**Branch:** `feature/srinu-master-ai`  
**Implementation:** `src/modules/master-ai/registry/agent-registry.ts`, `src/modules/master-ai/agents/index.ts`

---

## 1. Registry Architecture

`MasterAiAgentRegistry` implements `AgentRegistry` (`src/modules/master-ai/contracts/master-ai.types.ts`) and provides:
- `register(agent)` — registers a typed `RegisteredAgent`; throws `ConflictError` (`DUPLICATE_AGENT_REGISTRATION`) if an `agentId` is already registered.
- `getAgent(agentId)` / `requireAgent(agentId)` — typed lookup by `MasterAiAgentId`.
- `listAgents()` — returns all registered specialized agents with versions and owners.
- `findByCapability(capability)` — returns agents declaring a specific `AgentCapability`.
- `discoverForRole(role, permissions)` — returns only agents whose `supportedRoles` include the authenticated role AND whose `requiredPermissions` intersect the server-derived `permissions` array (never trusting client claims).
- `checkAvailability(agentId)` — live availability probe returning `{ available, status, reason, unavailableCapabilities, missingDependency }`.

---

## 2. Shared Agent Contract

Every registered agent implements `RegisteredAgent`:
- `agentId`, `agentName`, `owner`, `description`, `version`
- `capabilities: readonly AgentCapability[]`
- `supportedRoles: readonly Role[]`
- `requiredPermissions: readonly Permission[]`
- `inputSchema: ZodTypeAny` (`agentInputValidationSchema`)
- `outputSchema: ZodTypeAny` (`agentOutputValidationSchema`)
- `availability(): Promise<AgentAvailability> | AgentAvailability`
- `execute(input: AgentInput): Promise<AgentOutput>`

Identity and authorization are NEVER implemented inside an agent registry — the Master AI module reuses Supraja/Srinu's existing `createAuthenticateMiddleware` (`src/modules/auth/auth.middleware.ts`) and `PERMISSIONS` (`src/modules/auth/permissions.ts`).

---

## 3. Registered Specialized Agents (5)

| Agent ID | Owner | Version | Status | Supported Roles | Reused Real Services | Unavailable / Pending Capabilities |
| --- | --- | --- | --- | --- | --- | --- |
| `business_intelligence_agent` | Lasya | `2.0.0` | `PARTIALLY_AVAILABLE` | `BUSINESS_OWNER` | `getExecutiveDashboardOverview`, `getFinancialAnalytics`, `getRevenueAnalytics`, `getExpenseAnalytics`, `getProjectsAnalytics`, `getInventoryAnalytics`, `getSupplierPurchaseSummaryReport`, `getPurchaseOrderStatusReport`, `getBusinessPerformanceAnalytics`, `runRootCauseAnalysis`, `getBusinessInsights`, `PurchaseOrderModel` | `business_forecasting` (deferred to Phase 3 Statistical ML Engine) |
| `investor_intelligence_agent` | Vijay (+ Srinu foundation) | `2.0.0` | `PARTIALLY_AVAILABLE` | `INVESTOR` | `buildDiscoverableBusinessSnapshot`, `InvestmentOpportunityModel`, `InvestorPreferencesModel`, `InvestorWatchlistModel`, `InvestorBusinessInterestModel`, `InvestorDueDiligenceNoteModel` | `investor_business_valuation`, `investor_paper_trading_analysis` (pending Vijay `vijay-backend` implementation) |
| `document_intelligence_agent` | Sahithi | `0.1.0-pending` | `UNAVAILABLE` | `BUSINESS_OWNER`, `INVESTOR`, `ADMIN_ROLES` | None (external dependency) | All 7 document capabilities (`document_analysis`, `document_invoice_analysis`, `document_agreement_analysis`, `document_financial_analysis`, `document_summarization`, `document_knowledge_retrieval`, `document_source_attribution`) — returns honest `AGENT_UNAVAILABLE`, never fake extraction |
| `admin_intelligence_agent` | Srinu | `2.0.0` | `AVAILABLE` | `SUPER_ADMIN`, `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN` | `computeAdminDashboard`, `computePlatformAnalytics` (strictly PII-free) | None |
| `customer_intelligence_agent` | Srinu | `2.0.0` | `AVAILABLE` | All roles (public discovery scope) | `BusinessWebsiteModel.find({ status: 'PUBLISHED' })` ONLY — zero private/financial imports | None |
