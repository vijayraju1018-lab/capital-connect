# LBI Implementation Roadmap

**Date:** 2026-12-19  
**Purpose:** Owner-gated roadmap for delivering the proposed LBI hybrid backend and four-portal integration.  
**Status:** Planning only. **No code, database, repository, or deployment changes are started or approved by this roadmap.**

## Roadmap rules

- Resolve source and owner gaps before selecting implementation files. Reuse canonical modules; do not scaffold duplicate Express/auth/financial/database/provider services.
- Preserve `capital-connect-investor/app/main.py`; do not move, replace, or recreate the FastAPI service.
- The accessible Next.js source is a demo candidate until Suprajah confirms it is canonical. Its fixtures/localStorage/client-side gates are not production contracts.
- Lasya's Business Owner service remains the source of truth for business financial data, disclosure permissions, and authoritative calculations.
- Paper trading must remain virtual; no real-money deposit/withdrawal or securities execution.
- Every phase requires owner review and a separate explicit user approval before implementation activity. Approval of the target architecture is planning approval only.
- An unavailable source or owner decision is a blocker; do not invent endpoints, database names, auth claims, price feeds, or financial facts.

## Phase 1 — Resolve repository and ownership gaps

### 1.1 Locate the canonical Core Backend and shared-auth source

- **Responsible:** Thirumala Srinivas (Srinu).
- **Dependencies:** Read access and confirmation from the repository owner.
- **Existing source to reuse:** None verified. The accessible `thirumalasrinivas9573-cell/LBI` branches contain only `.gitattributes`; `capital-connect` remote branches contain only `README.md`.
- **Expected deliverable:** Canonical repository URL/owner, branch and commit; source tree/entrypoints; auth and core module map; current worktree/branch status where locally inspectable; explicit confirmation whether the public `LBI` repository is canonical.
- **Acceptance criteria:** Source is accessible and contains verifiable app entrypoints/modules; repository identity and active branch are confirmed by Srinu; Express/auth responsibilities and existing integrations are inventoried without relying on branch names or README claims alone.
- **Blockers:** Canonical populated repository is not currently identified.
- **Approval required:** Srinu confirms ownership/source; user approves closing the inventory gate. No scaffold or code transfer.

### 1.2 Locate the canonical Business Owner Backend

- **Responsible:** Lasya.
- **Dependencies:** Lasya's repository URL/owner and read access.
- **Existing source to reuse:** None available in current accessible repositories; do not use frontend sample business/financial fixtures.
- **Expected deliverable:** Canonical repository/branch/commit, entrypoints, business/profile/document/financial modules, current APIs and test commands; named owners for disclosures, financial calculations and business-side application review.
- **Acceptance criteria:** Actual service source is inspected; source files and existing API/data models are identified; authoritative financial calculation and disclosure responsibilities are explicit.
- **Blockers:** Lasya's repository and contracts are unavailable.
- **Approval required:** Lasya and user approve the inventory and owner map before integration planning.

### 1.3 Confirm the canonical frontend and four-portal scope

- **Responsible:** Suprajah.
- **Dependencies:** Suprajah assignment confirmation and access to any additional frontend repositories/branches.
- **Existing source to reuse:** Candidate `vijayraju1018-lab/local-business-investor@main` Next.js app, route/component/data/lib trees, and demo UI patterns only after verification.
- **Expected deliverable:** Confirmed frontend URL/branch/commit; route/feature map for Business Owner, Investor, Admin, Customer/public business websites; known API clients/contracts and demo/live boundaries.
- **Acceptance criteria:** Suprajah confirms ownership/completeness or identifies additional source; all four portals and their actual integrations are source-anchored.
- **Blockers:** Candidate GitHub owner is Vijay; Suprajah ownership and completeness remain unconfirmed; no live API contract was found.
- **Approval required:** Suprajah confirms source and scope; user accepts the verified frontend inventory.

### 1.4 Confirm the canonical Investor Backend source

- **Responsible:** Vijay Raju.
- **Dependencies:** Confirm local source ownership and expected repository/branch handling.
- **Existing source to reuse:** Local `capital-connect-investor/app/main.py`, `requirements.txt`, and `app/tests/test_main.py`; preserve the current app path and behavior.
- **Expected deliverable:** Confirmation that the local FastAPI shell is the canonical Investor Backend source, its active branch/commit, source publication/working-tree constraints, and exact reusable route/middleware/test inventory.
- **Acceptance criteria:** Existing source is verified against the target architecture; no duplicate FastAPI app or service is proposed; existing working-tree changes are preserved.
- **Blockers:** Local FastAPI files are uncommitted/untracked and absent from inspected remote branches.
- **Approval required:** Vijay confirms source ownership; user separately approves any later publish, integration, or source changes.

### 1.5 Identify database, provider, simulation-data, and deployment owners

- **Responsible:** Shared; Srinu coordinates platform/security contacts. The specific owners are currently unassigned.
- **Dependencies:** Repository owners and team identify responsible people.
- **Existing source to reuse:** `LBI_DATABASE_OWNERSHIP_MAP.md`, `LBI_AI_INTEGRATION_AUDIT.md`, and `LBI_HYBRID_ARCHITECTURE_FINAL.md` as evidence of gaps, not as implementation.
- **Expected deliverable:** Named Atlas/database owner, AI provider/platform owner, simulation pricing/instrument-data owner, and CI/CD/deployment/platform owner with evidence sources and access paths.
- **Acceptance criteria:** Each owner is identified and accepts responsibility; required source/configuration metadata and safe review process are agreed without collecting secrets.
- **Blockers:** None of these owner identities/contracts is verified; `lbi_dev`, `lbi_test`, and `lbi_demo` are unverified names.
- **Approval required:** Owners and user accept the ownership map; no Atlas/provider/deployment changes.

**Phase 1 gate:** All canonical repositories, branches, owners and source gaps are verified. If any remain unavailable, keep dependent tasks blocked rather than creating replacements.

## Phase 2 — Approve authentication and API contracts

### 2.1 Approve shared authentication and service-identity contract

- **Responsible:** Srinu.
- **Dependencies:** Phase 1 canonical auth/core repository.
- **Existing source to reuse:** Canonical shared-auth middleware/SDK and conventions once supplied; none is currently available in LBI source.
- **Expected deliverable:** Approved issuer/audience and principal semantics, claims/roles/permissions, expiry/revocation behavior, standard auth errors, service identity and delegated-investor-context contract, audit and rate-limit requirements.
- **Acceptance criteria:** Express and Python consumers can validate the same owner-approved contract; resource-level authorization and identity propagation are defined; no second issuer/JWT or client-supplied identity trust is introduced.
- **Blockers:** Srinu's canonical implementation and token/service contracts are unavailable.
- **Approval required:** Srinu and all consuming service owners sign off; user approves contract before coding.

### 2.2 Approve public Core API and frontend contract

- **Responsible:** Srinu (API), Suprajah (consumer); Vijay and Lasya for Investor/Business Owner fields.
- **Dependencies:** Phases 1.1-1.3 and 2.1.
- **Existing source to reuse:** Canonical Express routes/DTOs if present; frontend pages/types only after Suprajah confirms them. No current live API contract.
- **Expected deliverable:** Versioned public API schema for agreed investor/business operations, auth requirements, request/response/error models, pagination, idempotency, request IDs, timeout behavior and compatibility/deprecation policy.
- **Acceptance criteria:** Every endpoint maps to an identified owner/service; schemas are approved by backend and frontend owners; financial values have precise representation/currency/period; no demo fixture is mistaken for a request or response contract.
- **Blockers:** Core source and Suprajah's canonical frontend/API contract remain unavailable.
- **Approval required:** Srinu and Suprajah approve; Lasya approves business/financial fields; user approves before implementation.

### 2.3 Approve Business Owner API and financial provenance contract

- **Responsible:** Lasya.
- **Dependencies:** Phase 1.2 and shared-auth contract in Phase 2.1.
- **Existing source to reuse:** Lasya's canonical API/calculation modules once inspected; none is currently available.
- **Expected deliverable:** Versioned Business Owner API contract for authorized business, disclosure, financial and document reads; authoritative calculation ownership; source IDs/versions, reporting periods, currency, rounding, freshness/completeness and error/retry semantics.
- **Acceptance criteria:** Actual vs simulated data is explicit; missing/stale/incomplete/undisclosed values have defined behavior; service authorization is specified; no duplicated financial calculation engine is proposed.
- **Blockers:** Canonical Business Owner source and financial semantics are unavailable.
- **Approval required:** Lasya, Srinu and consumer owners approve; user approves before integration.

### 2.4 Approve private Express-to-FastAPI contract

- **Responsible:** Vijay Raju (FastAPI) and Srinu (Express/auth).
- **Dependencies:** Phases 1.1, 1.4 and 2.1; Business Owner contract for any financial data use.
- **Existing source to reuse:** Existing FastAPI app/middleware/health behavior in `capital-connect-investor/app/main.py`; no internal AI endpoint exists.
- **Expected deliverable:** Versioned internal request/response, supported operation list, trusted principal propagation, private service authentication, typed schemas, citations/provenance, AI-vs-deterministic indicator, errors, timeout/cancellation and budgets.
- **Acceptance criteria:** Contract cannot be called as a public auth bypass; only allowlisted requests are possible; identity and authorization source is verifiable; no client-supplied investor identifier acts as authority.
- **Blockers:** No approved auth delegation mechanism, provider, source API or internal contract exists.
- **Approval required:** Srinu and Vijay approve; Lasya approves financial-source semantics; user approves before implementation.

### 2.5 Approve paper-trading and simulated-data contract

- **Responsible:** Vijay Raju (simulation requirements) and Suprajah (frontend labels); core/database and pricing owners must be identified.
- **Dependencies:** Phases 1.3, 1.5 and 2.1.
- **Existing source to reuse:** Candidate frontend demo flows/data in `src/lib/investment-storage.ts`, `src/data/tradingBusinesses.ts`, `src/data/tradingPrices.ts`, and `src/data/investmentPortfolio.ts` as UX examples only.
- **Expected deliverable:** Explicit virtual-only wallet/order/holding/P&L model, simulated instrument/price source, timestamp/valuation rules, reset/retention policy, and visible simulation labels.
- **Acceptance criteria:** No real-money deposits/withdrawals, broker/exchange execution, or mixing with actual financial records; duplicate operations and concurrent updates have defined behavior.
- **Blockers:** Simulation pricing/instrument owner and persistence owner are unconfirmed.
- **Approval required:** Vijay, Suprajah, core/database and pricing owners approve; user approves before implementation.

**Phase 2 gate:** Owner-approved contracts exist before any route/client/schema implementation. Contracts must not be fabricated from existing demo pages or planning examples.

## Phase 3 — Confirm MongoDB ownership and environment configuration

### 3.1 Verify Atlas ownership, collections, and service permissions

- **Responsible:** Named database owner (to be identified in Phase 1.5); Srinu coordinates service owners.
- **Dependencies:** Phase 1.5 and domain ownership from Phases 1-2.
- **Existing source to reuse:** `LBI_DATABASE_OWNERSHIP_MAP.md`; no Atlas config/model is available to reuse.
- **Expected deliverable:** Sanitized Atlas/database/collection inventory; service-to-collection ownership; read/write role map; network/secret-management metadata; verified development/test/demo/production mapping.
- **Acceptance criteria:** Actual names/configuration are verified by the owner; no credentials are included; services cannot write outside approved collections; no shared collection is assumed.
- **Blockers:** Database owner and Atlas evidence unavailable; suggested DB names are unverified.
- **Approval required:** Database owner and service owners sign off; user approves any later schema/permission change separately.

### 3.2 Approve schema, migration, backup, and retention controls

- **Responsible:** Database owner; Srinu for security controls; Lasya for financial records; Vijay for any approved FastAPI-owned data.
- **Dependencies:** 3.1 and approved domain/API contracts.
- **Existing source to reuse:** None verified; do not derive schemas from browser fixtures.
- **Expected deliverable:** Collection/model ownership, index/migration/rollback process, backup/restore and recovery policy, retention/deletion rules, and production-safe change controls.
- **Acceptance criteria:** Every persisted domain has one accountable owner; tested backup/restore evidence and rollback responsibility are defined; no write/schema change occurs without the database owner's approval.
- **Blockers:** No current schema, migration history, Atlas role map, backup policy, or owner evidence.
- **Approval required:** Database owner and affected domain owners approve; separate user approval before any DB mutation.

### 3.3 Establish isolated environments and test/demo data policy

- **Responsible:** Database/platform owner (unidentified); Srinu coordinates; Vijay and Suprajah define simulation/demo boundaries.
- **Dependencies:** 3.1-3.2.
- **Existing source to reuse:** Existing frontend fixture datasets only in explicitly demo/test contexts; no database environment configuration was found.
- **Expected deliverable:** Per-environment service configuration/identities and approved Atlas mapping; isolated synthetic test/demo data; secret-injection, test targeting and promotion policy.
- **Acceptance criteria:** CI/test cannot reach production; demo/paper-trading state is separate from actual records; actual environment names are verified, not assumed.
- **Blockers:** Platform and database owners are unassigned; `lbi_dev`, `lbi_test`, `lbi_demo` are not verified.
- **Approval required:** Database/platform owner and all service owners approve; user approves before environment creation or config changes.

**Phase 3 gate:** No persistence implementation until collection ownership, isolation, migration and access controls are approved.

## Phase 4 — Integrate existing Business Owner and Core Backend services

### 4.1 Integrate the canonical Core Backend

- **Responsible:** Srinu.
- **Dependencies:** Phases 1.1, 2.1-2.2 and 3.1.
- **Existing source to reuse:** The actual canonical Express service and modules identified in Phase 1.1. No accessible LBI Express implementation is available today.
- **Expected deliverable:** Core service integrated using its established structure and contracts, without a duplicate server, auth system, model or route.
- **Acceptance criteria:** Existing core tests/build pass; auth and API contracts are contract-tested; existing routes remain compatible; approved persistence/permissions are respected.
- **Blockers:** Canonical source and contracts are absent; new scaffolding is not authorized by this roadmap.
- **Approval required:** Srinu and user approve the integration diff before code changes.

### 4.2 Integrate existing Business Owner services

- **Responsible:** Lasya.
- **Dependencies:** Phases 1.2, 2.1, 2.3 and 3.1.
- **Existing source to reuse:** Lasya's actual existing profile, disclosure, document and financial services once available; none can currently be inspected.
- **Expected deliverable:** Approved service-to-service read/integration boundary for business data and authoritative financial results; preserve existing owner service ownership.
- **Acceptance criteria:** Authorization occurs at the owning boundary; provenance and actual/simulated labels survive responses; calculations match Lasya's authority; errors/timeouts are explicit.
- **Blockers:** Repository, API, auth and data contracts unavailable.
- **Approval required:** Lasya, Srinu and user approve integration scope; no direct DB access bypass.

### 4.3 Verify Core/Business Owner service communication

- **Responsible:** Srinu and Lasya; Vijay participates where FastAPI analytics consumes authorized data.
- **Dependencies:** 4.1-4.2 and approved contracts.
- **Existing source to reuse:** Existing clients/middleware in the canonical services once found; none verified in current checkout.
- **Expected deliverable:** Tested communication path, version compatibility and error/request-ID propagation.
- **Acceptance criteria:** Contract tests cover success, denied access, missing/stale data, timeout and dependency failure; retries obey idempotency rules; no cross-service collection writes.
- **Blockers:** Services and contracts are currently inaccessible.
- **Approval required:** All participating owners and user approve before cross-service changes.

## Phase 5 — Complete Investor Backend using existing modules

### 5.1 Map investor features to the verified service owner before adding code

- **Responsible:** Vijay Raju, with Srinu and Lasya.
- **Dependencies:** Phases 1-4; owner-approved contracts and data boundaries.
- **Existing source to reuse:** `LBI_INVESTOR_BACKEND_GAP_REPORT.md`, existing FastAPI shell/middleware/tests, and verified canonical Express/Business Owner modules when available.
- **Expected deliverable:** Feature-to-service map for investor profile, KYC, discovery/research, disclosures, comparison, watchlists/alerts, applications/review, records, reports, notifications, and AI; duplicate/reuse decisions for each.
- **Acceptance criteria:** Each feature has exactly one source-of-truth owner, auth boundary, persistence owner and API contract; no feature is assigned to FastAPI merely because it is an Investor Backend task.
- **Blockers:** Canonical core/auth and Business Owner sources remain unavailable.
- **Approval required:** Srinu, Lasya, Vijay and user approve the feature map before implementation.

### 5.2 Implement only missing private-business investor workflows

- **Responsible:** Srinu for core APIs; Vijay for requirements/consumer integration; Lasya for business-side review and data authority.
- **Dependencies:** 5.1, approved contracts/auth, database ownership and environment isolation.
- **Existing source to reuse:** Verified existing investor/core/business modules once inventoried; frontend demo screens only as UX references. There is no current FastAPI implementation of these workflows.
- **Expected deliverable:** Approved profile/watchlist/application/status/record/notification functionality, implemented in the owner-assigned service with tests.
- **Acceptance criteria:** No duplicate modules; user identity/resource authorization and investor isolation pass; idempotency/concurrency and audit behavior are tested; real business/financial facts come only from authorized services.
- **Blockers:** Canonical services, owner contracts and database details are unavailable; KYC ownership is not assigned.
- **Approval required:** A feature-specific user approval after scope/contract review; owner approval for every domain integration.

### 5.3 Implement virtual paper-trading backend only if separately approved

- **Responsible:** Vijay for product requirements; Srinu/core owner for API implementation; database and pricing owners for persistence/source.
- **Dependencies:** Approved simulation contract, environment isolation, auth, virtual data ownership and safe test environment.
- **Existing source to reuse:** Frontend demo `investment-storage.ts`, trading data modules and investment UI as behavior references only; no server order/portfolio implementation exists.
- **Expected deliverable:** Virtual-only wallet/orders/history/holdings/portfolio/P&L/report APIs, or an explicit decision to keep the current frontend demo without server persistence.
- **Acceptance criteria:** Tests prove no deposit/withdrawal or external securities execution path; simulated records are isolated from real data; money/price representation and replay/concurrency are deterministic and labeled.
- **Blockers:** No simulation/pricing owner, API/database contract, or production service exists.
- **Approval required:** Separate user approval plus core, database, pricing and frontend owner sign-off before any code or database changes.

### 5.4 Add focused Investor Backend tests

- **Responsible:** Vijay for FastAPI; Srinu for Express; Lasya for Business Owner; shared tests coordinated by all service owners.
- **Dependencies:** Implemented, owner-approved feature contracts.
- **Existing source to reuse:** `capital-connect-investor/app/tests/test_main.py` for shell-level regression only; canonical service test patterns once located.
- **Expected deliverable:** Unit/contract/API tests for each implemented feature, auth denial/isolation, error mapping and request IDs.
- **Acceptance criteria:** Tests fail on unauthorized cross-investor/resource access and invalid contracts; only executed tests are reported as passing; no production data/credentials used.
- **Blockers:** No feature code/contracts or safe test DB is currently available.
- **Approval required:** Service owners approve test scope and isolated configuration; no production test access.

**Phase 5 gate:** Investor features are implemented only in their approved owner service; FastAPI remains at its existing path and is not turned into a second core API.

## Phase 6 — Integrate Investor Frontend

### 6.1 Integrate all four portals to approved APIs

- **Responsible:** Suprajah; Srinu owns public API/auth support, Lasya owns business/financial fields, Vijay owns AI/analytics consumer integration.
- **Dependencies:** Phase 1.3 and Phase 2 contracts; corresponding live APIs must be implemented and approved.
- **Existing source to reuse:** Confirmed canonical Next.js pages/components. Candidate `local-business-investor@main` demo UI can guide UX, but its API/data flows are not production contracts.
- **Expected deliverable:** API-backed Business Owner, Investor, Admin, and Customer/public experiences with correct owner-specific access.
- **Acceptance criteria:** Each portal uses approved APIs; no browser storage or client role gate is trusted for authorization; loading, empty, error, pagination and permission-denied states behave per contract.
- **Blockers:** Frontend ownership/API contracts and most corresponding APIs are unverified or absent.
- **Approval required:** Suprajah and each backend/data owner approve integration; user approves frontend scope before code changes.

### 6.2 Preserve demo behavior and display financial/simulation status

- **Responsible:** Suprajah; Vijay defines simulation labels; Lasya approves financial provenance labels.
- **Dependencies:** 6.1 and approved actual-vs-simulated response metadata.
- **Existing source to reuse:** Current demo UX and fixture mode; do not silently delete it.
- **Expected deliverable:** Explicit demo/live mode, actual/simulated financial labels, source/citation presentation, and safe transitions/errors.
- **Acceptance criteria:** Fixtures cannot be mistaken for real data; simulation values cannot appear as actual holdings or business financial values; source/period/currency/limitations display correctly.
- **Blockers:** No live API/provenance contract exists.
- **Approval required:** Suprajah, Lasya and Vijay sign off on labels and behavior; user approves before replacing demo integrations.

## Phase 7 — Complete AI integrations

### 7.1 Identify and approve an existing provider abstraction/service

- **Responsible:** Vijay and the AI provider/platform owner (unidentified); Srinu reviews security/data egress.
- **Dependencies:** Phase 1.5, 2.1, 2.3-2.4 and privacy/financial data policy.
- **Existing source to reuse:** No LBI provider integration was found. Reuse an existing canonical provider abstraction only after it is located and approved.
- **Expected deliverable:** Provider/model ownership, secret injection path (names/locations only), egress/data-processing restrictions, timeout/retry/budget/telemetry policy, and failure semantics.
- **Acceptance criteria:** No key is committed or exposed; provider receives only authorized/minimized data; approved limits are testable; no paid API call occurs before explicit owner/user approval.
- **Blockers:** Provider owner, abstraction, model, contract and egress policy are not identified.
- **Approval required:** Provider/platform owner, Srinu, Vijay and user approve before provider configuration or calls.

### 7.2 Build source-backed AI/analytical workflows within FastAPI

- **Responsible:** Vijay; Lasya owns financial source/calculation inputs; Srinu owns auth/delegation; Suprajah owns response presentation.
- **Dependencies:** Approved private API/auth, Business Owner read APIs, provider policy, source provenance and approved response schemas.
- **Existing source to reuse:** Preserve existing `capital-connect-investor/app/main.py`, request-ID/logging/error/health behavior and existing FastAPI test structure; no AI routes, models or provider integration exist.
- **Expected deliverable:** Small approved read-only AI/analysis vertical slice with allowlisted typed tools, source-backed values, validated structured output and deterministic-vs-AI distinction.
- **Acceptance criteria:** Authorization precedes retrieval; no direct Mongo access by default; citations reference actual authorized sources; missing/stale data is explicit; no fabricated financial facts; no mutation or consequential action.
- **Blockers:** Auth, Business Owner, provider, database/conversation and frontend contracts are blocked.
- **Approval required:** All source/provider owners plus explicit user implementation approval for the specific vertical slice.

### 7.3 Add AI safety, usage, and response verification

- **Responsible:** Vijay with Srinu, Lasya and provider/platform owner.
- **Dependencies:** 7.1-7.2 and approved data retention/provider policies.
- **Existing source to reuse:** Existing FastAPI structured logging/request IDs; no AI security/usage tests or implementation are present.
- **Expected deliverable:** Output schema/source validation, prompt-injection defenses, sensitive-data filtering, token/cost/rate limits, bounded retries/timeouts, audit/usage metadata and safe unavailable behavior.
- **Acceptance criteria:** Tests cover prompt injection, unsupported claims, invalid citations, provider errors/limits, investor isolation, sensitive logging, cancellation and safe deterministic fallback labeling.
- **Blockers:** Provider and data policies remain unapproved.
- **Approval required:** Security/provider/data owners and user approve controls before enabling AI in any environment.

## Phase 8 — Integration testing and security testing

### 8.1 Run per-service verification

- **Responsible:** Each service owner: Srinu (Express/auth), Lasya (Business Owner), Vijay (FastAPI), Suprajah (frontend).
- **Dependencies:** Phases 4-7 implementation and isolated test configuration from Phase 3.
- **Existing source to reuse:** Existing FastAPI shell tests; canonical suites and runner conventions once located. No frontend test script or test suite was found in the candidate.
- **Expected deliverable:** Per-service build/typecheck/lint/unit/API test results, with commands, environment and failures recorded.
- **Acceptance criteria:** All relevant tests are actually run; auth, data, API and frontend behaviors pass; pre-existing failures are identified rather than misreported; production is never used for tests.
- **Blockers:** Canonical Express/BOW source, contracts and isolated test environments not yet available.
- **Approval required:** Service owners approve test environment and acceptance gates; user accepts test evidence.

### 8.2 Run hybrid contract, isolation, and security tests

- **Responsible:** Srinu leads security; Vijay leads FastAPI; Lasya validates financial data; Suprajah validates frontend; database owner supports isolation.
- **Dependencies:** 8.1, all contracts and non-production hybrid environment.
- **Existing source to reuse:** Approved OpenAPI contracts and service mocks; no current hybrid integration tests exist.
- **Expected deliverable:** Contract, service-to-service auth, request-ID/error propagation, investor A/B isolation, disclosure authorization, DB boundary, idempotency/concurrency and AI safety test evidence.
- **Acceptance criteria:** Unauthorized access and cross-investor/resource reads are rejected; simulated data remains separate; retries do not duplicate writes; sensitive data is not leaked; all tests use isolated data.
- **Blockers:** No integrated system or owner-approved service/DB contracts currently exist.
- **Approval required:** All service/data/security owners approve the test plan; explicit user approval before any test that writes to persistent data.

### 8.3 Run four-portal end-to-end verification

- **Responsible:** Suprajah; backend owners provide test endpoints.
- **Dependencies:** 6.1-6.2 and 8.1-8.2.
- **Existing source to reuse:** Confirmed Next.js app and demo UI as baseline; no current live backend E2E suite was found.
- **Expected deliverable:** E2E evidence for owner, investor, admin and customer/public flows, including errors, loading, auth boundaries, source/financial labels and paper-trading constraints.
- **Acceptance criteria:** User flows use approved APIs; screenshots/video are not used as sole proof of backend behavior; simulated-only actions cannot execute real money/securities operations.
- **Blockers:** Canonical frontend assignment, live APIs and test environment are not confirmed.
- **Approval required:** Suprajah and service owners approve scenarios; user accepts evidence.

## Phase 9 — Deployment readiness

### 9.1 Approve deployment topology, CI/CD, and environment configuration

- **Responsible:** Platform/deployment owner (unidentified); each service owner supplies service requirements; Srinu reviews security.
- **Dependencies:** Phases 1-8 and selected hosting/network/secret-management owners.
- **Existing source to reuse:** Existing FastAPI health/readiness endpoints and service configuration conventions where verified; no integrated CI/CD or production topology was found.
- **Expected deliverable:** Deployment topology for Next.js, Express, private FastAPI, Business Owner service and Atlas access; per-service build/release pipelines; environment/secret/network policy.
- **Acceptance criteria:** FastAPI is private; only approved public APIs are exposed; service identities and database roles are least-privilege; dev/test/demo/prod are separated; no unapproved cloud/platform is assumed.
- **Blockers:** Hosting, CI/CD, platform owner, auth, database and canonical core/BOW services are unverified.
- **Approval required:** Platform, security, database and service owners approve; user separately approves deployment design.

### 9.2 Complete operational, rollback, backup, and release gates

- **Responsible:** Platform/deployment owner; database owner; Srinu security; all service owners.
- **Dependencies:** 9.1 and approved service readiness/operational SLOs.
- **Existing source to reuse:** FastAPI liveness/readiness and request-ID behavior; no verified monitoring, backup/restore, deployment rollback or release runbook exists.
- **Expected deliverable:** Monitoring/error alerts, safe log redaction, backup/restore and retention evidence, migration/rollback runbooks, health/readiness criteria, release checklist and incident ownership.
- **Acceptance criteria:** Restore and rollback procedures are exercised in a safe environment; readiness reflects dependencies; releases can be rolled back; actual financial, demo and simulated data remain distinguishable; outstanding risks are documented.
- **Blockers:** Platform/database owners and operational policies are not identified.
- **Approval required:** All owners and user approve release readiness. Production deployment requires a separate explicit approval and is not authorized by this roadmap.

## Final status

All phases are proposed. Phase 1 must close the repository and ownership gaps before later work can be safely scoped. The target architecture decision does not authorize implementation. **Wait for explicit user approval before any code, database, repository, provider, or deployment changes.**

## Evidence documents

- [LBI_COMPLETE_REPOSITORY_INVENTORY.md](./LBI_COMPLETE_REPOSITORY_INVENTORY.md)
- [LBI_SOURCE_CODE_INSPECTION_REPORT.md](./LBI_SOURCE_CODE_INSPECTION_REPORT.md)
- [LBI_PORTAL_FEATURE_MATRIX.md](./LBI_PORTAL_FEATURE_MATRIX.md)
- [LBI_DATABASE_OWNERSHIP_MAP.md](./LBI_DATABASE_OWNERSHIP_MAP.md)
- [LBI_AI_INTEGRATION_AUDIT.md](./LBI_AI_INTEGRATION_AUDIT.md)
- [LBI_INVESTOR_BACKEND_GAP_REPORT.md](./LBI_INVESTOR_BACKEND_GAP_REPORT.md)
- [LBI_HYBRID_ARCHITECTURE_FINAL.md](./LBI_HYBRID_ARCHITECTURE_FINAL.md)
