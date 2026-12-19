# LBI — Authentication Architecture (Phase 1)

**Project:** LBI — Local Business Investor  
**Workspace:** `C:\Projects\LBI`  
**Phase:** Phase 1 — Core Authentication, Security & User Management  
**Date:** 2026-12-18

---

## 1. Architectural Overview

LBI uses **one centralized backend authentication architecture** serving all four portals:
1. **Business Owner Portal** (`BUSINESS_OWNER`)
2. **Investor Portal** (`INVESTOR`)
3. **Customer Portal** (`CUSTOMER`)
4. **Admin Governance Portal** (`ADMIN`, `SUPER_ADMIN`)

All identity verification, token issuance, rotation, revocation, status enforcement, and session tracking occur exclusively in `backend/src/modules/auth/` and `backend/src/middleware/authenticate.ts`.

---

## 2. Password Hashing & Credential Storage

- **Algorithm:** Native OpenSSL **Argon2id** (`node:crypto` `argon2`, Node.js `v24.24.0` LTS)
- **Encoding:** Standard PHC format `$argon2id$v=19$m=<KiB>,t=<passes>,p=<parallelism>$<salt>$<hash>`
- **Parameters:**
  - Development / Production: `memory = 65536 KiB` (64 MiB), `passes = 3`, `parallelism = 1`, 16-byte random salt, 32-byte tag
  - Isolated Test (`NODE_ENV=test`): `memory = 19456 KiB` (19 MiB OWASP minimum), `passes = 2`, `parallelism = 1`
- **Verification:** Constant-time comparison via `crypto.timingSafeEqual`. Non-existent emails perform a dummy Argon2id verification to reduce timing side-channels.
- **Database Protection:** `User.passwordHash` is marked `select: false` in Mongoose and is never included in `SafeUserView` responses or audit events.

---

## 3. JWT Access Tokens & Rotating Refresh Tokens

### 3.1 Token Separation & Claims

| Property | Access Token | Refresh Token |
| --- | --- | --- |
| **Algorithm** | `HS256` (explicit allowlist) | `HS256` (explicit allowlist) |
| **Secret** | `JWT_ACCESS_SECRET` (min 32 chars) | `JWT_REFRESH_SECRET` (min 32 chars, **must differ** from access secret) |
| **Default TTL** | `15m` (`JWT_ACCESS_TTL`) | `7d` (`JWT_REFRESH_TTL`) |
| **Transport** | `Authorization: Bearer <token>` (frontend holds in React memory only, never `localStorage`) | `HttpOnly`, `SameSite=Lax`, `Secure` (prod), `Path=/api/v1/auth` cookie (`lbi_refresh_token`) |
| **Core Claims** | `sub`, `role`, `sid`, `tv`, `jti`, `type: 'access'`, `iss`, `aud` | `sub`, `sid`, `fid`, `tv`, `jti`, `type: 'refresh'`, `iss`, `aud` |
| **DB Storage** | Validated dynamically against `User.status`, `User.tokenVersion`, and `Session.status` | **Only SHA-256 hex digest stored** (`Session.currentRefreshTokenHash` & `RevokedToken.tokenHash`) |

### 3.2 Refresh Token Rotation & Reuse Detection

1. Every `POST /api/v1/auth/refresh` validates the JWT signature, hashes the presented refresh token with SHA-256, and checks `Session.currentRefreshTokenHash`.
2. On legitimate refresh:
   - Previous refresh token hash is written to `revoked_tokens` (`reason: 'ROTATED'`) and appended to `Session.previousRefreshTokenHashes`.
   - A new refresh token is minted in the same `tokenFamilyId` (`fid`) and its SHA-256 hash replaces `Session.currentRefreshTokenHash`.
   - A fresh access token is issued and the rotated `lbi_refresh_token` HttpOnly cookie is set.
3. **Reuse Detection:** If any previously rotated or revoked refresh token is replayed:
   - **Every session sharing `tokenFamilyId` is immediately marked `status: 'COMPROMISED'`.**
   - A `REFRESH_REUSE_DETECTED` audit event is recorded in `login_security_events`.
   - The HttpOnly refresh cookie is cleared and `401 AUTH_REFRESH_REUSE_DETECTED` is returned.
   - Even the newest access/refresh token from that compromised family is immediately rejected on subsequent requests.

---

## 4. Account Lifecycle & Status Enforcement

Supported account statuses (`users.status`):
- `PENDING_VERIFICATION` — Newly registered accounts; blocked from signing in (`403 AUTH_EMAIL_NOT_VERIFIED`) until verified via hashed email token.
- `ACTIVE` — Verified accounts permitted to authenticate and access authorized endpoints.
- `LOCKED` — Temporarily locked after `LOGIN_MAX_ATTEMPTS` (default `5`) consecutive failed sign-in attempts for `LOGIN_LOCKOUT_MINUTES` (default `15`). Auto-unlocks after `lockedUntil` or upon password reset / admin reactivation.
- `SUSPENDED` — Administratively suspended; immediately increments `tokenVersion` and revokes all active sessions so even unexpired access tokens fail immediately (`401 AUTH_ACCOUNT_SUSPENDED`).
- `DISABLED` / `DELETED` — Blocked from authentication and API access.

---

## 5. Email Verification & Non-Enumerating Password Recovery

- **Email Verification:** 32-byte cryptographically random token generated via `crypto.randomBytes`, stored exclusively as SHA-256 digest in `email_verification_tokens` with TTL index (`expiresAt`, default 60 min) and single-use `usedAt` stamp.
- **Password Recovery (`POST /api/v1/auth/forgot-password`):** Always returns HTTP `200` with an identical message regardless of whether the email exists. Reset tokens are 32-byte random strings stored exclusively as SHA-256 digests in `password_reset_tokens` with TTL index (`expiresAt`, default 30 min).
- **Password Reset Completion (`POST /api/v1/auth/reset-password`):** Re-hashes password with Argon2id, increments `User.tokenVersion`, revokes every active session for that user, clears lockout counters, and marks the reset token used.

---

## 6. MongoDB Collections & Index Architecture

| Collection | Model File | Unique Indexes | TTL / Secondary Indexes |
| --- | --- | --- | --- |
| `users` | `src/modules/users/user.model.ts` | `{ email: 1 }` | `{ role: 1, status: 1 }`, `{ status: 1 }` |
| `role_definitions` | `src/modules/rbac/roleDefinition.model.ts` | `{ role: 1 }` | — |
| `sessions` | `src/modules/auth/session.model.ts` | `{ currentRefreshTokenHash: 1 }` | `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ userId: 1, status: 1 }`, `{ tokenFamilyId: 1 }` |
| `revoked_tokens` | `src/modules/auth/revokedToken.model.ts` | `{ tokenHash: 1 }` | `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ userId: 1, revokedAt: -1 }`, `{ tokenFamilyId: 1 }` |
| `email_verification_tokens` | `src/modules/auth/emailVerificationToken.model.ts` | `{ tokenHash: 1 }` | `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ userId: 1 }` |
| `password_reset_tokens` | `src/modules/auth/passwordResetToken.model.ts` | `{ tokenHash: 1 }` | `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ userId: 1 }` |
| `login_security_events` | `src/modules/audit/securityEvent.model.ts` | — | `{ userId: 1, createdAt: -1 }`, `{ eventType: 1, createdAt: -1 }`, `{ createdAt: -1 }` |
| `business_workspaces` | `src/modules/business/businessWorkspace.model.ts` | — | `{ ownerUserId: 1, createdAt: -1 }` |
| `investor_profiles` | `src/modules/investor/investorProfile.model.ts` | `{ investorUserId: 1 }` | — |

Index synchronization script: `backend/src/scripts/syncIndexes.ts` (`npm.cmd run db:sync-indexes`).

---

## 7. Frontend Integration Architecture

- `frontend/src/app/AuthProvider.tsx` keeps the short-lived access token strictly in React memory and uses `credentials: 'include'` so the browser sends the HttpOnly `lbi_refresh_token` cookie automatically.
- `frontend/src/app/ProtectedRoute.tsx` provides UX-layer guards (`/unauthorized`, `/forbidden`, `/login?expired=1`) while backend middleware remains the authoritative security boundary.
- Both LBI themes (**Theme A: Midnight Crisis** and **Theme B: Barely Working**) are preserved intact in `frontend/src/design-system/tokens.css`.
