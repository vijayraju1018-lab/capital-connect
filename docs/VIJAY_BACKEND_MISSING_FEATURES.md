# Vijay Backend Missing Features

**Audit date:** 2026-12-19
**Scope:** assigned Investor Backend functionality missing on the `vijay-backend` branch

## 1. Missing account and identity features

- Investor registration API
- Investor login/profile APIs owned through shared auth
- Profile update/list/detail endpoints
- Investor preferences
- Financial suitability declaration
- KYC submission and review model
- PAN/document secure handling
- Investor verification status/history
- Investor permissions and resource ownership

The Srinu branch has parts of these, but they are separate source and not on Vijay's branch.

## 2. Missing discovery and research

- Authorized business discovery/filter/pagination
- Business detail dossier
- Dossier data source/field disclosure policy
- Financial history and reporting periods
- Missing/stale/incomplete data semantics
- Business comparison API
- Due-diligence note list/create/update
- Evidence-period and risk-rating workflow

## 3. Missing engagement

- Watchlist CRUD
- Private notes
- Watchlist alerts
- Notification preferences
- Notification delivery
- Read/unread history
- Conversation or enquiry thread persistence

## 4. Missing AI Investor Analyst

The Vijay branch has no:

- AI route
- provider adapter
- intent detector
- orchestrator
- task planner
- tool registry
- permission validator
- response validator
- source/citation service
- conversation memory
- deterministic-fallback label
- provider-unavailable behavior

The Srinu branch has a basic investor AI research route and provider fallback, but it is not an autonomous Agent or Vijay/FastAPI implementation.

## 5. Missing investment workflow

- Investment application submission
- Draft/review/withdraw lifecycle
- Reviewer and admin status transitions
- Duplicate application prevention
- Idempotency
- Audit history
- Accepted/rejected/declined workflow

The Srinu branch's `InvestorBusinessInterest` is explicitly non-binding and is not a regulated investment application or securities execution workflow.

## 6. Missing paper trading

No source was found for:

- synthetic ticker/instrument master
- market overview
- instrument details
- virtual wallet
- virtual deposit/withdraw simulation
- BUY/SELL orders
- stale-quote handling
- insufficient virtual-cash validation
- atomic balance/order updates
- order history
- holdings
- portfolio valuation
- realized/unrealized P&L
- duplicate-order protection
- virtual transaction ledger

## 7. Missing reports and transactions

- Real/simulated portfolio report
- Application/report history
- Financial report snapshot
- Currency/period/provenance metadata
- PDF/export integration
- Immutable transaction history
- Reconciliation

## 8. Missing integration and quality

- Express/FastAPI communication
- Lasya Business Owner financial client
- Shared-auth integration
- Request-ID propagation from Core to FastAPI
- Frontend API client contract
- Pagination and filters
- Standard error map
- Database/MongoDB models
- Migration/index ownership
- Service isolation tests
- Integration and security test suite

## 9. Existing source that can be reused

Potentially reusable only after owner approval and merge review:

- Srinu auth middleware/RBAC/ownership helpers
- Srinu Investor models/routes
- Srinu frontend investor API client and Investor Portal UI
- Lasya investor disclosure and financial summary service
- Lasya financial calculation/precision utilities
- Lasya AI provider and safety patterns
- existing FastAPI logging/request-ID/health/error behavior

Reuse requires source reconciliation because these modules are on separate branches and may contain overlapping models or responsibilities.
