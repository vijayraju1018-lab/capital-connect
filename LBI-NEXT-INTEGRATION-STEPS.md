# LBI — Next Integration Steps (Vijay & Suprajah Readiness Plan)

## 1. Immediate Team Decisions Required (Before Merging Vijay & Suprajah)

1. **Approve ADR-001 (`LBI-INTEGRATION-ISSUES.md`):** Confirm Lasya's `Business` and `BusinessDocumentRecord` schemas in `src/modules/business-owner/models/` as the single canonical schemas for `businesses` and `business_documents` (adding optional `slug` + `visibilityTier` fields for Customer Public Websites), and unify onto root `src/` as the single production backend package.
2. **Provision Local `.env` for Atlas Verification:** Add `MONGODB_URI` (targeting `lbi_dev` / `lbi_test`) and `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` locally on each developer machine (never committed to Git).
3. **Upgrade `multer` from `1.4.5-lts.2` to `2.x`** in root `package.json` once upload smoke tests are scheduled.

## 2. Readiness for Vijay Raju's Investor Backend

**Status: READY FOR INTEGRATION (on `integration/srinu-lasya-backend`)**

- Mount Vijay's investor router in `src/routes/index.ts` at `basePath: '/investor'` (placeholder already present).
- Protect investor routes using `createSharedAuthContract().authenticate` and `authorizeRoles('investor')`.
- Consume Lasya's read-only integration services from `src/modules/business-owner`:
  - `businessReadService.getApprovedBusinessSummary(businessId)`
  - `businessFinancialReadService.getApprovedBusinessFinancialSummary(businessId, req.user, options)`
  - `businessInvestorReadService.listApprovedDocuments` / `readApprovedDocument`
- Cross-check against Srinu's already-built investor models/routes in `backend/src/modules/investor/` so Vijay does not duplicate KYC, watchlist, due-diligence, or comparison logic.

## 3. Readiness for Suprajah's Frontend

**Status: READY FOR AUTH + BUSINESS OWNER INTEGRATION; FULL 4-PORTAL UNIFICATION PENDING ADR-001**

- **Ready today on unified root server (`http://localhost:5000/api/v1`):**
  - Shared Auth (`/api/v1/auth/*` with `HttpOnly` refresh cookies + Bearer JWT)
  - Core Admin User/Role/Suspension/Audit (`/api/v1/admin/*`)
  - Complete Enterprise Business Owner API (`/api/v1/business-owner/*`)
- **Action needed during frontend integration:** Align frontend API client (`frontend/src/api/`) response unwrapping with the unified `{ success: true, data, meta }` envelope and point Business Owner screens to `/api/v1/business-owner/*` once ADR-001 is approved.
- **Do NOT merge Vijay's or Suprajah's branches until this review is approved.**
