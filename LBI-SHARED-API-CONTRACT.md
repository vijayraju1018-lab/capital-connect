# LBI — Shared Backend API & Integration Contract (For Vijay & Suprajah)

**Base URL (Local Combined Server):** `http://localhost:5000/api/v1`  
**Unified Server Entrypoint:** `src/server.ts` (`createIntegratedApp()` in `src/app.ts`)

## 1. Shared Authentication Contract (`Srinu -> All Modules`)

- **Authorization Header:** `Authorization: Bearer <JWT_ACCESS_TOKEN>` (HS256, `iss: lbi-core-auth`, `aud: lbi-platform`, default TTL `15m`).
- **Refresh Cookie:** `HttpOnly` cookie `lbi_refresh_token` scoped to `/api/v1/auth` with automatic rotation and token-family reuse revocation.
- **Verified Identity Attached to Express Requests:**
  - `req.auth` (Srinu native): `{ userId, email, fullName, role, permissions, sessionId, tokenVersion, jti }`
  - `req.user` (Shared `AuthMiddlewareContract`): `{ userId, email, role, roles, permissions, isVerified, sessionId }`
- **Identity Namespace Rule:** `userId` is ALWAYS `User._id.toString()` (24-char MongoDB ObjectId hex string). Never trust client headers or body fields for `ownerId` / `investorUserId`.

### Role Mapping Table

| Canonical DB Role (`users.role`) | `req.user.role` (`AuthMiddlewareContract`) | Self-Registration Allowed? |
| --- | --- | --- |
| `BUSINESS_OWNER` | `business_owner` | Yes (`POST /api/v1/auth/register`) |
| `INVESTOR` | `investor` | Yes (`POST /api/v1/auth/register`) |
| `CUSTOMER` | `undefined` (strictly denied from business-owner/investor/admin routes) | Yes (`POST /api/v1/auth/register`) |
| `ADMIN`, `BUSINESS_VERIFIER`, `INVESTOR_VERIFIER`, `COMPLIANCE_REVIEWER`, `SUPPORT_ADMIN` | `admin` (guarded by granular `permissions[]`) | **No** (Admin-provisioned only) |
| `SUPER_ADMIN` | `super_admin` | **No** (Controlled provisioning only) |

## 2. Standard Response & Error Envelopes (Unified Root Backend `src/`)

- **Success:** `{ "success": true, "message": "...", "data": { ... }, "meta"?: { "pagination": { ... } }, "requestId": "..." }`
- **Error:** `{ "success": false, "error": { "code": "ERROR_CODE", "message": "...", "details"?: [...] }, "requestId": "..." }`
- **Standard Auth Error Codes:** `401 AUTH_MISSING_TOKEN`, `401 TOKEN_EXPIRED`, `401 INVALID_TOKEN`, `401 AUTH_TOKEN_REVOKED`, `401 AUTH_SESSION_EXPIRED`, `403 FORBIDDEN_ROLE`, `403 FORBIDDEN_PERMISSION`, `403 CROSS_BUSINESS_ACCESS_DENIED`, `429 RATE_LIMIT_EXCEEDED`.

## 3. Active Combined API Endpoints (`src/routes/index.ts`)

| Prefix | Owner | Core Capabilities |
| --- | --- | --- |
| `GET /api/v1/health` | Shared | Health & MongoDB readiness status |
| `/api/v1/auth/*` | Srinu | `POST /register`, `/verify-email`, `/login`, `/refresh`, `/logout`, `/logout-all`, `/forgot-password`, `/reset-password`; `GET /me`, `/sessions`; `DELETE /sessions/:sessionId` |
| `/api/v1/admin/*` | Srinu | `GET /users`, `POST /users/:userId/suspend`, `/reactivate`, `PATCH /users/:userId/role`, `/permissions`, `GET /audit-events`, `/action-logs` |
| `/api/v1/business-owner/*` | Lasya (Protected by Srinu JWT) | Owner profile & reps, business registration, document uploads, verification submit & admin review, double-entry ledger, revenues, expenses, assets/depreciation, liabilities, P&L/balance sheet/cash flow/reconciliation/period close, inventory, suppliers, POs, GRNs, projects, work orders, machinery, maintenance, production plans/batches, BI analytics, AI analyst & root-cause, PDF reports, notifications, investor disclosure settings |

*(Additional Srinu modules currently verified in `backend/src/` and ready to merge post-ADR-001: `/api/v1/agreements`, `/api/v1/support`, `/api/v1/public`, `/api/v1/customer`, `/api/v1/investors`, and extended `/api/v1/admin` queues.)*

## 4. Integration Contract for Vijay Raju (Investor Backend)

Before writing new investor code, note what **already exists**:
1. **Lasya's Exported Read-Only Cross-Module Facades (`src/modules/business-owner/index.ts`):**
   - `businessReadService.getApprovedBusinessSummary(businessId)` — returns discoverable approved business summary only when `verificationStatus === 'approved'` and `investorDisclosure.profileDiscoverable === true`.
   - `businessFinancialReadService.getApprovedBusinessFinancialSummary(businessId, req.user, options)` — returns `BusinessFinancialSummaryContract` (`profitAndLoss: { totalRevenue, totalExpenses, netProfit }`, `cashFlow: { cashInflows, cashOutflows, netCashFlow, closingCashBalance }`) strictly for `req.user.role === 'investor'` on disclosed businesses.
   - `businessInvestorReadService.listApprovedDocuments({ businessId, actor })` & `readApprovedDocument({ businessId, documentId, actor, storage })`.
2. **Srinu's Existing Investor Module (`backend/src/modules/investor/`):**
   - Already implements `InvestorProfile`, `InvestorPreferences`, `InvestorFinancialProfile`, `InvestorVerification` (KYC), `InvestorWatchlist`, `InvestorBusinessInterest`, `InvestorDueDiligenceNote`, `InvestorComparison`, and Investor AI Research.
   - **Recommendation:** Mount Vijay's Investor router at `/api/v1/investor` in `src/routes/index.ts` using `createSharedAuthContract().authenticate` + `authorizeRoles('investor')` and consume Lasya's 3 exported read services directly — never query Lasya's private `LedgerTransaction` or unapproved `BusinessDocument` collections directly.

## 5. Integration Requirements for Suprajah (Frontend)

- Send `credentials: 'include'` on `/api/v1/auth/login`, `/refresh`, and `/logout` so `HttpOnly` refresh cookies work over CORS (`CORS_ORIGINS=http://localhost:3000,http://localhost:5173`).
- Store JWT access tokens in memory only (never `localStorage`) and attach `Authorization: Bearer <accessToken>` on protected API calls.
- Read `res.data` from `{ success: true, data, meta }` on root `/api/v1/auth`, `/api/v1/admin`, and `/api/v1/business-owner` endpoints; handle `401` by triggering a single `/api/v1/auth/refresh` attempt before redirecting to `/login?expired=1`.
- Never execute real-money brokerage/trading flows; keep all investment expressions explicitly labeled non-binding.
