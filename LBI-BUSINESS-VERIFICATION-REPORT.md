# LBI Phase 5 — Business Verification & Opportunity Governance Report

## 1. Business Management Endpoints

- `GET /api/v1/admin/businesses` — Searchable, paginated directory with filters for `status`, `verificationStatus`, `state`, `visibilityTier`, and text query (`legalName`, `tradeName`, `categoryName`).
- `GET /api/v1/admin/businesses/:businessId` — Full inspection returning business record, safe owner view, profile, masked Indian registration details (GSTIN/PAN/CIN/Udyam hashes remain `select: false`), ownership records, documents, verification history, and opportunity record.
- `POST /api/v1/admin/businesses/:businessId/verification/review` — Supports `UNDER_REVIEW`, `ACTION_REQUIRED`, `VERIFIED`, `REJECTED` with mandatory reason, reviewer identity, timestamp, history append, and `AdminActionLog`.
- `POST /api/v1/admin/businesses/:businessId/suspend` & `/reactivate` — Suspends business (forcing `OWNER_PRIVATE` and auto-unpublishing any `PUBLISHED` opportunity) or reactivates with full audit logging.
- `PATCH /api/v1/admin/businesses/:businessId/disclosure` — Controls `OWNER_PRIVATE`, `INVESTOR_DISCLOSED`, and `PUBLIC` visibility tiers.
- `GET / POST / PATCH /api/v1/admin/categories` — Manages `BusinessCategoryModel` catalog.

## 2. Investment Opportunity Governance

- Model: `InvestmentOpportunityModel` (`investment_opportunities`), flagged `isNonBindingDisclosureOnly: true` (no real-money securities execution, brokerage, or custody).
- `GET /api/v1/admin/opportunities` — Filterable by `publicationStatus` and `reportedOnly=true`.
- `POST /api/v1/admin/opportunities/:opportunityId/review` — Supports `PUBLISHED`, `REJECTED`, `CORRECTION_REQUIRED`, `UNPUBLISHED` with approval history.
- **Disclosure eligibility guard:** Publishing an opportunity is blocked (`403 DISCLOSURE_INELIGIBLE`) unless the business is `ACTIVE`, `VERIFIED`, and not `OWNER_PRIVATE`.
- `POST /api/v1/admin/opportunities/:opportunityId/reports/:reportId/resolve` — Resolves or dismisses user reports on opportunities.

## 3. Manual Verification Notice

All business verification decisions are manual administrative reviews. LBI does not claim government registry (MCA/GSTN/Udyam) verification without an authorized external integration.
