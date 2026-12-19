# LBI Phase 5 — Admin RBAC & Privilege Boundary Report

## 1. Authorized Administrative Roles

| Role | Primary Governance Scope | Key Permissions |
| --- | --- | --- |
| `SUPER_ADMIN` | Full platform governance, role & custom permission assignment, admin lifecycle | All `admin:*` + `super_admin:role:assign`, `super_admin:permission:assign`, `super_admin:admin:manage` |
| `ADMIN` | Operational governance (users, businesses, investors, opportunities, docs, compliance, support, config, analytics, AI) | All `admin:*` + `agreement:manage:admin` (no `super_admin:*`) |
| `BUSINESS_VERIFIER` | Business onboarding, registration document review, opportunity review | `admin:dashboard:read`, `admin:business:read`, `admin:business:verify`, `admin:opportunity:review`, `admin:document:review`, `admin:audit:read` |
| `INVESTOR_VERIFIER` | Investor directory, KYC review, identity document review | `admin:dashboard:read`, `admin:investor:read`, `admin:investor:kyc:review`, `admin:document:review`, `admin:audit:read` |
| `COMPLIANCE_REVIEWER` | Compliance cases, investor risk flags, audits, analytics, AI analyst | `admin:dashboard:read`, `admin:business:read`, `admin:investor:read`, `admin:investor:compliance`, `admin:opportunity:review`, `admin:document:review`, `admin:compliance:manage`, `admin:audit:read`, `admin:analytics:read`, `admin:ai:use` |
| `SUPPORT_ADMIN` | Support ticket queue, internal notes, user-visible responses, user lookup | `admin:dashboard:read`, `admin:users:read`, `admin:support:manage`, `admin:audit:read` |

## 2. Security & Privilege Escalation Controls

- **No public admin registration:** `SELF_REGISTER_ROLES` remains strictly `['BUSINESS_OWNER', 'INVESTOR', 'CUSTOMER']`.
- **No hardcoded admin passwords:** Admin accounts are created only via controlled provisioning/test fixtures with Argon2id password hashes.
- **SUPER_ADMIN protection:** Non-`SUPER_ADMIN` administrators cannot suspend, reactivate, change status, or revoke sessions of any administrative account (`isAdminRole(target.role)`).
- **Self-modification blocked:** Administrators cannot suspend themselves or modify their own role or custom permissions.
- **Custom permission escalation blocked:** `PATCH /api/v1/admin/users/:userId/permissions` rejects granting `super_admin:*` permissions to non-`SUPER_ADMIN` users, and `getEffectivePermissions()` strips `SUPER_ADMIN_ONLY_PERMISSIONS` as defense-in-depth.
- **Immediate token invalidation:** Role changes, permission changes, suspensions, and session revocations increment `user.tokenVersion` and revoke active refresh sessions.
- **Backend enforcement:** Frontend sidebar filtering (`AdminPortalPage.tsx`) is a UX convenience only; every backend route enforces `createAuthenticateMiddleware` + `requirePermission(...)`.
