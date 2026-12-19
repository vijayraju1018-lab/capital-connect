# Updated Investor Backend Master Prompt — Repository Audit

## 1. Scope and source

- **Prompt reviewed:** user-provided 913-line attachment titled “LBI – UPDATED MASTER IMPLEMENTATION PROMPT — Vijay Raju – Investor Portal Backend & Investor Intelligence.”
- **Prompt sections:** Sections 1–15, followed by final instruction.
- **Repository inspected:** `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect`
- **Branch:** `vijay-backend`
- **Active workspace:** `C:\Users\VIJAY RAJU\Downloads\CC.HWA` (different from the inspected repository).
- The prompt was supplied as a read-only conversation attachment and is not present at `docs\INVESTOR_BACKEND_MASTER_PROMPT.md` in the checked-out repository. This document audits the attachment content; it does not claim a repository master-prompt file was inspected or created.

## 2. Actual repository evidence

### Files found

- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\main.py`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\app\tests\test_main.py`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\capital-connect-investor\requirements.txt`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\README.md`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\HYBRID_BACKEND_INTEGRATION_AUDIT.md`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_READINESS_REPORT.md`
- `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation` — untracked, extensionless TypeScript/Zod schema artifact; profile validation only, not integrated.

### Present application behavior

The single discovered app is FastAPI at `capital-connect-investor\app\main.py`, with:

- `GET /`
- `GET /investor/dashboard` (static demo values)
- `GET /health/live`
- `GET /health/ready` (HTTP 503 while auth/database are unconfigured)
- Structured request logs, `x-request-id`, and a generic unexpected-error response handler.

Five tests in `capital-connect-investor\app\tests\test_main.py` cover route registration and direct handler outputs. They do not prove auth, data persistence, integration, financial integrity, order concurrency, or investor isolation.

### Missing from this checkout

- Express/TypeScript app entrypoint, `package.json`, `tsconfig.json`, routes/controllers/services, or Mongoose models.
- Common auth/JWT implementation, roles, permissions, sessions, KYC reviewer authorization.
- MongoDB connection/configuration, schemas, indexes, transaction helper, or verified database selectors.
- Business Owner APIs, financial calculation services, disclosure policies, or provenance contracts.
- Investor Market, synthetic instruments, quotes, virtual wallets, paper orders, ledger, portfolio, or transaction routes.
- AI/provider abstraction, OpenAI/Grok integrations, Investor AI Analyst, chat interface, or conversation store.
- Notification infrastructure, reports, or frontend API contracts.

Repository-local absence is not evidence that an implementation does not exist in another repository or service.

## 3. Architecture consistency and key gaps

| Master prompt statement | Repository evidence | Assessment |
|---|---|---|
| Existing Node/Express/TypeScript + FastAPI hybrid | FastAPI code exists; no Express/Node files found. | BLOCKED: locate the real Express repo/branch and confirm ownership; do not replace either technology or create a parallel app. |
| MongoDB Atlas/Mongoose with `lbi_dev`, `lbi_test`, `lbi_demo` | No database connection/model/config exists in this checkout. | BLOCKED: database owner must identify schemas, lifecycle, environment routing, transactions, and approved test URI. |
| Common JWT auth by Thirumala Srinivas | No auth code or contract in checkout. | BLOCKED: obtain actual shared middleware and identity/role contract; never duplicate auth. |
| Lasya owns business financial modules | No service/client/calculation implementation found. | BLOCKED: obtain versioned API, disclosure policy, authoritative calculations, and source metadata. |
| Suprajah owns frontend contracts | No frontend code/contracts found. | BLOCKED: obtain request/response, error, pagination, auth and demo-label conventions. |
| Existing OpenAI/Grok provider abstractions | No provider configuration/client/abstraction found. | BLOCKED: locate and reuse the owning implementation; do not add a competing provider layer. |
| Complete Investor Portal and Investor Market | Only a static dashboard handler exists. | NOT IMPLEMENTED in this checkout; verify other repos before planning replacements. |

## 4. Module and workflow completeness matrix

Status definitions: **IMPLEMENTED** requires verified feature logic and relevant tests; **PARTIALLY IMPLEMENTED** means a demo/scaffold or subset exists; **NOT IMPLEMENTED** means no feature evidence in this repository; **BLOCKED** means required owner contracts/configuration are missing; **NEEDS VERIFICATION** means the feature may be owned outside this checkout.

| Prompt module/workflow | Prompt requirements are specified? | Repository implementation evidence | Status | Missing / integration dependency |
|---|---|---|---|---|
| 1. Registration, authentication, profile | Yes: register/login/logout, email verify/reset, profile completion, token/session, roles/status; use common auth. | No auth/profile routes or model. `Investor validation` is a standalone Zod schema only. | BLOCKED | Thirumala's auth contract, identity/profile owner, database schema, lifecycle/verification contracts. |
| 2. KYC | Yes: personal/contact/address/PAN where appropriate, identity/address status, documents, review/rejection/resubmission/history. | No KYC code/storage/API. | BLOCKED | Authz, KYC process/provider, secure document storage, legal/privacy and retention. |
| 3. Dashboard | Yes: applications, watchlists, activity, portfolios/wallet, orders, notifications, AI summaries; real or labeled synthetic values. | One static `GET /investor/dashboard`; no stored records or upstream integration. | PARTIALLY IMPLEMENTED | Replace demo numbers only after actual data sources, investor ownership and separate simulation contracts are verified. |
| 4. Business discovery | Yes: name, industry, location, category, permitted revenue/business-size/status filters, pagination, sorting, optional history; approved listings only. | No discovery endpoints/index/service. | BLOCKED | Lasya APIs/disclosure permissions, Suprajah filters/pagination, privacy policy. |
| 5. Business details/research | Yes: business profile, operations, authorized financials, risks, opportunity, docs, disclosure and freshness dates. | No business detail or financial service. | BLOCKED | Lasya's authorized APIs, calculation engine, provenance, period/currency and field disclosure. |
| 6. Business comparison | Yes: industry/location/financial performance/assets/liabilities/projects/risks/terms/update; transparent missing data. | No comparison API/service. | BLOCKED | Authoritative source fields, reporting-period normalization, no zero substitution or manufactured ratios. |
| 7. Watchlists/alerts/notes | Yes: lists, businesses/instruments, notes, price alerts, disclosure/status alerts; investor-only ownership. | No routes/models/events. | BLOCKED | DB owner, auth/resource checks, quote/disclosure event sources, notification rules and retention. |
| 8. AI Investor Analyst | Yes: explanations, trends, comparisons, risks, watchlist/market insight; facts vs estimates; sources; deterministic fallback. | No provider, AI endpoint, retrieval, model, or tests. | BLOCKED | Provider abstraction, Business Owner data/citations, auth/disclosure, usage limits, prompt safety and fallback labeling. |
| Private business investment application lifecycle | Yes: draft/submit/review/clarification/accept/reject/withdraw; audit, reviewer, amount/currency, versions, duplicate-active prevention. | No application API/model. | BLOCKED | Lasya workflow, auth/reviewer scope, consent/agreement, idempotency, legal approval before investment record/settlement. |
| Investor Market / synthetic instruments | Yes: distinct simulated marketplace, synthetic designation, quote provenance, charts/categories/search; no false live-data labels. | No market or instrument code. | NEEDS VERIFICATION outside repo; NOT IMPLEMENTED here | Confirm existing market owner/source; synthetic quote generation/staleness and data-label contracts. |
| 9. Virtual wallet and ledger | Yes: initial/available/reserved/total balances, virtual ledger, credits/debits/reservations/release/proceeds/reconciliation; demo funds only for synthetic users. | No wallet/ledger. | NOT IMPLEMENTED | Approved DB owner, atomic transaction/concurrency support, exact money representation and virtual-user initialization policy. |
| 10. Simulated BUY | Yes: identity/permission, instrument/quote, available balance, limits, reserve, execution, holdings, transaction and confirmation; statuses/idempotency/stale quotes/concurrency. | No order/quote/trading code. | NOT IMPLEMENTED | Approved simulation execution model, quote source, limits, transactions and idempotency semantics. |
| 11. Simulated SELL | Yes: holding ownership/quantity, quote, reserve/lock, execution, holdings/wallet/transaction updates. | No order/holding code. | NOT IMPLEMENTED | Approved units reservation, execution/fill, average cost and concurrent sell semantics. |
| 12. Order history/trade ledger | Yes: history/detail/status/fill/price/fees/time/cancel/ledger; figures reconcile. | No order/trade ledger. | NOT IMPLEMENTED | Ledger schema/immutability, cancel/fill semantics, reconciliation rules. |
| 13. Investor portfolio | Yes: holdings, average cost, indicative simulated price, invested/current value, realized/unrealized P&L, allocation/history. | No portfolio/holding services. | NEEDS VERIFICATION outside repo; NOT IMPLEMENTED here | Define actual vs virtual portfolio separation and approved calculation rules. |
| 14. Virtual deposits/withdrawals | Yes: demo-only simulated funds, history; no real payment or bank data; real money disabled pending legal approval. | No virtual funds operation. | NOT IMPLEMENTED | Safe virtual-only commands, ledger rules, legal gates and labels. |
| 15. Investor reports | Yes: profile/KYC/applications/comparison/watchlists/paper-trading/wallet/orders/portfolio/AI reports; period/time/currency/source/disclaimer; appropriate export. | No report service or export. | BLOCKED | Existing export convention, data permissions, source snapshot, financial owner and retention. |
| Notifications | Yes: registration/KYC/application/disclosures/alerts/orders/reports; read/unread/history; reuse existing infra. | No notification provider or model. | BLOCKED | Existing notification service, event contracts, preference/retry/dedup/retention. |
| Database architecture and isolation | Yes: reuse models, ObjectIds, indexes, precise money, timestamps, validation, audit, transactions, safe migrations. | No DB code/config in repo. | BLOCKED | Database owner, actual models/connection, environment separation and transactions. |
| API architecture/documentation | Yes: versioned route groups suggested, schemas/auth/errors/pagination/audit/sample payloads, preserve conventions. | Four FastAPI routes only; suggested groups are not live. | PARTIALLY IMPLEMENTED | Locate Express/API gateway, approve service ownership and frontend contracts; document only verified schemas. |
| Security and permissions | Yes: investor-only, IDOR/data isolation, service-level ownership, KYC protection, duplicate prevention, rate limits, no mass assignment/error leakage, RBAC. | No auth/permission/data access layer. | BLOCKED | Shared auth/security, disclosure service, data owner and cross-investor tests. |
| Automated testing | Yes: investor/KYC/business/watchlist/application/notifications, wallet/order/concurrency/reconciliation/portfolio and security cases in `lbi_test`. | Five basic FastAPI scaffold tests only. | PARTIALLY IMPLEMENTED | Approved test DB contract, backend test harness, service contracts, auth and transaction tests. |
| Deliverables/acceptance/legal boundary | Yes: audit, architecture, DB/API docs, full features/security/test/frontend reports; legal limits and no false signature assumptions. | Existing planning/audit docs; no feature acceptance evidence. | PARTIALLY IMPLEMENTED as documentation only | Complete owner-approved architecture, lawful operation review, verified functionality and tests. |

## 5. Completeness assessment of the prompt

### Substantially specified

- Separates private business investment from simulated market experience and requires different storage/API/UI/business logic.
- Defines KYC statuses/reviewer boundary, application statuses/lifecycle, wallet/order statuses and workflows.
- Gives suggested API group names and asks each API to have schema/auth/permission/validation/error/pagination/audit definitions.
- Requires database reuse/audit, environment separation, indexes, exact money representation, timestamps, transactions and non-destructive migrations.
- Requires role/resource authorization, investor isolation, IDOR prevention, secure KYC docs, idempotency, concurrency tests and audit logs.
- Defines team responsibilities for Thirumala Srinivas, Lasya, Suprajah, and the Investor Backend owner.
- Specifies a 13-phase order, acceptance criteria, documentation/test deliverables, and legal boundaries.

### Decisions/contracts still missing before implementation

- Actual location, version, status and route ownership of Express, FastAPI, gateway, auth, database, Business Owner, provider, and frontend services.
- Exact identity claims/roles/scopes, auth propagation and error conventions.
- Actual Mongoose models/indexes, DB lifecycle, transaction/replica support, environment variable names, safe `lbi_test` URI and fixtures.
- Business Owner API paths/schemas, disclosure policy, service auth, financial source precedence, periods, currency conversion, rounding and data freshness.
- Exact frontend request/response schemas and error/pagination behavior.
- AI provider abstraction/model and safe data egress, structured output, conversation persistence/retention, deterministic fallback marker and prompt versioning.
- Synthetic instrument generation/source, quote age/freshness, execution simulation, market hours (if any), fees, partial-fill/cancel behavior and reproducible price history.
- Wallet funding eligibility and balance initialization for synthetic-demo vs real investors, deposit/withdraw simulation semantics and reconciliation formula.
- Canonical portfolio valuation, realized/unrealized P&L and average purchase cost rules.
- Rate limits, timeout/retry budgets, idempotency retention, observability/alert thresholds, backup/restore, CI/CD, deployment and rollback policies.
- KYC/PAN necessity, processor, consent/legal basis, data residency, retention/deletion and incident response approval.
- Exact regulatory approval gates and qualified legal review before any real-money or securities-related activity.

These are not permission to invent contracts; obtain decisions from the named owners and legal/security reviewers.

## 6. Standalone Investor validation artifact

- Path: `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\Investor validation`
- Untracked, extensionless TypeScript/Zod schema for investor profile inputs.
- It is not a complete Express app, route, controller, model, or production-ready backend module; Zod is not evidenced in a repository Node manifest because no such manifest exists.
- Preserve it. Any later integration requires approval, a verified TypeScript project, dependency declaration, agreed profile contract, and schema tests. Never use it to authenticate/authorize investor identity.

## 7. Corrected implementation roadmap and gates

The updated prompt's order should be used once external dependencies are resolved:

1. **Audit:** locate actual Express/Auth/DB/Business Owner/AI/frontend projects; record current routes, models and tests; confirm ownership. No code until this is done.
2. **Architecture/contracts:** agree two experiences, service boundaries, API schemas, data authority, identity propagation, environments, and error/retry/timeouts.
3. **Registration/profile/KYC:** only after shared auth, DB and KYC/privacy approval.
4. **Discovery/research/comparison:** only after Business Owner disclosure and financial contracts.
5. **Watchlists/notes/alerts:** after data isolation, persistence, alert sources and notification contracts.
6. **Private investment applications:** separate from simulated orders; owner-approved lifecycle, reviewer rules, audit/idempotency and legal boundary.
7. **AI Analyst:** reuse existing provider; retrieve only authorized evidence; use deterministic financial services; test citation and injection boundaries.
8. **Virtual wallet/ledger:** separate environment and schema rules; only virtual balances; atomic ledgered operations.
9. **Synthetic market/BUY/SELL:** approved synthetic quotes/execution contract, stale quote/idempotency/concurrency controls.
10. **Portfolio/holdings/performance:** reconcile to trade/wallet ledger under approved calculation definitions.
11. **Virtual history/reports:** immutable source references, clear simulation labels, period/currency.
12. **Notifications/frontend:** consume approved contracts; no guessed payloads.
13. **Security/tests/reconciliation/docs:** cross-investor, transaction, IDOR, lbi_test isolation, load/security and operational validation.

Each phase requires code review, actual tests, and owner sign-off before the next dependent phase. Tests may use only `lbi_test`, and no `lbi_dev`/`lbi_demo` data may be modified by automated tests.

## 8. Test and acceptance evidence

The previously recorded five passing FastAPI tests only verify scaffold behavior. They do not fulfill the updated prompt's registration, KYC, application, trading, ledger, reconciliation, auth, or isolation acceptance criteria. No tests were rerun for this documentation-only audit.

Do not mark an acceptance criterion complete until its persistent state, authorization, validation, failure behavior, financial reconciliation where applicable, and relevant automated tests have all been verified against the actual owning service.

## 9. Documentation changes in this audit

- Updated `C:\Users\VIJAY RAJU\OneDrive\Documents\GitHub\capital-connect\INVESTOR_BACKEND_IMPLEMENTATION_PLAN.md` with the updated prompt alignment and current 13-phase gated sequence.
- Added this repository comparison document.
- Updated the AI plan's provider-failure handling to allow only explicitly labeled deterministic, source-backed, non-AI fallback behavior consistent with the updated prompt.
- No application code, auth, database config/models, API routes, frontend, or `Investor validation` artifact was changed.
- No files were staged, committed, or pushed.
