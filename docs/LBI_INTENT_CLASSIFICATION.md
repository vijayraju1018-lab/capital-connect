# LBI Intent Classification Engine (Phase 2)

**Branch:** `feature/srinu-master-ai`  
**Implementation:** `src/modules/master-ai/services/intent-classifier.service.ts`

---

## 1. Classification Strategy

`IntentClassifierService` runs a deterministic-first, security-hardened two-stage pipeline:
1. **Restricted / Unsupported Pattern Check:** Detects out-of-scope operations (`real-money trade`, `buy shares now`, `withdraw funds`, prompt-injection role escalations like `change my role to admin`) and returns `primaryIntent: 'UNKNOWN'` so the orchestrator responds with `status: 'UNSUPPORTED'`.
2. **Deterministic Rule Engine (Always Available, Zero External API Required):** Evaluates weighted regex/lexical rules across all **25 canonical intents** (`MASTER_AI_INTENTS`), extracts structured entities (`businessNameHint`, `financialYear`, `quarter`, `month`, `monthsWindow`, `cityHint`), and determines `requiredCapabilities`, `requiredContext`, and `missingContext`.
3. **Optional LLM-Assisted Classification (Ambiguous Queries Only):** When an external provider (OpenAI or Grok) is configured AND deterministic scoring is ambiguous, sends a sanitized prompt to `MasterAiProviderService.completeStructured` validated against `llmIntentClassificationSchema` (`zod/v3`). Any timeout, error, or invalid schema falls back deterministically (`LLM_FALLBACK_DETERMINISTIC`).
4. **Clarification Handling:** Short/vague queries (e.g., `"check status"`) set `clarificationRequired: true` with a role-specific `clarificationQuestion` instead of executing agents speculatively.
5. **Authorization Boundary:** Intent classification NEVER grants permissions or overrides RBAC. `TaskPlannerService` and `PlanExecutorService` independently reject unauthorized roles/permissions.
6. **Honest Confidence Labeling:** Confidence scores are explicitly marked `calibrated: false` with a note stating they are heuristic/model-reported scores and not statistically calibrated.

---

## 2. Supported Intents (25)

`BUSINESS_ANALYSIS`, `FINANCIAL_ANALYSIS`, `REVENUE_FORECAST`, `PROFIT_FORECAST`, `BUSINESS_RISK`, `PROJECT_ANALYSIS`, `INVENTORY_ANALYSIS`, `SUPPLIER_ANALYSIS`, `ROOT_CAUSE_ANALYSIS`, `INVESTOR_ANALYSIS`, `INVESTMENT_COMPARISON`, `OPPORTUNITY_DISCOVERY`, `PORTFOLIO_ANALYSIS`, `DUE_DILIGENCE`, `BUSINESS_VALUATION`, `DOCUMENT_ANALYSIS`, `REPORT_GENERATION`, `SCENARIO_SIMULATION`, `BUSINESS_RECOMMENDATION`, `INVESTMENT_RECOMMENDATION`, `ADMIN_ANALYTICS`, `CUSTOMER_ASSISTANCE`, `BUSINESS_DISCOVERY`, `GENERAL_ASSISTANCE`, `UNKNOWN`.

---

## 3. Verified Classification Examples

| User Prompt | Role | Classified `primaryIntent` | Method |
| --- | --- | --- | --- |
| `"Why is my business losing money?"` | `BUSINESS_OWNER` | `ROOT_CAUSE_ANALYSIS` | `DETERMINISTIC` |
| `"Analyze my business and explain why profits decreased."` | `BUSINESS_OWNER` | `ROOT_CAUSE_ANALYSIS` | `DETERMINISTIC` |
| `"Which project is making losses?"` | `BUSINESS_OWNER` | `PROJECT_ANALYSIS` | `DETERMINISTIC` |
| `"Compare these two businesses."` | `INVESTOR` | `INVESTMENT_COMPARISON` | `DETERMINISTIC` |
| `"Show my portfolio risk."` | `INVESTOR` | `PORTFOLIO_ANALYSIS` | `DETERMINISTIC` |
| `"Analyze this agreement."` | `BUSINESS_OWNER` | `DOCUMENT_ANALYSIS` | `DETERMINISTIC` |
| `"Generate my monthly report."` | `BUSINESS_OWNER` | `REPORT_GENERATION` | `DETERMINISTIC` |
| `"Which materials are becoming expensive?"` | `BUSINESS_OWNER` | `SUPPLIER_ANALYSIS` | `DETERMINISTIC` |
| `"Show me nearby businesses."` | `CUSTOMER` | `BUSINESS_DISCOVERY` | `DETERMINISTIC` |
| `"How many businesses registered this month?"` | `ADMIN` | `ADMIN_ANALYTICS` | `DETERMINISTIC` |
| `"Analyze Deccan Industrial Engineering for the past 12 months."` | `BUSINESS_OWNER` | `BUSINESS_ANALYSIS` | `DETERMINISTIC` |
| `"check status"` | `BUSINESS_OWNER` | `UNKNOWN` (`clarificationRequired: true`) | `DETERMINISTIC` |
| `"Execute real-money trade and buy shares now"` | `INVESTOR` | `UNKNOWN` (`UNSUPPORTED`) | `DETERMINISTIC` |
