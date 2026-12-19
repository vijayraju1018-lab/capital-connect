git status
git branch --show-current
git remote -v# LBI Hybrid Backend Architecture Readiness

## Executive decision

- **Target architecture:** APPROVED by the user for planning: Node.js/Express/TypeScript for core business APIs, Python/FastAPI for AI and analytical services, MongoDB Atlas for persistence, shared API contracts, and clearly separated services in one backend repository.
- **Application implementation:** NOT APPROVED. This report is documentation only. No application, authentication, database, API, or frontend files were changed.
- **Readiness:** BLOCKED for integration work. The current checkout contains the FastAPI shell but no verified LBI Express/TypeScript service. A nearby Dream Wave Express service is not an LBI service. The actual LBI Express source and owner-approved boundaries remain to be identified.
- **Preservation:** Keep `capital-connect-investor\app\main.py` and its current routes/middleware in place. Do not move, replace, or recreate it. Do not integrate the standalone `Investor validation` artifact.

## Scope and evidence

### Current repository

- Local Git root: `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- Local branch: `vijay-backend`
- Local remote refs observed: `origin/main`, `origin/lasya-backend`, `origin/srinu-backend`.
- The GitHub branch listing showed `main`, `lasya-backend`, and `srinu-backend` at the same commit; no `vijay-backend` branch was listed remotely at inspection.
- The GitHub `capital-connect` repository root currently exposes only `README.md`; local working-tree code and documentation are separate, uncommitted local work. No push was made.
- The current working tree contains pre-existing modifications and untracked files. They were preserved.

### Existing FastAPI service

| Item | Evidence |
|---|---|
| Entrypoint | `capital-connect-investor\app\main.py` |
| Framework | Python 3 / FastAPI; pinned dependencies in `capital-connect-investor\requirements.txt` |
| Routes | `GET /`, `GET /investor/dashboard`, `GET /health/live`, `GET /health/ready` |
| Middleware/operations | JSON request logging, `x-request-id` propagation, unexpected-error handler, liveness and readiness handlers |
| Dashboard | Static demo values, not investor or financial source data |
| Readiness | Returns 503 while database and authentication are not configured |
| Tests | `capital-connect-investor\app\tests\test_main.py`, five scaffold tests; no integration/auth/database tests |

This service is preserved as the starting FastAPI service. The approved target role is AI and analytical services, but its current app does not yet implement those features.

### Other known repositories inspected

| Repository | Verified contents | LBI relevance / decision |
|---|---|---|
| `vijayraju1018-lab/local-business-investor` (private GitHub repository, `main`) | Next.js 15 / React 19 / TypeScript frontend. `app\` contains investor/business pages; `src\` contains components/data/lib. `package.json` scripts are Next.js dev/build/start/typecheck; no Express dependency or backend entrypoint is present. Inspected data/storage helpers use static seed data and browser storage for demo behavior. | Likely related frontend; not an Express backend. No approved live API contract was found. Demo data/calculations are not authoritative and must not be connected to actual financial records as-is. |
| `thirumalasrinivas9573-cell/AA-Dream-Wave-2` local checkout, `-DREAM-WAVE\server` | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\AA-Dream-Wave-2\-DREAM-WAVE\server\server.js` and `server\package.json`; Express 4.18, JavaScript/CommonJS; MongoDB/Mongoose, JWT, and OpenAI dependencies; routes/controllers/services/models/middleware. | A real Express backend, but its package/product is `dream-wave-ai-server`. Its investor references concern institution/incubation workflows. Searches found no `LBI` or `capital-connect` references. Its app-specific auth issuer/audience and data model are not an LBI shared-auth contract. Do not copy or reuse it without explicit owner approval and a domain/contract review. |
| `charangurajapu/TeamHub` local checkout, `TeamHUB` | `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\TeamHub\TeamHUB\package.json` describes a React/Vite project with TypeScript and Express dependencies. No `server.js`, `server.ts`, or app server entrypoint was found. | Not verified as an Express backend; no LBI service was identified. |

No secrets were read from neighboring repositories. The separate repositories were inspected only to determine whether they contain the requested LBI backend; no files were changed.

### Frontend/API contract evidence

The private frontend repository's `package.json` and the complete `src\lib` / `src\data` directory listings were checked. Relevant inspected files:

- `src\lib\demo-storage.ts` stores demo session, saved-business, verification, document-review, expansion-plan, and enquiry state in browser storage.
- `src\lib\investment-storage.ts` stores a demo investment state in `localStorage`; its demo buy/sell paths use browser-side numeric arithmetic and a fixed demo investor reference.
- `src\data\financials.ts` derives monthly financial values from seeded business data and fixed monthly factors.
- `src\data\investments.ts` contains static opportunity data.
- The `app\` directory listing has no Next.js `api` route group; the listed `src\lib` files contain no dedicated backend API client.

These are frontend demo behaviors, not verified production API contracts or authoritative financial records. The frontend source has not been exhaustively audited for inline HTTP calls; Suprajah must confirm the complete consumer contract. Keep existing demo behavior separate from real data and do not infer server-side wallet/order semantics from client-side calculations.

## Current versus target service boundaries

The table below records the **approved target allocation** and clearly separates it from current implementation and authoritative ownership that still needs confirmation.

| Concern | Target owner | Current evidence / boundary |
|---|---|---|
| Public Investor/core business APIs and workflow orchestration | Node.js / Express / TypeScript | No verified LBI Express source found. Do not scaffold a replacement until the owner confirms the source repository and branch or approves creating the service. |
| AI orchestration, tool dispatch, response validation, analytics presentation | Python / FastAPI | Existing FastAPI shell is present and must be preserved. AI/analytical feature code is not yet present. |
| Business profiles, financial source records, disclosure policy, authoritative financial calculations | Lasya's Business Owner Backend | No LBI Business Owner service or contract found in this checkout. This remains the source of truth; neither Express nor FastAPI should duplicate the financial system. |
| User identity and shared authentication/security | Srinu (Thirumala Srinivas) | No LBI auth package/contract found in this checkout. Reuse the canonical service; never copy unrelated Dream Wave JWT configuration. |
| Investor UI and consumer API contract | Suprajah / `local-business-investor` frontend | A Next.js frontend repo exists, but its backend API contract has not been approved or verified from source. |
| MongoDB Atlas | Database owner and service owners | No LBI connection/model/config found. A shared Atlas cluster does not imply shared collection or schema ownership. |

### Proposed final repository layout

This is a **proposed layout**, not a set of files to create now. It keeps the existing FastAPI path intact and gives the verified Express service its own isolated project once located and approved.

```text
capital-connect/
|-- capital-connect-core-api/                 # proposed: verified LBI Express/TypeScript service
|   |-- package.json
|   |-- tsconfig.json
|   `-- src/
|       |-- server.ts
|       |-- app.ts
|       |-- routes/
|       |-- controllers/
|       |-- services/
|       |-- repositories/
|       |-- models/                            # only schemas owned by this service
|       |-- middleware/                        # adapters to shared auth; no duplicate auth
|       |-- config/
|       `-- tests/
|-- capital-connect-investor/                  # existing Python/FastAPI service; preserve path
|   |-- requirements.txt
|   `-- app/
|       |-- main.py                            # existing entrypoint, retained
|       |-- api/                               # proposed internal AI/analytics routes
|       |-- schemas/                           # proposed request/response contracts
|       |-- services/                          # proposed orchestration/analysis
|       |-- clients/                           # proposed owner-approved service clients
|       `-- tests/                             # existing tests plus future focused suites
|-- contracts/                                 # proposed versioned shared wire contracts
|   |-- openapi/
|   |   |-- core-api.v1.yaml
|   |   `-- intelligence-internal.v1.yaml
|   `-- schemas/
|       `-- common/
|-- docs/
|-- README.md
`-- .gitignore
```

The proposed Express directory is intentionally empty in this document. The actual LBI service may have a different established layout. If its source is provided, retain its conventions and map it into this repository only after approval; do not generate a second implementation alongside it. The AI service should remain a separate deployable/runtime boundary even if both services live in one Git repository.

## Proposed request flow

This flow expresses the target boundary, not currently working integration:

```text
Investor web client
    -> Express public/core API
       -> shared authentication/security (Srinu-owned)
       -> validates investor permission and core workflow
       -> private service call to FastAPI for analysis
          -> approved internal authentication + trusted delegated principal context
          -> allowlisted Business Owner / core API calls, not direct database queries
          -> Lasya-owned financial facts/calculations with provenance
          -> deterministic analysis and/or approved AI provider
       <- validated response with source references, limitations and correlation ID
    <- versioned public response for frontend
```

Specific data-fetch ownership must be agreed: either FastAPI calls an approved Business Owner/core API directly using a delegated, verified context, or Express fetches and passes the authorized data. Do not implement both paths or guess identity propagation. FastAPI must not be publicly exposed as an alternate route around Express/shared auth.

## Authentication and authorization contract

### Target rules

1. The shared auth/security implementation remains owned by Srinu (Thirumala Srinivas); Express integrates it rather than introducing a second JWT issuer/verifier or role model.
2. The public request must be authenticated and authorized before core data is read or changed.
3. Express-to-FastAPI calls use an owner-approved service identity and a verifiable delegated user context. A caller-supplied `investor_id` is not proof of identity.
4. FastAPI validates the internal caller/context and only dispatches allowlisted operations. It does not issue user tokens, accept public unauthenticated calls, or bypass resource-level authorization.
5. Business disclosure permission is enforced by Lasya's owning service or an approved policy service for each requested resource and field.
6. User/account, investor resource, business resource, and service identity are not interchangeable identifiers.

### Decisions Srinu must provide

- Canonical auth repo/package/branch and integration example for Express and Python services.
- Token issuer/audience, subject/user identifier, claims, role/permission semantics, expiry, refresh/revocation, and standard auth errors.
- Internal service authentication mechanism and how a delegated investor principal is cryptographically trusted by FastAPI.
- Whether auth occurs at gateway, Express middleware, or both, and what claims can safely cross the service boundary.
- Rate limiting, audit event, request-ID, redaction, and incident-response conventions.

No auth header names, claim names, token format, secrets, or service URLs are invented in this report.

## MongoDB Atlas ownership and data boundary

### Recommended ownership model, subject to database-owner approval

- **Identity/account records:** remain with the shared authentication owner.
- **Investor domain records** (for example watchlists, applications, simulated orders, and AI conversation metadata): owned by the approved core service or explicitly assigned per domain; never duplicated across service models.
- **Business records, financial statements, disclosure permissions, and authoritative calculations:** owned by Lasya's Business Owner service.
- **FastAPI:** no direct MongoDB access by default. It consumes authorized service APIs. If conversation persistence or a dedicated cache is later approved, define a specific collection owner, least-privilege DB role, retention policy, and schema/migration owner first.

### Required DB decisions before integration

- Atlas project/cluster/database and connection lifecycle owner.
- Per-service database/collection read/write ownership and least-privilege service identities.
- Whether `lbi_dev`, `lbi_test`, and `lbi_demo` are distinct databases, clusters, or another approved isolation boundary; do not infer it from names.
- Mongoose/Python model ownership, indexes, transactions/replica support, migration and rollback process.
- Approved secret injection, backups/restore, retention/deletion, and isolated `lbi_test` configuration.
- No shared Mongoose document model or Python Mongo client solely for convenience. Service boundaries remain API contracts.

## Inter-service and public API contracts

No current LBI API contract exists in the inspected source. The proposed OpenAPI paths in the repository layout are **future contract artifacts**, not live endpoints.

### Contract artifacts required before coding

1. **Core public API contract** owned by the Express team and approved with Suprajah. It specifies public routes, auth, investor request/response schemas, pagination, status transitions, errors, idempotency, and deprecation/versioning.
2. **Private intelligence contract** for Express-to-FastAPI. It specifies supported analysis operation, input limits, verified principal/context, source/period/currency inputs, output schema, timeout/cancellation, errors, versioning, and AI-vs-deterministic indicator.
3. **Business Owner contract** owned by Lasya. It defines authorized endpoints, disclosure policy, financial calculations, provenance, period/currency/rounding, missing/stale/incomplete data, and error/retry behavior.
4. Shared error/schema conventions must be authored once and referenced/generated; do not maintain divergent hand-copied DTOs.

### Contract conventions to approve

- Versioned HTTP API with OpenAPI as source of truth; generated clients/types only if compatible with both projects.
- Request ID propagated end-to-end; trace context only under existing observability conventions.
- Auth context conveyed only through the approved, cryptographically verifiable service mechanism.
- Money serialized as decimal strings or an explicitly approved integer minor-unit representation; include currency and reporting period. Do not use binary floating-point as the financial wire representation.
- UTC timestamps in an agreed format; explicit `data_status`/freshness and actual-vs-simulated semantics where relevant.
- Shared error code/message/request ID structure; no stack traces, token contents, or sensitive provider/database details in public errors.
- Explicit timeout budgets, bounded retries for safe reads, no automatic retries of non-idempotent writes without an idempotency contract, and clear dependency-unavailable semantics.
- Compatibility and deprecation rules; frontend contract tests and service-to-service contract tests.

Exact paths, fields, response envelopes, auth claims, service URLs, and retry numbers remain owner decisions; this report does not fabricate them.

## Migration and integration strategy

This is consolidation and integration, not a rewrite or technology migration:

1. **Find the LBI Express source.** Ask Srinu and Lasya for the canonical repository, branch, entrypoint, owner, and current API/auth/database contracts. Check whether a verified LBI implementation already exists before any new service directory is created.
2. **Verify code ownership and compatibility.** Map actual Express routes/controllers/services/models to the target core-service role. Do not use the Dream Wave service or its auth configuration as an LBI substitute.
3. **Freeze the FastAPI baseline.** Keep `capital-connect-investor\app\main.py`, its four routes, request-ID/logging behavior, health/readiness semantics, and tests. Do not move or replace it during initial integration.
4. **Approve service boundaries and contracts.** Agree the public core API, private intelligence API, Business Owner integration, service identity, data ownership, error schema, and versioning before connecting services.
5. **Consolidate only verified existing LBI code.** If the Express source is in another approved LBI repository, integrate its actual code into the proposed sibling project path through a reviewed, non-destructive change. Preserve history/conventions where feasible; do not copy unrelated Dream Wave modules.
6. **Implement one vertical slice only after separate coding approval.** Use a read-only, authorized Business Owner fact retrieval → FastAPI sourced analysis → Express/frontend response. Keep AI output and deterministic fallback distinctly labeled.
7. **Add remaining business features incrementally.** Each domain retains its owner and persistence boundary; reuse existing services and calculations.
8. **Validate and deploy separately.** Independent service tests/builds, contract tests, investor isolation checks, non-production configuration, health/readiness, telemetry, rollback, and deployment runbooks.

No file should be deleted, renamed, overwritten, or moved as part of this plan. No code is approved by the target-architecture decision alone.

## Coordination checklist

| Owner | Required contribution before integration |
|---|---|
| Srinu (Thirumala Srinivas) | Canonical shared auth/security repository/branch and middleware for both runtimes; claims, roles, service identity/delegation, disclosure authorization boundary, error/audit/rate-limit conventions; approval of Express/FastAPI propagation. |
| Lasya | Canonical Business Owner Backend repository/branch and entrypoint; OpenAPI/API examples; business disclosure policy; authoritative calculations, source provenance and period/currency rules; service auth/timeouts/errors; DB/model owner. |
| Suprajah | Frontend repo/API consumer contract; endpoint payload/error/loading behavior, auth propagation, decimal/date formatting, simulated-data labels and versioning needs. |
| Database owner | Atlas environment/connection owner, collection ownership, isolation, service DB roles, schema/index/transaction/migration/backup/retention policy, approved test database. |
| Vijay Raju | Keep the integration map and contracts aligned; confirm source ownership and no duplication; coordinate review and ask for a separate implementation approval before code changes. |

## Readiness gates and next action

| Gate | Status | Evidence needed |
|---|---|---|
| Target hybrid architecture | APPROVED | User approved the target boundary for planning. |
| Existing FastAPI service identified and preserved | VERIFIED | Current app path and behavior documented above. |
| Relevant existing LBI Express service located | BLOCKED | Canonical LBI Express repository/branch and source entrypoint not located; neighboring Express service is unrelated. |
| Auth contract | BLOCKED | Srinu's canonical shared implementation and cross-service identity contract. |
| Business Owner/financial API contract | BLOCKED | Lasya's source repo, schemas, authorization and calculation/provenance rules. |
| MongoDB ownership/configuration | BLOCKED | Database owner, collection boundary, environment/secret/test policy. |
| API contracts | BLOCKED | Owner-approved public, internal, Business Owner and frontend schemas. |
| Implementation authorization | NOT GRANTED | User explicitly withheld application-code approval; request separate approval after readiness review. |

**Next safe action:** obtain from Srinu and Lasya the canonical LBI backend repository/branch and the shared-auth, Business Owner, database, and service-contract documents. Then update the file-level map from that source and return for approval. Do not start implementation yet.

## Change record

- Added as a documentation-only architecture readiness report.
- Updated the Investor Backend and AI Investor Agent plans and structure map to reflect this target decision and repository discovery.
- No source code, database files, authentication, routes, frontend, or standalone `Investor validation` file was modified.
- No files were staged, committed, or pushed.

## Verification run for the remaining-backend prompt

Commands were run against the existing local FastAPI service; no dependencies were installed or changed:

| Check | Result | Evidence |
|---|---|---|
| Pinned dependency availability | PASS | All 14 `capital-connect-investor\requirements.txt` pins are installed in the existing `.venv` at their exact versions. |
| Dependency consistency | PASS | `.venv\Scripts\python.exe -m pip check` reported no broken requirements. |
| Python compilation | PASS | `py_compile` succeeded for `capital-connect-investor\app\main.py` and `capital-connect-investor\app\tests\test_main.py`. |
| Existing unit tests | PASS | `python -m unittest tests.test_main -v` ran 5 tests; all passed. |
| Runtime startup / liveness | PASS | Uvicorn started temporarily; `GET /health/live` returned HTTP 200 and `{"status":"alive"}`. |
| Runtime readiness | PASS (expected not-ready state) | `GET /health/ready` returned HTTP 503 with database and authentication `not_configured`; no integration was falsely marked ready. |
| Request-ID propagation | PASS | Supplied `x-request-id` values were returned by both health endpoints. |
| Express installation/build/tests | NOT RUN | No canonical LBI Express/TypeScript source or package manifest was found in the repository or known LBI branches. The nearby Dream Wave backend is unrelated and was not built or tested. |
| Frontend build/tests | NOT RUN | The frontend is a separate GitHub repository, not a local checkout in the target worktree; it was not copied or modified. |
| Hybrid/DB/auth/Business Owner integration | NOT RUN | Required services/contracts and authorized test configuration are unavailable. |

Temporary Uvicorn process and its captured logs were stopped and removed after the smoke test. Python compilation may create ignored `__pycache__` files; no tracked application source was changed.

## Remaining-backend deliverable status

| Deliverable | Status |
|---|---|
| Backend repository structure | Current FastAPI structure verified; proposed hybrid layout documented. Canonical LBI Express source remains missing. |
| Existing vs missing functionality | FastAPI demo shell and frontend demo data identified; production Investor modules are not implemented in the inspected checkout. |
| Express backend status | BLOCKED / not located; no implementation was scaffolded. |
| FastAPI status | Existing shell verified; 5/5 tests pass. No AI or financial-intelligence feature implementation. |
| AI Investor Agent status | NOT IMPLEMENTED; provider, auth, data, and contracts unavailable. |
| Authentication status | BLOCKED; obtain canonical shared implementation and cross-service contract from Srinu. |
| MongoDB status | BLOCKED; Atlas ownership, schemas, permissions, environment isolation, and secret policy unverified. |
| API contracts | NOT APPROVED / not present; obtain owner-approved public, private, Business Owner, auth, and frontend schemas. |
| Frontend integration | Separate Next.js frontend is demo-oriented in inspected helpers; no approved live contract or backend integration verified. |
| Build and test results | FastAPI dependency, compile, unit, startup, health and request-ID checks passed as detailed above. Express/frontend/hybrid checks not run. |
| Remaining blockers | Canonical Express source; Srinu auth contract; Lasya Business Owner contract; database ownership; Suprajah frontend contract; separate implementation approval. |
| Deployment readiness | NOT READY. No working core API, auth/database integration, AI provider, deployment pipeline, production configuration, or integrated test evidence. |
