# LBI — RBAC & Permission Matrix (Phase 1)

**Project:** LBI — Local Business Investor  
**Source of Truth:** `backend/src/modules/rbac/permissions.ts` & `backend/src/modules/rbac/roleDefinition.model.ts`  
**Date:** 2026-12-18

---

## 1. Canonical Phase 1 Roles

| Role | Self-Registration Allowed? | Portal | Privilege Scope |
| --- | --- | --- | --- |
| `CUSTOMER` | Yes | Customer Portal | Public business discovery & own enquiries |
| `BUSINESS_OWNER` | Yes | Business Owner Portal | Owned business workspaces & future financial/industrial modules |
| `INVESTOR` | Yes | Investor Portal | Own investor profile, KYC, watchlists & authorized disclosures |
| `ADMIN` | **No** (blocked `403`) | Admin Governance Portal | User inspection, non-admin suspend/reactivate, verification queues, audit read |
| `SUPER_ADMIN` | **No** (blocked `403`) | Admin Governance Portal | All `ADMIN` capabilities + role assignment & admin account governance |

> **Privilege Escalation Prevention:** Public registration (`POST /api/v1/auth/register`) strictly allows only `BUSINESS_OWNER`, `INVESTOR`, and `CUSTOMER`. Any attempt to register as `ADMIN` or `SUPER_ADMIN` is rejected with `403 FORBIDDEN_PRIVILEGE_ESCALATION` and recorded in `login_security_events`. Users can never modify their own role or permissions (`403 FORBIDDEN_SELF_ROLE_CHANGE`).

---

## 2. Centralized Permission Matrix

| Permission Code | `CUSTOMER` | `BUSINESS_OWNER` | `INVESTOR` | `ADMIN` | `SUPER_ADMIN` |
| --- | :---: | :---: | :---: | :---: | :---: |
| `auth:profile:read:own` | Yes | Yes | Yes | Yes | Yes |
| `auth:session:read:own` | Yes | Yes | Yes | Yes | Yes |
| `auth:session:revoke:own` | Yes | Yes | Yes | Yes | Yes |
| `customer:public:browse` | Yes | Yes | Yes | Yes | Yes |
| `customer:enquiry:manage:own` | Yes | — | — | — | — |
| `business:workspace:read:own` | — | Yes | — | — | — |
| `business:workspace:write:own` | — | Yes | — | — | — |
| `investor:profile:read:own` | — | — | Yes | — | — |
| `investor:profile:write:own` | — | — | Yes | — | — |
| `admin:users:read` | — | — | — | Yes | Yes |
| `admin:users:suspend` | — | — | — | Yes (non-admin targets) | Yes (except self) |
| `admin:users:reactivate` | — | — | — | Yes (non-admin targets) | Yes |
| `admin:audit:read` | — | — | — | Yes | Yes |
| `admin:business:verify` | — | — | — | Yes | Yes |
| `admin:investor:kyc:review` | — | — | — | Yes | Yes |
| `super_admin:role:assign` | — | — | — | — | Yes (except self) |
| `super_admin:admin:manage` | — | — | — | — | Yes |

---

## 3. Resource Ownership & Data Isolation Enforcement

Backend authorization is enforced in **two independent layers** on every protected route:

1. **Route-Level Permission Check (`requirePermission`):**
   - Evaluates the caller's live MongoDB role against centralized `ROLE_PERMISSIONS`.
   - Logs `ACCESS_DENIED` (`outcome: 'BLOCKED'`) in `login_security_events` on violation.
2. **Query-Level & Resource-Level Ownership Enforcement (`assertOwnership` + scoped queries):**
   - **Sessions:** `GET /api/v1/auth/sessions` filters by `{ userId: req.auth.userId }`; `DELETE /api/v1/auth/sessions/:sessionId` verifies `session.userId === req.auth.userId` (no admin bypass).
   - **Business Workspaces:** `GET /api/v1/businesses/workspaces` filters by `{ ownerUserId: req.auth.userId }`; `GET /api/v1/businesses/workspaces/:businessId` enforces `assertOwnership(..., 'BusinessWorkspace', id, PERMISSIONS.ADMIN_BUSINESS_VERIFY)`.
   - **Investor Profiles:** `GET /api/v1/investors/profile/me` queries `{ investorUserId: req.auth.userId }`; `GET /api/v1/investors/profiles/:profileId` enforces `assertOwnership(..., 'InvestorProfile', id, PERMISSIONS.ADMIN_INVESTOR_KYC_REVIEW)`.
   - **Ownership violations** return `403 FORBIDDEN_OWNERSHIP` and record `OWNERSHIP_VIOLATION` audit events.

---

## 4. Admin Boundary Rules

- Standard `ADMIN` accounts **cannot** assign roles (`PATCH /api/v1/admin/users/:userId/role` → `403 FORBIDDEN_PERMISSION`).
- Standard `ADMIN` accounts **cannot** suspend or reactivate `ADMIN` or `SUPER_ADMIN` accounts (`403 FORBIDDEN_ADMIN_BOUNDARY`).
- No administrator (including `SUPER_ADMIN`) can suspend themselves (`403 FORBIDDEN_SELF_ACTION`) or modify their own role (`403 FORBIDDEN_SELF_ROLE_CHANGE`).
- Frontend route guards (`ProtectedRoute.tsx`) are strictly a UX layer; removing or bypassing them in the browser cannot bypass any backend endpoint check.
