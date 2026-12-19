# LBI Phase 1 Implementation Plan

**Date:** 2026-12-19  
**Milestone:** First safe read-only integration: authorized Business Owner financial data → preserved Investor FastAPI analysis → approved Core API response → Investor Frontend.  
**Current state:** **BLOCKED / NOT APPROVED FOR EXECUTION.** This plan is preparatory; no code, database, provider, branch, repository, dependency, or deployment changes are authorized.

## 1. Goal and smallest safe scope

Deliver one authenticated Investor Portal request for a permitted business financial summary, with verified source provenance and explicit limitations, returned through the approved public Core API. Reuse existing canonical services; preserve `capital-connect-investor/app/main.py`.

The initial slice should be read-only and narrowly scoped:

1. Use the existing canonical Core Backend; do not scaffold a replacement.
2. Validate identity and permissions through Srinu's existing shared-auth implementation.
3. Obtain only business and financial fields Lasya explicitly authorizes; Lasya's calculation engine remains authoritative.
4. Call the existing FastAPI service through a private, approved, versioned interface.
5. Produce a deterministic, source-backed summary in the initial milestone. Defer any external AI-provider call until provider ownership, data-egress policy and separate approval are established.
6. Return the approved response through the Core API to the confirmed Investor Frontend.
7. Test authorization, data accuracy, errors and provenance in an isolated non-production environment.

No exact route, request field, auth header, database name, or response schema is specified here. Those must come from owner-approved contracts.

## 2. Entry gates — all must pass before implementation

| Gate | Owner | Required evidence | Current status |
|---|---|---|---|
| Canonical Core Backend | Srinu | Accessible repository/branch/commit, existing Express entrypoint/modules, existing public API patterns. | **BLOCKED:** populated canonical source not identified. |
| Shared authentication | Srinu | Existing auth integration and approved principal/resource/service identity contract. | **BLOCKED:** no implementation or contract verified. |
| Business Owner data authority | Lasya | Canonical source/API, approved financial fields, disclosure check, authoritative calculations, provenance and error semantics. | **BLOCKED:** repository and contract unavailable. |
| FastAPI source ownership | Vijay Raju | Confirm local service is canonical and preserve existing source path; current route/middleware/test baseline. | **PARTIAL:** source exists locally; local files are not on inspected remote branches. |
| Frontend | Suprajah | Confirm canonical frontend and approve Investor Portal consumer behavior/API fields. | **BLOCKED:** candidate repo ownership and live contract unconfirmed. |
| Database/test environment | Database owner | If the Core/Business Owner services require persistence for reads, confirm safe non-production setup and read-only access. No DB changes are needed/planned for this slice. | **BLOCKED:** owner and environment configuration unavailable. |
| Internal API contract | Srinu and Vijay; Lasya approves data semantics | Versioned private Core-to-FastAPI contract, authenticated service boundary, bounded input/output and error mapping. | **BLOCKED:** no contract exists. |
| Project-owner implementation approval | Project owner | Explicit written approval naming repo/branch, approved scope, test environment, and change boundaries. | **NOT GRANTED.** |

If any gate remains blocked, stop. Do not create mock production contracts, substitute demo numbers, or add a new service.

## 3. Proposed request flow

The exact data-fetch pattern is an owner decision. Select and approve **one** pattern before coding:

**Preferred first-slice option, subject to owner approval:** Core authenticates the user, obtains the field-authorized response from the Business Owner service, and passes only the minimized authorized facts and provenance to FastAPI over a private authenticated contract. FastAPI returns deterministic analysis/summary with source references. Core returns the response to the browser.

```text
Investor Frontend
    -> existing public Core API
       -> Srinu's shared auth + investor/resource authorization
       -> Lasya's authorized Business Owner API (source facts/calculation/provenance)
       -> existing FastAPI over an approved private contract
          -> deterministic, source-backed summary; no DB/provider access by default
    <- approved public response with source, period, currency, freshness and limitations
```

If Lasya or Srinu requires FastAPI to call the Business Owner API directly with a delegated principal context, they must approve the alternative and its service identity/authorization design. Do not implement both patterns.

## 4. Work breakdown

### Task 1 — Baseline and source map

- **Responsible:** Vijay Raju; Srinu and Lasya confirm their own modules.
- **Dependencies:** Repository/access gates above.
- **Existing source to reuse:** Existing FastAPI `main.py`, `requirements.txt`, `tests/test_main.py`; canonical Core and Business Owner modules once supplied.
- **Deliverable:** Read-only endpoint/module map, current branch/commit and tests/build instructions for each participating service.
- **Acceptance:** Source identity and owners are confirmed; existing behavior and test commands are recorded; no source files are moved or overwritten.
- **Blocker:** Core and Business Owner sources remain inaccessible.
- **Approval:** Owners confirm inventory; user approves implementation gate separately.

### Task 2 — Approve contracts and authorization flow

- **Responsible:** Srinu (auth/Core), Lasya (Business Owner data), Vijay (FastAPI), Suprajah (frontend).
- **Dependencies:** Task 1.
- **Existing source to reuse:** Existing auth/API conventions from canonical services; FastAPI request ID and error behavior.
- **Deliverable:** Owner-approved public and private request/response schemas, auth/delegation, provenance, error, timeout/retry and request-ID behavior.
- **Acceptance:** Contracts specify minimum allowed fields, identity source, data authorization point, monetary representation/currency/reporting period, missing/stale behavior, and no fabricated fallback.
- **Blocker:** No source contracts exist; required API contract map is missing.
- **Approval:** All named service owners approve the schemas; user explicitly approves the specific slice before implementation.

### Task 3 — Implement the authorized read path

- **Responsible:** Core API owner (Srinu) for orchestration; Lasya for the Business Owner service/API if changes are required.
- **Dependencies:** Tasks 1-2, database-owner approval if any persistence configuration is touched.
- **Existing source to reuse:** Canonical Core/Business Owner services; do not invent or duplicate a data repository.
- **Deliverable:** Core obtains one authorized financial summary from Lasya's existing service, with source metadata.
- **Acceptance:** Unauthorized business/field access is denied; values and provenance match the authoritative service; missing/stale/incomplete data is explicit; no direct frontend-to-DB access.
- **Blocker:** Core/BOW repository, auth and financial API contract.
- **Approval:** Srinu and Lasya approve the integration; separate user approval before code/database changes.

### Task 4 — Extend the preserved FastAPI service through the approved internal contract

- **Responsible:** Vijay Raju.
- **Dependencies:** Tasks 1-3 and private service-auth/schema approval.
- **Existing source to reuse:** `capital-connect-investor/app/main.py`, middleware, request-ID propagation, structured logging, error handling, health routes and test layout.
- **Deliverable:** A narrowly scoped internal analysis operation added to the existing FastAPI app; no new FastAPI application or direct Atlas connection.
- **Acceptance:** Private caller is authenticated; input is validated; response is deterministic and source-backed with attribution, currency/period/status and limitations; existing routes/health behavior remain compatible.
- **Blocker:** No internal endpoint contract, auth context, or canonical service ownership confirmation.
- **Approval:** Vijay and Srinu approve; Lasya approves source/provenance behavior; user approves before the route is implemented.

### Task 5 — Return the sourced result through the Core API and frontend

- **Responsible:** Srinu (Core API), Suprajah (frontend); Vijay and Lasya review response meaning.
- **Dependencies:** Tasks 2-4 and confirmed frontend ownership.
- **Existing source to reuse:** Existing Core API patterns and confirmed Investor Portal page/components; current candidate demo page only as UX reference.
- **Deliverable:** One Investor Portal read-only flow consuming the approved public Core API and presenting source, reporting period/currency, data status and limitations.
- **Acceptance:** Browser never calls private FastAPI; loading/error/denied states follow contract; demo data is not shown as actual; output is not labeled AI-generated unless an approved model actually generated it.
- **Blocker:** Frontend owner/API contract and live API are unverified.
- **Approval:** Suprajah and service owners approve UI/contract; user approves frontend code changes.

### Task 6 — Test and evidence the slice

- **Responsible:** Each service owner for its tests; Srinu coordinates authorization/security; Suprajah validates browser flow.
- **Dependencies:** Tasks 1-5 and isolated non-production configuration.
- **Existing source to reuse:** Existing FastAPI shell tests; canonical service test harnesses once identified.
- **Deliverable:** Unit/contract/integration evidence for allowed and denied access, source-data accuracy, request-ID/error propagation, timeout/unavailable response, and frontend presentation.
- **Acceptance:** Tests prove resource authorization and data provenance; monetary values are not altered or silently estimated; no cross-investor data leaks; test results are executed and reported accurately; no production writes occur.
- **Blocker:** No integrated services/contracts/test environment currently exist.
- **Approval:** Service/data owners approve test plan and environment; user approves any test that writes persistent data.

## 5. Explicit non-goals

- No new Express, authentication, database, provider, or frontend service.
- No edits to existing routes until owners approve contracts and the project owner approves the slice.
- No database schema, collection, index, migration, seed, or record changes.
- No dependency upgrades, branch changes, commits, pushes, or production deployment.
- No external paid AI calls in the deterministic first slice.
- No real-money investment, deposit/withdrawal, securities execution, or mixing paper-trading data with actual financial records.
- No use of frontend fixtures or static `GET /investor/dashboard` values as actual financial facts.

## 6. Phase 1 completion gate

The milestone is complete only when all required owner approvals are written, the integrated request is authorized end to end, the result matches Lasya's approved source/calculation and carries provenance, the frontend uses only the public Core API, and security/error/data-accuracy tests pass in an approved isolated environment.

At present, the prerequisite repositories, contracts and owner approvals are missing. This plan is **not ready to execute**. Wait for explicit written project-owner approval before any implementation.
