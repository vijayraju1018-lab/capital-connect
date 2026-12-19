# Business Owner–Investor Integration Contract Preparation

**Status:** Business Owner read/disclosure boundary prepared; Investor API contract pending Vijay Raju's confirmation.  
**Scope:** Business Owner Backend only. No Investor module endpoints or transaction workflows are implemented here.

## Availability and Contract Evidence

The checked-out `lasya-backend` branch contains only `src/modules/investor/README.md` for the Investor module. It describes intended scope but does not define API routes, methods, schemas, authentication behavior, or idempotency. The `/api/v1/investor` mount is a reserved route slot, not an implemented endpoint. No Investor implementation branch or confirmed Investor API contract was available during this work.

The Business Owner exposes read-only in-process capabilities for a future server-side integration:

- `businessReadService.getApprovedBusinessSummary(businessId)` returns a safe profile projection or `null`.
- `businessFinancialReadService.getApprovedBusinessFinancialSummary(businessId, actor, options?)` returns the existing `BusinessFinancialSummaryContract` only to an actor whose role is `investor`, and only when both profile discoverability and financial disclosure are enabled.
- `businessInvestorReadService.listApprovedDocuments({ businessId, actor })` and `readApprovedDocument({ businessId, documentId, actor, storage })` expose only documents that meet the approval and eligibility filters.

These are internal service interfaces, not HTTP endpoints or a confirmed wire protocol. They do not verify JWTs themselves. The eventual Investor API must authenticate the caller using the real shared auth implementation before passing a trusted `AuthenticatedUser`.

## Data Classification

| Class | Business Owner policy |
|---|---|
| Publicly discoverable | Only active, verification-approved businesses for which the primary owner enabled `profileDiscoverable`. Projection fields: `businessId`, `businessName`, `description`, `businessType`, `industry`, `category`, literal `verificationStatus: "approved"`, and `location.city`, `location.district`, `location.state`. There is currently no public HTTP endpoint in this repository. |
| Authenticated investor | The existing financial summary may be read only by an authenticated actor mapped to role `investor`, and only if `profileDiscoverable` and `financialSummaryEnabled` are both true. The actor check here is an application-level role check, not JWT verification. |
| Explicit owner disclosure | The financial summary requires the owner's separate opt-in. Documents additionally require primary-owner approval, approved business and document verification, active status, an allowlisted document type, and an approval timestamp. Eligible types are `business_registration_certificate`, `gst_certificate`, `cin_certificate`, `udyam_certificate`, `business_photograph`, and `supporting_document`. The returned document projection excludes storage keys, uploader IDs, and owner IDs. |
| Strictly private / not exposed by these projections | Owner profile and contact details, business email/phone, full street address and postal code, statutory identifiers, ownership structure, internal verification metadata, raw ledger/accounting records, inventory, liabilities, expenses, audit logs, unapproved or inactive documents, and document types such as `owner_identity_proof`, `address_proof`, `pan_card`, `partnership_deed`, and `llp_agreement`. Draft, submitted, under-review, closed, and cancelled funding requirements are not exposed to Investors. |

Disclosure flags default to false. A missing setting on legacy records is treated as false. Disabling profile discoverability gates the profile, financial, and document read paths. Document metadata and content reads also require a valid approval timestamp, preventing incomplete legacy approval records from being returned.

## Existing Business Owner Contracts

### Safe business profile

Internal read: `businessReadService.getApprovedBusinessSummary(businessId)`.

```ts
interface InvestorBusinessProfileDto {
  businessId: string;
  businessName: string;
  description: string;
  businessType: string;
  industry: string;
  category: string;
  verificationStatus: 'approved';
  location: { city: string; district: string; state: string };
}
```

Returns `null` unless the business is active, approved, and opted into profile discovery.

### Verification

The existing owner-facing `GET /businesses/:businessId/verification` returns the Business Owner verification overview: `businessId`, `verificationStatus`, `verification`, document IDs/types/titles/statuses/remarks/versions, and readiness information. This owner-facing response is not an Investor projection. The only verification field in the safe Investor profile projection is the literal `verificationStatus: "approved"`; no private review metadata is exposed.

### Financial summary

Internal read: `businessFinancialReadService.getApprovedBusinessFinancialSummary(businessId, actor, options?)`.

It reuses the established `BusinessFinancialSummaryContract`:

```ts
interface BusinessFinancialSummaryContract {
  businessId: string;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED';
  period: { fromDate: string | null; toDate: string | null };
  profitAndLoss: {
    totalRevenue: string;
    totalExpenses: string;
    netProfit: string;
  };
  cashFlow: {
    cashInflows: string;
    cashOutflows: string;
    netCashFlow: string;
    closingCashBalance: string;
  };
  postedTransactionCount: number;
}
```

Amounts are decimal strings. This is a summarized read-only projection; no ledger rows or account details are returned. The investor must supply an auth-derived actor, and owner disclosure must be enabled.

### Document disclosure

Owner-managed HTTP operations:

- `GET /api/v1/business-owner/businesses/:businessId/investor-disclosure`
- `PATCH /api/v1/business-owner/businesses/:businessId/investor-disclosure` with a strict body containing at least one of `profileDiscoverable: boolean` or `financialSummaryEnabled: boolean`.
- `PATCH /api/v1/business-owner/businesses/:businessId/documents/:documentId/investor-disclosure` with `{ "approved": boolean }`.

All three require the existing auth contract, `business_owner` role, and persisted primary ownership; representatives and admins cannot change these settings through these routes. Successful disclosure changes are recorded using the existing business audit log service.

Investor-facing internal document DTO:

```ts
interface InvestorDocumentMetadataDto {
  documentId: string;
  documentType: string;
  title: string;
  description?: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  approvedAt: Date;
}
```

The content read adds a `buffer` to that DTO. It never returns storage keys, source filenames, owner IDs, or uploader IDs. Storage access occurs only after the eligibility query succeeds.

## Funding, Inquiry, and Investor HTTP Boundary

The Business Owner now owns a funding-requirement model and workflow. Owner-facing routes, all under `/api/v1/business-owner`, are:

- `POST /businesses/:businessId/funding-requirements` creates a `DRAFT`.
- `PATCH /businesses/:businessId/funding-requirements/:fundingRequirementId` updates draft fields only.
- `GET /businesses/:businessId/funding-requirements` and `GET /businesses/:businessId/funding-requirements/:fundingRequirementId` return owner history/details.
- `POST /businesses/:businessId/funding-requirements/:fundingRequirementId/submit` submits an approved business's draft.
- `POST /businesses/:businessId/funding-requirements/:fundingRequirementId/cancel` cancels a draft or submitted request.
- `PATCH /businesses/:businessId/funding-requirements/:fundingRequirementId/status` is restricted to admin roles for review/open/close transitions.
- `GET /businesses/:businessId/investor-disclosure/history` returns paginated disclosure audit entries to the primary owner only.

Funding amounts are accepted and returned as decimal strings, parsed into integer minor units, and stored as `Decimal128`; client-supplied owner IDs and arbitrary status changes are not accepted. The owner-scoped operations verify persisted ownership in both route middleware and service queries. Status changes and their audit records are written in one MongoDB transaction when transactions are supported.

Cross-module read helper `businessInvestorReadService.listOpenFundingRequirements({ businessId, actor })` returns only `OPEN` funding requirements for an authenticated Investor-role actor and an active, approved, profile-discoverable business. It does not expose owner IDs or workflow history. The Investor module's HTTP route and its wire/auth contract remain unconfirmed; this helper is an in-process integration point, not an Investor HTTP endpoint.

Investor inquiries, notifications, responses, and their status transitions remain pending coordination. A future implementation must derive the recipient owner from the persisted business record, never from a client-supplied owner ID. API details for Vijay's Investor module (token audience/permissions, error mapping, idempotency, and funding-list integration) still require agreement.

## Security and Error Expectations

The owner disclosure routes execute router-wide authentication before role and primary-owner checks. Business ownership is derived from the database, and disclosure writes are constrained by both `businessId` and persisted `ownerId`. Investor service reads require the `investor` role and apply active/approved/opt-in filters. They do not accept caller-supplied owner IDs.

Errors use the existing application envelope. Relevant conditions include `401 UNAUTHORIZED`, `403 FORBIDDEN_ROLE` / `PRIMARY_OWNER_REQUIRED` / `DOCUMENT_NOT_DISCLOSABLE`, `404 BUSINESS_NOT_FOUND` / `DOCUMENT_NOT_FOUND`, `409 DOCUMENT_NOT_VERIFIED_FOR_DISCLOSURE`, and `422` for invalid disclosure bodies. Exact wire-level error behavior for Vijay's routes remains pending his API contract.

The router uses the injected central authentication/RBAC contract; production must use the real JWT-backed implementation. Test-only `x-test-user-*` middleware in integration tests is not JWT evidence and must not be used by production.

## Coordination Checklist

- [ ] Vijay confirms Investor routes, methods, schemas, auth audience and permission requirements.
- [ ] Vijay confirms how investor identity maps to `AuthenticatedUser` and is established by verified auth.
- [ ] Business Owner and Investor owners agree on document delivery/storage and response-size limits.
- [ ] Business Owner and Investor owners define inquiry ownership, notification delivery, statuses, and idempotency.
- [x] Business Owner funding schema, owner workflows, admin transitions, and Investor read-service boundary are implemented on this branch.
- [ ] Vijay confirms the Investor HTTP routes, funding-list integration, and identity/permission contract.
- [ ] Srinu's real authentication module is supplied, integrated, and JWT-tested before protected runtime integration.
