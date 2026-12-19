# LBI AI Business Analyst & Intelligence Reports (Phases 9 & 10)

Architecture and safety specification for the **AI Business Analyst**, **Root-Cause Analysis**, **Business Insights**, and **AI PDF Reports** in `src/modules/business-owner/`.

---

## 1. AI Provider Abstraction (`src/modules/business-owner/ai/`)
- **`AiProviderContract` (`ai-provider.interface.ts`):** Decouples Business Owner analyst services from concrete LLM providers.
- **`OpenAiCompatibleAiProvider` (`openai-compatible-ai.provider.ts`):** Supports OpenAI and Grok (xAI) `/chat/completions` endpoints using native `fetch`, strict `AbortController` timeouts (`AI_REQUEST_TIMEOUT_MS`), token caps (`AI_MAX_OUTPUT_TOKENS`), and sanitized HTTP error mapping (`429`, `502`, `503`, `504`) without leaking credentials.
- **`UnconfiguredAiProvider`:** Fail-closed default whenever `AI_PROVIDER=none` or credentials are absent. Returns `503 AI_PROVIDER_UNCONFIGURED` on `/ai/chat`, while deterministic root-cause diagnostics, insights, and AI PDF reports continue running using stored business data.

---

## 2. Read-Only Grounding, Safety & Privacy Guardrails (`ai-safety.util.ts`, `ai-context.service.ts`)
- **Authorized Context Only:** `buildBusinessAiContext` reads strictly from existing business-scoped Phase 2–8 analytics services, removes credential-like keys (`stripSensitiveKeysDeep`), verifies `businessSummary.businessId === businessId`, and serializes within a 12,000-character token budget (`buildBoundedAiContextJson`).
- **Injection & Mutation Blocking:** `detectUnsafeRequestPatterns` blocks attempts to reveal prompts/secrets, probe other businesses, execute SQL/MongoDB/shell commands, or mutate records (`400 AI_UNSAFE_REQUEST_BLOCKED`) before reaching any external AI provider.
- **Output Validation & Secret Redaction:** Structured JSON responses must pass strict Zod schemas (`502 AI_PROVIDER_MALFORMED_RESPONSE`) and `redactSensitiveOutput`.
- **Rate Limiting:** `createAiRateLimitMiddleware` enforces per-business-per-user request budgets (`AI_RATE_LIMIT_MAX_PER_MINUTE`, default `20/min`, returning `429 AI_RATE_LIMIT_EXCEEDED`).

---

## 3. Root-Cause Diagnostics & Phase 10 AI PDF Reports
- **11 Deterministic Categories:** `revenue_decline`, `expense_increase`, `profit_reduction`, `cash_flow_pressure`, `inventory_shortage`, `slow_moving_stock`, `production_inefficiency`, `high_scrap_wastage`, `project_budget_overrun`, `machinery_downtime`, `outstanding_supplier_obligations`.
- **Evidence & Disclaimers:** Every finding records `supportingMetrics`, `evidenceSources`, `possibleContributingFactors`, `confidenceLevel`, `recommendedNextSteps`, and `causationDisclaimer`. Recommendations carry explicit `outcomeDisclaimer`.
- **Downloadable AI PDF Reports (`pdf-report.service.ts`):** `ai_business_insights` and `ai_root_cause_analysis` render multi-page PDF 1.4 reports including business name, UTC timestamp, reporting period, disclaimers, and zero fabricated findings.
