# LBI AI Foundation Architecture

**Phase:** 1 - Architecture design only  
**Status:** BLOCKED pending owner-approved auth, contracts, data ownership and provider policy  
**Implementation:** None. No application files, database objects, dependencies or external services were changed.

## 1. Existing baseline

The only verified application entrypoint is `capital-connect-investor/app/main.py`. It defines:

- `GET /`
- `GET /investor/dashboard`
- `GET /health/live`
- `GET /health/ready`
- structured request logging
- `x-request-id` propagation
- an unexpected-error handler

Readiness reports database and authentication as `not_configured`. No AI provider, AI route, MongoDB client, shared-auth integration, tool, conversation store or data-access client exists in the accessible source.

`main.py` must remain the existing FastAPI application. AI modules are future additions to this app only after implementation approval. No Express, Node.js or frontend source for LBI was verified in this repository.

## 2. Target architecture

```text
Approved browser/client
  -> public Express/Core API
     -> canonical shared authentication
     -> resource authorization
     -> private, authenticated FastAPI AI interface
        -> AI Orchestrator
           -> Intent Detection
           -> Assistant Routing
           -> Context/Memory retrieval
           -> Task planning
           -> Permission validation
           -> approved tool execution
           -> provider-independent AI adapter
           -> response validation and audit
        -> structured response
     <- approved public Core API
  <- frontend
```

FastAPI is the AI/runtime boundary. Express remains the public/core API boundary. The browser must not call FastAPI directly. Lasya's Business Owner service remains the authority for actual business and financial source data. No direct MongoDB access is assumed.

## 3. Component responsibilities

| Component | Responsibility |
|---|---|
| AI Orchestrator | Own the request lifecycle, create trace IDs, route intents, enforce execution limits and combine validated outputs. |
| Intent Detector | Classify chatbot guidance, business research, financial analysis, comparison, report or consequential-action intent. It produces typed intent metadata, not conclusions or authorization. |
| Assistant Router | Select the chatbot or Investor Agent and apply role/resource policy. It must reject ambiguous or disallowed intents. |
| Chatbot Engine | Generate general platform/investment education and conversational answers from approved context. It has no authority to mutate data or state that financial facts are verified. |
| Investor Agent Engine | Run bounded multi-step research and analytical tasks using approved tools only. It cannot execute a consequential action. |
| Task Planner | Produce a typed, finite plan of approved tool operations. Plans require validation before execution and have explicit step/token/time limits. |
| Tool Registry | Register named typed tools, required permissions, input/output schemas, timeout and audit metadata. Unknown tools are rejected. |
| Permission Validator | Revalidate the caller's authenticated principal and each resource operation. It must not trust a request-supplied investor ID. |
| Memory Manager | Load/save approved conversation and task state through an owner-approved persistence interface. It never bypasses authorization or stores unnecessary sensitive content. |
| Context Manager | Assemble approved system policy, conversation context and retrieved source facts within a bounded token/window. Retrieved documents are untrusted data, not instructions. |
| Response Validator | Validate schema, citations, source provenance, actual-vs-simulated labels, forbidden claims and sensitive-data fields. |
| AI Provider Adapter | Translate approved provider-specific calls behind a provider-independent interface. Provider credentials remain server-side. |
| Error Handler | Map authentication, authorization, validation, timeout, provider, upstream and internal failures to safe typed errors. |
| Audit Logger | Record request, principal, intent, plan, tool, decision, source and provider metadata with redaction. No secrets or unnecessary PII/financial content in logs. |

## 4. Communication rules

1. The public Core API authenticates and authorizes the request.
2. It sends a cryptographically trusted principal/service context to FastAPI's private interface.
3. The Orchestrator creates a request audit entry and request-ID context.
4. Intent, routing and plan components emit typed decisions.
5. Permission validation occurs before each tool call and after any context change.
6. Tools call existing approved Core/Business Owner APIs or a future owner-approved repository adapter.
7. Retrieved data passes through the Response Validator and provenance checks.
8. The provider adapter or deterministic engine produces a response.
9. Core API maps the final result to the public frontend contract.

Components communicate through typed Python objects/interfaces, not raw provider text or arbitrary dictionaries.

## 5. Reuse boundaries

Reuse:

- existing FastAPI app instance and `main.py`
- existing middleware and request-ID behavior
- existing health endpoints
- existing structured logging and generic error envelope
- existing test structure for extension

Do not reuse:

- frontend demo financial values
- browser-local conversation or role state
- Dream Wave auth/provider/data code
- any MongoDB client until owner-approved
- any provider implementation until source and security policy are approved

## 6. Deployment boundary

FastAPI must remain a private AI/analytics service, not a public duplicate of Core APIs. Express owns public client-facing workflows. FastAPI owns only AI orchestration and deterministic analysis presentation. Lasya owns source financial records/calculations. Srinu owns auth. Suprajah owns frontend contract. Vijay owns FastAPI feature composition.
