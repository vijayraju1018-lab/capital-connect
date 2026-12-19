# LBI — Database Architecture (Phase 2)

**Project:** LBI — Local Business Investor  
**Workspace:** `C:\Projects\LBI`  
**Phase:** Phase 2 — Database Architecture, Core Domain Models & Data Isolation  
**Date:** 2026-12-18

---

## 1. Environment Separation & Hard Isolation Guard

LBI enforces **three strictly separated MongoDB databases**:

| `LBI_ENV` | Required `MONGODB_DB_NAME` | Intended Use | Safety Guard |
| --- | --- | --- | --- |
| `dev` | `lbi_dev` | Active local & team development | Rejects synthetic demo seeds and mismatched URI DB paths |
| `test` | `lbi_test` | Isolated automated tests (Vitest + Mongoose) | `clearTestCollections()` hard-refuses any DB other than `lbi_test` |
| `demo` | `lbi_demo` | Explicitly labelled synthetic presentation data | Blocked from touching `lbi_dev` or `lbi_test` |

### Defense-in-Depth Connection Verification (`backend/src/config/database.ts`)
1. **Startup Env Validation (`env.ts`):** Zod rejects any mismatched `LBI_ENV` / `MONGODB_DB_NAME` pair before the server boots.
2. **Pre-Connect URI Inspection (`assertSafeDatabaseTarget`):** Inspects any database path embedded in `MONGODB_URI` (e.g., `mongodb+srv://.../lbi_dev`) and blocks connection if a `test` or `demo` process attempts to connect to `lbi_dev`.
3. **Post-Connect Assertion:** Verifies `mongoose.connection.db.databaseName === config.MONGODB_DB_NAME`; immediately disconnects if mismatched.
4. **Query Hardening:** `mongoose.set('strictQuery', true)` and `mongoose.set('sanitizeFilter', true)` are enabled globally alongside `sanitizeInputMiddleware`.

---

## 2. Transaction Architecture

`withOptionalTransaction()` in `backend/src/config/database.ts` inspects deployment topology (`admin().command({ hello: 1 })`):
- **MongoDB Atlas / Replica Set / Sharded Cluster:** Executes multi-document workflows (e.g., Business registration + profile + ownership + verification + registration IDs; RawMaterial + Inventory creation; MaterialConsumption + StockMovement + Inventory update + WorkOrder/Project cost increment) inside a real ACID Mongoose `ClientSession.withTransaction()`.
- **Standalone Local `mongod`:** Gracefully executes the same workflow sequentially without crashing, returning `{ transactional: false }` so callers and tests know the exact execution mode.

---

## 3. Safe Non-Destructive Migrations & Index Synchronization

- **Migration Ledger:** `schema_migrations` (`backend/src/config/migrations.ts`) records `{ version, name, checksum, rollbackNotes, appliedAt }` with a unique index on `version`.
- **Idempotency:** `runSafeMigrations()` skips already-applied versions and never performs destructive collection drops.
- **Sync Runner:** `backend/src/scripts/syncIndexes.ts` (`npm.cmd run db:sync-indexes`) applies `PHASE_2_MIGRATIONS`, upserts system `role_definitions` and `permission_definitions`, and calls `syncAllModelIndexes()` across all registered Mongoose models.

---

## 4. Indian Financial & Monetary Conventions

Implemented in `backend/src/shared/indianFinance.ts`:
- **Monetary Precision:** All currency fields store **non-negative safe integers in Indian paise (`*Paise`)** (`1 INR = 100 paise`), validated with `Number.isSafeInteger(v) && v >= 0`, preventing floating-point rounding drift.
- **Indian Financial Year (April–March):** `getIndianFinancialYear()` and `getFinancialYearBounds()` enforce `FY2025-26` (1 April 2025 00:00:00Z through 31 March 2026 23:59:59.999Z) across industrial orders, projects, stock movements, and investor financial profiles.
- **Sensitive Registration Identifiers:** Indian GSTIN, PAN, CIN/LLPIN, and Udyam numbers are stored as SHA-256 hashes (`select: false`, unique sparse indexes) for duplicate-entity prevention alongside masked display strings (`37XXXXXXXXXF1Z5`), never returning raw government IDs in standard API responses.
