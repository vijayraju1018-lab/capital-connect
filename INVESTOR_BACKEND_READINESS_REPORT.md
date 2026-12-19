# Investor Backend Structure and Readiness Audit

## Scope and repository verification

- Requested project and Git root: `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- Branch: `vijay-backend`
- Remote: `https://github.com/vijayraju1018-lab/capital-connect.git`
- Audit scope: files currently present in the requested repository, including untracked application files. The audit does not infer files from other project copies or past discussions.
- Workspace note: the active command workspace is `C:\Users\VIJAY RAJU\Downloads\CC.HWA`, not the requested project root. Inspection was performed using the explicit requested Git root.
- Starting Git status: modified `README.md`; untracked `.gitignore`, `HYBRID_BACKEND_INTEGRATION_AUDIT.md`, and `capital-connect-investor/`. No changes were staged.

## Project structure found

```text
capital-connect/
|-- .gitignore
|-- README.md
|-- HYBRID_BACKEND_INTEGRATION_AUDIT.md
|-- INVESTOR_BACKEND_READINESS_REPORT.md  (this report)
`-- capital-connect-investor/
    |-- requirements.txt
    `-- app/
        |-- main.py
        |-- __pycache__/                  (generated, ignored)
        `-- tests/
            |-- test_main.py
            `-- __pycache__/              (generated, ignored)
```

### Directory audit

| Area | Finding | Status |
|---|---|---|
| FastAPI backend | `capital-connect-investor\app` exists with one FastAPI entrypoint. | PARTIALLY IMPLEMENTED |
| Express/TypeScript backend | No `package.json`, TypeScript config, Express app, or server entrypoint found. | NOT IMPLEMENTED |
| Investor modules | No dedicated investor modules, services, schemas, or persistence layer found. | NOT IMPLEMENTED |
| Authentication | No auth folder, middleware, JWT verifier, or auth client found. | BLOCKED |
| MongoDB | No connection configuration, model, migration, or database test harness found. | BLOCKED |
| Business Owner integration | No client, route contract, or service implementation found. | BLOCKED |
| Frontend | No frontend project, package manifest, API client, or consumer contract found. | NOT IMPLEMENTED |
| Tests | One Python test module with five unit/route-registration cases exists. | PARTIALLY IMPLEMENTED |
| Documentation | README and hybrid integration audit exist; no dedicated Investor API contract docs found before this report. | PARTIALLY IMPLEMENTED |

## Exact application and documentation locations

| File | Absolute path | Finding |
|---|---|---|
| FastAPI entrypoint | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\main.py` | Found; app exposes four routes. |
| Python dependencies | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\requirements.txt` | Found; runtime requirements pinned. |
| FastAPI tests | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py` | Found; five tests. |
| README | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\README.md` | Found. |
| Hybrid integration audit | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\HYBRID_BACKEND_INTEGRATION_AUDIT.md` | Found. |
| Git ignore rules | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\.gitignore` | Found. |
| Express entrypoint / package manifest | No path found in the repository. | Missing. |
| Investor module files | No controller, route, service, model, validator, or module path found. | Missing. |
| Authentication implementation | No path found in the repository. | Missing. |
| MongoDB implementation | No path found in the repository. | Missing. |
| Business Owner integration | No path found in the repository. | Missing. |
| Frontend/API consumer | No path found in the repository. | Missing. |

## Existing implementation and routes

The only application is `capital-connect-investor\app\main.py`. It defines:

- `GET /` — service name/status response.
- `GET /investor/dashboard` — demo message and hardcoded numeric values: `total_businesses: 100`, `saved_businesses: 0`, `active_proposals: 0`.
- `GET /health/live` — process liveness response.
- `GET /health/ready` — returns HTTP 503 and reports database and authentication as `not_configured`.

The application also contains structured JSON request logging, `x-request-id` propagation, and an unexpected-exception response handler. The existing dashboard numbers are placeholders in a demo endpoint; they are not verified Investor Market counts or business financial data.

No persistent data model, authentication dependency, authorization policy, database connection, transaction support, or Business Owner service call exists in this application.

## 18-module readiness matrix

Status definitions: **IMPLEMENTED** means working feature code and relevant verification were found; **PARTIALLY IMPLEMENTED** means only a subset/demo/scaffold exists; **NOT IMPLEMENTED** means no feature implementation was found; **BLOCKED** means implementation depends on an unavailable external contract or owner; **NEEDS VERIFICATION** means repository evidence is insufficient to confirm whether an external/existing feature exists.

| # | Module | Status | Existing files / implementation / endpoints | Models, auth, tests | Missing functionality and external dependencies |
|---:|---|---|---|---|---|
| 1 | Investor Registration and Profiles | NOT IMPLEMENTED | No registration/profile route, controller, service, or schema. | No investor model; no auth integration; no feature tests. | Registration lifecycle, profile persistence, validation, ownership rules, and the shared authentication contract. |
| 2 | KYC | BLOCKED | No KYC route, workflow, provider integration, or document handling. | No KYC model or tests; authentication and authorization absent. | Approved KYC provider/process, legal requirements, identity/document ownership, access control, and retention rules. |
| 3 | Investor Dashboard | PARTIALLY IMPLEMENTED | `main.py`; `GET /investor/dashboard` returns a static demo response. | No dashboard model; no auth or data isolation; one test checks response values are non-negative. | Replace placeholder values only after authoritative Investor Market/Business Owner APIs and user-specific data access are defined. |
| 4 | Business Discovery | NOT IMPLEMENTED | No discovery/search/filter routes or services. | No business listing model; no auth/tests. | Business Owner listing API, search/filter contract, eligibility and disclosure rules, pagination, and source-of-truth ownership. |
| 5 | Business Detail and Financial Research | BLOCKED | No business detail or research endpoints. | No financial models or tests; no auth/disclosure checks. | Lasya/Business Owner contract for authorized profile and financial data; reporting periods, currency, rounding, completeness, and historical data rules. |
| 6 | Business Comparison | NOT IMPLEMENTED | No comparison route or service. | No comparison schema/model/tests; no auth. | Permitted source data, comparable fields, missing-data policy, and any calculation ownership. |
| 7 | Watchlists | NOT IMPLEMENTED | No watchlist routes or persistence code. | No watchlist model, authenticated owner scope, or tests. | Database ownership, user isolation, CRUD semantics, duplicate handling, and authorization contract. |
| 8 | Notes and Alerts | NOT IMPLEMENTED | No notes/alert routes, scheduler, or event handling. | No note/alert model or tests; no auth. | Data ownership, notification/event provider, access control, retention, delivery preferences, and duplicate/concurrency policy. |
| 9 | AI Investor Analyst | NOT IMPLEMENTED | No AI analyst endpoint, service, prompt, or integration found. | No model, auth, privacy controls, or tests. | Approved AI provider/service, allowed data disclosures, access controls, audit/monitoring, and financial-data safety requirements. |
| 10 | Investment Applications | BLOCKED | No application/submission workflow or route. | No application model, auth, idempotency, or tests. | Business Owner intake/approval contract, investor authorization, consent, document requirements, audit trail, idempotency, and state ownership. |
| 11 | Paper Trading | NEEDS VERIFICATION | No ticker, virtual wallet, order, or paper-trading implementation in this repository. | No simulation models, routes, auth, or tests. | Confirm whether another approved project/service owns synthetic tickers, virtual wallet, and paper orders; define clear separation from real financial data. |
| 12 | Investor Portfolio | NOT IMPLEMENTED | No portfolio route or service. | No portfolio model, auth, or tests. | Determine whether portfolio means simulated holdings or actual investments; identify authoritative source and access controls before implementation. |
| 13 | Transaction History | NOT IMPLEMENTED | No transaction/history route or model. | No auth, immutable ledger, idempotency, or tests. | Source-of-truth owner, actual-vs-simulated separation, auditability, period/currency rules, and duplicate prevention. |
| 14 | Investor Reports | NOT IMPLEMENTED | No report-generation endpoint/service. FastAPI's default interactive schema UI is not a financial report feature. | No report model or feature tests; no auth. | Approved report definitions, Business Owner calculation source, historical snapshots, disclosure permissions, and export/retention policy. |
| 15 | Notifications | NOT IMPLEMENTED | No notification route, service, or provider. | No notification model, auth, or tests. | Approved delivery provider, preferences, templates, retries, deduplication, and retention. |
| 16 | Permissions and Data Isolation | BLOCKED | No authentication/authorization middleware, tenant scoping, or database layer. | No user-owned models or isolation tests. | Srinu's shared auth/security implementation and database owner/schema boundaries; never bypass auth or guess identity claims. |
| 17 | API Documentation | PARTIALLY IMPLEMENTED | FastAPI provides framework-generated OpenAPI/Swagger UI from the app. No explicit API contract document, versioned schema policy, or integration specification found. | No docs tests or contract tests. | Suprajah's frontend contract and approved auth/error/pagination conventions; publish stable request/response semantics after ownership is agreed. |
| 18 | Testing and Integration | PARTIALLY IMPLEMENTED | `app\tests\test_main.py` has five tests for route registration and direct handler response behavior. | No integration test harness, database isolation test, auth test, Express suite, frontend contract test, or Business Owner test. | Add focused tests after the service, auth, and database contracts exist; isolate Mongo tests to authorized `lbi_test`. |

## Existing-feature verification

Repository search and complete file inventory found no implementation of:

- Investor Portal UI or frontend.
- Investor Market listing, detail, search, or transaction routes.
- Synthetic demonstration tickers.
- Virtual wallet.
- Paper orders.
- Investor AI Analyst.
- Persistent watchlists.
- Financial analytics beyond the demo dashboard response.

The only confirmed investor-oriented behavior is the static `GET /investor/dashboard` placeholder. This finding is limited to this repository; it does not prove that no feature exists in another repository or service. Confirm with its owner before creating replacements.

## Integration dependencies and evidence required

### Srinu — authentication and security

Required before protected Investor APIs:

- Existing shared auth middleware/package and supported integration method.
- Verified token issuer/audience/signature verification behavior.
- Actual authenticated user identifier and approved claim names.
- Role/permission definitions and authorization rules.
- Refresh/session strategy and standard authentication error responses.
- Security review of user/resource isolation expectations.

Do not implement a second JWT verifier, role system, or session mechanism without approval.

### Lasya — Business Owner Backend

Required before listing businesses, viewing details, research, applications, or reporting:

- Existing service base URL and service-to-service authentication method.
- API endpoints and versioned request/response schemas.
- Business profile and financial-data ownership.
- Disclosure permissions for investor roles and per-business data.
- Calculation engine ownership and actual financial definitions.
- Reporting periods, currency, rounding, incomplete-data behavior, and historical snapshot policy.
- Timeout, retry, idempotency, and error conventions.

Do not replicate financial calculations or expose fields not explicitly approved.

### Suprajah — frontend contracts

Required before shaping investor endpoints:

- Frontend route/screen and user-flow inventory.
- Required request/response payloads and error shapes.
- Pagination, filtering, sorting, and API versioning expectations.
- Authentication token propagation and refresh behavior as supplied by Srinu.
- Loading, partial-data, and unavailable-service behavior.

Do not invent frontend API requirements from this backend scaffold.

### Database owner — MongoDB

Required before persistence work:

- Authorized MongoDB Atlas connection ownership and secret delivery mechanism.
- Existing database, collections, schemas, and service ownership boundaries.
- Indexes, transaction support, and lifecycle/connection management convention.
- Test database authorization and isolation procedure using `lbi_test`.
- Backup/recovery, retention, deletion, and migration/rollback policies.

Never put credentials in source or use a production database for tests.

## Overall readiness and recommended order

**Overall status: BLOCKED for Investor feature implementation; PARTIALLY IMPLEMENTED as a minimal FastAPI shell.**

Recommended next steps:

1. Confirm with repository/service owners whether this is the permanent FastAPI location and obtain the actual Express project rather than creating a parallel server.
2. Record approved FastAPI-versus-Express service ownership and route boundaries.
3. Integrate Srinu's existing auth implementation and verify identity/authorization contracts.
4. Confirm the MongoDB owner, current collections, and an isolated `lbi_test` setup.
5. Obtain Lasya's Business Owner APIs, financial data rules, and disclosure permissions.
6. Obtain Suprajah's frontend API contracts.
7. Inventory and verify any separately owned Investor Market, paper-trading, or AI features before implementing replacements.
8. Select one vertical feature slice (for example profiles or discovery) only after its API, auth, database, and owner contracts are available; add tests at unit, contract, and integration levels.

Do not mark any of the 18 business modules complete based on this scaffold's route existence or the five local tests.
