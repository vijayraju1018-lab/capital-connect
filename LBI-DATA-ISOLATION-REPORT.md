# LBI — Data Isolation & Tenant Security Report (Phase 2)

**Workspace:** `C:\Projects\LBI\backend`  
**Date:** 2026-12-18

---

## 1. Multi-Tenant Isolation Model

LBI enforces **backend-only isolation** across all four portals without relying on frontend filtering:

1. **Business Owner Isolation:**
   - Every business record (`businesses`, `business_profiles`, `business_registrations`, `business_documents`, `business_verifications`) and all 14 industrial collections carry `ownerUserId` and/or `businessId`.
   - List endpoints (`GET /api/v1/businesses`, `GET /api/v1/industrial/:businessId/inventory`) filter directly at the MongoDB query layer (`{ ownerUserId: req.auth.userId }`).
   - Direct resource access (`GET /api/v1/businesses/:businessId`, `GET /api/v1/businesses/:businessId/documents`, `PUT /api/v1/industrial/:businessId/profile`) enforces `assertOwnership()` and logs `OWNERSHIP_VIOLATION` on cross-business attempts (`403 FORBIDDEN_OWNERSHIP`).
   - **Cross-Business Relational Injection Prevention:** Creating a `WorkOrder` or `MaterialConsumption` verifies that `projectId`, `workOrderId`, and `rawMaterialId` all belong to the caller's own `businessId` (`{ _id, businessId }`). Passing another business's `projectId` fails with `404 PROJECT_NOT_FOUND_IN_BUSINESS`.

2. **Investor Isolation:**
   - `InvestorProfile`, `InvestorPreferences`, `InvestorFinancialProfile`, `InvestorVerification`, `InvestorWatchlist`, and `InvestorBusinessInterest` are strictly keyed by `investorUserId: req.auth.userId`.
   - Investor B cannot query, view, or modify Investor A's preferences, financial profile, KYC, watchlist notes, or expressions of interest.
   - **Disclosure Boundary:** Investors are blocked (`403 BUSINESS_NOT_DISCLOSED`) from adding `DRAFT` or `OWNER_PRIVATE` businesses to watchlists or submitting expressions of interest until an authorized `ADMIN` / `SUPER_ADMIN` verifies and discloses the business.

3. **Sensitive Government Identifiers & Document Controls:**
   - GSTIN, PAN, CIN/LLPIN, and Udyam identifiers are persisted as SHA-256 hashes (`select: false`) plus masked display strings (`37XXXXXXXXXF1Z5`). Raw identifiers are never returned in API responses or stored in audit logs.
   - Business documents carry explicit `accessLevel` (`OWNER_ADMIN_ONLY | INVESTOR_AUTHORIZED | PUBLIC`) and SHA-256 checksums.

4. **Database Environment Isolation:**
   - `assertSafeDatabaseTarget()` in `backend/src/config/database.ts` inspects both `MONGODB_DB_NAME` and any database name embedded in `MONGODB_URI`, hard-blocking `test` or `demo` processes from ever connecting to `lbi_dev`.
   - `clearTestCollections()` in `mongoTestHelper.ts` refuses to run unless `mongoose.connection.db.databaseName === 'lbi_test'`.

5. **Audit & Accountability Trails:**
   - Security/auth violations → `login_security_events` (`SecurityEventModel`)
   - Domain/business/agreement/industrial mutations → `audit_logs` (`AuditLogModel`)
   - Administrative governance decisions (user suspension, role assignment, business verification review, agreement publishing) → `admin_action_logs` (`AdminActionLogModel`) with mandatory justification `reason`.
   - All metadata passes through `redactSensitive()` to ensure passwords, tokens, and secrets are never persisted.

---

## 6. Fresh Verification - 2026-12-18

- Isolated database: `lbi_test`
- Result: 30/30 backend tests passed
- Cross-business ownership: PASS
- Cross-investor isolation: PASS
- IDOR protection: PASS
- Agreement and consent isolation: PASS
- Industrial cross-business relationship injection: PASS
- Environment mismatch guards: PASS
- Live Atlas verification: BLOCKED because no URI or credentials were supplied
- No `lbi_dev` or `lbi_demo` database was connected or modified
