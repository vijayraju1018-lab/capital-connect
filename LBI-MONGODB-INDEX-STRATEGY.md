# LBI — MongoDB Index Strategy (Phase 2)

**Workspace:** `C:\Projects\LBI\backend`  
**Sync Tool:** `npm.cmd run db:sync-indexes` (`backend/src/scripts/syncIndexes.ts`)  
**Date:** 2026-12-18

---

## 1. Indexing Design Principles

1. **Ownership-First Compound Keys:** Tenant-scoped queries lead with `ownerUserId`, `investorUserId`, `userId`, or `businessId` so MongoDB satisfies both isolation filters and sort order without full collection scans.
2. **Unique Integrity Constraints:** Natural unique business keys (email, business slug, registration hashes, role/permission codes, material codes, PO/WO/project codes per business, watchlist pairs, agreement version pairs) are enforced in MongoDB as well as application code.
3. **Automatic TTL Expiration:** Ephemeral security records (`sessions`, `revoked_tokens`, `email_verification_tokens`, `password_reset_tokens`) carry `{ expiresAt: 1 }` with `expireAfterSeconds: 0`.
4. **Sparse Unique Hashes:** Optional Indian registration hashes (`gstinHash`, `cinOrLlpinHash`, `udyamHash`, `panHash`) use `{ unique: true, sparse: true }` so multiple draft entities without a registration number do not collide while duplicate registrations are strictly blocked.

---

## 2. Index Catalog by Domain

| Collection | Index Keys | Options | Supported Query Pattern |
| --- | --- | --- | --- |
| `users` | `{ email: 1 }` | `unique: true` | Login & duplicate registration lookup |
| `users` | `{ role: 1, status: 1 }` | — | Admin user filtering by role/status |
| `user_profiles` | `{ userId: 1 }` | `unique: true` | 1:1 user profile lookup |
| `user_addresses` | `{ userId: 1, isPrimary: 1 }` | — | Primary Indian address lookup |
| `sessions` | `{ currentRefreshTokenHash: 1 }` | `unique: true` | Refresh token verification |
| `sessions` | `{ userId: 1, status: 1 }` | — | Active device/session listing |
| `sessions` | `{ expiresAt: 1 }` | `expireAfterSeconds: 0` | Automatic expired session cleanup |
| `revoked_tokens` | `{ tokenHash: 1 }` | `unique: true` | Reuse detection lookup |
| `revoked_tokens` | `{ expiresAt: 1 }` | `expireAfterSeconds: 0` | Automatic revocation ledger pruning |
| `email_verification_tokens` | `{ tokenHash: 1 }` / `{ expiresAt: 1 }` | `unique` / TTL `0` | Verification lookup & expiry |
| `password_reset_tokens` | `{ tokenHash: 1 }` / `{ expiresAt: 1 }` | `unique` / TTL `0` | Password reset lookup & expiry |
| `role_definitions` / `permission_definitions` | `{ role: 1 }` / `{ code: 1 }` | `unique: true` | Centralized RBAC sync & lookup |
| `businesses` | `{ slug: 1 }` | `unique: true` | Public shareable business URLs |
| `businesses` | `{ ownerUserId: 1, status: 1 }` | — | Owner dashboard business list |
| `businesses` | `{ categoryName: 1, state: 1, district: 1 }` | — | Andhra Pradesh / Pan-India discovery filters |
| `businesses` | `{ visibilityTier: 1, status: 1 }` | — | Authorized investor & customer discovery |
| `business_registrations` | `{ businessId: 1 }` | `unique: true` | 1:1 registration details |
| `business_registrations` | `{ gstinHash: 1 }`, `{ cinOrLlpinHash: 1 }`, `{ udyamHash: 1 }` | `unique: true, sparse: true` | Duplicate Indian registration fraud prevention |
| `business_documents` | `{ businessId: 1, documentType: 1, status: 1 }` | — | Verification queue & document listing |
| `business_verifications` | `{ businessId: 1 }` / `{ status: 1, updatedAt: -1 }` | `unique` / — | Admin verification review queue |
| `business_ownerships` / `business_team_members` | `{ businessId: 1, userId: 1 }` | `unique: true` | Ownership & team membership enforcement |
| `investor_profiles` / `investor_preferences` / `investor_financial_profiles` | `{ investorUserId: 1 }` | `unique: true` | Strictly isolated 1:1 investor records |
| `investor_verifications` | `{ investorUserId: 1 }` / `{ panHash: 1 }` / `{ kycStatus: 1, updatedAt: -1 }` | `unique` / `unique, sparse` / — | Investor KYC queue & duplicate PAN protection |
| `investor_watchlists` | `{ investorUserId: 1, businessId: 1 }` | `unique: true` | Duplicate watchlist prevention |
| `investor_watchlists` | `{ investorUserId: 1, folderName: 1, createdAt: -1 }` | — | Folder-scoped investor watchlist pagination |
| `investor_business_interests` | `{ investorUserId: 1, businessId: 1 }` / `{ businessId: 1, status: 1, createdAt: -1 }` | `unique` / — | Non-binding EOI deduplication & review |
| `agreement_templates` | `{ code: 1 }` | `unique: true` | Template lookup |
| `agreement_versions` | `{ templateId: 1, versionNumber: 1 }` | `unique: true` | Version immutability per template |
| `agreement_versions` | `{ category: 1, isActive: 1, effectiveDate: -1 }` | — | Active agreement retrieval by category |
| `user_agreements` | `{ userId: 1, agreementVersionId: 1 }` / `{ userId: 1, category: 1, status: 1 }` | `unique` / — | User acceptance verification & history |
| `consent_records` | `{ userId: 1, category: 1, recordedAt: -1 }` | — | Consent audit & revocation timeline |
| `audit_logs` | `{ actorUserId: 1, createdAt: -1 }`, `{ resourceType: 1, resourceId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }` | — | Governance & operational audit queries |
| `admin_action_logs` | `{ adminUserId: 1, createdAt: -1 }`, `{ targetType: 1, targetId: 1, createdAt: -1 }` | — | Admin accountability review |
| `login_security_events` | `{ userId: 1, createdAt: -1 }`, `{ eventType: 1, createdAt: -1 }`, `{ createdAt: -1 }` | — | Security monitoring & anomaly review |
| `industrial_inventory` | `{ businessId: 1, rawMaterialId: 1 }` / `{ businessId: 1, closingQuantity: 1 }` | `unique` / — | Material stock lookup & low-stock alerts |
| `industrial_raw_materials` / `industrial_machines` / `industrial_equipment` / `industrial_products` / `industrial_suppliers` | `{ businessId: 1, <code>: 1 }` | `unique: true` | Per-business unique asset/material/SKU codes |
| `industrial_purchase_orders` | `{ businessId: 1, poNumber: 1 }` / `{ businessId: 1, financialYear: 1, status: 1 }` | `unique` / — | Indian FY procurement reporting |
| `industrial_stock_movements` | `{ businessId: 1, rawMaterialId: 1, movementDate: -1 }`, `{ businessId: 1, financialYear: 1, movementType: 1 }` | — | Stock ledger & FY reconciliation |
| `industrial_projects` | `{ businessId: 1, projectCode: 1 }` / `{ businessId: 1, status: 1, financialYear: 1 }` | `unique` / — | Project budget vs actual reporting |
| `industrial_work_orders` | `{ businessId: 1, workOrderNumber: 1 }` / `{ businessId: 1, projectId: 1, status: 1 }` | `unique` / — | Project work-order tracking |
| `industrial_project_milestones` | `{ businessId: 1, projectId: 1, dueDate: 1 }` | — | Milestone delay monitoring |
| `industrial_material_consumptions` | `{ businessId: 1, projectId: 1, consumedAt: -1 }`, `{ businessId: 1, workOrderId: 1 }` | — | Project & work-order material cost attribution |
