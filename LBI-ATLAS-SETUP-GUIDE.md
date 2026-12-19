# LBI — MongoDB Atlas Setup Guide (Beginner-Friendly)

> **Security Rule:** NEVER commit `.env` files, database passwords, or connection strings to Git. `.gitignore` already excludes all `.env*` files.

## 1. Strict Environment Isolation

LBI enforces a runtime database isolation guard (`backend/src/config/database.ts`):

| `LBI_ENV` | Required `MONGODB_DB_NAME` | Purpose |
| --- | --- | --- |
| `dev` | `lbi_dev` | Local day-to-day development |
| `test` | `lbi_test` | Isolated automated & E2E testing |
| `demo` | `lbi_demo` | Synthetic showcase/demo data only (never mixed with dev/test) |

If `MONGODB_URI` or `MONGODB_DB_NAME` mismatches `LBI_ENV`, LBI refuses to connect immediately.

## 2. Step-by-Step Atlas Cluster Configuration

1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com) and create (or select) your cluster.
2. **Create a Database User (Database Access):**
   - Add a dedicated user (e.g., `lbi_dev_user`) with strong password and role `readWrite` scoped to `lbi_dev` (and a separate user/grant for `lbi_test` and `lbi_demo`).
3. **Allow Your Workstation IP (Network Access):**
   - Click **Add IP Address** → **Add Current IP Address** (avoid `0.0.0.0/0` in production).
4. **Copy the Driver Connection String:**
   - Click **Connect** → **Drivers** → **Node.js** and copy the `mongodb+srv://...` URI.
   - Omit or match the database name in the URI path so it matches `lbi_dev` (for dev).
5. **Create Local `backend/.env`:**
   ```powershell
   Copy-Item "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend\.env.example" "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend\.env"
   ```
   Edit `backend/.env` locally and set:
   ```env
   NODE_ENV=development
   LBI_ENV=dev
   MONGODB_DB_NAME=lbi_dev
   MONGODB_URI=mongodb+srv://<username>:<url-encoded-password>@<cluster-host>/?retryWrites=true&w=majority
   JWT_ACCESS_SECRET=<generate-64-char-random-hex>
   JWT_REFRESH_SECRET=<generate-different-64-char-random-hex>
   ```
6. **Verify Connectivity & Sync Indexes (Safe, Non-Destructive):**
   ```powershell
   Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend"
   npm.cmd run db:check
   npm.cmd run db:sync-indexes
   ```
   - Expected `db:check` output: `{"event":"db_check_passed","environment":"dev","targetDatabase":"lbi_dev","connectionState":"connected",...}`
   - For running Vitest against Atlas `lbi_test` instead of local `mongodb-memory-server`, set `LBI_TEST_MONGODB_URI` in your shell pointing strictly to `lbi_test`.
