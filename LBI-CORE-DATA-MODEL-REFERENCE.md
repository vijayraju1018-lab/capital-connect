# LBI — Core Data Model Reference (Phase 2)

**Workspace:** `C:\Projects\LBI\backend\src\modules`  
**Total Persisted Collections:** 39 registered Mongoose models (Phase 1 reused without duplication + Phase 2 domain & industrial collections)  
**Date:** 2026-12-18

---

## 1. User, Identity & RBAC Domain

| Model | Collection | Source File | Origin | Key Relationships |
| --- | --- | --- | --- | --- |
| `User` | `users` | `modules/users/user.model.ts` | Phase 1 (Reused) | Root identity for all 4 portals |
| `UserProfile` | `user_profiles` | `modules/users/userProfile.models.ts` | Phase 2 | 1:1 → `User` (`userId` unique) |
| `UserAddress` | `user_addresses` | `modules/users/userProfile.models.ts` | Phase 2 | N:1 → `User` (6-digit Indian PIN regex) |
| `Session` (`UserSession`) | `sessions` | `modules/auth/session.model.ts` | Phase 1 (Reused) | N:1 → `User`, TTL `expiresAt` |
| `RevokedToken` | `revoked_tokens` | `modules/auth/revokedToken.model.ts` | Phase 1 (Reused) | N:1 → `User`, `Session`, TTL `expiresAt` |
| `EmailVerificationToken` | `email_verification_tokens` | `modules/auth/emailVerificationToken.model.ts` | Phase 1 (Reused) | N:1 → `User`, TTL `expiresAt` |
| `PasswordResetToken` | `password_reset_tokens` | `modules/auth/passwordResetToken.model.ts` | Phase 1 (Reused) | N:1 → `User`, TTL `expiresAt` |
| `RoleDefinition` (`Role`) | `role_definitions` | `modules/rbac/roleDefinition.model.ts` | Phase 1 (Reused) | Maps role → `Permission[]` |
| `PermissionDefinition` (`Permission`) | `permission_definitions` | `modules/rbac/permissionDefinition.model.ts` | Phase 2 | Canonical permission catalog |

---

## 2. Business Management Domain

| Model | Collection | Source File | Key Relationships & Controls |
| --- | --- | --- | --- |
| `BusinessWorkspace` | `business_workspaces` | `modules/business/businessWorkspace.model.ts` | Phase 1 backward-compatible owner workspace |
| `BusinessCategory` | `business_categories` | `modules/business/business.models.ts` | Hierarchical sector taxonomy (`slug` unique) |
| `Business` | `businesses` | `modules/business/business.models.ts` | N:1 → `User` (`ownerUserId`), `BusinessCategory`; `visibilityTier` (`OWNER_PRIVATE \| INVESTOR_DISCLOSED \| PUBLIC`) |
| `BusinessProfile` | `business_profiles` | `modules/business/business.models.ts` | 1:1 → `Business` (`businessId` unique) |
| `BusinessRegistration` | `business_registrations` | `modules/business/business.models.ts` | 1:1 → `Business`; SHA-256 `gstinHash`/`panHash`/`cinOrLlpinHash`/`udyamHash` (`select: false`) + masked strings |
| `BusinessDocument` | `business_documents` | `modules/business/business.models.ts` | N:1 → `Business`, `User` (`uploadedBy`); `accessLevel`, `sha256Checksum` |
| `BusinessVerification` | `business_verifications` | `modules/business/business.models.ts` | 1:1 → `Business`; reviewer history (`DRAFT`→`PENDING`→`VERIFIED`/`REJECTED`) |
| `BusinessOwnership` | `business_ownerships` | `modules/business/business.models.ts` | N:M → `Business` × `User` (unique pair, `ownershipPercent`) |
| `BusinessTeamMember` | `business_team_members` | `modules/business/business.models.ts` | N:M → `Business` × `User` (unique pair, `memberPermissions`) |

---

## 3. Investor Management Domain

| Model | Collection | Source File | Key Relationships & Controls |
| --- | --- | --- | --- |
| `InvestorProfile` | `investor_profiles` | `modules/investor/investorProfile.model.ts` | Phase 1 (Reused) — 1:1 → `User` (`investorUserId` unique) |
| `InvestorPreferences` | `investor_preferences` | `modules/investor/investor.models.ts` | 1:1 → `User`; sectors, states, districts, min/max ticket paise |
| `InvestorFinancialProfile` | `investor_financial_profiles` | `modules/investor/investor.models.ts` | 1:1 → `User`; `INR`, Indian FY, `INVESTOR_ADMIN_ONLY` |
| `InvestorVerification` | `investor_verifications` | `modules/investor/investor.models.ts` | 1:1 → `User`; KYC status, `panHash` (`select: false`, unique sparse) + `panMasked` |
| `InvestorWatchlist` | `investor_watchlists` | `modules/investor/investor.models.ts` | Unique `(investorUserId, businessId)`; verified disclosed businesses only |
| `InvestorBusinessInterest` | `investor_business_interests` | `modules/investor/investor.models.ts` | Unique `(investorUserId, businessId)`; `isNonBindingExpressionOnly: true` |

---

## 4. Agreements & Consent Domain

| Model | Collection | Source File | Purpose |
| --- | --- | --- | --- |
| `AgreementTemplate` | `agreement_templates` | `modules/agreements/agreements.models.ts` | 12 agreement categories, `applicableRoles`, `revocable` flag |
| `AgreementVersion` | `agreement_versions` | `modules/agreements/agreements.models.ts` | Versioned Markdown + `contentSha256`, `effectiveDate`, `isActive` |
| `UserAgreement` | `user_agreements` | `modules/agreements/agreements.models.ts` | Unique `(userId, agreementVersionId)`, acceptance/revocation + evidence |
| `ConsentRecord` | `consent_records` | `modules/agreements/agreements.models.ts` | Append-only ledger of consent grants (`granted: true`) and revocations (`granted: false`) |

---

## 5. Audit, Governance & Schema Migrations Domain

| Model | Collection | Source File | Purpose |
| --- | --- | --- | --- |
| `SecurityEvent` | `login_security_events` | `modules/audit/securityEvent.model.ts` | Phase 1 (Reused) — auth, lockout, reuse, RBAC & ownership violations |
| `AuditLog` | `audit_logs` | `modules/audit/audit.models.ts` | Business, investor, industrial, and agreement domain mutations (sanitized metadata) |
| `AdminActionLog` | `admin_action_logs` | `modules/audit/audit.models.ts` | Privileged admin decisions with mandatory `reason` and sanitized `beforeState`/`afterState` |
| `MigrationRecord` | `schema_migrations` | `config/migrations.ts` | Non-destructive schema migration ledger |

---

## 6. Mechanical & Industrial Domain (14 Models)

See [LBI-INDUSTRIAL-DOMAIN-MODELS.md](./LBI-INDUSTRIAL-DOMAIN-MODELS.md) for the complete specification of `IndustrialBusinessProfile`, `Machine`, `Equipment`, `Product`, `RawMaterial`, `Inventory`, `Supplier`, `PurchaseOrder`, `StockMovement`, `ProductionOrder`, `WorkOrder`, `Project`, `ProjectMilestone`, and `MaterialConsumption`.

---

## 7. Phase 2 REST API Foundation Summary

| Route Group | Base Path | Key Endpoints |
| --- | --- | --- |
| **Businesses** | `/api/v1/businesses` | `POST /`, `GET /` (paginated), `GET /:businessId`, `PATCH /:businessId/profile`, `POST/GET /:businessId/documents`, `POST /:businessId/verification/submit` (+ Phase 1 `/workspaces`) |
| **Investors** | `/api/v1/investors` | `PUT/GET /preferences`, `PUT/GET /financial-profile`, `POST /kyc`, `POST/GET/DELETE /watchlist`, `POST/GET /interests` (+ Phase 1 `/profile*`) |
| **Agreements** | `/api/v1/agreements` | `POST /templates` (Admin), `POST /versions` (Admin), `GET /active`, `POST /accept`, `POST /:agreementVersionId/revoke`, `GET /my` |
| **Industrial** | `/api/v1/industrial` | `PUT/GET /:businessId/profile`, `POST /:businessId/raw-materials`, `GET /:businessId/inventory`, `POST /:businessId/projects`, `POST /:businessId/work-orders`, `POST /:businessId/consumptions` |
| **Admin Governance** | `/api/v1/admin` | `POST /businesses/:businessId/verification/review`, `GET /audit-logs`, `GET /action-logs` (+ Phase 1 `/users*`, `/audit-events`) |
