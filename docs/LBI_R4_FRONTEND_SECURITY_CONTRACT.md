# LBI — Canonical R4 Frontend Security & Authentication Integration Contract

**Audience:** Supraja (Frontend Auth & Protected Routes) & Full-Stack Portal Integrators  
**Backend Security Owner:** Srinu (`src/modules/auth/`, `src/modules/admin/`, `src/modules/documents/`, `src/app.ts`)  
**Base URL:** `http://localhost:5000/api/v1` (via Vite proxy or `VITE_API_BASE_URL`)  
**Status:** Canonical & Active on `feature/srinu-master-ai` (Zero breaking changes made to existing auth contracts)

---

## 1. Authentication Endpoint Contracts (`/api/v1/auth`)

All auth requests must send `credentials: 'include'` so HttpOnly refresh cookies (`lbi_refresh_token`) work reliably.

| Method & Endpoint | Auth | Request Body | Success Response |
|---|---|---|---|
| `POST /api/v1/auth/register` | Public (rate-limited) | `{ fullName, email, password, role }` (`role` strictly in `BUSINESS_OWNER \| INVESTOR \| CUSTOMER`; Admin roles rejected with `400/422`) | `201 { success: true, message, data: { user, emailVerificationRequired: true } }` |
| `POST /api/v1/auth/verify-email` | Public (rate-limited) | `{ token }` (user account email-activation token — **NOT** a business verification token) | `200 { success: true, message }` |
| `POST /api/v1/auth/resend-verification` | Public (rate-limited) | `{ email }` (non-enumerating response) | `200 { success: true, message }` |
| `POST /api/v1/auth/login` | Public (rate-limited) | `{ email, password, deviceName? }` | `200 { success: true, data: { user, permissions, accessToken, expiresInMs, sessionId } }` + sets HttpOnly `lbi_refresh_token` cookie |
| `POST /api/v1/auth/refresh` | Cookie `lbi_refresh_token` | None required (reads HttpOnly cookie; rotates refresh token) | `200 { success: true, data: { user, permissions, accessToken, expiresInMs, sessionId } }` + sets rotated cookie |
| `POST /api/v1/auth/logout` | Bearer JWT / Cookie | None | `200 { success: true, message }` + revokes session & clears cookie |
| `POST /api/v1/auth/forgot-password` | Public (rate-limited) | `{ email }` (non-enumerating) | `200 { success: true, message }` |
| `POST /api/v1/auth/reset-password` | Public (rate-limited) | `{ token, newPassword }` (revokes all active sessions) | `200 { success: true, message }` |
| `GET /api/v1/auth/me` | Bearer JWT | — | `200 { success: true, data: { user, permissions } }` |
| `GET /api/v1/auth/sessions` | Bearer JWT | — | `200 { success: true, data: { sessions } }` |
| `DELETE /api/v1/auth/sessions/:sessionId` | Bearer JWT | — | `200 { success: true, message }` |

**Password Policy:** Minimum 12 characters (max 128), at least 1 uppercase, 1 lowercase, 1 digit, and 1 special character.

---

## 2. Access & Refresh Token Behavior

- **Access Token (JWT):** Short-lived (`15m`, `expiresInMs: 900000`). Store in React memory (`AuthProvider` state) — **never** persist in `localStorage` if avoidable, and always pass via `Authorization: Bearer <accessToken>`.
- **Refresh Token:** Stored exclusively in an `HttpOnly`, `SameSite=Lax` cookie (`lbi_refresh_token`). Rotated on every `/auth/refresh` call; token reuse revokes the session family.
- **Session Revocation & Suspension:** Backend checks `SessionModel` and `UserModel.status` (`ACTIVE`) plus `tokenVersion` on every authenticated request. Suspended or revoked accounts immediately receive `401` even with an unexpired JWT.

---

## 3. Canonical Roles & Permissions

### Canonical Roles (`src/modules/auth/permissions.ts`)
- **Portal Self-Register Roles:** `BUSINESS_OWNER`, `INVESTOR`, `CUSTOMER`
- **Admin Governance Roles (Admin-provisioned only, never self-registered):** `SUPER_ADMIN`, `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN`

### Permission Enforcement
- The login and `/auth/me` payloads return `permissions: string[]` (effective role + custom permissions).
- Frontend navigation may hide links using `hasPermission(...)` for UX, **but backend RBAC & resource ownership checks are the sole security boundary**.

---

## 4. Protected-Route Expectations (Frontend)

| Portal Route Prefix | Allowed Roles | Unauthorized Redirect / Screen |
|---|---|---|
| `/owner/*` | `BUSINESS_OWNER` | Unauthenticated → `/login` (401); wrong role → `403 Forbidden` screen |
| `/investor/*` | `INVESTOR` | Unauthenticated → `/login` (401); wrong role → `403 Forbidden` screen |
| `/admin/*` | `SUPER_ADMIN`, `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN` | Unauthenticated → `/login` (401); wrong role → `403 Forbidden` screen |
| `/customer/*` | `CUSTOMER` (public directory `/businesses/*` is public) | Unauthenticated → `/login` for saved items/enquiries |

---

## 5. Standard API Error Envelope & HTTP Status Semantics

All backend error responses follow:
```json
{
  "success": false,
  "error": {
    "code": "MACHINE_READABLE_ERROR_CODE",
    "message": "Human-readable safe error description",
    "details": []
  },
  "requestId": "uuid-v4"
}
```

| HTTP Status | Meaning | Expected Frontend Handling |
|---|---|---|
| **`401 Unauthorized`** | Missing/expired/invalid JWT, revoked session, or suspended account (`TOKEN_EXPIRED`, `INVALID_TOKEN`, `AUTH_REQUIRED`) | Attempt **one** silent `POST /api/v1/auth/refresh`. If refresh fails, clear auth state and redirect to `/login?expired=1`. |
| **`403 Forbidden`** | Authenticated user lacks role permission, business ownership, deal participation, or investor disclosure (`FORBIDDEN`, `DOCUMENT_ACCESS_DENIED`, `DEAL_ACCESS_FORBIDDEN`, `AI_PROHIBITED_ACTION`) | Do **not** log the user out; display a clear permission/access denied alert and preserve navigation. |
| **`404 Not Found`** | Missing or non-disclosed private resource | Show empty/not-found state without exposing private resource metadata. |
| **`429 Too Many Requests`** | Rate limit exceeded (`RATE_LIMIT_EXCEEDED`, `DOCUMENT_UPLOAD_RATE_LIMITED`, `MASTER_AI_RATE_LIMITED`, `API_RATE_LIMIT_EXCEEDED`) | Respect `RateLimit-Reset` / `Retry-After` headers; disable rapid re-submission and show a friendly cooldown notice. |

---

## 6. Financial & Document Disclosure Restrictions

- **Business Financials (`/api/v1/business-owner/businesses/:id/revenues|expenses|financials/*`):** Accessible strictly to the owning `BUSINESS_OWNER` and authorized `ADMIN`. `CUSTOMER` and non-owning accounts always receive `403`.
- **Investor Disclosures & Risk Scores (`/api/v1/investor/*`, `POST /api/v1/ai/master/risk-score`):** Investors can ONLY view summaries and risk scores for businesses where `verificationStatus === 'approved'` AND `investorDisclosure.profileDiscoverable === true`.
- **Private Documents (`/api/v1/documents/*`):** Never expect public URLs or raw `storageKey` fields. Always fetch downloads/previews with `Authorization: Bearer <accessToken>` as a `Blob` (`GET /api/v1/documents/:id/download` or `/preview`).
- **Business Verification Rule:** There is **no** business verification-token input or API. Business approval occurs strictly via document upload + Admin review.

---

## 7. Logout & Session-Expiry Behavior

1. **User Sign Out:** Call `POST /api/v1/auth/logout`, clear in-memory `accessToken` and `user`, clear any portal-scoped cached state, and navigate to `/login`.
2. **Session Expiry:** When `/auth/refresh` returns `401`, immediately clear in-memory session state and navigate to `/login?expired=1` showing the existing session-expired banner (`LoginPage.tsx`).
