# LBI Master AI Architecture

## Implemented code structure

Master AI is mounted under `/api/v1/ai` and is implemented in `src/modules/master-ai`. The default registry currently registers **10 agents**:

1. Business Intelligence
2. Investor Intelligence
3. Financial Analysis
4. Risk Assessment
5. Document Intelligence
6. Opportunity Matching
7. Decision Intelligence
8. Deal Intelligence
9. Admin Intelligence
10. Customer Intelligence

The actual exports and registration are in [`agents/index.ts`](./src/modules/master-ai/agents/index.ts); specialist agents are in [`agents/specialist-agents.ts`](./src/modules/master-ai/agents/specialist-agents.ts).

## Request lifecycle

1. The route validates the request and applies authentication, permissions, rate limits, and business scope.
2. The intent classifier determines the request category and whether clarification is required.
3. The context builder retrieves authorized data and removes access-control internals from the agent-facing context.
4. The task planner selects allowed agents and constructs an execution plan.
5. The plan executor invokes the registered agent(s).
6. The orchestrator returns structured results, evidence, data gaps, risks, recommendations, limitations, and provider metadata when available.
7. Execution, conversation, feedback, approval, and business-health artifacts have dedicated model definitions.

Primary source: [`master-ai-orchestrator.service.ts`](./src/modules/master-ai/services/master-ai-orchestrator.service.ts), [`context-builder.service.ts`](./src/modules/master-ai/services/context-builder.service.ts), [`task-planner.service.ts`](./src/modules/master-ai/services/task-planner.service.ts), [`plan-executor.service.ts`](./src/modules/master-ai/services/plan-executor.service.ts), and [`master-ai.routes.ts`](./src/modules/master-ai/routes/master-ai.routes.ts).

## Providers and fallback

The provider service supports:

- Google Gemini through the `@google/genai` integration.
- OpenAI-compatible provider configuration for OpenAI and Grok.
- Deterministic fallback when no external provider is configured or a request cannot be safely completed.

The provider adapter validates structured output and supports timeout/retry/fallback behavior. A deterministic calculation or fallback narrative is not a live model response and must not be presented as one. Provider and fallback metadata are part of the response contracts.

**Observed local state:** `AI_PROVIDER=none`; Gemini was `NOT_CONFIGURED`, and live provider verification was `NOT_TESTED`. No Gemini prompt/response is included as evidence. Configure the key only on the backend, then run an explicitly authorized smoke test.

## Agents and capability boundaries

| Agent | Intended implemented responsibility |
|---|---|
| Business Intelligence | Owner workspace metrics, operational context, and business questions |
| Investor Intelligence | Investor-scoped research and portfolio/discovery context |
| Financial Analysis | Ledger-derived statements, trends, and financial metrics |
| Risk Assessment | Explainable financial/operational/documentation risk |
| Document Intelligence | Document summaries and extraction results |
| Opportunity Matching | Match available opportunities with investor criteria |
| Decision Intelligence | Structured business/investor decision support |
| Deal Intelligence | Opportunity and deal analysis |
| Admin Intelligence | Permission-scoped governance insight |
| Customer Intelligence | Public discovery/customer-facing context |

Names and registered agents are verified from source. The descriptions are capability summaries, not evidence that every workflow or provider is live.

## Safety and evidence

- Context is built from authenticated role/business scope; the system has explicit unsupported paths for unsafe, unauthorized, or out-of-scope requests.
- The deterministic risk engine exposes factor weights, observed values, category, red flags, missing-data signals, and mitigation recommendations.
- Response contracts carry evidence references, record IDs, metrics, and limitations; no source record should be inferred where none is present.
- Current `lbi_demo` business data is synthetic and clearly marked. Do not report its analysis as audited/live financial output.
- Do not run tests with private production records or expose credentials/tokens in prompts/logs.

## Multilingual behavior

Frontend dictionaries support English (`en`), Telugu (`te`), and Hindi (`hi`); the selected language persists in browser local storage. This is not equivalent to verified backend AI translation. The owner dashboard itself reports that its selected language is not currently used for generated insight reports, and the Telugu screenshot contains English risk explanations and recommendations. AI output in Telugu/Hindi has not been live-verified.

## Verification state

Backend unit tests include Master AI core/provider/agent tests; frontend tests include Master AI assistant/workspace flows. The local Gemini provider was not configured, and no live AI end-to-end question set was executed in this audit. Treat live AI, multilingual generated reports, and Gemini as **not verified**.
