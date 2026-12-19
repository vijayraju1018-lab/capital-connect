# LBI AI Investor Agent — Backend Structure and Integration Map

## 1. Scope and repository verification

- **Requested Git root:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- **Current branch:** `vijay-backend`
- **Remote:** `https://github.com/vijayraju1018-lab/capital-connect.git`
- **Active command workspace:** `C:\Users\VIJAY RAJU\Downloads\CC.HWA` (not the requested repository). All paths and searches below refer to the requested Git root.
- **Important:** this document distinguishes code actually found from proposed integration design. Proposed paths and examples are not current implementation or approved API contracts.

## 2. Actual repository tree

The following application and docs paths were found:

```text
C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\
|-- .gitignore
|-- README.md
|-- HYBRID_BACKEND_INTEGRATION_AUDIT.md
|-- INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md
|-- INVESTOR_BACKEND_READINESS_REPORT.md
|-- Investor validation                         [untracked file, no extension]
|-- capital-connect-investor\
|   |-- requirements.txt
|   `-- app\
|       |-- main.py                             [FastAPI app and current startup target]
|       `-- tests\
|           `-- test_main.py
`-- docs\
    |-- INVESTOR_BACKEND_UPDATED_MASTER_PROMPT_AUDIT.md
    |-- LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md
    |-- LBI_AI_INVESTOR_AGENT_IMPLEMENTATION_PLAN.md
    `-- LBI_AI_INVESTOR_AGENT_BACKEND_STRUCTURE.md [this document]
```

Ignored generated/runtime paths were also observed:

```text
C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\.venv\
C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\__pycache__\
C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\__pycache__\
```

No Express/TypeScript application tree, AI-specific tree, MongoDB layer, shared-auth module, Business Owner client, or frontend tree is present in this checkout. This is repository-local evidence and does not rule out services in another repo.

## 3. Existing backend source files and behavior

| Existing file | Verified content | AI-agent relevance |
|---|---|---|
| `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\main.py` | One FastAPI app; `GET /`, `GET /investor/dashboard`, `GET /health/live`, `GET /health/ready`; JSON request logging, `x-request-id`, and unexpected-error response handler. | Only current application entrypoint. No AI route, dependency injection for auth, DB, or provider. Dashboard values are static demo values and must not be used as evidence. |
| `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py` | Five unit/route-registration tests for the root/dashboard handlers, route registration, liveness, and readiness. | No AI, HTTP middleware, auth, provider, retrieval, isolation, citation, or data-contract tests. |
| `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\requirements.txt` | Pinned FastAPI/Uvicorn runtime dependency set. | No AI provider SDK, persistence library, or explicit test client dependency found. Do not add a provider package until provider ownership is established. |
| `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation` | Extensionless, untracked TypeScript source using Zod; exports `createInvestorSchema` for investor profile fields. | Profile-validation artifact only. Not an AI component, route, controller, service, model, or integrated Express module. Preserve untouched. |
| `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\docs\LBI_AI_INVESTOR_AGENT_IMPLEMENTATION_PLAN.md` | Audit and phased plan for this AI capability. | Planning document, not implementation. |

### Existing routes

| Method | Path | Verified behavior | AI contract status |
|---|---|---|---|
| GET | `/` | Service status response. | Not an AI endpoint. |
| GET | `/investor/dashboard` | Static demo metrics/message. | Not a data-backed investor dashboard or AI input. |
| GET | `/health/live` | Liveness response. | Existing operational endpoint. |
| GET | `/health/ready` | HTTP 503 with database/authentication not configured. | Do not weaken readiness or fake dependencies. |

Repository search found no other AI, investor-search, financial, document, watchlist, portfolio, paper-trading, or application API route.

## 4. Existing AI components and missing files

### Existing AI routes/controllers/services/models/providers

**None found.** Specifically, the repository contains no:

- AI/investor-agent routes or controllers.
- Agent orchestration service, tool registry, prompt templates, or structured-output validator.
- OpenAI/Grok/other provider client, provider abstraction, or model configuration.
- AI conversation/message/source models or persistence.
- Business retrieval, financial-analysis, risk-analysis, or report-generation services.
- AI provider credentials/configuration (and no credentials were sought or exposed).
- Investor chat frontend/API client.

### Other architecture components not found

- Express app/server entrypoint, Node `package.json`, TypeScript config, routers, controllers, services, or Mongoose models.
- Common authentication/JWT middleware or principal/role definitions.
- MongoDB connection configuration, database access layer, collections/models, or transaction helper.
- Business Owner API client, financial calculation service, disclosure policy, or financial provenance schema.
- Frontend source or API contract.

## 5. Existing artifact: `Investor validation`

- **Path:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation`
- **Type:** extensionless text file containing TypeScript with Zod.
- **Logic:** a `createInvestorSchema` with full name, investor type, mobile number, location, experience, risk profile, preferred industries, and optional min/max investment range.
- **Status:** untracked and not integrated. It is not proof of an Express app or a shared validation convention.
- **Handling:** do not edit, rename, move, delete, or import it into Python.
- **Potential later reuse:** after the actual Express project/module layout is identified and approved, establish Zod as a declared project dependency, compare this schema with the canonical investor profile/API contract, add a correctly named file in the owner-approved module, and add tests. Schema validation must not determine investor identity or authorization. This assessment does not approve integration.

## 6. Proposed request flow — not currently implemented

The exact service owner and communication route are unresolved. The following is a logical target flow, not a claim that the current repository implements these steps:

```text
Investor Portal/client
  -> approved existing API gateway/service boundary (TBD)
  -> existing shared authentication middleware (not found here)
  -> AI route validates request and receives trusted principal context
  -> agent orchestrator selects only allowlisted typed tools
  -> each tool delegates to existing authorized Investor/Business Owner services
  -> Business Owner enforces disclosure and returns financial facts with provenance
  -> deterministic calculation service supplies authoritative metrics (not found here)
  -> existing approved AI provider abstraction explains authorized evidence (not found here)
  -> output schema/citation validation and sensitive-data filtering
  -> structured response, request-correlated audit event, and optional approved conversation storage
```

Boundaries:

1. The agent must not query MongoDB directly or issue arbitrary queries.
2. The agent must not accept a client-supplied investor ID as authority; it must consume identity from the approved shared-auth context.
3. Authorization for each business/document/field must be performed by the owning service or an approved policy service, not inferred by the model.
4. Financial arithmetic belongs to the authoritative Business Owner calculation service; model output is explanatory only.
5. Retrieved documents are untrusted data and cannot change system policy or grant tool permissions.
6. Conversation persistence, provider egress, and service-to-service identity propagation require owner approval.

## 7. Exact integration points: current versus unresolved

| Dependency | Current verified point | Status | Required integration evidence |
|---|---|---|---|
| FastAPI startup | `capital-connect-investor\app\main.py` defines `app`; README starts Uvicorn with `--app-dir capital-connect-investor\app`. | IMPLEMENTED for shell only | Decide whether this app owns AI routing or whether another existing service does. |
| Express/TypeScript | No entrypoint or package manifest in repository. | BLOCKED | Provide actual project/repository/branch and owner-approved route/service boundary. Do not create a replacement app. |
| Shared authentication | `/health/ready` currently reports authentication `not_configured`; no middleware found. | BLOCKED | Srinu supplies actual middleware/package, trusted principal shape, roles/scopes, and service identity propagation. |
| MongoDB | No connection or model exists in repository. | BLOCKED | Database owner identifies connection owner, schema boundaries, approved conversation persistence, indexes/transactions, and isolated test configuration. |
| Business Owner/financial services | No service/client/calculation implementation found. | BLOCKED | Lasya supplies permitted read APIs, disclosure policy, authoritative calculations, source/provenance and financial conventions. |
| AI provider | No AI provider abstraction/integration found. | BLOCKED | Locate shared provider service and approve provider/model, secret management, data egress, budgets, timeouts, retries, and usage reporting. |
| Frontend | No portal/chat source or API client found. | BLOCKED | Suprajah supplies request/response, auth propagation, citation display, and failure/loading contracts. |
| Observability | Request logging and request IDs exist in FastAPI shell; no metrics/tracing/error-monitoring integration found. | PARTIALLY IMPLEMENTED | Reuse existing logging/request IDs; agree monitoring/export and sensitive-data redaction standards. |

## 8. Proposed file-by-file implementation plan

Every path below is **PROPOSED ONLY**. Do not create these files until the AI service owner and hybrid responsibility boundary are approved. If an equivalent exists in the actual Express or shared AI service, reuse it and omit the duplicate proposal. Paths are shown under the current FastAPI app only as one candidate placement; placement is not decided.

| Proposed candidate path under `capital-connect-investor\app\` | Responsibility | Reuse/integration rule |
|---|---|---|
| `routes\ai_agent.py` | HTTP endpoints for analysis/conversation, request/response schema binding. | Add only if FastAPI is approved as AI route owner; register with existing `app`, do not create another FastAPI app. |
| `schemas\ai_agent.py` | Typed request/response, citations, findings, source metadata, and error models. | Match Suprajah's agreed API contract; schemas validate payloads, not permissions. |
| `dependencies\investor_context.py` | Adapter to obtain trusted authenticated investor principal. | Must wrap/import Srinu's existing shared auth; do not implement JWT verification or roles here. |
| `services\agent_orchestrator.py` | Selects allowed tools, coordinates provider, enforces response envelope and budgets. | No provider duplication; no financial arithmetic or direct database queries. |
| `services\ai_provider.py` | Thin adapter to the already-existing provider abstraction, if one is identified. | Candidate disappears if shared provider is already called through a service/API. Never contain credentials. |
| `services\ai_tools.py` | Typed allowlisted domain-tool facade and authorization-aware dispatch. | Calls existing authorized services, not MongoDB directly; each tool rechecks permission. |
| `services\business_data_client.py` | Client adapter to approved Business Owner read APIs, if the existing owner requires an HTTP client. | Exact URL, identity propagation, timeout and contract must come from Lasya/owner. |
| `services\financial_analysis_client.py` | Adapter to authoritative financial calculation service, if distinct from Business Owner API. | Do not recreate calculation formulas in the agent. Remove if same existing client can be reused. |
| `services\source_citations.py` | Validates and formats source references returned by upstream services. | Only cite source IDs/versions actually returned by authorized retrieval. |
| `services\conversation_service.py` | Conversation lifecycle, ownership checks, retention/deletion. | Add only after database owner approves storage; use existing connection/repository layer if provided. |
| `models\conversation.py` or existing DB-owned equivalent | Approved conversation persistence schema, if new schema is authorized. | Do not create duplicate collections/models; database owner determines shape and migration. |
| `prompts\investor_agent.md` or versioned prompt registry entry | Versioned system instructions, tool use policy, output rules. | Store/version through existing platform convention if one exists; retrieved data remains untrusted. |
| `app\main.py` | Existing application/router registration and lifecycle integration. | Existing file only; extend surgically if needed after approval. Keep existing middleware, routes, health behavior. |
| `tests\test_ai_routes.py` | HTTP request/response/error and request-ID coverage. | Add to existing test suite if FastAPI owns endpoint. |
| `tests\test_ai_tools.py` | Typed tool validation, authorization rejection, source handling, and safe dispatch. | Use test doubles until approved services are available. |
| `tests\test_ai_provider.py` | Provider timeout, rate limit, retry cap, usage, failure, and output validation. | Use approved provider interface; no live secret in tests. |
| `tests\test_ai_isolation.py` | Investor A/B conversation and resource isolation. | Requires verified auth context and approved isolated test persistence. |
| `tests\test_ai_contracts.py` | Business Owner/frontend/provider contract compatibility. | Implement after stable owner-approved schemas exist. |

No Express paths are proposed because no actual Express project tree is present to anchor them. Once located, analogous integrations belong in its existing modules, if that is the approved AI owner—not in a newly invented parallel application.

## 9. Proposed API endpoints and examples — illustrative, not approved

There are **no existing AI endpoints**. The following endpoint names and JSON are design examples only; confirm with Suprajah and the approved AI service owner before implementation. Auth mechanism, path versioning, schema details, provider behavior, and error format remain undecided.

### 9.1 Suggested read-only analysis operation

Illustrative request:

```http
POST /api/v1/investor/ai/analysis
Authorization: <approved shared-auth credential>
X-Request-ID: <optional client correlation id>
Content-Type: application/json
```

```json
{
  "task": "compare_financials",
  "business_ids": ["<authorized-business-id-1>", "<authorized-business-id-2>"],
  "reporting_period": {
    "type": "<approved-period-type>",
    "from": "<period-start>",
    "to": "<period-end>"
  },
  "question": "<investor question>",
  "conversation_id": null
}
```

The request intentionally contains no `investor_id`. The authenticated principal must come from the approved shared authentication integration. IDs and period fields above are placeholders; the actual allowed fields must be agreed with the Business Owner and frontend owners.

Illustrative response:

```json
{
  "analysis_id": "<server-generated-id>",
  "conversation_id": "<server-generated-id-or-null>",
  "analysis_status": "completed",
  "is_ai_generated": true,
  "direct_answer": "<evidence-grounded answer>",
  "executive_summary": ["<summary point>"],
  "financial_findings": [
    {
      "metric": "<authoritative metric name>",
      "business_values": [
        {
          "business_id": "<authorized-business-id-1>",
          "value": "<decimal string from authoritative service>",
          "currency": "<source currency>",
          "reporting_period": "<source period>",
          "data_status": "reported"
        }
      ],
      "interpretation": "<AI explanation, not a replacement calculation>",
      "source_ids": ["<retrieved-source-id>"]
    }
  ],
  "sources": [
    {
      "source_id": "<actual-source-id>",
      "document_version": "<version-if-available>",
      "reporting_period": "<source-period>",
      "retrieved_at": "<timestamp>",
      "permission_context": "<non-sensitive authorization reference>"
    }
  ],
  "risks_and_limitations": ["<evidence-supported limitation>"],
  "missing_information": ["<missing field or unavailable source>"],
  "due_diligence_questions": ["<suggested question>"],
  "model_provider": "<approved provider identifier>",
  "generated_at": "<timestamp>"
}
```

This shape is not a committed contract. In production, source data and permission context must not expose internal secrets or sensitive policy details.

### 9.2 Suggested conversation operations

Possible future routes, pending frontend/auth/database approval:

- `POST /api/v1/investor/ai/conversations` — create an investor-owned conversation.
- `POST /api/v1/investor/ai/conversations/{conversation_id}/messages` — submit a user message and receive a validated agent response.
- `GET /api/v1/investor/ai/conversations/{conversation_id}` — read only the authenticated investor's conversation, subject to retention policy.
- `DELETE /api/v1/investor/ai/conversations/{conversation_id}` — delete/anonymize according to approved retention requirements.

No route above currently exists. Do not persist messages until the database owner approves purpose, schema, retention/deletion, and access controls.

## 10. Authentication and authorization flow

### Current implementation

- No authentication middleware or JWT verifier exists in the repository.
- No authenticated user ID, role names, permissions, refresh/session strategy, or auth error contract is defined here.
- `/health/ready` reports authentication as `not_configured`.

### Required future flow

1. Request enters the approved existing gateway/backend.
2. Srinu's existing middleware validates identity and injects its trusted principal context.
3. The AI route passes that immutable principal to the orchestrator/tools; client-supplied investor IDs are ignored/rejected for ownership.
4. Each data tool checks resource ownership and current Business Owner disclosure permissions before retrieving data.
5. Conversation reads/writes are scoped by the trusted principal at every query.
6. Unauthorized resources fail closed with the existing approved error convention.

Exact claims, roles, scopes, token propagation, and error behavior must be obtained from Srinu. Do not invent or implement a second auth system.

## 11. Database interactions

### Current implementation

- No MongoDB Atlas configuration, Mongoose models, Python Mongo client, database repository, or conversation store exists in this repository.
- There is no verified connection owner, collection list, transaction pattern, or `lbi_test` connection.

### Required future boundary

- Prefer existing domain services for business/financial data; the model must never form arbitrary Mongo queries.
- Conversation persistence, if approved, uses the database owner's established connection lifecycle, schema/index/migration conventions, and environment separation.
- Every conversation record is scoped to the authenticated investor. Use atomic/concurrency controls for updates as dictated by approved storage design.
- Automated integration tests may use only the authorized isolated `lbi_test` environment. Do not connect to `lbi_dev` or `lbi_demo` unless separately authorized for a non-test purpose.
- No database schema, collection, or connection configuration is proposed as an existing item or created by this document.

## 12. AI provider integration

### Current implementation

No OpenAI, Grok, or other provider integration/abstraction was found. There is no provider config in `requirements.txt` or the available code.

### Required future integration

- Locate and reuse the configured provider abstraction from the owner-approved service/repository.
- Obtain provider/model approval, secret-management path, permitted data egress, token/cost budgets, timeout, retry/backoff, and usage telemetry requirements.
- Never hardcode credentials or log prompt contents, secrets, KYC material, or unnecessary financial/PII data.
- Provider failure returns an explicit unavailable/error state; it must not fabricate analysis or label deterministic fallback output as AI-generated.
- Model output is schema-validated and citations are verified against actual tool-returned sources before responding.

## 13. Security and reliability boundaries

Required before production:

- Tool allowlist and typed input/output validation.
- Authorization and disclosure checks on every tool call, with fail-closed behavior.
- Investor A/B conversation and resource isolation, including IDOR tests.
- Prompt-injection defenses: documents are data, not instructions; model output cannot grant privileges or choose arbitrary database/API access.
- Sensitive-data minimization, redaction, audit logging, retention, deletion, and least privilege.
- Per-investor rate limits, model token/cost limits, request timeouts, bounded retries, cancellation, and idempotency where conversation/message retries could duplicate work.
- Source provenance and freshness/completeness metadata; no unsupported financial assertions or unsupported business ranking.
- Human approval for consequential external actions. Agent can explain/draft; it cannot approve investments, change financial/disclosure records, or execute real-money transactions.
- Startup/shutdown lifecycle, liveness/readiness checks, structured logs, metrics/tracing/error monitoring, and operational rollback procedures using existing platform conventions.

## 14. Test locations and acceptance gates

### Existing test location

- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py`
- Five existing tests cover basic FastAPI route/handler behavior only.

### Proposed test files, subject to approved architecture

If FastAPI owns the AI route and these tests fit the existing suite:

- `capital-connect-investor\app\tests\test_ai_routes.py`
- `capital-connect-investor\app\tests\test_ai_tools.py`
- `capital-connect-investor\app\tests\test_ai_provider.py`
- `capital-connect-investor\app\tests\test_ai_isolation.py`
- `capital-connect-investor\app\tests\test_ai_contracts.py`

Do not add these paths if an existing Express/shared AI service owns orchestration; tests must live beside the real owning implementation.

Required coverage:

- Correct authorized retrieval and business disclosure denial.
- Financial calculation parity with Business Owner source service; source/citation accuracy.
- Investor data and conversation isolation; invalid/unknown tool calls.
- Prompt injection/adversarial documents, hallucination and unsupported-claim checks.
- Provider timeout/failure/rate limit/retry/token-cost behavior; safe output validation.
- Conversation ownership, retention/deletion, concurrency, and duplicate message handling.
- HTTP request/response schemas, auth errors, rate limits, request IDs, audit logs, and OpenAPI.
- Integration tests only with approved service contracts and isolated test data.

No tests were run for this documentation task. Prior documented FastAPI test passes cover only the demo scaffold; they do not verify AI/security/integration behavior.

## 15. Reuse-first checklist

| Existing component | Reuse decision |
|---|---|
| FastAPI app and request middleware in `capital-connect-investor\app\main.py` | Reuse if this app is approved as AI API owner; add route registration without creating a second FastAPI app. |
| Existing request ID and structured log format | Reuse and extend with safe AI operation metadata; do not log sensitive prompts or source contents. |
| Existing health endpoints | Preserve. Do not return ready until required approved dependencies are actually available. |
| Shared auth middleware | None found in repository. Locate Srinu's actual implementation; do not duplicate. |
| Business Owner financial calculations | None found in repository. Call Lasya's authoritative service; do not reproduce calculations. |
| AI provider abstraction | None found in repository. Locate and reuse an existing abstraction before adding provider dependencies. |
| MongoDB connection/repositories | None found in repository. Obtain database owner and reuse connection/schema conventions. |
| Investor profile Zod schema in `Investor validation` | Preserve untouched; potential TypeScript profile-only reuse requires Express project, declared Zod dependency, schema approval, and tests. It is not an AI tool or FastAPI validator. |

## 16. Approval checkpoint

This document describes actual repository evidence and proposed design boundaries. No application, authentication, database, API, frontend, provider, or `Investor validation` source was modified.

**Safest next task:** identify the actual Express/shared-AI provider repositories and obtain owner-approved auth propagation, Business Owner read API/provenance, database conversation-storage policy, and frontend contract. After documenting those exact file paths and contracts, ask for approval to implement one read-only, cited analysis vertical slice.

Wait for user approval before coding or creating any proposed application/test files.

## 17. Architecture decision and known-repository search update

The user has approved this **target architecture for planning only**:

- Node.js + Express + TypeScript for core business APIs.
- Python + FastAPI for AI, financial intelligence and analytical services.
- MongoDB Atlas for persistence.
- Shared contracts and documented service boundaries.
- Backend services kept clearly separated in one GitHub repository.

This is not approval for application-code implementation. It supersedes earlier uncertainty about the *target* service allocation; it does not prove that the corresponding LBI Express service or integration contracts already exist.

### Known repositories checked

| Repository | Findings | Conclusion |
|---|---|---|
| `capital-connect` local checkout | FastAPI shell only in the application tree; local `vijay-backend` branch. Remote branch listing showed `main`, `lasya-backend`, and `srinu-backend`, with no LBI Express source in the remote repository listing. | Preserve FastAPI. Relevant Express service not found in this checkout. |
| `vijayraju1018-lab/local-business-investor` (`main`) | Next.js/React/TypeScript frontend (`app\` and `src\`); Next scripts and dependencies, no Express dependency or server entrypoint. | Frontend, not core Express backend. The actual frontend API contract still requires Suprajah's confirmation. |
| `thirumalasrinivas9573-cell/AA-Dream-Wave-2`, `-DREAM-WAVE\server` | Express JavaScript/CommonJS entrypoint `server.js`, MongoDB/Mongoose, JWT and OpenAI dependencies, plus routes/controllers/services/models. Product is Dream Wave AI; its investor matches are institution/incubation-related. No LBI or `capital-connect` references found. | Existing Express backend, but not a verified LBI service and not TypeScript. Do not duplicate/copy it or treat its auth as shared LBI auth. |
| `charangurajapu/TeamHub`, `TeamHUB` | React/Vite project, TypeScript config, Express dependency; no `server.js`/`server.ts` or backend entrypoint found. | No verified Express backend. |

No secret files in the neighboring repositories were read. No code was copied or changed.

The `local-business-investor` frontend's inspected helpers (`src\lib\demo-storage.ts`, `src\lib\investment-storage.ts`) and data files (`src\data\financials.ts`, `src\data\investments.ts`) use seeded/demo values and browser storage; they do not establish a live API contract or authoritative financial source. The current backend must treat these as demo-only. Suprajah must provide the intended live request/response contract; the frontend was not exhaustively audited for inline HTTP calls.

### Updated target integration flow

```text
Investor Portal
  -> Express public/core API
     -> Srinu's existing shared authentication/security integration
     -> investor workflow and resource authorization
     -> private, authenticated call to FastAPI intelligence service
        -> allowlisted, typed calls to approved core/Business Owner APIs
        -> Lasya-owned authoritative financial facts/calculations and provenance
        -> validated AI explanation or explicitly marked deterministic fallback
  <- versioned public response with sources, limitations, and request correlation
```

The exact data-fetch path (FastAPI calling owner APIs under delegated context versus Express passing already-authorized facts) and the delegated identity mechanism require owner agreement. FastAPI must not become a public auth bypass or connect directly to MongoDB by default. Business Owner calculations remain authoritative; “financial intelligence” does not authorize a duplicate calculation engine.

### Proposed repository layout

The proposed layout is documented in [LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md](./LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md). It retains the existing `capital-connect-investor\app\main.py` path and reserves a separate Express project directory only after the actual LBI source is located and approved. All proposed paths remain uncreated.

### Status update

- Target FastAPI/Express responsibility split: **APPROVED for planning**.
- Existing FastAPI shell: **VERIFIED and preserved**.
- Actual LBI Express/TypeScript service: **NOT LOCATED**.
- Dream Wave Express service: **EXISTS but unrelated; not approved for reuse**.
- Shared auth, database ownership, Business Owner APIs, and wire contracts: **BLOCKED on Srinu/Lasya/database-owner inputs**.
- Implementation: **WAITING for separate approval**.
