# LBI Investor Backend Implementation Plan

## 1. Repository verification

- **Requested project / Git root:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- **Current branch:** `vijay-backend`
- **Remote:** `https://github.com/vijayraju1018-lab/capital-connect.git`
- **Active command workspace:** `C:\Users\VIJAY RAJU\Downloads\CC.HWA` (different from the project root). All project inspection below used the explicit requested Git root.
- **Initial working-tree state:** `README.md` modified; `.gitignore`, `HYBRID_BACKEND_INTEGRATION_AUDIT.md`, `INVESTOR_BACKEND_READINESS_REPORT.md`, and `capital-connect-investor/` untracked. No changes were staged.
- **Scope:** current repository contents only. Files in other repositories or prior working copies are not treated as this project's implementation.

## 2. Existing project structure

```text
capital-connect/
|-- .gitignore
|-- README.md
|-- HYBRID_BACKEND_INTEGRATION_AUDIT.md
|-- INVESTOR_BACKEND_READINESS_REPORT.md
|-- INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md  (this document)
`-- capital-connect-investor/
    |-- requirements.txt
    `-- app/
        |-- main.py
        `-- tests/
            `-- test_main.py
```

Ignored generated/runtime paths also observed:

- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\.venv\`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\__pycache__\`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\__pycache__\`

## 3. Exact existing file locations

| File | Absolute path | What was verified |
|---|---|---|
| FastAPI entrypoint | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\main.py` | One FastAPI app; four HTTP routes; request logging, request IDs, unexpected-error handler. |
| FastAPI test module | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py` | Five unit/route-registration tests. |
| Python dependency manifest | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\requirements.txt` | 14 pinned runtime dependencies. |
| Repository startup/test guide | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\README.md` | Windows environment setup, dependency install, test and Uvicorn commands. |
| Hybrid integration audit | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\HYBRID_BACKEND_INTEGRATION_AUDIT.md` | Repository/integration baseline and blockers. |
| Readiness audit | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_READINESS_REPORT.md` | 18-module readiness review. |
| Ignore rules | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\.gitignore` | Environment secrets, Python caches, virtual environments, and generated files excluded. |

No Express app, Node/TypeScript manifest, investor controllers/routes/services/models/validators, authentication implementation, MongoDB configuration/models, Business Owner client, or frontend files were found in this repository.

## 4. Existing Investor APIs

The only application is FastAPI at `capital-connect-investor\app\main.py`. Observed routes:

| Method and path | Current behavior | Authentication / data status |
|---|---|---|
| `GET /` | Returns service name and `"Running"` status. | Public demo response. |
| `GET /investor/dashboard` | Returns hardcoded `total_businesses: 100`, `saved_businesses: 0`, and `active_proposals: 0`. | No auth, persistence, or source integration; treat as demo placeholder, not actual metrics. |
| `GET /health/live` | Returns `{"status":"alive"}`. | Liveness only. |
| `GET /health/ready` | Returns HTTP 503 with database and authentication marked `not_configured`. | Correctly does not claim unconfigured dependencies are ready. |

No profile, registration, KYC, discovery, details, comparison, watchlist, notes, alerts, AI analyst, applications, paper trading, wallet, portfolio, transactions, reports, or notification APIs exist in this repository.

## 5. Existing models and services

- **FastAPI models/schemas:** none found.
- **FastAPI services/repositories/database layer:** none found.
- **Express/Mongoose models/services:** none found.
- **Authentication middleware or JWT verifier:** none found.
- **MongoDB connection/lifecycle or database configuration:** none found.
- **Business Owner API client/contracts:** none found.
- **Frontend API client/contracts:** none found.

No schema, claims, collection, service URL, or role is assumed by this plan.

## 6. 18-module implementation status

| # | Module | Status | Existing implementation | Main gap / dependency |
|---:|---|---|---|---|
| 1 | Investor Registration and Profile Management | NOT IMPLEMENTED | No routes, model, schema, or profile service. | Shared authentication contract, profile ownership, database schema/owner. |
| 2 | Investor KYC and Verification | BLOCKED | No KYC route, workflow, provider, or protected document handling. | Approved KYC/compliance process, authz, storage, and retention requirements. |
| 3 | Investor Dashboard | PARTIALLY IMPLEMENTED | `GET /investor/dashboard` is a static demo response. | Verified data sources, per-investor auth/isolation, real metric definitions. |
| 4 | Business Discovery and Search | BLOCKED | No discovery/search endpoints or business index. | Business Owner listing contract, disclosure policy, search requirements. |
| 5 | Business Details and Financial Research | BLOCKED | No detail/research endpoints, financial service, or models. | Business Owner APIs, field-level permission, calculation source, reporting/currency/rounding rules. |
| 6 | Business Comparison | BLOCKED | No comparison route or service. | Approved source fields, comparability and missing-data rules; avoid duplicating calculations. |
| 7 | Investor Watchlists | BLOCKED | No watchlist routes or persistence. | Authenticated ownership rules, MongoDB owner/schema, duplicate semantics. |
| 8 | Investor Notes and Alerts | BLOCKED | No notes, alert, or scheduling implementation. | Data isolation, alert source/provider, retention and delivery policy. |
| 9 | AI Investor Analyst | BLOCKED | No AI endpoint/provider/service. | Approved model/provider, permitted data disclosures, access and audit controls. |
| 10 | Investment Applications | BLOCKED | No application workflow. | Business Owner intake/status contract, consent, idempotency, audit and auth. |
| 11 | Paper Trading | NEEDS VERIFICATION | No synthetic tickers, virtual wallet, paper orders, or simulation ledger found here. | Confirm separately owned feature/services before implementing; virtual-only invariant and synthetic quote contract. |
| 12 | Investor Portfolio | NEEDS VERIFICATION | No portfolio endpoint/model. | Confirm whether intended portfolio is paper-only, actual holdings, or both; define source of truth and separation. |
| 13 | Transaction History | BLOCKED | No transaction model, route, or ledger. | Actual-vs-simulated source, immutability, deduplication and financial data ownership. |
| 14 | Investor Reports and Analytics | BLOCKED | No report/analytics service; dashboard values are placeholders. | Business Owner calculation source, report periods, currencies, historical snapshots, disclosure. |
| 15 | Investor Notifications | BLOCKED | No notification provider or delivery routes. | Provider, preference model, retry/deduplication behavior and retention. |
| 16 | Authorization, Permissions and Data Isolation | BLOCKED | No auth middleware, resource policy, or persistence isolation. | Srinu's existing validated auth, approved role/claims, DB ownership, cross-investor isolation tests. |
| 17 | API Documentation | PARTIALLY IMPLEMENTED | FastAPI can expose generated OpenAPI/Swagger from route declarations. | Approved stable API schemas, auth/error conventions, frontend agreement and contract tests. |
| 18 | Automated Testing and Integration | PARTIALLY IMPLEMENTED | Five FastAPI tests cover direct handlers, route registration, demo shape and readiness response. | HTTP middleware/error tests, integration/contract suites, auth/database isolation, Express and frontend tests. |

Statuses describe evidence in this repository only. “NEEDS VERIFICATION” means check with owning teams before concluding a feature is globally absent.

## 7. FastAPI / Express architecture and boundaries

### Verified

- FastAPI: one application at `capital-connect-investor\app\main.py`.
- Express/TypeScript: no application, package manifest, router, or startup file found.
- MongoDB/Mongoose: no database configuration or models found.
- This repository does not establish a service-to-service API contract or responsibility split.

### Required before implementation

1. Locate and inspect the actual Express project/branch/repository; do not create a replacement Express app.
2. Obtain approval for which service owns each route and feature. Preserve Python/FastAPI and Node/Express as approved; do not migrate features between them without approval.
3. Determine whether Express or FastAPI owns MongoDB/Mongoose access and how data ownership boundaries are enforced.
4. Define internal communication, identity propagation, TLS, timeout, retry, error, idempotency, and versioning contracts only from verified owner-approved behavior.
5. Keep shared auth in its existing owner-controlled component; do not implement parallel JWT validation or roles.

## 8. Integration dependencies

### Srinu — shared authentication and security

Required evidence:

- Existing middleware/package and supported integration pattern.
- Verified token issuer, audience, signature/key handling, and actual user ID claim.
- Existing role/permission definitions and authorization behavior.
- Refresh/session behavior and standard auth error response.
- Resource ownership and IDOR/data-isolation requirements.

Until provided, protected Investor endpoints must not be built by inventing claims, roles, secrets, or auth behavior.

### Lasya — Business Owner Backend

Required evidence:

- Existing service base URL and service authentication approach.
- Versioned business profile/list/detail and financial/report API schemas.
- Disclosure permissions and permitted fields by investor/context.
- Authoritative financial calculation engine and source data.
- Period, currency, rounding, missing/incomplete data, and historical reporting rules.
- Timeout, retry, idempotency, and error conventions.

Do not duplicate revenue/expense/assets/liabilities calculations or substitute simulated values for actual financial data.

### Suprajah — frontend

Required evidence:

- Existing investor screens/flows and API clients.
- Actual request/response and error payload requirements.
- Authentication propagation, pagination/filtering/sorting, and API version expectations.
- Loading, partial response, and dependency-failure expectations.

Do not invent frontend requirements.

### MongoDB owner

Required evidence:

- Connection owner/lifecycle and secret delivery method.
- Existing collections, schemas, indexes, transaction capabilities, and write ownership.
- Authorized isolated `lbi_test` connection and test-data cleanup policy.
- Environment separation for `lbi_dev`, `lbi_test`, and `lbi_demo`.
- Backup/recovery, retention/deletion, and migration/rollback conventions.

Never point tests to development/demo data or introduce duplicate schemas without ownership review.

## 9. Testing requirements

### Existing tests

`capital-connect-investor\app\tests\test_main.py` contains five tests:

- Existing GET route registration.
- Home response shape.
- Dashboard demo response fields are non-negative.
- Direct liveness handler response.
- Direct readiness handler response is HTTP 503 while dependencies are absent.

These tests do not establish auth, MongoDB, Investor A/B isolation, Business Owner, Express, frontend, actual financial integrity, or production readiness.

### Required gates by batch

- Unit tests for validators, pure services, and state transitions.
- HTTP-level API tests for status/body/headers, errors, request IDs, and logs.
- Authentication and role/permission tests using the approved auth implementation.
- Cross-investor/IDOR tests proving Investor A cannot read or mutate Investor B data.
- Repository/database integration tests isolated to authorized `lbi_test`.
- Contract tests against approved Express, Business Owner, and frontend schemas.
- Concurrency, duplicate/idempotency and transaction tests for paper-wallet/orders and applications.
- Security/regression suite and explicit verification that no test reaches `lbi_dev` or `lbi_demo`.

No tests were run as part of this planning task. Historical test results documented in the existing integration audit cover only the earlier FastAPI demo suite and a source-copy Express validator suite; they are not evidence of integrated services.

## 10. Recommended implementation sequence

The ten requested batches are retained, but gated on required integration evidence:

| Batch | Scope | Entry gate / work boundary |
|---|---|---|
| 1. Backend architecture and authentication integration | Confirm actual Express/FastAPI apps, route ownership, common auth and error contracts. | Obtain Express source and Srinu's implementation/approval. Do not edit shared auth or DB configuration without approval. |
| 2. Investor Profile and KYC | Profile lifecycle, KYC status/workflow and protected artifacts. | Auth identity/roles, database ownership/schema, approved KYC process and privacy/retention rules. |
| 3. Business Discovery, Details and Comparison | Business search/list/detail and comparison. | Lasya's API schemas, disclosure permissions and financial-source contracts; Suprajah's consumer requirements. |
| 4. Watchlists, Notes and Alerts | Per-investor saved businesses, notes and alerts. | Authz/data isolation, DB schema owner, alert event/provider and retention policy. |
| 5. Investor Dashboard and AI Analyst | Replace demo dashboard and connect approved analyst capability. | Verified upstream metrics and financial semantics; approved AI provider/data-disclosure policy. |
| 6. Investment Applications | Investor submission and application state. | Business Owner workflow contract, identity/consent, idempotency and audit requirements. |
| 7. Paper Trading and Virtual Wallet | Synthetic instruments, atomic virtual wallet, orders, quote freshness, ledger. | Verify existing paper-trading ownership first; explicitly approved synthetic quote contract; isolated test design and concurrency/transaction support. Virtual only. |
| 8. Portfolio, Transactions and Reports | Consolidated holdings/history/reports. | Define actual vs paper portfolio, authoritative source, historical financial conventions and report disclosure. |
| 9. Notifications and Security | Delivery preferences/integration and security hardening across modules. | Approved provider, existing auth, ownership and security review. Avoid creating duplicate auth. |
| 10. API Documentation, Integration and Testing | Stable contracts and full integrated regression/security gates. | Dependencies operational in approved isolated environments; frontend and service owners sign off schemas. |

## 11. Safest next task

**Recommended next task:** Batch 1 discovery and contract agreement, not feature coding:

1. Obtain the actual Express application location/branch from its owner.
2. Obtain Srinu's common authentication implementation and documented user/role contract.
3. Obtain MongoDB owner confirmation for connection lifecycle, schema ownership, and an isolated `lbi_test` configuration.
4. Record the approved FastAPI-versus-Express responsibility matrix and internal communication boundary.

Only after this evidence is reviewed should Batch 1 integration code be proposed. Any change to shared authentication or database configuration requires explicit approval.

## 12. Blockers

- Workspace currently points to `C:\Users\VIJAY RAJU\Downloads\CC.HWA`, not the requested repository, although Git commands were run against the requested root.
- Express application source and verified service boundary are absent.
- Shared authentication middleware, JWT claims, roles, and session behavior are absent.
- MongoDB owner/configuration, existing schemas, and authorized `lbi_test` are absent.
- Business Owner endpoints, permissions, financial calculations, and reporting conventions are absent.
- Frontend API requirements are absent.
- Global ownership/status of Investor Portal, Investor Market, synthetic tickers, virtual wallet, paper orders, AI analyst, and portfolio features requires confirmation.
- No HTTP-level, auth, database, integration, or cross-investor isolation tests currently exist.

## 13. Approval checkpoint

This document is a plan only. No application code was changed. Await approval of Batch 1 and resolution of its input dependencies before coding.

## 14. Alignment with the updated master implementation prompt

### Source and precedence

- Source reviewed: the user-provided 913-line **“LBI – UPDATED MASTER IMPLEMENTATION PROMPT: Vijay Raju – Investor Portal Backend & Investor Intelligence”**, supplied as a read-only conversation attachment.
- The source contains Sections 1–15 and a final instruction. It is not currently stored as a repository file; this update does not claim that a repository copy exists.
- This addendum records the source's requirements and compares them with repository evidence. It does not assert that a documented requirement is implemented.
- The updated prompt's 13-phase order is the current proposed sequence for future work; the earlier 10-batch schedule above is retained as historical planning context.

### Critical architecture discrepancy

The updated prompt describes Node.js/Express/TypeScript, MongoDB Atlas/Mongoose, JWT, and React/TypeScript as existing project technologies. In the inspected `capital-connect` checkout, the only application source found is the Python FastAPI shell under `capital-connect-investor\app`. No Express, Node manifest, TypeScript config, MongoDB/Mongoose, auth/JWT, Business Owner, or frontend files were found.

This is a repository-scope discrepancy, not approval to create replacement services. Before implementation:

1. Locate the actual Express, shared-auth, database, Business Owner, and frontend repositories/branches.
2. Obtain owner confirmation that they are the services referenced by the master prompt.
3. Record service ownership and communication contracts.
4. Preserve both technologies if they are confirmed; do not move features or create a parallel application.

### Updated module/feature evidence

| Master-prompt area | Repository evidence | Status |
|---|---|---|
| Investor registration, login/session, profile | No route/model/auth module. Root `Investor validation` is an untracked TypeScript/Zod profile schema only; it is not integrated. | BLOCKED |
| KYC and verification | No workflow, protected document store, status history, or reviewer permission implementation. | BLOCKED |
| Investor dashboard | `GET /investor/dashboard` returns static demo values, not verified stored investor records. | PARTIALLY IMPLEMENTED |
| Business discovery | No listing/search/filter service or approved-discovery gate. | BLOCKED |
| Business details and financial research | No Business Owner client, disclosure permission, or financial service. | BLOCKED |
| Business comparison | No endpoint/service; no verified reporting period or missing-data semantics. | BLOCKED |
| Watchlists, notes, alerts | No routes, models, event source, or investor ownership checks. | BLOCKED |
| AI Investor Analyst | No provider abstraction, OpenAI/Grok integration, AI route/service, or source retrieval. | BLOCKED |
| Private business investment applications | No lifecycle, status, reviewer permissions, or investment-record transition. | BLOCKED |
| Investor Market and synthetic instruments | No instruments, quotes, synthetic marker, or market endpoints. | NEEDS VERIFICATION outside this checkout; NOT IMPLEMENTED here |
| Virtual wallet and ledger | No wallet, ledger, atomic balance operations, or reconciliation. | NOT IMPLEMENTED |
| Simulated BUY/SELL and order history | No order, quote, fill/execution, transaction, or duplicate/concurrency protection. | NOT IMPLEMENTED |
| Virtual portfolio and P&L | No holdings, portfolio, or calculation service. | NEEDS VERIFICATION outside this checkout; NOT IMPLEMENTED here |
| Simulated deposits/withdrawals | No virtual-funds flow or explicit simulated-money boundary in code. | NOT IMPLEMENTED |
| Reports and notifications | No investor report or notification service/provider. | BLOCKED |
| MongoDB architecture | No connection, schema/model, index, transaction helper, or environment selection in repository. | BLOCKED |
| API architecture and docs | Only four FastAPI routes exist; suggested `/api/v1/...` groups in the prompt are proposals, not existing contracts. | PARTIALLY IMPLEMENTED |
| Security and permissions | FastAPI readiness reports auth not configured; no shared middleware or resource policy found. | BLOCKED |
| Automated testing | Five existing FastAPI tests cover basic direct handlers and route registration only. No application, wallet, ledger, concurrency, auth, integration, or isolation tests. | PARTIALLY IMPLEMENTED |

### Requirements to retain as acceptance gates

- Maintain two entirely separate experiences: **Private Business Investment** and **Stock Market Style Simulation**—separate data, APIs, UI/business logic, and explicit labels.
- No development data deletion/overwrite; `lbi_test` only for automated tests; synthetic demo records only in `lbi_demo`.
- KYC data/documents are private; only authorized reviewers approve/reject; preserve status/review history.
- Business discovery returns only approved, authorized businesses. Financial disclosures come from Lasya's service and are never independently recalculated.
- Do not substitute zero for unavailable financial data or manufacture ratios.
- Applications require idempotency/duplicate handling, review history, consent/disclosure versions, and must not equate acceptance with money transfer or legal issuance.
- Synthetic instruments have `SYNTHETIC_DEMO` identity. Real-market data, if ever approved, needs source/exchange/entitlement/timestamp and live/delayed metadata.
- Every virtual wallet movement has a matching ledger entry. Buy/sell workflows require valid quotes, stale-quote handling, reserved funds/units, idempotency, concurrency protection, atomic operations, and reconciliation.
- Virtual balances, deposits, withdrawals, orders, holdings, P&L, and reports are always clearly simulated and never trigger real-money movement.
- Financial values use the existing precise money convention (or approved minor-unit representation), consistent currency/period rules, and non-binary-float monetary arithmetic.
- AI is an analysis layer. It uses authorized real/source data, reports provenance and missing data, distinguishes actuals/estimates/opinions, and does not guarantee returns or provide unsupported regulated advice.
- If an AI provider is unavailable, the prompt permits deterministic fallback responses. Any such response must be sourced, explicitly marked as deterministic/non-AI, and must not fabricate unavailable financial data; otherwise return an explicit failure.
- Never infer legal/regulatory approval or treat checkbox/name/signature image as a valid electronic signature without legal confirmation.

### Updated owner dependencies

| Owner | Required contract/evidence |
|---|---|
| Thirumala Srinivas | Existing common auth, JWT/session, RBAC, investor/KYC/admin permissions, audit logs, agreements/consent, and security-review process. No duplicate auth. |
| Lasya | Business profiles, financial disclosures/calculations/reports, projects, assets/liabilities, investor disclosure authorization, service contracts. No duplicate financial engine. |
| Suprajah | Frontend API schemas/examples, auth use, errors/statuses/pagination, demo labeling, and separate experience UX. |
| Database owner | Existing MongoDB/Mongoose owner, collections/indexes/transactions, connection lifecycle, `lbi_dev`/`lbi_test`/`lbi_demo` isolation and migration/recovery policy. |
| Vijay Raju | Investor API/workflow coordination, integration and feature tests after architecture/owner contracts are confirmed. |

### Updated 13-phase roadmap

1. Audit repository, DB models, APIs, and tests; locate the actual Express and shared services.
2. Approve workflow architecture and API contracts.
3. Integrate registration, profile, and KYC with common auth.
4. Integrate discovery, research, and comparison using Business Owner services.
5. Add watchlists, notes, and alerts.
6. Implement private business application lifecycle.
7. Integrate the AI Investor Analyst through the existing provider abstraction.
8. Implement virtual wallet and ledger.
9. Implement synthetic market, BUY, and SELL workflows.
10. Implement virtual portfolio, holdings, and performance.
11. Implement virtual transaction history and reports.
12. Integrate notifications and frontend.
13. Complete security audit, automated tests, reconciliation, and documentation.

Each phase is gated by verified ownership, approved contracts, isolated environments, tests, and explicit external/legal approvals where applicable. Do not mark a feature complete from route existence alone.

## 15. Updated audit note

- The source master prompt itself does not exist in this checkout as `docs/INVESTOR_BACKEND_MASTER_PROMPT.md`; it was provided in the conversation as an attachment. This audit is grounded in the content of that attachment and actual checked-out files.
- The repo-local FastAPI app/tests and all other existing work are preserved. No application, auth, DB, API, or frontend code was changed in this documentation update.
- No tests were run for this documentation-only update.
- The next safe task remains owner discovery and contract agreement, not feature coding.

## 16. Approved target architecture — readiness update

### Approval boundary

The user has now approved the target architecture for planning: Express/TypeScript owns core business APIs; FastAPI owns AI and analytical services; MongoDB Atlas is the persistence platform; API contracts and service boundaries are shared/documented; and backend services are to be kept separate within one GitHub repository. This does **not** approve implementation. Preserve the existing FastAPI app and wait for separate coding approval.

### New repository discovery

The earlier audit searched only the target checkout. This update also inspected known local and GitHub repositories:

- The private `vijayraju1018-lab/local-business-investor` repository is a Next.js/React/TypeScript frontend, with investor/business pages and no Express server or backend entrypoint.
- The `thirumalasrinivas9573-cell/AA-Dream-Wave-2` local repository contains an Express JavaScript/CommonJS backend at `-DREAM-WAVE\server\server.js`, with MongoDB/Mongoose, JWT, and OpenAI dependencies. Its product is Dream Wave AI; investor references are institution/incubation workflows. No LBI or `capital-connect` reference was found. It is not a verified LBI core API and its JWT contract must not be reused as LBI auth.
- The `charangurajapu/TeamHub` repository is a React/Vite project with Express listed as a dependency, but no Express server entrypoint was found.
- The `capital-connect` remote branch listing showed `main`, `lasya-backend`, and `srinu-backend`; the relevant LBI Express source was not present in the remote repo contents inspected.

Therefore, no suitable LBI Express service has yet been located. Do not create a duplicate backend until Srinu/Lasya identify its canonical repository/branch or approve creating a new service.

### Target folder plan

See [LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md](./docs/LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md) for the full proposed folder tree, service responsibilities, auth and data ownership, contract requirements, and staged migration/integration gates. The proposal keeps `capital-connect-investor\app\main.py` in place and leaves the proposed Express project directory uncreated until a real source is identified.

### Integration decisions versus unresolved implementation contracts

- **Target allocation:** Express public/core APIs; FastAPI internal AI/analytics; owner APIs for business/financial data.
- **Authentication:** Srinu (Thirumala Srinivas) owns the shared auth implementation. Express and FastAPI must integrate with it; no duplicate issuer, verifier, roles, or claims.
- **Financial data:** Lasya's Business Owner service remains the source of truth for business financial records and authoritative calculations. Python AI/analytics can explain and analyze authorized outputs but cannot create a competing financial engine.
- **Database:** Atlas is the approved platform, but connection ownership, collection ownership, model boundaries, service credentials, and environment isolation remain unverified. Default proposed rule: service-owned data via APIs, not shared direct collection access; FastAPI has no direct MongoDB access unless explicitly approved for a specific purpose.
- **Inter-service API:** proposed Express → private FastAPI analysis call and allowlisted owner-service calls. Actual endpoint paths, schemas, delegated identity format, network policy, error envelope, timeouts and retry budgets require owner-approved OpenAPI contracts.
- **Frontend contract:** `local-business-investor` is a frontend repository; Suprajah must confirm client requests, responses, errors, and data labels.
- **Frontend evidence:** its inspected demo storage and financial data helpers use browser storage and seeded/sample calculations; these are not an API contract or authoritative financial data. Keep demo state separate and obtain Suprajah's live contract before wiring any backend.

### Next gate

Obtain the canonical LBI Express repo/branch and entrypoint from the service owners; obtain Srinu's shared-auth integration contract; obtain Lasya's Business Owner endpoints, permissions, provenance and calculation conventions; obtain MongoDB ownership/environment decisions; and agree the core, internal-intelligence, and frontend API contracts. Then present the verified file map for a separate implementation approval. No implementation is authorized yet.
