# LBI — Windows Local Development & Startup Guide

**Primary Workspace:** `C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect`  
**Verified Toolchain:** Node.js `v24.24.0`, npm `11.21.3`, Git `2.56.1.windows.2`, Playwright `1.66.1` (Chromium `161.0.8219.4`).

> **PowerShell 5.1 Note:** On Windows PowerShell where script execution policy is restricted, invoke `npm.cmd` and `npx.cmd` instead of `npm` / `npx`.

## 1. Install Dependencies (One-Time Setup)

```powershell
$env:NODE_OPTIONS = "--dns-result-order=ipv4first"
$env:MONGOMS_DISABLE_POSTINSTALL = "1"

Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend"
npm.cmd install

Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\frontend"
npm.cmd install

Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\testing"
npm.cmd install
npx.cmd playwright install chromium
```

## 2. Configure Local Environment Variables (Never Commit `.env`)

Copy `backend/.env.example` to `backend/.env` and configure:

- `LBI_ENV=dev` and `MONGODB_DB_NAME=lbi_dev`
- `MONGODB_URI=<your-atlas-connection-string>`
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (two distinct 64-character random strings)
- `AI_PROVIDER=none` (or `openai` / `grok` with matching API key)

## 3. Verify Database Connectivity & Indexes

```powershell
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend"
npm.cmd run db:check
npm.cmd run db:sync-indexes
```

## 4. Start Backend & Frontend (Two PowerShell Terminals)

**Terminal 1 — Backend API (`http://localhost:5000`):**
```powershell
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend"
npm.cmd run dev
```

**Terminal 2 — Frontend React App (`http://localhost:3000`):**
```powershell
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\frontend"
npm.cmd run dev
```

*(Vite automatically proxies `/api/*` and `/health` from `http://localhost:3000` to `http://localhost:5000`.)*

## 5. Local Application URLs

| Experience | URL |
| --- | --- |
| Home & Live Health Status | `http://localhost:3000/` |
| Public Local Business Directory | `http://localhost:3000/directory` |
| Public Business Website | `http://localhost:3000/b/<business-slug>` |
| Business Owner Portal | `http://localhost:3000/owner` |
| Investor Portal | `http://localhost:3000/investor` |
| Admin Governance Portal | `http://localhost:3000/admin` |
| Customer Portal | `http://localhost:3000/customer` |
| Backend Health API | `http://localhost:5000/api/v1/health` |
| Public XML Sitemap | `http://localhost:5000/api/v1/public/sitemap.xml` |

## 6. Run Automated & Live Browser Tests (Isolated `lbi_test`)

```powershell
# Backend unit, integration & security tests (49 tests on isolated lbi_test)
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\backend"
npm.cmd test

# Frontend unit & component tests (14 tests)
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\frontend"
npm.cmd test

# Live Playwright Chromium E2E tests (9 browser tests on isolated lbi_test)
Set-Location "C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect\testing"
npx.cmd playwright test
```
