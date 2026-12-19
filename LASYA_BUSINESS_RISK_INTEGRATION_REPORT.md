# Business Owner Financial Risk Integration

## Status

The Business Owner backend now exposes a protected adapter boundary that prepares
validated financial data for Srinu's central risk-scoring service. The central
service itself is **not connected**: no endpoint, authentication scheme, wire
request, or wire response contract was available in this repository. No local
score or fallback is calculated.

## Existing architecture reused

- Financial statements and dashboard metrics are sourced through the existing
  BI analytics, financial statement, cash-flow, expense, and reconciliation
  services.
- Posted and reversed ledger transactions, financial accounts, liabilities,
  purchase orders, and expense records provide the data sources.
- Existing accounting calculations retain decimal-string values backed by
  integer minor-unit arithmetic; this integration does not calculate a second
  financial engine.
- Existing business access middleware, role checks, audit logging, and AI route
  rate limiting are reused.

## API and adapter boundary

`POST /api/v1/business-owner/businesses/:businessId/ai/financial-risk-assessment`
accepts validated reporting-period filters and currency. It requires an
authenticated business owner or administrator and the existing
`view_financials` business permission. The service also validates the persisted
business/owner association. Cross-business and unauthorized-role requests are
rejected.

The injected `CentralRiskAssessmentAdapter` accepts an internal request with
business ID, reporting period, Indian financial year, currency, financial
metrics, completeness flags, missing/unavailable metric keys, data-source
counts, statement consistency, and calculation provenance. Values are
`actual`, `estimated`, or `missing`; this implementation does not emit
estimates and leaves unsupported values null.

The adapter must normalize Srinu's eventual response to the internal shape:
score, category, exactly three reasons, red flags, and model version. This is
not asserted to be Srinu's external wire contract. Until the adapter is
configured, the endpoint responds with service unavailable (503). Invalid
normalized responses are rejected (502).

## Financial metric notes

- Revenue, expenses, gross/operating/net profit, margins, growth, working
  capital, and cash flows reuse the existing BI and statement calculations.
- Missing ledger data and incomplete or unclassified totals are represented as
  missing rather than zero. No score or estimates are inferred.
- Cash flow remains separate from accounting profit.
- Combined obligations remain unavailable because current expense, supplier,
  and liability sources can overlap and have no reliable shared deduplication
  key.
- Liability, supplier payable, and payment-status metrics are current snapshots,
  not historical period-end balances. Their observation dates and provenance
  are returned so the central model can distinguish that limitation.
- Historical liability and payment-status snapshots are not available in the
  existing models.

## Verification

- Focused risk, BI analytics, and reconciliation integration tests: **3 files,
  19 tests passed**.
- Backend typecheck: passed.
- Production build: passed.
- `git diff --check`: run at final verification.

## Remaining dependency

Srinu must provide the central service's endpoint, authentication requirements,
wire request/response schema, score range/semantics, and model-version
conventions. Then an adapter can be implemented and contract-tested without
changing the Business Owner financial calculations or exposing private data to
investors.
