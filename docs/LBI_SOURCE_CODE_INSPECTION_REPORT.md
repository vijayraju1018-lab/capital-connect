# LBI Source Code Inspection Report

**Inspection snapshot:** 2026-12-19  
**Purpose:** Step 2 read-only inspection of accessible LBI repositories.  
**Implementation status:** No application code was changed. This report does not authorize implementation.

## 1. Repository and branch scope

| Workstream | Repository and branch inspected | Snapshot | Result |
|---|---|---|---|
| Core backend, authentication, admin, security (Thirumala Srinivas) | `thirumalasrinivas9573-cell/LBI`, `main`, `backend-node.js`, `frontend-uiux` | All three branches resolve to `2217403ce9e4821676d38d477f3e4a9ccd05c6fc`; each accessible tree contains only `.gitattributes`. | **BLOCKED:** no backend source, package manifest, auth code, or tests to inspect. |
| Business Owner backend (Lasya) | Canonical repository and branch not identified. | No repository could be reliably matched to Lasya. The `lasya-backend` branch in `vijayraju1018-lab/capital-connect` is only the README-only initial commit. | **BLOCKED:** repository URL/owner, branch, and read access are required. |
| Investor backend (Vijay Raju) | Local checkout of `vijayraju1018-lab/capital-connect`, `vijay-backend` | HEAD `16940bbfe04cd393d10d65b41c64e7b0039f40bc`. Local working tree already contained modified/untracked files at inspection. | FastAPI scaffold source is available; no Express implementation is present in this checkout. |
| Frontend candidate (assignment to Suprajah unconfirmed) | Private `vijayraju1018-lab/local-business-investor`, `main` | `e0da697f1b78c0a63e0f99741399bbd6a445fff1`. | Source is readable, but Suprajah's ownership confirmation and whether this is the complete canonical team frontend remain **BLOCKED**. |

The local `capital-connect` working tree had a modified `README.md` and pre-existing untracked files, including `Investor validation`. The latter was not opened, altered, moved, or integrated. The frontend repository is not locally cloned, so its uncommitted changes could not be inspected.

## 2. Actual source trees

### 2.1 FastAPI investor backend

Repository: `vijayraju1018-lab/capital-connect`, local branch `vijay-backend`.

```text
capital-connect-investor/
|-- requirements.txt
`-- app/
    |-- main.py
    `-- tests/
        `-- test_main.py
```

These are the only Python source files found in the service tree. The implementation is a minimal FastAPI shell, not a complete investor backend.

### 2.2 Express/TypeScript core backend

Repository: `thirumalasrinivas9573-cell/LBI`, branches `main`, `backend-node.js`, and `frontend-uiux`.

```text
LBI/
`-- .gitattributes
```

No `package.json`, TypeScript configuration, server entrypoint, routes, controllers, services, models, middleware, auth modules, database code, or tests exist in the accessible branch trees. This only describes the accessible public repository; it does not establish that no separate private/canonical implementation exists.

### 2.3 Business Owner backend

**BLOCKED.** No canonical Lasya repository/source tree was available. No Business Owner API, financial calculation engine, disclosure service, or database model can be verified from this workstream.

### 2.4 Frontend candidate

Repository: `vijayraju1018-lab/local-business-investor`, branch `main`.

Observed route structure:

```text
app/
|-- about/page.tsx
|-- admin/page.tsx
|-- admin/expansions/page.tsx
|-- admin/investments/page.tsx
|-- business/[id]/page.tsx
|-- business-dashboard/page.tsx
|-- businesses/page.tsx
|-- businesses/[id]/page.tsx
|-- dashboard/page.tsx
|-- dashboard/investor/page.tsx
|-- dashboard/owner/page.tsx
|-- districts/page.tsx
|-- documents/page.tsx
|-- expansion/page.tsx
|-- expansion/[id]/page.tsx
|-- expansion/create/page.tsx
|-- expansion/my-plans/page.tsx
|-- explore/page.tsx
|-- how-it-works/page.tsx
|-- investments/page.tsx
|-- investments/[businessId]/page.tsx
|-- investments/alerts/page.tsx
|-- investments/auto-invest/page.tsx
|-- investments/calculator/page.tsx
|-- investments/compare/page.tsx
|-- investments/distributions/page.tsx
|-- investments/diversification/page.tsx
|-- investments/exit/page.tsx
|-- investments/explore/page.tsx
|-- investments/goals/page.tsx
|-- investments/history/page.tsx
|-- investments/portfolio/page.tsx
|-- investments/reinvest/page.tsx
|-- investments/tax/page.tsx
|-- investor-dashboard/page.tsx
|-- login/page.tsx
|-- matching/page.tsx
|-- notifications/page.tsx
|-- page.tsx
|-- profile/page.tsx
|-- register/page.tsx
|-- trading/page.tsx
|-- globals.css
`-- layout.tsx

src/
|-- components/
|   |-- admin-expansion-review.tsx
|   |-- analytics-charts.tsx
|   |-- business-card.tsx
|   |-- business-detail-view.tsx
|   |-- business-expansion-profile.tsx
|   |-- business-investment-actions.tsx
|   |-- demo-auth-form.tsx
|   |-- demo-environment.tsx
|   |-- demo-role-gate.tsx
|   |-- document-centre.tsx
|   |-- expansion-discovery.tsx
|   |-- expansion-growth-simulator.tsx
|   |-- expansion-plan-card.tsx
|   |-- expansion-plan-detail.tsx
|   |-- expansion-plan-form.tsx
|   |-- investment-platform.tsx
|   |-- owner-expansion-plans.tsx
|   |-- site-footer.tsx
|   |-- site-header.tsx
|   `-- verification-timeline.tsx
|-- data/
|   |-- activities.ts
|   |-- businesses.ts
|   |-- demoAccounts.ts
|   |-- districts.ts
|   |-- documents.ts
|   |-- enquiries.ts
|   |-- expansionPlans.ts
|   |-- financials.ts
|   |-- investmentAlerts.ts
|   |-- investmentGoals.ts
|   |-- investmentPortfolio.ts
|   |-- investmentReturns.ts
|   |-- investmentTransactions.ts
|   |-- investments.ts
|   |-- investors.ts
|   |-- owners.ts
|   |-- tradingBusinesses.ts
|   |-- tradingPrices.ts
|   |-- transactions.ts
|   `-- types.ts
`-- lib/
    |-- analytics.ts
    |-- demo-storage.ts
    |-- expansion.ts
    |-- format.ts
    |-- investment-storage.ts
    `-- matching.ts
```

The top-level frontend manifest is `package.json`; it defines Next.js/React/TypeScript, Tailwind, Recharts, and `dev`, `build`, `start`, and `typecheck` scripts. It has no test script. The inspected root listing contains no README or `docs/` directory. No `app/api` route tree or API-client module was present in the listed `app/`, `src/components/`, `src/data/`, or `src/lib/` source.

## 3. Backend entrypoints, routes, and request flow

### 3.1 FastAPI

Entrypoint: `capital-connect-investor/app/main.py`.

`main.py` creates one `FastAPI` application and defines JSON structured request logging middleware, `x-request-id` propagation, and a generic unexpected-exception handler. The middleware reuses an incoming `x-request-id` or generates a UUID and returns it in the response header. The generic handler returns HTTP 500 with `success: false`, `INTERNAL_SERVER_ERROR`, a generic message, and the request ID.

| Method and path | Observed behavior | Authentication |
|---|---|---|
| `GET /` | Returns service name and `"Running"` status. | No auth dependency or auth middleware is present in the inspected source. |
| `GET /investor/dashboard` | Returns a welcome message and hard-coded counts (`total_businesses: 100`, `saved_businesses: 0`, `active_proposals: 0`). | No auth dependency or auth middleware is present in the inspected source. |
| `GET /health/live` | Returns `{"status":"alive"}`. | No auth dependency. |
| `GET /health/ready` | Returns HTTP 503 with `status: "not_ready"` and database/authentication dependencies set to `"not_configured"`. | No auth dependency. |

Observed response examples:

```json
GET /health/live
{"status":"alive"}
```

```json
GET /health/ready
HTTP 503
{"status":"not_ready","dependencies":{"database":"not_configured","authentication":"not_configured"}}
```

```json
GET /investor/dashboard
{"message":"Welcome to Investor Dashboard","total_businesses":100,"saved_businesses":0,"active_proposals":0}
```

There are no request-body schemas, business APIs, AI endpoints, pagination contracts, or versioned service contracts in this FastAPI source.

### 3.2 Express/TypeScript and Business Owner services

**BLOCKED.** No accessible source exists from which to identify entrypoints, routes, controllers, middleware, API schemas, database interactions, or tests. Do not treat the FastAPI scaffold or the unrelated Dream Wave service as replacements.

### 3.3 Observed frontend flow

The Next.js pages render data imported from `src/data/*` and call browser-side helpers in `src/lib/*`. User actions update React state and/or browser `localStorage`/`sessionStorage`; the inspected flows do not call an HTTP backend. Route wrappers mostly select a client component/mode or redirect to another frontend route. This is a local demonstration flow, not an API contract.

## 4. Existing frontend portals and investor features

The candidate frontend presents public discovery plus investor, owner, and admin demo workspaces. All findings below refer to `vijayraju1018-lab/local-business-investor@main`; the team ownership assignment is unconfirmed.

| Portal/feature | Actual files | Observed responsibility and status |
|---|---|---|
| Public discovery and dashboard | `app/page.tsx`, `app/businesses/page.tsx`, `app/business/[id]/page.tsx`, `app/businesses/[id]/page.tsx`, `app/districts/page.tsx`, `app/dashboard/page.tsx`, `src/components/business-card.tsx`, `src/components/business-detail-view.tsx`, `src/lib/analytics.ts` | Marketplace, filters, profile details, district views, and charts use static fictional fixtures and client-side calculations. |
| Investor matching and saved businesses | `app/matching/page.tsx`, `src/lib/matching.ts`, `src/lib/demo-storage.ts`, `src/data/investors.ts`, `src/data/businesses.ts` | Match scores are calculated in the frontend from sample industry, budget, district, and funding-purpose preferences. Saved businesses are browser-local. This is not a verified investor recommendation service. |
| Investor dashboard and virtual portfolio/trading | `app/dashboard/investor/page.tsx`, `app/investments/page.tsx`, `app/investments/[businessId]/page.tsx`, `app/investments/portfolio/page.tsx`, `app/trading/page.tsx`, nested `app/investments/*/page.tsx`, `src/components/investment-platform.tsx`, `src/components/business-investment-actions.tsx`, `src/lib/investment-storage.ts` | A broad demo investment UI includes portfolio, trading, comparison, goals, alerts, simulated buying/selling, distributions, and transaction history. Balances, prices, units, transactions, and returns are explicitly labeled fictional; no real funds or transactions are processed. |
| Owner workspace | `app/dashboard/owner/page.tsx`, `app/documents/page.tsx`, `app/expansion/create/page.tsx`, `app/expansion/my-plans/page.tsx`, `src/components/document-centre.tsx`, `src/components/expansion-plan-form.tsx`, `src/components/owner-expansion-plans.tsx`, `src/components/analytics-charts.tsx` | Owner profile/funding previews, sample financial charts, document metadata, expansion plan drafting, and enquiry displays are local/demo behavior. The owner dashboard uses a fixed sample business (`lbi-021`). |
| Admin workspace | `app/admin/page.tsx`, `app/admin/investments/page.tsx`, `app/admin/expansions/page.tsx`, `src/components/admin-expansion-review.tsx`, `src/lib/demo-storage.ts` | Sample listing, document, investment, and expansion review controls are UI demonstrations. Expansion review changes are saved in the current browser and do not verify documents or perform administrative actions on a service. |
| Authentication/profile/navigation | `app/login/page.tsx`, `app/register/page.tsx`, `app/profile/page.tsx`, `src/components/demo-auth-form.tsx`, `src/components/demo-role-gate.tsx`, `src/components/site-header.tsx`, `src/data/demoAccounts.ts` | Login accepts predefined demo-account values; registration is only a preview. The role gate reads browser session state and redirects/renders client-side. It is not server-side authentication or authorization. |
| Documents and notifications | `src/components/document-centre.tsx`, `app/documents/page.tsx`, `app/notifications/page.tsx`, `src/data/documents.ts`, `src/data/activities.ts` | Documents are fictional metadata/sample previews; selecting a file does not upload it. Notifications are sample activity and page-local read state. |

No AI Investor Analyst, investor chat page, AI orchestration client, or AI provider integration was found in the inspected frontend tree.

## 5. Authentication, authorization, and data isolation

- **FastAPI:** `capital-connect-investor/app/main.py` has no authentication or authorization dependency. Readiness explicitly reports authentication as `not_configured`.
- **Express/shared auth:** **BLOCKED** because the accessible `thirumalasrinivas9573-cell/LBI` branches contain no auth source. Token issuer/audience, claims, roles, permissions, revocation, service identity, and error conventions cannot be verified.
- **Business Owner disclosure authorization:** **BLOCKED** because Lasya's canonical service and contract are unavailable.
- **Frontend demo gate:** `src/components/demo-role-gate.tsx`, `src/components/demo-auth-form.tsx`, and `src/data/demoAccounts.ts` use predefined client-side demo values and `sessionStorage`. Browser-side role checks can be changed by the browser user; they do not establish trusted identity or enforce resource permissions.
- **Browser storage:** `src/lib/demo-storage.ts` and `src/lib/investment-storage.ts` store demo sessions, watchlists, plans, enquiries, investment state, and statuses locally. These are not authenticated server records and do not provide investor-level isolation. `investment-storage.ts` uses a fixed demo investor identifier for generated investment transactions.

No verified identity propagation, shared-auth middleware integration point, delegated investor identity, disclosure check, or cross-investor isolation boundary exists in the accessible backend source.

## 6. MongoDB, financial authority, and external services

| Area | Inspection result |
|---|---|
| MongoDB / database | No MongoDB client, connection configuration, database model, ORM, or collection interaction was found in `capital-connect-investor/app/main.py`, its tests, or the accessible LBI branch trees. FastAPI readiness reports database `not_configured`. Database ownership and permissions remain **BLOCKED**. |
| Financial source of truth | No Business Owner financial API or authoritative calculation service is available to inspect. Do not use frontend figures as actual business financial data. |
| Frontend sample financials | `src/data/financials.ts` derives monthly values from static business fixture amounts and a fixed list of monthly factors; profit and growth are computed in JavaScript. `src/lib/analytics.ts` aggregates these fixtures and creates illustrative chart series. Financial values are marked sample/demo and are not an authoritative ledger or Business Owner calculation result. |
| Currency and precision | Frontend formatting uses INR (`src/lib/format.ts`); calculations use JavaScript `number`. No approved API financial representation, currency conversion policy, rounding convention, or reporting-period contract was identified. |
| Documents | `src/components/document-centre.tsx` displays sample metadata/previews; selected files remain local and are not uploaded or stored by a backend. |
| AI providers / other integrations | No OpenAI/Grok provider configuration, AI SDK/client, provider abstraction, or external business-service client was found in the accessible backend or frontend source trees. |

## 7. Tests and verification evidence

| Repository | Test source found | What the source tests cover | Execution status |
|---|---|---|---|
| Local FastAPI scaffold (`capital-connect`, `vijay-backend`) | `capital-connect-investor/app/tests/test_main.py` | Route registration, home response shape, static dashboard metrics, liveness response, and readiness response when dependencies are absent. | **Not run as part of this source-inspection step.** The tests do not cover auth, database, integration, or investor isolation. |
| Public `thirumalasrinivas9573-cell/LBI` candidate | None in the inspected branch trees. | No tests available to inspect. | **BLOCKED** with source. |
| Lasya Business Owner backend | Repository not identified. | **BLOCKED.** | **BLOCKED.** |
| Frontend candidate | No test files or test script were found in the inspected source listings/`package.json`. | `build` and `typecheck` scripts exist; no test execution was performed. | Not run. |

No build, integration, security, or runtime verification is claimed by this report.

## 8. Missing or blocked functionality

### Missing from the accessible FastAPI service tree

No corresponding source was found for:

- Shared-auth integration and authorization dependencies.
- Investor, business, portfolio, watchlist, and application domain services.
- MongoDB connection/models/migrations or another approved persistence adapter.
- Business Owner API client and disclosure-permission integration.
- AI Investor Agent routes, orchestration, typed tools, provider abstraction, citations, and response schemas.
- Production API contracts, integration tests, deployment configuration, or monitoring integration.

These are findings about the inspected tree, not approval to create those modules. Their placement and contracts require the canonical owners' source and decisions.

### Blocked by unavailable repositories/contracts

1. **Srinu:** canonical populated Express/auth/security repository URL, branch, and read access; token and service-auth contracts.
2. **Lasya:** canonical Business Owner repository and branch; business/financial APIs, disclosure rules, calculation authority, provenance, period/currency, and error/retry contracts.
3. **Database owner:** collection ownership, credentials/configuration boundaries, permissions, migration/index, backup, and retention decisions.
4. **Suprajah:** confirmation of the canonical frontend repository/branch and approved frontend API contract; provide any additional pages or source not in the accessible candidate.
5. **Vijay:** confirm whether the local FastAPI scaffold/branch is the canonical Investor Backend source for future work.

Until these are supplied, Express, Business Owner, authentication, MongoDB, hybrid API contracts, and frontend-to-live-backend integration remain **BLOCKED**. No endpoint, ownership, or data contract is inferred here.

## 9. Completion status and approval gate

| Area | Status |
|---|---|
| Local FastAPI source inspection | **INSPECTED — scaffold only** |
| Accessible LBI Express/auth candidate | **INSPECTED — source absent; implementation BLOCKED** |
| Business Owner backend | **BLOCKED — repository unavailable** |
| Frontend candidate | **INSPECTED — demo-oriented; canonical ownership/API contract unconfirmed** |
| AI Investor Agent | **NOT FOUND in inspected accessible source** |
| MongoDB and financial-authority integration | **BLOCKED / NOT PRESENT in inspected FastAPI source** |
| Application-code changes | **NONE** |

This completes the available Step 2 source inspection report. Stop here and wait for approval before Step 3 or any application-code changes.
