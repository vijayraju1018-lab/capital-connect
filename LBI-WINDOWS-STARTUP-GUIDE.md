# LBI — Windows Localhost Startup & Operations Guide

**Workspace:** `C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect`  
**Authoritative Backend:** `http://localhost:5000/api/v1` (`src/server.ts`)  
**Frontend:** `http://localhost:3000` (`frontend/`)

---

## 1. One-Time Environment Setup (Required for Real MongoDB Atlas `lbi_dev`)

1. Copy the root environment template (never commit `.env`):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Open `.env` and configure at minimum:
   - `NODE_ENV=development`
   - `PORT=5000`
   - `MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`
   - `MONGODB_DB_NAME=lbi_dev`
   - `CORS_ORIGINS=http://localhost:3000,http://localhost:5173`
   - Optional AI (for live LLM narratives instead of deterministic fallback): `AI_PROVIDER=openai` + `OPENAI_API_KEY=...` (or `AI_PROVIDER=grok` + `GROK_API_KEY=...`)
3. Optionally create `frontend/.env` from `frontend/.env.example` (Vite already proxies `/api` -> `http://localhost:5000` automatically when `VITE_API_BASE_URL` is blank).

---

## 2. Automated Startup & Shutdown Scripts (Windows)

### Start LBI (Backend + Frontend + Auto-Open Browser)
Double-click or run from Command Prompt / PowerShell:
```bat
start-lbi.bat
```
What `start-lbi.bat` does:
- Verifies `node` and `npm` are installed.
- Installs `node_modules` in root and `frontend/` if missing.
- Warns clearly if `.env` is missing (without printing secrets).
- Starts the authoritative root backend (`npm.cmd run dev` on port `5000`) and saves its PID to `.lbi-runtime\backend.pid`.
- Starts the Vite React frontend (`npm.cmd run dev` on port `3000`) and saves its PID to `.lbi-runtime\frontend.pid`.
- Waits for `http://localhost:3000` and opens it in your default browser.
- Writes logs to `.lbi-runtime\backend.log` and `.lbi-runtime\frontend.log`.

### Stop LBI (Safely Stops ONLY LBI Processes)
```bat
stop-lbi.bat
```
Reads `.lbi-runtime\backend.pid` and `.lbi-runtime\frontend.pid` and terminates only the process trees started by `start-lbi.bat`.

---

## 3. Manual Startup Commands (Two Terminals)

### Terminal 1 — Authoritative Root Backend (Port 5000)
```powershell
cd "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect"
npm.cmd run dev
```

### Terminal 2 — React + Vite Frontend (Port 3000)
```powershell
cd "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\frontend"
npm.cmd run dev
```

### Isolated E2E Preview Mode (No Atlas Credentials Required — Uses Isolated `lbi_test` Only)
```powershell
# Terminal 1 (root)
npm.cmd run e2e:server
# Terminal 2 (frontend)
cd frontend; npm.cmd run dev
```

---

## 4. Application URLs
- **Home & Health Status:** `http://localhost:3000/`
- **Sign In / Register:** `http://localhost:3000/login`, `http://localhost:3000/register`
- **Business Owner Portal:** `http://localhost:3000/owner`
- **Investor Portal:** `http://localhost:3000/investor`
- **Admin Governance Portal:** `http://localhost:3000/admin`
- **Customer Portal:** `http://localhost:3000/customer`
- **Public Business Directory:** `http://localhost:3000/directory`
- **Backend Health Endpoint:** `http://localhost:5000/api/v1/health`
