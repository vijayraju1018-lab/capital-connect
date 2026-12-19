# LBI — Combined Database Schema & Integrity Report

## 1. Environment Isolation & MongoDB Atlas Readiness

- **Databases:** `lbi_dev` (development), `lbi_test` (automated testing), `lbi_demo` (isolated synthetic demo only).
- **Guards Verified:**
  - `src/config/database.ts` and `src/config/env.ts` enforce `NODE_ENV=test` → `MONGODB_DB_NAME=lbi_test` and forbid `lbi_test`/`lbi_demo` in production.
  - `backend/src/config/database.ts` enforces strict `LBI_ENV` ↔ `MONGODB_DB_NAME` + URI path checks and provides `npm.cmd run db:check`.
- **Atlas Configuration Still Required:** Local `.env` / `backend/.env` is not yet populated with a real Atlas `MONGODB_URI` (tracked as `BLOCKED`; no credentials committed). All automated tests ran against isolated local MongoDB 7.0.14 (`lbi_test` ReplicaSet & standalone).

## 2. Unified Root Backend Collections (ZERO Collisions — 36 Collections)

### Srinu Auth & Core Governance Collections (`src/modules/auth/auth.models.ts`) — 7 Collections
1. `users` (`User`) — unique `email`, compound `{ role: 1, status: 1 }`, `{ status: 1 }`
2. `sessions` (`Session`) — unique `tokenFamilyId`, TTL `expiresAt`, `{ userId: 1, status: 1 }`
3. `revoked_tokens` (`RevokedToken`) — unique `tokenHash`, TTL `expiresAt`
4. `email_verification_tokens` (`EmailVerificationToken`) — unique `tokenHash`, TTL `expiresAt`
5. `password_reset_tokens` (`PasswordResetToken`) — unique `tokenHash`, TTL `expiresAt`
6. `login_security_events` (`SecurityEvent`) — `{ createdAt: -1 }`, `eventType`, `userId`
7. `admin_action_logs` (`AdminActionLog`) — `{ adminUserId: 1, createdAt: -1 }`, `{ targetType: 1, targetId: 1, createdAt: -1 }`

### Lasya Business Owner Enterprise Collections (`src/modules/business-owner/models/`) — 29 Collections
- **Core Business:** `businesses`, `business_owner_profiles`, `business_documents`, `business_audit_logs`
- **Double-Entry Financial Engine:** `financial_accounts`, `ledger_transactions`, `revenue_records`, `expense_records`, `business_assets`, `asset_depreciation_records`, `business_liabilities`, `liability_repayments`, `financial_periods`
- **Industrial & Procurement:** `inventory_items`, `stock_movements`, `suppliers`, `purchase_orders`, `goods_receipts`, `supplier_payments`, `projects`, `work_orders`, `machinery_equipment`, `maintenance_records`, `production_plans`, `production_batches`
- **AI, Reports & Notifications:** `ai_conversations`, `generated_reports`, `business_notifications`, `notification_preferences`

## 3. Financial Calculation & Integrity Verification

Verified via automated MongoDB ReplicaSet transaction tests on `lbi_test`:
- Exact integer minor-unit / decimal string arithmetic (`money.util.ts`) — zero floating-point drift.
- Balanced double-entry enforcement (`SUM(debits) === SUM(credits)`), immutable posted ledger history, reversal/adjustment trails, closed financial period write protection, and Indian FY (`April–March`, e.g., `FY2026-27`) boundaries.
- Verified P&L (`totalRevenue: 120000.00`, `totalExpenses: 30000.00`, `netProfit: 90000.00`), Balance Sheet, Cash Flow, and Trial Balance reconciliation (`overallReconciled: true`) in `combined-srinu-lasya.integration.test.ts` and Lasya's Phase 3–5 suites.
