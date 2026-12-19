# LBI — Localhost & Service Health Report

**Date Verified:** 2026-12-19  
**Branch / Commit:** `feature/srinu-master-ai` @ `970eaf0`  
**Node.js / npm Runtime:** Node.js `v24.24.0` / npm `11.21.3` (Windows PowerShell 5.1)

---

## 1. Active Localhost Services (Verified Running)

| Service | Localhost URL | Runtime Process | Database / Mode | Verified Status |
|---|---|---|---|---|
| **React + Vite Frontend** | `http://localhost:3000` | `frontend`: `npm run dev` (Vite `6.4.6`) | Proxies `/api/v1` -> `http://127.0.0.1:5000` | **CONNECTED** (`HTTP 200`, 1,196 bytes) |
| **Express Canonical Backend** | `http://127.0.0.1:5000` | `npx tsx src/demo-server.ts` | Isolated `lbi_demo` (`MongoMemoryReplSet` v7.0.14) | **CONNECTED** (`HTTP 200`) |
| **FastAPI Investor Sidecar** | N/A (`capital-connect-investor/`) | Not started | Legacy Vijay standalone prototype; not required by canonical Express API | **NOT_CONFIGURED** |

---

## 2. Dependency Health Matrix (No Credentials Exposed)

Verified via live `GET http://127.0.0.1:5000/api/v1/health`, `GET http://127.0.0.1:5000/api/v1/health/ready`, and `GET http://localhost:3000/api/v1/health/dependencies`:

| Dependency | Status | Details & Evidence |
|---|---|---|
| **Express API (`:5000`)** | **CONNECTED** | `/api/v1/health` returned `200 OK` (`service: lbi-backend`, `status: ok`) |
| **Frontend Vite Dev (`:3000`)** | **CONNECTED** | `http://localhost:3000/` returned `200 OK`; Vite proxy `/api/v1/health/dependencies` returned `200 OK` |
| **MongoDB Runtime (`lbi_demo`)** | **CONNECTED** | `readyState: 1`, `connectionState: connected`, `dbName: lbi_demo` (isolated local replica set) |
| **MongoDB Atlas (Cloud URI)** | **NOT_CONFIGURED** | No local `.env` with `MONGODB_URI` currently exists on disk. `src/config/database.ts` Atlas retry/validation logic passed unit tests (`2/2`). |
| **Google Gemini (`@google/genai@3.12.0`)** | **NOT_CONFIGURED** (in current runtime without `.env`) | Adapter implemented, IPv4 transport fix applied (`ipv4first` + `setDefaultAutoSelectFamily(false)`), default model updated to `gemini-2.5-flash` (confirmed via direct HTTPS `models.list` `HTTP 200` returning 20 `generateContent` models when the user's key was temporarily present in `.env`). Currently fails closed to `deterministic_fallback` until `.env` is restored with `AI_PROVIDER=gemini` & `GEMINI_API_KEY`. |
| **OpenAI Provider** | **NOT_CONFIGURED** | Adapter preserved (`gpt-4o-mini`); fails closed when `OPENAI_API_KEY` is absent |
| **Grok (xAI) Provider** | **NOT_CONFIGURED** | Adapter preserved (`grok-2-latest`); fails closed when `GROK_API_KEY` is absent |
| **Deterministic AI Fallback** | **CONNECTED** | Verified live on `POST /api/v1/ai/master/chat` (`provider: deterministic_fallback`, 7 grounded metrics) |
| **Document Storage** | **CONFIGURED** | Private local storage (`private_local_storage`) with path-traversal protection and SHA-256 verification |
| **Notifications** | **CONNECTED** (in-app) / **NOT_CONFIGURED** (email) | In-app notifications persisted in MongoDB; external `EMAIL_PROVIDER=none` |

### Gemini Transport Root-Cause Fix (Recorded)
- During initial live testing against `generativelanguage.googleapis.com`, DNS returned 8 IPv6 `AAAA` records ahead of IPv4 `A` records, causing Node.js `fetch` to hit `AI_PROVIDER_TIMEOUT` (`15s`) while direct IPv4 HTTPS returned `HTTP 200` in `<1s`.
- **Fix applied in `src/modules/business-owner/ai/gemini-ai.provider.ts`:** Configured `dns.setDefaultResultOrder('ipv4first')` and `net.setDefaultAutoSelectFamily(false)`, and set the default `GEMINI_MODEL` to `gemini-2.5-flash` (verified present in the account's live `models.list` response).

---

## 3. Live API Verification Results (Executed Against Running Localhost)

| Endpoint (via `http://localhost:3000/api/v1/*` proxy) | Auth | Result |
|---|---|---|
| `GET /api/v1/health` | Public | **200 OK** (`status=ok`, `database.status=connected`, `dbName=lbi_demo`) |
| `GET /api/v1/health/ready` | Public | **200 OK** (`status=ready`, `readyState=1`) |
| `GET /api/v1/health/dependencies` | Public | **200 OK** (full non-sensitive dependency matrix, zero secrets) |
| `POST /api/v1/auth/login` (`demo.owner@deccan-industrial.lbi.demo`) | Public | **200 OK** (`role=BUSINESS_OWNER`, JWT issued) |
| `GET /api/v1/ai/master/capabilities` | Owner JWT | **200 OK** (`agents=3` role-filtered, `deterministicFallbackAvailable=true`) |
| `POST /api/v1/ai/master/chat` | Owner JWT | **200 OK** (`intent=FINANCIAL_ANALYSIS`, `provider=deterministic_fallback`, `metrics=7`) |
| `GET /api/v1/ai/master/risk-validation` | Owner JWT | **200 OK** (`sampleSize=100`, `fullRocAuc=0.9896`, `heldOutRocAuc=0.974`) |
| `GET /api/v1/deals` | Owner JWT | **200 OK** (`deals=1`, `milestones=3`, `status=TERM_SHEET_ISSUED`) |
| `GET /api/v1/deals` (unauthenticated) | None | **401 Unauthorized** (verified fail-closed) |
| `GET /api/v1/admin/dashboard` (as Owner) | Owner JWT | **403 Forbidden** (verified backend RBAC) |

---

## 4. Environment Templates Verified (Zero Real Secrets)

- Root template: `.env.example` (`AI_PROVIDER=gemini`, `GEMINI_API_KEY=your_gemini_api_key_here`, `GEMINI_MODEL=gemini-2.5-flash`, `MONGODB_URI` placeholder, `OPENAI_API_KEY=`, `GROK_API_KEY=`)
- Backend template: `backend/.env.example` (aligned with Gemini placeholders)
- Frontend template: `frontend/.env.example` (`VITE_API_BASE_URL=http://localhost:5000`, zero private secrets)
- `src/config/env.ts` treats empty strings and `your_*` / `replace_me` / `<...>` placeholders as `undefined`, guaranteeing fail-closed behavior if a template is copied without replacing placeholders.

---

## 5. Exact Start, Smoke-Test & Stop Instructions

### Start Services (Two Terminals)
1. **Backend (Isolated `lbi_demo` Demo Server on `:5000`):**
   ```powershell
   $env:MONGOMS_VERSION = '7.0.14'
   npx.cmd tsx src/demo-server.ts
   ```
   *(Or for MongoDB Atlas `lbi_dev` once `.env` has `MONGODB_URI`: `npm.cmd run dev`)*
2. **Frontend (Vite on `:3000`):**
   ```powershell
   Set-Location frontend
   npm.cmd run dev
   ```

### Live Gemini Verification (After Adding Key to Gitignored `.env`)
```powershell
npx.cmd tsx src/scripts/smoke-test-gemini.ts
```

### Stop Services
Press `Ctrl+C` in each terminal (backend handles `SIGINT`/`SIGTERM` cleanly, closing HTTP, disconnecting Mongoose, and cleaning temp demo directories).
