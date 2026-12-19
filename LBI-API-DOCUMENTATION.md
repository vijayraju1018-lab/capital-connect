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
  "message": "Investor research dossier fetched",
  "data": { "businessId": "67...", "financialsPaise": { "revenuePaise": 25000000 } },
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

## 3. Investor Portal (`/api/v1/investor`)
| Method | Endpoint | Required Permission | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/investor/onboarding-status` | `investor:profile:read:own` | Persisted investor onboarding & KYC checklist |
| `GET` / `PUT` | `/api/v1/investor/profile` | `investor:profile:read:own` / `write:own` | Individual/organization investor profile |
| `GET` / `PUT` | `/api/v1/investor/preferences` | `investor:profile:read:own` / `write:own` | Sector, geography, ticket range (paise), risk appetite |
| `GET` / `PUT` | `/api/v1/investor/financial-profile` | `investor:profile:read:own` / `write:own` | Financial suitability declaration |
| `POST` | `/api/v1/investor/kyc` | `investor:verification:manage:own` | Hashed PAN + KYC documents submission for manual admin review |
| `GET` | `/api/v1/investor/opportunities` | `investor:discovery:read` | Search/filter verified & disclosed businesses (`q`, `industry`, `category`, `state`, `district`, `city`, `businessStage`, `maxTargetPaise`, `onlyPublished`) |
| `GET` | `/api/v1/investor/opportunities/:businessId/dossier` | `investor:discovery:read` | Full research dossier (integer-paise financials, operational indicators, risk score, approved docs, own DD notes) |
| `GET` | `/api/v1/investor/opportunities/:businessId/risk-assessment` | `investor:discovery:read` | Deterministic risk score & evidence factors |
| `GET` | `/api/v1/investor/opportunities/:businessId/financial-summary` | `investor:discovery:read` | Lasya disclosed financial summary facade |
| `GET` | `/api/v1/investor/opportunities/:businessId/documents` | `investor:discovery:read` | Lasya approved disclosable documents facade |
| `POST` | `/api/v1/investor/opportunities/:businessId/ai-research` | `investor:ai:use:own` | Persisted AI + deterministic research report (graceful fallback when LLM unconfigured) |
| `GET` | `/api/v1/investor/reports` | `investor:research:manage:own` | List caller's saved investment research reports |
| `GET` / `POST` / `DELETE` | `/api/v1/investor/comparisons*` | `investor:research:manage:own` | Side-by-side comparison of 2–4 verified businesses (persisted integer-paise snapshots) |
| `GET` / `POST` / `DELETE` | `/api/v1/investor/watchlist*` | `investor:watchlist:manage:own` | Named watchlist folders, private notes & update alerts |
| `GET` / `POST` / `PATCH` | `/api/v1/investor/due-diligence*` | `investor:research:manage:own` | Strictly investor-isolated due-diligence notes |
| `GET` / `POST` / `PATCH` | `/api/v1/investor/interests*` | `investor:interest:manage:own` | Non-binding EOIs (`isNonBindingExpressionOnly: true`) & withdrawal |
| `GET` / `POST` | `/api/v1/investor/interests/:interestId/messages` | `investor:interest:manage:own` | Participant-isolated investor-owner conversation thread |
| `GET` | `/api/v1/investor/portfolio` | `investor:portfolio:read:own` | Informational non-binding portfolio summary (integer paise) |
| `GET` | `/api/v1/investor/analytics` | `investor:portfolio:read:own` | Engagement funnel, risk-band distribution & watchlist sectors |
| `GET` / `PATCH` | `/api/v1/investor/notifications*` | `investor:profile:read:own` | Investor notifications & read-state tracking |

## 4. Business Owner Portal (`/api/v1/business-owner`)
- **Enterprise Modules (Lasya):** Owner Profile, Businesses, Documents, Verification Submit, Double-Entry Financial Accounts/Ledger/Revenues/Expenses/Assets/Liabilities/Periods, Inventory/Suppliers/POs/Receipts/Payments, Projects/Work Orders/Machinery/Maintenance/Production, BI Analytics, AI Business Analyst, PDF Reports, Notifications, Investor Disclosure.
- **Owner Website Builder (Srinu):** `/businesses/:businessId/website`, `/website/publish`, `/website/unpublish`, `/website/analytics`, `/enquiries`, `/enquiries/:enquiryId/respond`.
- **Owner Investor Relations (Unified):**
  - `POST` / `GET /api/v1/business-owner/businesses/:businessId/opportunities` (`business:investor-relations:manage:own`) — Submit investment opportunity on verified business for Admin approval.
  - `GET` / `PATCH /api/v1/business-owner/businesses/:businessId/investor-interests*` — Review & accept/decline investor EOIs (creates investor notifications + audit logs).
  - `GET` / `POST /api/v1/business-owner/businesses/:businessId/investor-interests/:interestId/messages` — Reply to investor on active interest thread.

## 5. Admin Governance (`/api/v1/admin`), Agreements (`/api/v1/agreements`), Support (`/api/v1/support`), Public & Customer (`/api/v1/public`, `/api/v1/customer`)
- Full 24-endpoint Admin Governance suite (Dashboard, RBAC matrix, Users directory/suspend/reactivate/sessions revoke/roles/permissions, Businesses verify/suspend/reactivate/disclosure, Investors directory/KYC/compliance flags, Opportunities governance, Documents review/download audit, Compliance cases, Support queue, Platform BI Analytics, Advisory Admin AI Analyst, Platform Config, Immutable Audit Stream).
- Agreements & Revocable Consent, Participant-Isolated Support Tickets, Public Business Directory + SEO `/b/:slug` + `/sitemap.xml`, Customer Portal profile/saved businesses/enquiries.

## 6. Frontend API Alignment Status (Completed)
- **All 6 Frontend API clients are now connected to authoritative root `src/server.ts` (`/api/v1/*`):**
  1. `frontend/src/api/healthApi.ts` -> `/api/v1/health`
  2. `frontend/src/api/authApi.ts` -> `/api/v1/auth/*`
  3. `frontend/src/api/ownerApi.ts` -> `/api/v1/business-owner/*` (Lasya enterprise modules + Owner Opportunity submission + Investor EOI review/messaging)
  4. `frontend/src/api/investorApi.ts` -> `/api/v1/investor/*` (Discovery, Dossier, Risk Assessment, Comparisons, Watchlists, AI Research, Reports, Interests, Messaging, Portfolio, Analytics, Notifications)
  5. `frontend/src/api/adminApi.ts` -> `/api/v1/admin/*` (Full 24-endpoint Admin Governance suite)
  6. `frontend/src/api/customerPublicApi.ts` -> `/api/v1/public/*`, `/api/v1/customer/*`, `/api/v1/support/*`, and `/api/v1/business-owner/businesses/:id/website*` / `/enquiries*`
