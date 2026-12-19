# LBI — Unified Authoritative API Documentation

**Base URL (Local Dev):** `http://localhost:5000/api/v1`  
**Frontend Dev Proxy:** `http://localhost:3000` -> proxies `/api/*` and `/health` to `http://localhost:5000`  
**Authentication:** `Authorization: Bearer <accessToken>` + `HttpOnly` cookie `lbi_refresh_token` (`path=/api/v1/auth`)

---

## Standard Response Envelopes

### Success Envelope
```json
{
  "success": true,
  "message": "Admin governance dashboard fetched",
  "data": { "kpis": { "totalUsers": 18 } },
  "requestId": "9f459f6a-6e04-40ed-8738-044680351ded"
}
```

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN_PERMISSION",
    "message": "Missing required permission"
  },
  "requestId": "9f459f6a-6e04-40ed-8738-044680351ded"
}
```

---

## 1. Health & Readiness (`/api/v1/health`)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Public | Liveness + MongoDB status (`lbi_dev` / `lbi_test` / `lbi_demo`) |
| `GET` | `/api/v1/health/ready` | Public | Readiness check (`200` when MongoDB `readyState === 1`, else `503`) |

## 2. Shared Authentication & Sessions (`/api/v1/auth`)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public (rate-limited) | Self-register `BUSINESS_OWNER`, `INVESTOR`, or `CUSTOMER` |
| `POST` | `/api/v1/auth/verify-email` | Public (rate-limited) | Verify account email via single-use hashed token |
| `POST` | `/api/v1/auth/resend-verification` | Public (rate-limited) | Non-enumerating verification resend |
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Argon2id login -> returns `{ user, permissions, accessToken, expiresInMs, sessionId }` + sets `HttpOnly` refresh cookie |
| `POST` | `/api/v1/auth/refresh` | Refresh cookie/body | Rotates refresh token; reuse revokes entire token family |
| `POST` | `/api/v1/auth/logout` | Bearer | Revokes active session & clears refresh cookie |
| `POST` | `/api/v1/auth/logout-all` | Bearer | Increments `tokenVersion`, revokes all active sessions |
| `POST` | `/api/v1/auth/forgot-password` | Public (rate-limited) | Non-enumerating password reset dispatch |
| `POST` | `/api/v1/auth/reset-password` | Public (rate-limited) | Resets password & revokes all existing sessions |
| `GET` | `/api/v1/auth/me` | Bearer | Current user, effective permissions, and `sessionId` |
| `GET` | `/api/v1/auth/sessions` | Bearer | Active/recent sessions with `currentSessionId` |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | Bearer | Revoke a specific session |

## 3. Admin Governance Portal (`/api/v1/admin`)
| Method | Endpoint | Required Permission | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/dashboard` | `admin:dashboard:read` | Real DB KPIs, verification workload, monthly growth, recent activity |
| `GET` | `/api/v1/admin/rbac/matrix` | `admin:dashboard:read` | Canonical roles, admin roles, permission mappings |
| `GET` | `/api/v1/admin/users/directory` | `admin:users:read` | Searchable, filterable, paginated user directory |
| `POST` | `/api/v1/admin/users/:userId/suspend` | `admin:users:suspend` | Suspend user & revoke active sessions (admin-boundary guarded) |
| `POST` | `/api/v1/admin/users/:userId/reactivate` | `admin:users:reactivate` | Reactivate suspended user |
| `PATCH` | `/api/v1/admin/users/:userId/status` | `admin:users:suspend` | Update user account status with audit reason |
| `POST` | `/api/v1/admin/users/:userId/sessions/revoke` | `admin:users:sessions:revoke` | Force-revoke all user sessions |
| `PATCH` | `/api/v1/admin/users/:userId/role` | `super_admin:role:assign` | Assign canonical role (`SUPER_ADMIN` only, no self-change) |
| `PATCH` | `/api/v1/admin/users/:userId/permissions` | `super_admin:permission:assign` | Assign custom permissions (blocks privilege escalation) |
| `GET` | `/api/v1/admin/businesses` | `admin:business:read` | Searchable business directory & verification queue |
| `POST` | `/api/v1/admin/businesses/:businessId/verification/review` | `admin:business:verify` | Approve / Reject / Request Info / Under Review |
| `POST` | `/api/v1/admin/businesses/:businessId/suspend` | `admin:business:manage` | Suspend business & hide from public/investor discovery |
| `POST` | `/api/v1/admin/businesses/:businessId/reactivate` | `admin:business:manage` | Reactivate suspended business |
| `PATCH` | `/api/v1/admin/businesses/:businessId/disclosure` | `admin:business:manage` | Manage `visibilityTier` (`OWNER_PRIVATE` / `INVESTOR_DISCLOSED` / `PUBLIC`) |
| `GET` | `/api/v1/admin/investors` | `admin:investor:read` | Investor directory with KYC status & compliance flag counts |
| `POST` | `/api/v1/admin/investors/:userId/verification/review` | `admin:investor:kyc:review` | Manual investor KYC review |
| `POST` | `/api/v1/admin/investors/:userId/compliance-flags` | `admin:investor:compliance` | Attach structured compliance flag to investor |
| `GET` / `POST` | `/api/v1/admin/opportunities` | `admin:opportunity:review` | List or queue informational investment opportunities |
| `POST` | `/api/v1/admin/opportunities/:opportunityId/review` | `admin:opportunity:review` | Publish / Correction Required / Reject / Unpublish (requires verified business) |
| `GET` | `/api/v1/admin/documents` | `admin:document:review` | List canonical business documents & active agreements |
| `POST` | `/api/v1/admin/documents/business/:documentId/review` | `admin:document:review` | Approve / Reject / Under Review business document + audit |
| `GET` | `/api/v1/admin/documents/business/:documentId/download` | `admin:document:review` | Authorized download metadata + `document_review_audits` entry |
| `GET` / `POST` | `/api/v1/admin/compliance/cases` | `admin:compliance:manage` | List or open compliance cases |
| `PATCH` | `/api/v1/admin/compliance/cases/:caseId` | `admin:compliance:manage` | Transition compliance case status with audit note |
| `GET` | `/api/v1/admin/compliance/audit-stream` | `admin:audit:read` | Read-only immutable admin actions, document accesses, security events |
| `GET` / `PATCH` / `POST` | `/api/v1/admin/support/tickets*` | `admin:support:manage` | Support queue, status updates, user-visible & internal notes |
| `GET` | `/api/v1/admin/analytics` | `admin:analytics:read` | Platform BI aggregations (industry, geo, turnaround, revenue/expense in paise) |
| `POST` | `/api/v1/admin/ai-analyst` | `admin:ai:use` | Advisory-only PII-free Admin AI Analyst with deterministic fallback |
| `GET` / `PATCH` | `/api/v1/admin/config` | `admin:dashboard:read` / `admin:config:manage` | Non-secret platform configuration & announcements |

## 4. Other Authoritative Platform Prefixes
- **Business Owner Enterprise Engine (`/api/v1/business-owner`):** Profile, Businesses, Documents, Verification submit, Double-entry Financial Accounts/Ledger/Revenues/Expenses/Assets/Liabilities/Periods, Inventory/Suppliers/POs/Receipts/Payments, Projects/Work Orders/Machinery/Maintenance/Production, BI Analytics, AI Business Analyst, PDF Reports, Notifications, Investor Disclosure, and Website Builder (`/businesses/:businessId/website*`, `/businesses/:businessId/enquiries*`).
- **Investor Foundation (`/api/v1/investor`):** Profile, KYC submission, Verified Opportunity Discovery, Lasya Business & Financial Read Facades, Watchlist, Non-Binding Expressions of Interest, Private Due Diligence Notes.
- **Agreements & Consent (`/api/v1/agreements`):** Templates, Versions, User Acceptance, Revocable Consents.
- **Support Tickets (`/api/v1/support`):** User ticket submission, participant-isolated thread viewing (strips `INTERNAL_NOTE`).
- **Public Discovery & Customer Portal (`/api/v1/public`, `/api/v1/customer`):** Public Directory, `/b/:slug`, `/sitemap.xml`, Customer Profile, Saved Businesses, Recent Searches, Customer Enquiries.

## 5. Frontend API Alignment Notes (For Suprajah)
- **Already aligned to authoritative root `src/`:** `authApi.ts`, `adminApi.ts`, `healthApi.ts`, `types/auth.ts`, `customerPublicApi.ts` (public/customer/support routes; owner website paths use `/api/v1/business-owner/businesses/:id/website*` on root `src/`).
- **Pending path alignment for Suprajah's Frontend:** `ownerApi.ts` (`/api/v1/businesses` & `/api/v1/owner/:id/*` -> Lasya's `/api/v1/business-owner/businesses*`) and `investorApi.ts` (`/api/v1/investors/*` -> `/api/v1/investor/*` + Vijay's upcoming extensions).
