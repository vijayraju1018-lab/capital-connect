# LBI Hybrid Architecture — Final Proposal

**Date:** 2026-12-19  
**Purpose:** Final evidence-based architecture proposal for Step 8.  
**Approval status:** Target architecture is approved for planning only. This document does **not** approve implementation, repository consolidation, service deployment, or database changes.  
**Preservation requirement:** Keep `capital-connect-investor/app/main.py` and the existing FastAPI service in place. Do not replace, recreate, or move it.

## 1. Executive conclusion

The proposed target is a hybrid LBI platform:

- **Node.js + Express + TypeScript:** public/core business APIs and investor workflows.
- **Python + FastAPI:** private AI and analytical services, preserving the existing FastAPI application.
- **MongoDB Atlas:** persistent data, with explicit collection/service ownership and least-privilege access.
- **Next.js + React + TypeScript:** Investor Portal and other frontend surfaces.
- **Shared authentication:** one canonical LBI identity/authentication authority, reused by services.
- **Versioned contracts:** approved public, internal, Business Owner, authentication, and frontend API contracts.

This is a **proposed target**, not the architecture that is currently running. Audits found a local FastAPI scaffold, a separate demo-oriented Next.js candidate, and no accessible canonical Express/auth or Business Owner service. No LBI Atlas configuration, shared-auth implementation, approved wire contract, or integrated deployment was verified. The exact canonical backend repository and service owners remain unresolved.

The correct next move is to obtain and map the canonical owner-controlled source and contracts—not to scaffold a duplicate Express service or change the existing FastAPI service.

## 2. Verified architecture versus proposal

| Area | Verified today | Proposed target |
|---|---|---|
| Investor backend | Local `vijayraju1018-lab/capital-connect`, branch `vijay-backend`, HEAD `16940bbfe04cd393d10d65b41c64e7b0039f40bc`; `capital-connect-investor/app/main.py` is a FastAPI shell with `/`, `/investor/dashboard`, `/health/live`, `/health/ready`. Dashboard values are static; readiness returns 503 with database/auth `not_configured`. Local source is not published on the inspected remote branches. | Preserve this service and path. Extend only after contracts and implementation approval; use it for the approved AI/analytics boundary. |
| Express/core backend | No populated canonical LBI Express/TypeScript source was found. The accessible `thirumalasrinivas9573-cell/LBI` branches `main`, `backend-node.js`, and `frontend-uiux` contain only `.gitattributes`; `capital-connect` remote branches contain only `README.md`. | Use the canonical existing core service if Srinu/owners identify it. Do not create a replacement while its source may exist elsewhere. |
| Frontend | Private `vijayraju1018-lab/local-business-investor@main`, commit `e0da697f1b78c0a63e0f99741399bbd6a445fff1`, is Next.js 15/React 19/TypeScript. Suprajah ownership/completeness is unconfirmed. Its inspected flows use fixtures and browser storage, with no verified live API client. | Retain the canonical Next.js frontend and connect it to approved public core APIs. Keep demo state/data explicitly separate until corresponding live contracts and features are approved. |
| Shared authentication | No canonical LBI auth code or contract was available in inspected repositories. FastAPI readiness reports authentication `not_configured`; frontend role gates are client-side demos. | Reuse the canonical LBI auth/security service owned by Srinu. Do not add a second issuer, role model, or JWT implementation. |
| Business Owner/financial service | Lasya's canonical repository and contracts were not identified. | Lasya's service owns business and financial source records, disclosure permissions, and authoritative financial calculations. |
| MongoDB Atlas | No Atlas connection, DB model, collection list, role, environment map, or Atlas owner was verified. `lbi_dev`, `lbi_test`, and `lbi_demo` remain unconfirmed names. | Use Atlas only after the actual owner assigns service/collection ownership, environments, least-privilege roles, backup, retention, and migration policy. |
| AI/provider | No LBI provider integration, AI route, agent, or AI-specific test was found in accessible source. | FastAPI is the approved target for AI/analytics planning. Reuse an owner-approved provider abstraction and authorized source APIs; do not add a provider or call financial data directly from demo fixtures. |
| API contracts | No approved live public, private, Business Owner, auth, or frontend contract was found. | Define versioned, owner-approved OpenAPI contracts before service integration. |

These are source-access findings, not proof that no private or unlisted implementation exists. Dream Wave AI and TeamHub are unrelated and are not LBI service substitutes.

## 3. Repository responsibilities and proposed layout

### Current repositories and preservation

- **Local `capital-connect` checkout:** contains the uncommitted FastAPI shell and audit/planning files. Its remote branches do not contain the local FastAPI source. Preserve existing local work; no publish, move, or repository consolidation is authorized here.
- **Canonical Express/core repository:** not identified. Obtain the URL, owner, branch, and source from Srinu/the core owner before deciding how it relates to `capital-connect`.
- **Business Owner repository:** not identified. Lasya must provide its canonical repository and API/financial contracts.
- **Frontend candidate:** separate private `local-business-investor` repository. Confirm with Suprajah whether this is the complete canonical frontend before treating it as the production client.

### Proposed backend repository organization (not created)

The previously approved planning direction is one backend GitHub repository with clearly separated service directories. The repository identity and consolidation path are **not verified**. If the owners select the existing `capital-connect` repository and confirm the canonical Express source is available, a possible structure is:

```text
capital-connect/                         # repository choice still requires owner confirmation
|-- capital-connect-core-api/             # canonical Express source; reuse, do not scaffold a duplicate
|-- capital-connect-investor/              # existing FastAPI service; preserve its current path
|-- contracts/                             # owner-approved, versioned OpenAPI/schema artifacts
|-- docs/
`-- CI configuration                      # separate service checks/deployments, if approved
```

The frontend remains in its verified/canonical frontend repository unless its owner separately approves consolidation. This proposal does not move source between repositories. If the existing Express service has established paths/conventions, keep them and revise this illustrative layout to match rather than moving or rewriting it.

### Responsibilities by service/repository

| Component | Proposed responsibility | Verified owner/status |
|---|---|---|
| Express core API | Public frontend-facing APIs; investor profiles/preferences, discovery orchestration, watchlists, applications and statuses, investor workflow/notifications, and simulation APIs only if the product/data owners approve them. | Target allocation approved for planning. Canonical code and exact domain ownership are not verified; Srinu/core owner must confirm. |
| FastAPI intelligence service | Private AI orchestration, analytical responses, deterministic non-authoritative presentation/analysis, source/citation validation, and provider integration under approved contracts. | Existing shell is Vijay's local service. Target role approved for planning; no AI features currently implemented. |
| Business Owner service | Business profile/source records, financial records/calculation authority, documents/disclosures and business-side approval decisions as assigned by Lasya. | Lasya's repository and exact contracts are blocked. |
| Shared auth/security | Authentication, principal and role/permission semantics, revocation, service identity, and security/audit conventions. | Srinu is the identified owner; canonical implementation and contracts are blocked. |
| MongoDB Atlas | Persisted data only within approved service/collection ownership, access control, and environment boundaries. | Database owner and actual Atlas setup are unknown. |
| Next.js frontend | Investor/business/admin/customer user experience and public API consumption; present accurate demo/live and actual/simulated labels. | Candidate exists; Suprajah assignment and live API contract are unconfirmed. |
| AI provider/platform | Approved model/provider access, secret delivery, data processing/egress, budgets and provider operations. | Owner, abstraction, provider, and contract are unknown. |

## 4. Authentication flow

### Verified now

- FastAPI has no authentication middleware/dependency and readiness reports auth as `not_configured`.
- The frontend candidate's demo login and role gate use browser-side demo values/storage. They are not trusted authentication or resource authorization.
- Srinu's canonical shared-auth implementation, claims, roles, token validation/revocation, and service-to-service mechanism are unavailable.

### Proposed flow (contract and owner approval required)

```text
Investor browser
    -> Next.js frontend
    -> public Express/core API
       -> canonical shared-auth validation and core/resource authorization
       -> authorized Business Owner/core read or workflow operation
       -> private authenticated request to FastAPI when AI/analytics is needed
          -> trusted, verifiable service identity and approved delegated principal context
          -> resource authorization before any tool/data retrieval
```

Rules:

1. Reuse Srinu's canonical shared-auth implementation; do not issue a second LBI token or duplicate claims/roles.
2. Obtain investor identity from the trusted auth context. A request-body investor ID is not proof of identity.
3. Enforce business/document/field disclosure permissions at the owning Business Owner/policy service for each request.
4. FastAPI must not become a public route around Express/shared auth. Require an owner-approved internal service identity and delegated-context mechanism.
5. Do not invent issuer/audience, claim names, token format, headers, scopes, or error semantics. Srinu must provide these contracts.

## 5. API communication and contracts

No live LBI contract was verified. API paths, method names, payload fields, auth headers, and error codes in earlier design documents remain illustrative unless an owner approves them.

### Proposed communication boundaries

1. **Frontend → Express public API:** public/versioned contract owned by the core API team and approved with Suprajah.
2. **Express → FastAPI private API:** versioned internal contract for approved AI/analytics requests, trusted principal context, provenance, output schema, timeout/cancellation, and error mapping.
3. **FastAPI/Express → Business Owner APIs:** call Lasya-approved endpoints for business/disclosure/financial data. Choose one approved retrieval path (FastAPI delegated call or Express-passed authorized facts); do not implement both or query MongoDB as a shortcut.
4. **Services → shared auth/security:** use canonical service integration. Exact direct validation/delegation calls are owner decisions.

### Contract conventions to approve

- OpenAPI is the source of truth for public and internal APIs; version and deprecation rules are explicit.
- Request IDs propagate end to end; standard error envelopes correlate to the request ID.
- Define auth and resource authorization per operation, pagination/filter limits, input validation, and field-level disclosure.
- Financial values use approved precise wire representation (decimal strings or integer minor units), with explicit currency, reporting period, source/provenance, timestamps and completeness/freshness. Do not use JavaScript/Python binary floating point as the authoritative money representation.
- Define timeout budgets and dependency-unavailable semantics. Retry only safe/idempotent operations with bounded policy; do not retry writes without an approved idempotency contract.
- Contract tests use isolated data and owner-approved test doubles/environments.

## 6. Database ownership and persistence

### Verified now

No Atlas deployment, database, collection, model, migration, access role, backup policy, or environment isolation was verified. FastAPI has no Mongo driver or database connection. Local browser storage in the frontend is demo state, not MongoDB persistence. The names `lbi_dev`, `lbi_test`, and `lbi_demo` are unverified.

### Proposed ownership rules (must be approved by actual owners)

- Identity/account records: shared-auth owner.
- Investor profiles/workflows/watchlists/applications and any approved virtual-simulation ledger: core Investor service, if the core/database owners accept these assignments.
- Business and financial source records, disclosure state, and authoritative calculation records: Lasya's Business Owner service.
- AI conversation/provider metadata, if persistence is needed: only after a named owner approves its collection, schema, retention/deletion policy, and least-privilege access. It must not duplicate Business Owner or core domain records.
- FastAPI: no direct MongoDB access by default; consume authorized owner APIs. Any exception requires explicit collection ownership and database-owner approval.

No shared collection writes, collection names, schemas, indexes, roles, or migrations should be assumed or created from this proposal.

## 7. Business financial authority and simulation integrity

- Lasya's Business Owner backend is the required authority for actual business financial source records, disclosure permissions, and authoritative calculations; the implementation and API contract remain blocked.
- FastAPI may explain or analyze authorized results but must not duplicate the authoritative financial calculation engine or fabricate missing values.
- Every financial response should carry approved source/provenance and reporting period/currency, plus freshness/completeness and calculation/retrieval timestamps where available. Missing, stale, incomplete or undisclosed data must be reported explicitly.
- Distinguish actual source-backed financial records, deterministic derived results, estimates, assumptions, and simulated paper-trading values. Never silently substitute one for another.
- Frontend fixtures in `src/data/financials.ts`, calculations in `src/lib/analytics.ts`, and the static FastAPI dashboard are demo-only and not usable as actual financial inputs.
- Stock-market-style BUY/SELL and wallet features remain virtual paper trading. They must not call broker/exchange execution APIs or enable real deposits/withdrawals. Use separate simulation identifiers, balances, orders, holdings, reports, labels, and data environment.
- Simulation pricing/instrument-data ownership and source (synthetic or otherwise) must be approved; no live market-data feed was verified.

## 8. AI service boundaries

### Proposed FastAPI role

FastAPI may provide private AI/analytical services that:

- accept only authenticated, authorized requests from the approved internal boundary;
- retrieve only allowlisted, typed data through owner-approved APIs;
- identify deterministic analysis versus AI-generated narrative;
- validate structured provider responses and citations against actual retrieved sources;
- return explicit limitations and missing/stale source-data status;
- enforce approved rate, token/cost, timeout and retry budgets.

It must not issue authentication tokens, bypass core authorization, accept client-supplied identity as authority, connect directly to Atlas by default, alter business/financial source records, approve investment applications, or execute real-money/securities actions.

No LBI AI provider, model, abstraction, prompt registry, retrieval, citation service, or AI test currently exists in the accessible source. Provider selection, secret-management path, data egress, model terms, budgets and monitoring require a provider owner and approval. Do not copy Dream Wave AI code or its credentials/authentication.

## 9. Frontend integration

### Verified now

The accessible Next.js candidate contains investor/business pages and demo investment/simulation interfaces. It has no verified live backend API client or Next.js API route in the inspected source; interactions use fixture imports and browser storage. Its team ownership/completeness is unconfirmed.

### Proposed integration

- Frontend calls the approved public Express API for core workflows and data.
- Frontend does not call private FastAPI AI/analytics endpoints directly.
- Express invokes FastAPI only over the approved private authenticated contract.
- Replace a demo flow only when its matching live API, auth contract, error/loading behavior and frontend contract are implemented and approved. Do not silently remove current demo behavior.
- Display source/provenance and actual-versus-simulated status; preserve precise financial representations at API boundaries.
- Suprajah must confirm the complete frontend repository and approve consumer request/response, authentication propagation, loading/error states, and simulation labels.

## 10. Error handling and observability

### Verified now

FastAPI already has structured request logging, `x-request-id` propagation, a generic unexpected-error handler and health endpoints. Its handler emits a generic 500 response; it has no downstream AI/provider or Business Owner error mapping. No production metrics/tracing/error-monitoring integration was verified.

### Proposed behavior

- Standardize error codes/envelopes across public and private contracts; preserve request IDs across service calls.
- Return explicit authentication/authorization, validation, not-found, conflict, rate-limit, timeout, dependency-unavailable, and internal-error categories as approved by owners.
- Do not leak credentials, tokens, stack traces, prompts, KYC material, or unnecessary financial/PII data in client responses or logs.
- Use bounded timeouts and retries for safe reads; writes require idempotency and must not be blindly retried.
- Distinguish provider failure from safe deterministic fallback. If no source-backed fallback is possible, return an explicit unavailable result rather than invented analysis.
- Define structured logs, metrics/traces, alerting/error monitoring, usage tracking, redaction, and retention. Keep the existing request logging/request-ID behavior when extending FastAPI.
- Readiness should reflect actual required dependency state; preserve the current 503/not-configured behavior until approved dependencies exist and are checked.

## 11. Security boundaries

1. Shared auth remains canonical; no duplicate identity issuer or role system.
2. Apply resource-level authorization before retrieval and before every sensitive operation.
3. Restrict FastAPI to private service-to-service access; use approved service identity, delegated context and TLS/network controls.
4. Give each service a least-privilege database role for only its approved collections. Prefer API calls over cross-service database reads/writes.
5. Store secrets in an owner-approved runtime secret manager; never in source, frontend bundles, logs, or documentation.
6. Validate request schemas, restrict tool/API operations to explicit allowlists, and filter sensitive fields.
7. Treat retrieved documents and user-provided content as untrusted data; protect against prompt injection and do not let model output select arbitrary tools or grant permissions.
8. Enforce investor-level isolation, rate limits, payload limits, concurrency controls, idempotency for sensitive writes, and audit trails.
9. Keep paper-trading data separate from actual financial/investment records and prohibit real-money or securities execution in this module.
10. Define retention, deletion, backup/recovery, and incident-response policies with the data/security owners before storing sensitive records.

These are target requirements. No complete implementation of these boundaries is currently verified.

## 12. Deployment architecture and environment separation

### Logical target topology (hosting/cloud vendor not selected)

```text
Public users
    -> Next.js frontend
    -> public ingress / Express core API
       -> shared authentication/security
       -> Business Owner APIs (authorized requests)
       -> private FastAPI AI/analytics API (when required)

Business Owner service -> its approved Atlas data ownership
Core service          -> its approved Atlas data ownership
FastAPI                -> owner APIs by default; no direct Atlas access
```

The public/private network design, hosting platform, regions, DNS, gateway/WAF, service mesh and deployment targets are not verified and must be selected by the service owners. The diagram does not imply these services currently communicate.

### Deployment proposal

- Deploy frontend, Express core, and FastAPI as separate runtime/deployment units with service-specific configuration, health/readiness and independent rollback.
- Keep FastAPI non-public and reachable only through the approved internal service boundary.
- Expose only the approved public API through the selected ingress/gateway; never expose database endpoints to browsers.
- Allow Atlas access only from owner-approved services/network identities and approved collections.
- Add per-service CI checks, contract validation, unit/integration/security tests, deployment approvals and rollback procedures after canonical source and CI owners are identified. No integrated deployment pipeline was verified.
- Do not assume Azure, Kubernetes, containers, or any particular hosting service from the current evidence.

### Environment separation

- Define separate development, test, staging/demo, and production configurations and identities.
- Confirm actual Atlas database/cluster names and environment mapping with the database owner. `lbi_dev`, `lbi_test`, and `lbi_demo` are not verified.
- Use isolated synthetic test/demo data; tests must not be capable of reaching production resources.
- Keep paper-trading data in its own approved simulation environment and label it consistently. Never seed production workflows with demo fixtures.
- Inject secrets per environment from an approved secret manager; do not commit `.env` values or reuse production credentials.
- Define schema/API migrations, compatibility checks, backup/recovery and rollback per owner before production deployment.

## 13. Owner decisions required before implementation

| Owner | Required decision/evidence |
|---|---|
| Srinu / core backend and security | Canonical populated Express/TypeScript repository and branch; shared-auth implementation and contracts; resource/service identity propagation; public API/error/security conventions; role for investor applications/reviews. |
| Lasya / Business Owner | Canonical service repository and branch; business/disclosure APIs; financial source/calculation/provenance/period/currency rules; service ownership and business-side review permissions. |
| Database owner | Actual Atlas project/environments, database and collection owners, per-service roles, isolation, migration/index, backup/recovery, retention and deletion policies. |
| Suprajah / frontend | Confirm canonical frontend source/ownership; approve public API consumer contracts, auth handling, error/loading behavior and actual-versus-simulated presentation. |
| Vijay Raju / Investor and AI | Confirm the local FastAPI shell's canonical repository path; prioritize investor features and paper-trading semantics; accept the proposed FastAPI boundary. |
| AI provider/platform owner | Identify an existing approved provider abstraction/service, provider/model, secret-management path, data-processing/egress rules, budgets, timeouts, retries and usage telemetry. |
| Simulation/pricing owner | Define virtual instrument universe, synthetic/approved price source, valuation conventions and separation from actual investments. |

## 14. Readiness decision and approval gate

| Readiness area | Status |
|---|---|
| Target hybrid architecture | **APPROVED FOR PLANNING** |
| Existing FastAPI shell and preservation path | **VERIFIED; preserve, not replace or move** |
| Canonical Express/core API | **BLOCKED — not located in accessible LBI repositories** |
| Shared authentication | **BLOCKED — canonical source/contract unavailable** |
| Business Owner/financial authority | **BLOCKED — canonical source/contract unavailable** |
| Atlas/database ownership | **BLOCKED — owner and deployment evidence unavailable** |
| Frontend contract and ownership | **UNCONFIRMED — demo candidate exists** |
| AI provider and API contracts | **BLOCKED — no integration or approved provider contract found** |
| Integrated deployment/environment separation | **PROPOSED ONLY — no deployed hybrid system verified** |
| Application implementation approval | **NOT GRANTED** |

This document is the final architecture proposal only. Do not create or alter services, APIs, contracts, collections, deployment resources, or frontend integration until the missing owner decisions are supplied and the user separately approves Step 9.

## 15. Evidence documents

- [LBI_COMPLETE_REPOSITORY_INVENTORY.md](./LBI_COMPLETE_REPOSITORY_INVENTORY.md)
- [LBI_SOURCE_CODE_INSPECTION_REPORT.md](./LBI_SOURCE_CODE_INSPECTION_REPORT.md)
- [LBI_PORTAL_FEATURE_MATRIX.md](./LBI_PORTAL_FEATURE_MATRIX.md)
- [LBI_DATABASE_OWNERSHIP_MAP.md](./LBI_DATABASE_OWNERSHIP_MAP.md)
- [LBI_AI_INTEGRATION_AUDIT.md](./LBI_AI_INTEGRATION_AUDIT.md)
- [LBI_INVESTOR_BACKEND_GAP_REPORT.md](./LBI_INVESTOR_BACKEND_GAP_REPORT.md)
- [LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md](./LBI_HYBRID_BACKEND_ARCHITECTURE_READINESS.md)
