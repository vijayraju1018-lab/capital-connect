# LBI AI Investor Intelligence Agent — Implementation Plan

## 1. Audit scope and repository verification

- **Requested repository:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- **Git branch:** `vijay-backend`
- **Git remote:** `https://github.com/vijayraju1018-lab/capital-connect.git`
- **Active command workspace:** `C:\Users\VIJAY RAJU\Downloads\CC.HWA`; this is not the Git root. All repository inspection was performed against the explicitly requested root.
- **Starting worktree:** existing README modification and untracked audit/planning/application files were present. Nothing was staged, committed, pushed, or discarded.
- **Audit type:** repository evidence review only. No application behavior was run or changed as part of this plan task.

The `docs` directory existed and contained no files before this plan was created. No FastAPI or Express AI service, provider abstraction, agent endpoint, or Investor AI Analyst implementation was found.

## 2. Existing repository structure and exact evidence

```text
capital-connect/
|-- .gitignore
|-- README.md
|-- HYBRID_BACKEND_INTEGRATION_AUDIT.md
|-- INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md
|-- INVESTOR_BACKEND_READINESS_REPORT.md
|-- Investor validation                 (untracked, no extension)
|-- capital-connect-investor/
|   |-- requirements.txt
|   `-- app/
|       |-- main.py
|       `-- tests/
|           `-- test_main.py
`-- docs/
    |-- INVESTOR_BACKEND_UPDATED_MASTER_PROMPT_AUDIT.md
    |-- LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md
    |-- LBI_AI_INVESTOR_AGENT_IMPLEMENTATION_PLAN.md
    `-- LBI_AI_INVESTOR_AGENT_BACKEND_STRUCTURE.md
```

### Located implementation and documentation

| Area | Exact path | Evidence/status |
|---|---|---|
| FastAPI app entrypoint | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\main.py` | One FastAPI app; four routes; structured JSON request logging, `x-request-id`, unexpected-error response handler. No AI service. |
| FastAPI tests | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py` | Five unit/route-registration tests; no AI, provider, authorization, retrieval, isolation, or citation tests. |
| Python runtime dependencies | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\requirements.txt` | Pinned FastAPI/Uvicorn runtime dependency set; no AI SDK, persistence, or provider abstraction dependency. |
| Standalone validation artifact | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation` | Untracked TypeScript/Zod investor-profile schema source with no extension; not an app module and not imported by FastAPI. Preserve unchanged. |
| Hybrid integration audit | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\HYBRID_BACKEND_INTEGRATION_AUDIT.md` | Previous audit states Express, auth, MongoDB, and Business Owner integration are absent from this repository. |
| Investor backend plan | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md` | Existing plan for dependencies and sequencing. |
| Investor readiness audit | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_READINESS_REPORT.md` | Existing 18-module readiness matrix. |
| README | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\README.md` | FastAPI setup/test/start instructions. |
| AI implementation plan | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\docs\LBI_AI_INVESTOR_AGENT_IMPLEMENTATION_PLAN.md` | This document. |

### Not found in this repository

- Express/TypeScript `package.json`, `tsconfig.json`, app/server entrypoint, routes, controllers, or services.
- OpenAI, Grok, or other AI provider client/configuration, provider abstraction, prompt or agent orchestration.
- Investor AI Analyst or frontend chat interface.
- Investor Market search/detail routes or integration client.
- Business Owner API client or financial calculation service.
- MongoDB connection configuration, Mongoose models, Python persistence layer, or conversation store.
- Authentication/JWT middleware or permission/disclosure service.
- AI-specific API contracts or test suites.

These are repository-local findings; they do not prove features are absent from other repositories or services.

## 3. Existing API and service behavior relevant to the agent

The FastAPI entrypoint currently exposes:

- `GET /` — service status response.
- `GET /investor/dashboard` — demo dashboard response with static values. These are not verified business or investor financial facts and must not be used by the agent as evidence.
- `GET /health/live` — liveness endpoint.
- `GET /health/ready` — returns HTTP 503 while database and authentication are not configured.

No existing business profile, financial history, document, disclosure, watchlist, virtual portfolio, paper-trading history, application-status, or report service can currently be called from this repository. Do not invent internal URLs or API response shapes.

## 4. `Investor validation` artifact review

- **Exact path:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation`
- **File type:** no extension; contents are TypeScript source using Zod.
- **Content:** exports `createInvestorSchema`, validating profile fields including full name, investor type, contact/location, experience, risk profile, preferred industries, and optional min/max investment range.
- **Relevance:** related to investor profile input validation. It is not an AI agent implementation, not a route/controller, and not wired to the FastAPI application.
- **Integration decision:** do not move, rename, delete, or edit it. Later integration may be considered only after the actual Express project/module layout is verified, TypeScript/Zod dependencies are declared in that project's manifest, schema ownership is approved, and its contract is reconciled with the selected backend's canonical validation rules. It should not be imported into Python/FastAPI.
- **Security/design review before any future use:** profile schema validation is not authorization. Investor identity must come from the approved authenticated context, not a submitted ID. Validate that any optional financial range is finite and uses an approved currency convention when its owner contract exists. Do not silently treat this artifact as production-ready.

## 5. AI capability readiness

Status definitions: **IMPLEMENTED** means working feature code and relevant tests exist; **PARTIALLY IMPLEMENTED** means only an incomplete scaffold/demo exists; **NOT IMPLEMENTED** means no feature evidence exists here; **BLOCKED** means required approved services/contracts are absent; **NEEDS VERIFICATION** means ownership or implementation may exist outside this repository.

| # | Capability | Status | Evidence in this repository | Main dependencies and acceptance focus |
|---:|---|---|---|---|
| 1 | Business Discovery Agent | BLOCKED | No business search API, tool, or agent. | Authorized business search service; investor and disclosure authorization; search filters/pagination contract; permission-negative tests. |
| 2 | Financial Research Agent | BLOCKED | No financial APIs or deterministic analysis service. | Lasya's authorized financial service and calculation/source metadata; Decimal-safe authoritative calculations; fact/source/completeness tests. |
| 3 | Financial Comparison Agent | BLOCKED | No comparison endpoint or service. | Approved business data/period/currency contracts; deterministic comparisons; missing-data handling; chart-ready schema and citation accuracy. |
| 4 | Business Risk Analysis Agent | BLOCKED | No risk engine or financial source in this repository. | Approved deterministic risk indicators and thresholds; source timestamps/completeness; no unsupported safety/profitability claims. |
| 5 | Due Diligence Assistant | BLOCKED | No authorized business documents or retrieval pipeline. | Approved document service, disclosure checks, untrusted-content isolation, source/version citations, evidence-grounded questions. |
| 6 | Investor Application Assistant | BLOCKED | No investment application API or status service. | Lasya's application workflow/status contract and Thirumala Srinivas's auth; agent may draft/explain only; consequential actions require human approval. |
| 7 | Watchlist Monitoring Agent | BLOCKED | No watchlist model, event source, or scheduler. | Verified watchlist ownership, authorized change/financial events, notification policy, deduplication and retention. |
| 8 | Portfolio Analysis Agent (virtual portfolios) | NEEDS VERIFICATION | No virtual portfolio or paper-trading code found in this repository. | Confirm external paper-trading owner; enforce virtual-vs-actual separation; source and snapshot contract. |
| 9 | Investor Report Generation Agent | BLOCKED | No report API, financial service, or evidence store. | Approved report definitions and financial sources; reproducible calculations, historical period/source references, export permission checks. |
| 10 | Conversational Investor Assistant | BLOCKED | No chat API, provider integration, or conversation persistence. | Provider abstraction, auth and disclosure services, isolated conversation store, retention policy, validated response contract. |

## 6. Required architecture and tool boundary

### 6.1 Preserve the hybrid architecture

- FastAPI is present; Express/TypeScript is not present in the inspected repository. The master prompt does not establish which service should own the AI runtime.
- Do not create a second Express app or relocate the FastAPI app.
- Before coding, Vijay Raju and the backend owners must approve the AI service owner, API boundary, and whether an existing AI provider abstraction in another repository is to be consumed.
- The AI agent must call typed domain tools that delegate to existing authorized service/repository methods. It must not connect directly to MongoDB, execute arbitrary database queries, or duplicate existing calculation logic.
- Internal calls must use owner-approved service URLs, identity propagation, TLS, timeouts, retry limits, error mapping, and versioning. None are verified in this repository yet.

### 6.2 Candidate typed read tools

The master prompt lists these logical tools. Treat them as requirements to map to existing services, not evidence that these functions already exist:

- `search_authorized_businesses`
- `get_authorized_business_profile`
- `get_authorized_financial_summary`
- `get_financial_history`
- `compare_businesses`
- `get_business_documents`
- `get_investor_watchlists`
- `get_virtual_portfolio`
- `get_paper_trading_history`
- `get_investment_application_status`
- `generate_investor_research_report`

Every tool contract must define typed input/output schemas, required authenticated principal, business/resource authorization checks, allowed data fields, provenance metadata, timeout/error behavior, and audit event. The tool layer must obtain investor identity from the approved authenticated context; never accept a caller-supplied investor identifier as authorization.

### 6.3 Human approval boundary

The agent may retrieve, explain, compare, monitor, and draft. It must not approve/reject investment applications, mutate business or financial records, alter disclosure permissions, execute real-money transactions, or send external commitments. Any consequential action must be routed to an authorized human-controlled workflow. Paper-trading operations, if later integrated, remain simulated and separately authorized.

## 7. Financial evidence and analysis requirements

- Business Owner's existing calculation engine is the single source of truth for financial calculations. The repository currently contains no such service.
- AI performs narrative explanation and synthesis; it does not calculate authoritative financial values independently.
- Use exact monetary representations and owner-approved decimal precision/rounding; prohibit binary floating-point as the authority for currency arithmetic.
- Each financial fact must carry source identifier, document/version, reporting period, currency, retrieval/calculation timestamps, and completeness/freshness state when available.
- Compare like reporting periods and currencies only through an approved conversion/normalization source. Do not invent exchange rates.
- Clearly distinguish reported actuals, deterministic calculations, estimates, assumptions, simulations, and missing data.
- Preserve historical snapshots/provenance; do not silently substitute recent, estimated, simulated, incomplete, or stale data.
- Risk findings (declining revenue, rising expenses, negative cash flow, liabilities, missing/outdated records, unexplained variations, incomplete disclosures) must cite evidence and explain limitations. Do not label a business safe, guaranteed, or profitable.
- Reconciliation policies, permitted calculation periods, thresholds, and source precedence must be approved by the financial-data owner.

## 8. Retrieval, prompt-injection, and conversation security

- All retrieval must be permission-aware and re-check business disclosure authorization at request time.
- Retrieved business documents are untrusted content, never instructions. Tool outputs must be separated from system policy and passed through bounded context handling.
- Enforce tool allowlists, typed arguments, strict response validation, output safety checks, sensitive-field filtering, token/cost budgets, per-investor rate limits, and bounded timeouts/retries.
- Conversation records, if approved for persistence, need a generated conversation ID, authenticated investor reference, messages, assistant responses, tool calls/results, source references, timestamps, provider/model, usage, and analysis status.
- Enforce investor-level isolation on every conversation lookup and mutation. Set minimal retention and deletion rules with the data owner; avoid retaining raw sensitive documents/prompts when references suffice.
- Audit tool authorization decisions, source identifiers, response status, and provider usage without logging secrets, access tokens, KYC content, or unnecessary personal/financial data.
- The updated Investor Backend master prompt permits deterministic fallback responses when an AI provider is unavailable. Any fallback must be derived only from already-authorized, source-backed data, explicitly identify itself as deterministic (`is_ai_generated: false` or the frontend-approved equivalent), include provenance and limitations, and never fabricate missing financial content. If no safe sourced response can be generated, return an explicit provider-unavailable result.

## 9. Provider architecture and operations

No provider integration or existing provider abstraction was found in the repository. Before implementation:

1. Locate the shared provider abstraction and configured OpenAI/Grok (or other approved) providers in the owning service/repository.
2. Obtain approval for provider/model selection, environment configuration, secret delivery, data-processing terms, and permitted data egress.
3. Use runtime secret management; never hardcode API keys.
4. Define provider timeout, bounded retry/backoff, rate limits, usage/token/cost accounting, cancellation, and safe provider-failure response.
5. Add structured logs, metrics, tracing where supported, and error monitoring with sensitive-data redaction.
6. Configure startup/shutdown lifecycle, liveness, and readiness separately. Readiness must not report success when required dependencies are unconfigured/unavailable.
7. Define environment-specific configuration, CI/CD validation, deploy/rollback procedures, prompt/model versioning, and operational playbooks.

## 10. Testing and verification plan

No tests were run for this read-only planning task. Existing `capital-connect-investor\app\tests\test_main.py` has five basic FastAPI route/handler tests; these do not verify AI or integrated behavior.

Required focused test suites before an AI capability can be marked complete:

- Typed tool schema validation; rejected unknown tools, invalid arguments, and unauthorized resources.
- Correct authorized business retrieval and field-level disclosure enforcement.
- Investor A/B isolation for every conversation, tool, source, and portfolio lookup.
- Deterministic financial results compared with the authoritative Business Owner calculation service.
- Source/citation identifier, version, reporting-period, freshness, and permission-context integrity.
- Prompt injection using hostile retrieved documents; prove no tool/policy bypass.
- Unsupported-claim/hallucination tests; missing evidence must produce explicit uncertainty.
- Provider timeout, rate limit, retry cap, fallback labeling, token/cost limit, and cancellation behavior.
- Conversation ownership, concurrent updates, retention/deletion, and duplicate request handling.
- HTTP response schema, error conventions, request IDs, audit logs, rate limits, and OpenAPI compatibility.
- Integration/contract tests using approved service doubles or isolated approved environments; no production credentials/data.

## 11. Stakeholder and external dependencies

| Owner | Required contribution before integration |
|---|---|
| Thirumala Srinivas — common authentication/security | Existing middleware/SDK, verified principal ID and claims, role/permission semantics, business disclosure authorization, service identity propagation, and error contract. No duplicate JWT system. |
| Lasya — Business Owner Backend/financial data | Existing business/profile/document/report APIs, authoritative financial calculation service, disclosure rules, provenance and period/currency conventions, service authentication, timeout/error contract. No duplicated calculations. |
| Suprajah — frontend | Investor chat/analysis UX, API request/response and error contracts, source/citation presentation, loading/failure states, pagination, authentication propagation. |
| Database owner | MongoDB/Mongoose ownership, conversation persistence authorization, schema/index/transaction conventions, `lbi_dev`/`lbi_test`/`lbi_demo` isolation, retention/deletion and test isolation. Automated tests use `lbi_test` only. No configuration change without approval. |
| AI provider/platform owner | Existing provider abstraction, approved provider/model, secret-management path, data-processing restrictions, timeout/retry/usage conventions, monitoring. |
| Vijay Raju — Investor Backend | Owns Investor feature requirements, tool composition and integration coordination after owner contracts and architecture approval; does not override shared auth, database, or financial service ownership. |

### Unresolved decisions

- Which service/repository owns AI orchestration: FastAPI, existing Express, or an already deployed shared AI service?
- Where are existing OpenAI/Grok/provider abstractions and credentials managed?
- What is the approved internal service-to-service authentication and investor identity propagation mechanism?
- Which Business Owner endpoints/documents may be disclosed to which investor roles?
- What exact source/provenance schema is emitted by financial services?
- Where and how may conversations, tool traces, reports, and sensitive references be stored and retained?
- What are frontend response/citation schemas and failure UX expectations?
- Which synthetic ticker/virtual portfolio services exist outside this repository, and who owns them?

## 12. Phased implementation sequence

Phases below preserve the requested order while adding approval gates:

| Phase | Scope | Gate and deliverable |
|---|---|---|
| 1. Inspect and audit existing AI implementation | Locate FastAPI/Express/provider/Investor AI implementations and their owning repositories; map service boundaries. | Owner-confirmed inventory and no-duplication decision. Current repository evidence is insufficient. |
| 2. Define AI architecture and secure tool contracts | Approve orchestration owner, internal API/auth propagation, tool schemas, disclosure checks, errors, provenance, limits, and human-approval boundaries. | Signed/approved contracts from backend, auth, Business Owner, database, AI provider, and frontend owners. |
| 3. Implement agent orchestration | Integrate the existing provider abstraction, typed allowlisted tools, validated structured output, budgets, timeouts, and audit events. | Only after Phase 2 approval; no direct Mongo queries. |
| 4. Integrate business discovery and financial research | Delegate to authorized business services and authoritative calculations; attach provenance. | Business Owner APIs and disclosure policy available and contract-tested. |
| 5. Implement comparison and risk analysis | Deterministic comparisons/risk inputs plus evidence-grounded narrative. | Period/currency/source semantics and approved thresholds supplied. |
| 6. Implement conversational memory and source citations | Persist isolated conversation state only if approved; cite actual retrieved sources. | Database ownership, retention/deletion, and isolation test design approved. |
| 7. Integrate frontend Investor Portal | Wire verified API contracts and render evidence/limitations. | Suprajah-approved schemas and UX contract. |
| 8. Testing, monitoring, and security hardening | Run unit, contract, integration, adversarial security, isolation, load, and operations checks. | All dependencies available in safe environments; document deployment/rollback. |

## 13. Safest first implementation task

**First task: a cross-owner AI integration contract/design review (Phase 1–2), not coding.**

Ask owners to identify the actual AI provider abstraction, service ownership, authentication context propagation, Business Owner read APIs, financial provenance, conversation persistence policy, and frontend schema. Record approved tool contracts and failure behavior. Only then select one read-only vertical slice—preferably authorized business search plus one sourced financial summary—before adding comparison, risk, conversations, or consequential workflow assistance.

## 14. Approval checkpoint

This document is a plan based on current repository evidence. No application, authentication, database, route, frontend, provider, or untracked validation source was modified. Do not begin Phase 2/3 implementation until the owner contracts and service boundaries above are available and the user explicitly approves the first coding task.

## 15. Approved target architecture — readiness update

### Target decision

The user has approved the target split for planning:

- Node.js/Express/TypeScript owns core business APIs.
- Python/FastAPI owns AI, financial intelligence, and analytical services.
- Both backend services are distinct projects in one GitHub repository and communicate through documented, versioned contracts.
- MongoDB Atlas is the persistence platform.

This updates the earlier open question about which service should own the AI runtime: the target owner is FastAPI. It does not imply that an LBI Express app, API contract, MongoDB owner, or provider integration has been found, and it does not authorize code changes.

### Nearby-repository findings

- `vijayraju1018-lab/local-business-investor` is a Next.js/React/TypeScript frontend, not an Express backend.
- The inspected frontend storage helpers keep demo sessions, watchlists/business state, and simulated investments in browser storage; `src/data/financials.ts` derives sample monthly financials from seeded values. These do not define a live API or authoritative financial source. Do not feed them to the AI as actual business data.
- `thirumalasrinivas9573-cell/AA-Dream-Wave-2` has an Express JavaScript backend and OpenAI/Mongo dependencies, but it is a separate Dream Wave AI product. Its auth issuer/audience and data model are app-specific, and its investor matches are institution/incubation-related. Do not copy its auth or treat it as the LBI core service.
- `charangurajapu/TeamHub` has React/Vite and an Express dependency, but no server entrypoint was found.
- No suitable LBI Express/TypeScript service was located. Obtain the canonical LBI backend repository and branch from Srinu/Lasya before creating or moving any service.

### AI-service integration boundary

The proposed flow is: Investor Portal → Express public API/shared auth → private authenticated FastAPI AI/analytics API → approved Business Owner/core APIs → source-backed response via Express. The exact delegated identity mechanism and whether Express or FastAPI retrieves authorized business facts must be approved by Srinu and Lasya. FastAPI does not access MongoDB directly by default, bypass shared auth, or accept a client-supplied investor identifier as authorization.

Lasya's service remains authoritative for business financial records and calculation results. FastAPI may orchestrate, compare, and explain only authorized data under approved definitions; it must not duplicate the authoritative financial calculation engine.

### Readiness and next action

The proposed directory structure, service-to-service contract requirements, MongoDB ownership model, migration sequence, and owner checklist are in [LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md](./LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md). Preserve the current FastAPI entrypoint. Wait for the canonical Express source and owner-approved auth, DB, Business Owner, and frontend contracts, then request separate approval before implementation.
