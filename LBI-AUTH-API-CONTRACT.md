# LBI — Authentication & Core RBAC API Contract (Phase 1)

**Base URL (Local Dev):** `http://localhost:5000/api/v1`  
**Content-Type:** `application/json`  
**Correlation Header:** `x-request-id` (returned on every response)

---

## 1. Standard Response Envelopes

### Success
```json
{
  "status": "ok",
  "data": { "...": "..." },
  "requestId": "uuid"
}
```

### Error
```json
{
  "status": "error",
  "code": "MACHINE_READABLE_ERROR_CODE",
  "message": "Human-readable explanation",
  "details": [],
  "requestId": "uuid"
}
```

---

## 2. Health Endpoints

| Method | Path | Auth | Response |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | `200` — service, phase, environment, `targetDatabase`, `databaseConnection`, uptime, timestamp |
| `GET` | `/api/v1/health` | Public | Same payload as `/health` |

---

## 3. Authentication & Session Endpoints (`/api/v1/auth`)

| Method | Path | Auth | Request Body / Params | Success Response | Key Error Codes |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public (Rate-limited) | `{ email, fullName, password, role }` (`BUSINESS_OWNER \| INVESTOR \| CUSTOMER`) | `201` `{ user, message }` (`PENDING_VERIFICATION`) | `400 VALIDATION_ERROR`, `403 FORBIDDEN_PRIVILEGE_ESCALATION`, `409 AUTH_EMAIL_ALREADY_REGISTERED`, `429 RATE_LIMIT_EXCEEDED` |
| `POST` | `/auth/verify-email` | Public (Rate-limited) | `{ token }` | `200` `{ message }` (activates account) | `401 AUTH_VERIFICATION_TOKEN_INVALID` |
| `POST` | `/auth/resend-verification` | Public (Rate-limited) | `{ email }` | `200` `{ message }` (non-enumerating) | `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED` |
| `POST` | `/auth/login` | Public (Rate-limited) | `{ email, password, deviceName? }` | `200` `{ user, permissions, accessToken, expiresInMs, sessionId }` + `Set-Cookie: lbi_refresh_token` (`HttpOnly`) | `401 AUTH_INVALID_CREDENTIALS`, `403 AUTH_EMAIL_NOT_VERIFIED`, `403 AUTH_ACCOUNT_SUSPENDED`, `423 AUTH_ACCOUNT_LOCKED`, `429 RATE_LIMIT_EXCEEDED` |
| `POST` | `/auth/refresh` | Refresh Cookie (`lbi_refresh_token`) or `{ refreshToken }` | Optional `{ refreshToken }` | `200` `{ user, permissions, accessToken, expiresInMs, sessionId }` + rotated `Set-Cookie` | `401 AUTH_MISSING_REFRESH_TOKEN`, `401 AUTH_SESSION_EXPIRED`, `401 AUTH_TOKEN_REVOKED`, `401 AUTH_REFRESH_REUSE_DETECTED` |
| `POST` | `/auth/logout` | Bearer Access Token | — | `200` `{ message }` (revokes current session, clears cookie) | `401` |
| `POST` | `/auth/logout-all` | Bearer Access Token | — | `200` `{ message, revokedCount }` (revokes all sessions, increments `tokenVersion`) | `401` |
| `POST` | `/auth/forgot-password` | Public (Rate-limited) | `{ email }` | `200` `{ message }` (always identical — non-enumerating) | `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED` |
| `POST` | `/auth/reset-password` | Public (Rate-limited) | `{ token, newPassword }` | `200` `{ message }` (updates Argon2id hash, revokes all sessions) | `400 VALIDATION_ERROR`, `401 AUTH_RESET_TOKEN_INVALID` |
| `GET` | `/auth/me` | Bearer (`auth:profile:read:own`) | — | `200` `{ user, permissions, sessionId }` | `401` |
| `GET` | `/auth/sessions` | Bearer (`auth:session:read:own`) | — | `200` `{ currentSessionId, sessions[] }` | `401` |
| `DELETE` | `/auth/sessions/:sessionId` | Bearer (`auth:session:revoke:own`) + Ownership | `:sessionId` (24-hex ObjectId) | `200` `{ message, sessionId }` | `400`, `403 FORBIDDEN_OWNERSHIP`, `404 SESSION_NOT_FOUND` |

**Password Policy:** Minimum 10 characters, maximum 128 characters, at least 1 uppercase letter, 1 lowercase letter, 1 digit, and 1 special character.

---

## 4. Tenant-Isolated Business Owner Endpoints (`/api/v1/businesses`)

| Method | Path | Permission | Ownership Enforcement | Response |
| --- | --- | --- | --- | --- |
| `POST` | `/businesses/workspaces` | `business:workspace:write:own` | Bound to `req.auth.userId` | `201` workspace |
| `GET` | `/businesses/workspaces` | `business:workspace:read:own` | Query filtered by `{ ownerUserId: req.auth.userId }` | `200` `{ workspaces[] }` |
| `GET` | `/businesses/workspaces/:businessId` | `business:workspace:read:own` | `assertOwnership(ownerUserId)` (IDOR → `403 FORBIDDEN_OWNERSHIP`) | `200` workspace |

---

## 5. Tenant-Isolated Investor Endpoints (`/api/v1/investors`)

| Method | Path | Permission | Ownership Enforcement | Response |
| --- | --- | --- | --- | --- |
| `PUT` | `/investors/profile` | `investor:profile:write:own` | Upsert scoped to `{ investorUserId: req.auth.userId }` | `200` profile |
| `GET` | `/investors/profile/me` | `investor:profile:read:own` | Query scoped to `{ investorUserId: req.auth.userId }` | `200` profile |
| `GET` | `/investors/profiles/:profileId` | `investor:profile:read:own` | `assertOwnership(investorUserId)` (IDOR → `403 FORBIDDEN_OWNERSHIP`) | `200` profile |

---

## 6. Admin Governance Endpoints (`/api/v1/admin`)

| Method | Path | Permission | Boundary Enforcement | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/admin/users` | `admin:users:read` | `ADMIN` or `SUPER_ADMIN` only | `200` `{ users[] }` (never includes `passwordHash`) |
| `POST` | `/admin/users/:userId/suspend` | `admin:users:suspend` | `{ reason }`; blocks self-suspend & `ADMIN` suspending `ADMIN`/`SUPER_ADMIN`; revokes all sessions immediately | `200` `{ user, revokedSessions }` |
| `POST` | `/admin/users/:userId/reactivate` | `admin:users:reactivate` | Blocks `ADMIN` reactivating `ADMIN`/`SUPER_ADMIN` | `200` `{ user }` |
| `PATCH` | `/admin/users/:userId/role` | `super_admin:role:assign` | **`SUPER_ADMIN` only**; blocks self role change; increments `tokenVersion` | `200` `{ user }` |
| `GET` | `/admin/audit-events` | `admin:audit:read` | `ADMIN` or `SUPER_ADMIN` only; sanitized metadata | `200` `{ events[] }` |
