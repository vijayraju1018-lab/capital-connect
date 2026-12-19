# LBI Phase 5 — Investor Verification & Governance Report

## 1. Investor Management Endpoints

- `GET /api/v1/admin/investors` — Paginated directory and KYC queue supporting search (`email`, `fullName`) and `kycStatus` filters (`NOT_STARTED`, `PENDING`, `UNDER_REVIEW`, `ACTION_REQUIRED`, `VERIFIED`, `REJECTED`).
- `GET /api/v1/admin/investors/:userId` — Returns safe user profile, `investorType` (Individual/Angel/Family Office/Institutional), preferences, KYC verification status, masked PAN, compliance flags, and enquiry count. Raw PAN hashes (`panHash`) and private investor due-diligence notes remain excluded.
- `POST /api/v1/admin/investors/:userId/verification/review` — Authorized for `INVESTOR_VERIFIER`, `ADMIN`, `SUPER_ADMIN`. Transitions KYC status (`UNDER_REVIEW`, `ACTION_REQUIRED`, `VERIFIED`, `REJECTED`), appends reviewer history, synchronizes `InvestorProfileModel.kycStatus`, and logs an immutable `AdminActionLog`.
- `POST /api/v1/admin/investors/:userId/compliance-flags` — Authorized for `COMPLIANCE_REVIEWER`, `ADMIN`, `SUPER_ADMIN`. Attaches severity-rated compliance flags (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) with audit logging.
- `GET /api/v1/admin/investors/enquiries/monitor` — Paginated administrative oversight of investor-to-business enquiries (`InvestorBusinessInterestModel`).

## 2. Privacy & Access Controls

- Non-admin users and unauthorized admin roles (e.g., `SUPPORT_ADMIN`, `BUSINESS_VERIFIER`) receive `403 FORBIDDEN_PERMISSION` on investor KYC endpoints.
- Account suspension and reactivation reuse the centralized user governance workflow, immediately revoking active investor sessions and incrementing `tokenVersion`.
