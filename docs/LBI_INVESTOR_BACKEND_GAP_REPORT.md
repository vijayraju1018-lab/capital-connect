# LBI Investor Backend Gap Report

**Audit date:** 2026-12-19  
**Scope:** Read-only gap analysis of the accessible Investor Backend and the related frontend candidate.  
**Investor Backend snapshot:** `vijayraju1018-lab/capital-connect`, local branch `vijay-backend`, HEAD `16940bbfe04cd393d10d65b41c64e7b0039f40bc`.  
**Frontend candidate snapshot:** `vijayraju1018-lab/local-business-investor`, branch `main`, commit `e0da697f1b78c0a63e0f99741399bbd6a445fff1`; Suprajah's ownership/completeness is unconfirmed.  
**Change policy:** No application code was changed. Preserve `capital-connect-investor/app/main.py`; this report does not authorize implementation.

## 1. Executive summary

The existing Investor Backend is a minimal FastAPI shell, not a feature-complete investor backend. Its only investor-domain route is a static dashboard placeholder. It has no investor, business, KYC, application, watchlist, portfolio, order, notification, report, or AI domain API; no database models or database connection; and no authentication integration.

The accessible frontend candidate has broad **demo** screens for private-business investment and simulated trading. Its pages use static fixture modules, React state, and browser storage; no backend API client or Next.js API route was found in the inspected source. The UI is not a verified production integration.

Neither module has a backend implementation or persistence today. The paper-trading screens are local simulations; they do not execute securities trades or move real money. Keep any future wallet, BUY/SELL, order, holdings, and P/L operations explicitly virtual and isolated from real financial records.

The canonical Express/core backend, shared authentication, Business Owner backend, database owner, provider owner, and approved frontend contract remain unavailable or unconfirmed. Owner assignments below distinguish target responsibility from verified implementation ownership.

## 2. Existing implementation and reusable source

### FastAPI service — preserve as-is

The actual service tree contains:

```text
capital-connect-investor/
|-- requirements.txt
`-- app/
    |-- main.py
    `-- tests/
        `-- test_main.py
```

`capital-connect-investor/app/main.py` defines:

- `GET /` — service-name response.
- `GET /investor/dashboard` — static counts (`total_businesses: 100`, `saved_businesses: 0`, `active_proposals: 0`); not backed by a business or investor source.
- `GET /health/live` — liveness response.
- `GET /health/ready` — returns HTTP 503 with database and authentication marked `not_configured`.
- Structured request logging, `x-request-id` propagation, and a generic unexpected-exception response handler.

The service has no domain route modules, database access layer, database models, authentication middleware, or feature schemas. `requirements.txt` contains FastAPI/Uvicorn and runtime dependencies, but no MongoDB driver or AI provider SDK.

`capital-connect-investor/app/tests/test_main.py` has five tests for the shell routes/responses. These tests do not verify any listed investor feature, security boundary, integration, or persistence. No frontend tests or frontend test script were found in the inspected candidate.

**Reusable implementation:** retain the existing FastAPI app, request-ID behavior, structured request logging, error envelope, health endpoints, and route tests as service plumbing. Do not treat its static dashboard values as reusable investor data or financial calculations. The current FastAPI implementation has not been replaced or recreated.

### Frontend candidate — demo UI and fixtures, not a backend contract

Relevant source files in `local-business-investor@main` include:

- Private-business investment: `app/businesses/page.tsx`, `app/businesses/[id]/page.tsx`, `app/business/[id]/page.tsx`, `app/matching/page.tsx`, `app/investments/*/page.tsx`, `app/investments/alerts/page.tsx`, `app/investments/compare/page.tsx`, `app/investments/history/page.tsx`, `app/investments/portfolio/page.tsx`, `app/notifications/page.tsx`.
- Trading and simulation: `app/trading/page.tsx`, `src/components/investment-platform.tsx`, `src/components/business-investment-actions.tsx`, `src/lib/investment-storage.ts`.
- Supporting fixtures/helpers: `src/data/businesses.ts`, `src/data/investors.ts`, `src/data/financials.ts`, `src/data/investmentAlerts.ts`, `src/data/investmentPortfolio.ts`, `src/data/investmentReturns.ts`, `src/data/investmentTransactions.ts`, `src/data/tradingBusinesses.ts`, `src/data/tradingPrices.ts`, `src/lib/demo-storage.ts`, `src/lib/analytics.ts`, `src/lib/matching.ts`.
- Demo identity and document UI: `src/components/demo-auth-form.tsx`, `src/components/demo-role-gate.tsx`, `src/components/document-centre.tsx`, `src/components/verification-timeline.tsx`, `src/data/demoAccounts.ts`.

The pages and helpers display sample data and mutate browser state. They are useful as UX references only; they do not establish live API schemas, trusted authentication, durable records, or authoritative financial behavior. The frontend repository is a candidate, not confirmed as the complete Suprajah-owned frontend.

### Common backend/API/database/test finding

The only available API routes are the four FastAPI routes listed above. There are **no feature-specific APIs or database models** for either module. No MongoDB connection/configuration or database driver is present in the service. In the tables below, “none” means none was found in the accessible service; the five shell tests are not feature tests.

## 3. Module A — Private Business Investment

| Feature | Existing source files / frontend integration | Existing API, DB model, tests | Missing implementation and integration dependencies | Responsible owner |
|---|---|---|---|---|
| Investor profile | Demo screens/data: `app/profile/page.tsx`, `app/login/page.tsx`, `src/data/investors.ts`, `src/data/demoAccounts.ts`, `src/components/demo-auth-form.tsx`. Uses demo account/session state. | No profile or identity API; no investor persistence model; no profile tests. Only the FastAPI shell tests exist. | Canonical shared authentication and trusted investor identity; profile read/update contract; server-side validation, authorization, persistence, audit, and investor isolation. | Vijay Raju: investor requirements. Srinu: shared auth/core API boundary. Canonical service owner and contract are unconfirmed. |
| KYC | No investor KYC flow or investor evidence submission was found. `src/components/verification-timeline.tsx`, `app/dashboard/owner/page.tsx`, and `app/admin/page.tsx` show demo **business-owner** verification/review states, not verified investor KYC. | No investor KYC API, evidence model, decision model, or KYC tests. | Identify the canonical compliance/KYC owner and requirements; approved evidence capture/storage, privacy/retention, reviewer permissions, state transitions, decision history, and auth integration. Do not infer investor KYC from business verification UI. | Investor KYC owner is **unassigned/unverified**. Srinu owns shared auth/security; a designated compliance owner is required. |
| Business discovery | Demo listing/search pages: `app/businesses/page.tsx`, `app/explore/page.tsx`, `app/businesses/[id]/page.tsx`, `src/components/business-card.tsx`, `src/data/businesses.ts`, `src/data/districts.ts`. Uses fixtures and client-side filtering. | No business discovery API or persistence model; no feature tests. | Authorized business search/list/detail contracts, pagination/filtering, publication and disclosure policy, field-level access, source freshness, and client integration. Business Owner source is unavailable. | Lasya: authoritative business records/disclosure. Core API owner (Srinu's team target) for public/core endpoints; exact ownership remains unconfirmed. |
| Business research | `src/components/business-detail-view.tsx`, `src/data/businesses.ts`, `src/data/financials.ts`, `src/data/documents.ts`; static descriptions and sample financial/document data. | No research/retrieval API, source model, or research tests. | Authorized business and document retrieval, source attribution, reporting periods/currency/provenance, stale/missing-data handling, and safe research workflow. No sample values may be represented as actuals. | Lasya: source records and financial authority. Vijay: investor research requirements. Core API and disclosure contracts are blocked. |
| Financial disclosures | Demo document and detail surfaces: `app/documents/page.tsx`, `src/components/document-centre.tsx`, `src/data/documents.ts`, `src/components/business-detail-view.tsx`. No live upload/retrieval flow was found. | No disclosure API, document/permission model, or tests. | Lasya-approved disclosure rules and source API; secure document storage/access, per-investor/resource authorization, audit, retention, provenance/versioning, and approved financial representation. | Lasya: business financial/document source and disclosure rules. Srinu: shared auth/security integration. |
| Business comparison | Demo comparison surface: `app/investments/compare/page.tsx`, business detail/discovery pages, `src/data/businesses.ts`, `src/data/financials.ts`, `src/lib/analytics.ts`. Selection/calculation is frontend-side. | No comparison API or persisted comparison model; no comparison tests. | Owner-approved comparable metrics, like-period/currency validation, authoritative financial calculations, missing-data behavior, source references, and an approved response contract. | Lasya: authoritative metrics/calculations. Vijay: investor analysis requirements. Core API owner to be confirmed. |
| Watchlists and alerts | Saved-business helpers: `src/lib/demo-storage.ts`; sample alerts: `src/data/investmentAlerts.ts`; surfaces include `app/dashboard/investor/page.tsx` and `app/investments/alerts/page.tsx`. Stored/displayed in demo/browser state. | No investor-scoped watchlist or alert API/model; no tests. | Durable isolated watchlists; alert rules, event source, scheduler/deduplication, user preferences, delivery channels, retention, rate limits, and authorization. | Vijay: feature requirements. Core investor API owner for persistence/workflows; event/notification owner is unconfirmed. |
| Investment applications | `src/components/business-detail-view.tsx` has demo enquiry/contact behavior; `src/components/business-investment-actions.tsx` demonstrates simulated investment actions. Neither is an application lifecycle. | No application submission API, application model, or workflow tests. | Approved application contract/state machine, idempotent submission, investor/business authorization, review workflow, durable status history, notification behavior, and legal/financial boundaries. | Vijay: investor workflow requirements. Core API owner (Srinu's team target) and Lasya for business-side review/acceptance; source owners must confirm. |
| Application review and status | Demo admin controls in `app/admin/investments/page.tsx` and `app/admin/page.tsx` do not implement an investment-application review service. | No review/status API, application model, or review tests. | Server-enforced reviewer permissions, explicit status transitions, evidence/decision audit trail, concurrency controls, and owner-approved notifications/contracts. | Core/admin security owner (Srinu's team target); Lasya for business decision ownership. Specific application reviewer authority is unconfirmed. |
| Investment records | Demo transaction fixtures and helpers: `src/data/investmentTransactions.ts`, `src/lib/investment-storage.ts`, `app/investments/history/page.tsx`, `app/investments/portfolio/page.tsx`. Local state is simulated, not a ledger. | No investment-record API or backend ledger/model; no record tests. | Decide whether this is an application/commitment record or a separate simulation record. Define record ownership, immutable audit/history, idempotency, exact money representation, and strict separation from simulated data. | Vijay: requirements. Core investor domain owner/database owner must be confirmed. Lasya remains authoritative for business financial source records. |
| Investor reports | Demo charts/analytics: `src/components/investment-platform.tsx`, `src/lib/analytics.ts`, `src/data/investmentReturns.ts`, and dashboard/investment pages. No report export/generation flow was verified. | No report API, persistence/source snapshot model, or report tests. | Define report types, authorized input sources, reproducible calculation ownership, period/currency/provenance, source attribution, export permissions, retention, and audit. | Vijay: investor report requirements; Lasya: authoritative business financial data/calculations; AI/analytics service owner is not yet verified. |
| Notifications | Sample notifications/activity: `app/notifications/page.tsx`, `src/data/activities.ts`, `src/data/investmentAlerts.ts`; read state is demo/client-side. | No notification API, delivery worker, subscription model, or notification tests. | Authenticated preferences and durable delivery/status, event ownership, retries/deduplication, consent, delivery provider, templates, retention, and investor isolation. | Core investor API owner and notification-channel owner are unconfirmed; Vijay owns feature requirements. |
| AI Investor Analyst | No AI component, route, or client was found in the inspected frontend candidate. Existing AI planning docs describe future designs only. | No AI API, provider, prompt, retrieval, citation/conversation model, or AI tests. FastAPI has no AI route or provider dependency. | Requires approved provider/data-egress policy, Srinu auth/delegation, Lasya authorized source APIs and provenance, response/citation schemas, usage/security controls, and separate implementation approval. Do not use demo financial values as verified facts. | Vijay/FastAPI is the approved target for AI/analytics planning; Srinu owns auth boundary; Lasya owns financial authority; provider owner remains unknown. |

## 4. Module B — Stock-Market-Style Simulation

This module must remain a **paper-trading simulation**. The accessible UI is demo-only; nothing found establishes an actual stock exchange/broker integration. The dataset names refer to trading businesses/prices, and no verified exchange instrument master or market-data contract was found. Do not introduce real-money deposits/withdrawals or securities execution.

| Feature | Existing source files / frontend integration | Existing API, DB model, tests | Missing implementation and integration dependencies | Responsible owner |
|---|---|---|---|---|
| Market overview | `app/trading/page.tsx`, `src/data/tradingBusinesses.ts`, `src/data/tradingPrices.ts`, `src/components/investment-platform.tsx`. Static/demo values. | No market API, quote model, price feed, or tests. | Define simulation instrument universe, synthetic/approved price source, timestamp/freshness, market-hours behavior if applicable, and source/labeling policy. Do not imply live exchange quotes without a verified source. | Vijay: simulation requirements. Simulation/pricing-data owner is unconfirmed; core API owner is unconfirmed. |
| Instrument details | Trading surface is `app/trading/page.tsx`; no symbol-specific trading route (such as `app/trading/[symbol]/page.tsx`) or backend instrument resource was found. Business detail routes are not verified stock-instrument details. | No instrument-detail API/model/tests. | Define instrument identity, detail schema, price/history provenance, lifecycle, authorization, and API route only after product/data owner approval. | Vijay: feature requirements; core API and instrument/pricing owner unconfirmed. |
| Watchlists | Existing saved-business state in `src/lib/demo-storage.ts` and alerts data in `src/data/investmentAlerts.ts`; no separate exchange-instrument watchlist was verified. | No simulation-specific watchlist API/model/tests. | Separate virtual instrument watchlists from private-business saved lists; authenticated ownership, persistence, alert subscription, and isolation. | Core investor domain owner (unconfirmed); Vijay: requirements. |
| Virtual wallet | Sample portfolio data in `src/data/investmentPortfolio.ts`; demo state/action logic in `src/lib/investment-storage.ts` and `src/components/investment-platform.tsx`. Browser-side only. | No virtual-wallet API/model or wallet tests. | If server-backed simulation is approved: isolated virtual ledger, initial balance policy, exact arithmetic, concurrency protection, auditability, reset policy, and environment separation. Explicitly prohibit real deposits/withdrawals and linkage to actual money. | Vijay: simulation requirements. Core API and database owner must approve a virtual-only persistence boundary. |
| Simulated BUY/SELL | `src/components/business-investment-actions.tsx`, `src/components/investment-platform.tsx`, `src/lib/investment-storage.ts`; demo actions update local simulation state. | No order/trade API or server-side order model/tests. | Define virtual-only order semantics, price snapshot/timestamp, validation, idempotency, concurrency/insufficient-virtual-balance behavior, and simulated execution disclosures. No broker/exchange or real securities execution. | Vijay: feature requirements. Core API owner and simulation-pricing owner unconfirmed. |
| Order history | `src/data/investmentTransactions.ts`, `app/investments/history/page.tsx`, `src/lib/investment-storage.ts`; demo transaction history. | No order-history API/model/tests. | Durable, investor-isolated simulation history; immutable event/audit semantics, timestamps, status transitions, pagination, duplicate prevention, and no mixing with actual investment records. | Core investor API/database owner unconfirmed; Vijay: requirements. |
| Holdings | `src/data/investmentPortfolio.ts`, `app/investments/portfolio/page.tsx`, `src/components/investment-platform.tsx`; demo holdings. | No holdings API/model/tests. | Determine holdings only from virtual simulation orders; define aggregation and correction/replay behavior, instrument identity, pricing source, and separation from actual holdings. | Vijay: simulation requirements; core API owner/database owner unconfirmed. |
| Portfolio | `app/investments/portfolio/page.tsx`, `src/components/investment-platform.tsx`, `src/data/investmentPortfolio.ts`, `src/lib/investment-storage.ts`. Demo UI/data and local state. | No portfolio API or persistence model/tests. | Approved virtual portfolio schema, owner-scoped reads, pagination/history, consistency with simulated orders and holdings, and explicit simulation labeling. | Vijay: feature requirements; core API owner/database owner unconfirmed. |
| Simulated profit/loss | `src/data/investmentReturns.ts`, `src/lib/analytics.ts`, `src/components/investment-platform.tsx`; demo/client-side calculations. | No P/L API, valuation model, or calculation tests. | Specify deterministic virtual P/L rules, valuation price source/time, fees/slippage assumptions if any, currency/rounding, missing/stale-price behavior, and reproducibility. Never present simulation P/L as actual financial performance. | Vijay: simulation rules; pricing-data owner must be identified; core API owner unconfirmed. |
| Reports | Investment dashboard/chart pages and `src/lib/analytics.ts` provide demo summaries; no dedicated reports route or report-generation backend was found. | No simulation-report API, model, export, or tests. | Define virtual-only report schemas and source snapshots, calculations, period/price provenance, labels, access controls, retention/export, and no commingling with actual investor/business financial reports. | Vijay: requirements; simulation/analytics owner and core API owner must be confirmed. |

## 5. Owner and dependency boundary

| Dependency | Current status | Needed for |
|---|---|---|
| Canonical Express/TypeScript Investor/core service | **BLOCKED:** accessible public `thirumalasrinivas9573-cell/LBI` candidate branches contain only `.gitattributes`; no canonical populated Express source was identified. | Investor profile and workflow APIs, watchlists, applications, notifications, simulation persistence, public/core orchestration. |
| Shared authentication and authorization (Srinu) | **BLOCKED:** no canonical implementation or contract is present in the accessible FastAPI service. | Trusted investor identity, KYC/application permissions, profile/watchlist/order/portfolio isolation, service-to-service identity. |
| Business Owner service (Lasya) | **BLOCKED:** canonical repository and contracts unavailable. | Business discovery, authorized disclosures, business records, financial data, authoritative calculations, business-side application review. |
| MongoDB Atlas/database owner | **BLOCKED:** no connection, model, collection owner, environment mapping, or database contract is available. | Any durable investor or virtual-simulation state; isolation, schema/index ownership, test data, migrations, retention. |
| Frontend owner/API contract (Suprajah) | **UNCONFIRMED:** candidate repo is accessible but ownership/completeness and live API contract are not confirmed. | Request/response shapes, auth propagation, error/loading handling, demo/live switching, correct simulated-versus-real labels. |
| AI provider/platform owner | **BLOCKED:** no approved provider abstraction or provider contract found. | AI Investor Analyst only; credential management, model/provider, egress, budgets, timeouts, retries, and telemetry. |
| Simulation pricing/instrument-data owner | **UNCONFIRMED:** no approved source or synthetic pricing policy found. | Market overview, instrument details, BUY/SELL simulation, virtual valuation and P/L. |

The user-approved target architecture assigns core business APIs to Express/TypeScript and AI/analytics to the preserved FastAPI service. This is a planning target, not evidence that the services, contracts, authentication, or data owners are currently integrated. FastAPI should not directly own or write core investor records or business-owner collections without explicit ownership approval.

## 6. Status summary and safeguards

| Area | Finding |
|---|---|
| Private Business Investment backend | **NOT IMPLEMENTED in accessible FastAPI source.** UI/features in the candidate frontend are demo-only or absent. |
| Stock-market-style simulation backend | **NOT IMPLEMENTED in accessible FastAPI source.** Candidate UI has client-side virtual/demo behavior only. |
| Existing FastAPI functionality | **PRESENT as shell only:** request handling, health/readiness, and static dashboard placeholder. Preserve `app/main.py`. |
| Database and authentication | **BLOCKED / NOT CONFIGURED** in the accessible service. |
| Feature-specific tests | **NONE FOUND.** Existing five tests cover the FastAPI shell only; no frontend test script was found. |
| Real-money or securities execution | **NOT PRESENT and out of scope.** Any future paper-trading implementation must remain virtual and clearly labeled. |

No investment application, actual investment record, wallet balance, order, holding, profit/loss value, report, or notification should be considered authoritative based on the demo UI. Do not silently promote frontend storage or seeded data into production records.

## 7. Approval gate

This completes the available Step 7 gap analysis. No code, API, model, collection, or test was created or changed. Before Step 8, provide the canonical Express/auth source and owner-approved Business Owner, database, frontend, and simulation-data contracts. Stop here and wait for separate approval before implementation.
