# LBI Deployment Guide

## Current state

This guide prepares the existing application for Vercel, Render, MongoDB Atlas, and Gemini. It does **not** mean the application is deployed. There are no verified public URLs, no production Atlas connection, and no live Gemini verification. The authoritative current blockers are in [`DEPLOYMENT_READINESS_REPORT.md`](./DEPLOYMENT_READINESS_REPORT.md).

## Architecture and build commands

| Component | Project root | Build/start | Output |
|---|---|---|---|
| Express API | Repository root | `npm ci`; `npm run build`; `npm start` | `dist/server.js` |
| React/Vite frontend | `frontend/` | `npm ci`; `npm run build` | `frontend/dist` |

Node is pinned by root `.node-version`/`.nvmrc` to 24.24.0. The backend package requires Node `>=24.15.0`; frontend requires `>=24.0.0`.

## Vercel frontend setup

1. Select the approved repository and release branch. Set **Root Directory** to `frontend`.
2. Use Node.js `24.x`, install `npm ci`, build `npm run build`, and output directory `dist`.
3. Add `VITE_API_BASE_URL=https://<render-service>.onrender.com/api/v1`.
4. Add only browser-safe `VITE_*` settings. Never put MongoDB, JWT, email-provider, or Gemini credentials in frontend variables.
5. The checked-in `frontend/vercel.json` enables SPA route fallback. The frontend production API client rejects missing, non-HTTPS, and localhost backend URLs.
6. Do not click **Deploy** until the backend exists, exact CORS origins are set, and deployment is approved.

## Render backend setup

1. Select the repository/approved release branch in Render and review `render.yaml`.
2. Confirm root directory, Node 24.24.0, build `npm ci && npm run build`, start `npm start`, and readiness path `/api/v1/health/ready`.
3. Review service plan and price. `render.yaml` does not pin an instance plan; applying its Blueprint can create and deploy a service.
4. Provide only approved backend secrets in Render's secret fields. `MONGODB_DB_NAME` must be `lbi_prod`; set `CORS_ORIGINS` to the exact HTTPS Vercel/custom-domain origin.
5. Keep automatic deploys disabled until a release process is approved.

## Environment variables

### Backend secrets and settings

Required/important production values:

- `NODE_ENV=production`
- `PORT` supplied by Render
- `API_PREFIX=/api/v1`
- `MONGODB_URI` for the approved Atlas production cluster
- `MONGODB_DB_NAME=lbi_prod`
- `CORS_ORIGINS` exact HTTPS browser origins
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` distinct, random values (at least 32 characters)
- `AI_PROVIDER=gemini` and `GEMINI_API_KEY` if Gemini is approved/configured
- `EMAIL_PROVIDER` and the credentials/adapter required to deliver mandatory email verification

Optional values and defaults are listed in the sanitized root [`.env.example`](./.env.example). Never paste actual credentials into Markdown, source control, or chat.

### Frontend

- `VITE_API_BASE_URL=https://<render-service>.onrender.com/api/v1`
- `VITE_APP_NAME` and `VITE_APP_ENV` are optional.

All `VITE_*` values are shipped to browsers and must be treated as public.

## Production blockers requiring resolution before deployment

1. Obtain approval for release branch, cloud accounts, and service plan/cost.
2. Provision/verify least-privilege Atlas production access, `lbi_prod`, network rules, backups, restore, indexes, and migration/rollback.
3. Replace local filesystem document storage with approved durable private storage, or approve and test an appropriate persistent-storage design.
4. Implement and verify production email delivery; the current auth router defaults to a no-op adapter while email verification remains required.
5. Add Gemini secrets securely and perform a real provider smoke test; the local provider is `none`.
6. Fix the failing Document Intelligence integration classification and run a complete stable backend integration suite.
7. Verify cross-site refresh cookies in real browsers; custom Vercel/Render domains may encounter third-party cookie restrictions.
8. Add operational monitoring, backup/restore verification, production ingress checks, and a rollback plan.

## Post-deployment verification checklist

Only after explicit approval and deployment:

1. Confirm `/api/v1/health` and `/api/v1/health/ready`.
2. Confirm health identifies the expected production environment/database without exposing secrets.
3. Test registration, email verification, login, refresh, logout, and role permissions.
4. Test business ownership isolation and dashboard endpoints against approved production data.
5. Test documents, storage durability, analytics, deals, all portals, and English/Telugu/Hindi UI.
6. Test Gemini with a non-sensitive authorized prompt and verify provider metadata.
7. Confirm no CORS, auth, console, or route-refresh failures; verify mobile and desktop.
8. Record actual URLs and results in the deployment report. Never replace placeholders with guessed URLs.

## Local verification

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:5000`
- API: `http://localhost:5000/api/v1`
- Health: `http://localhost:5000/api/v1/health`
- Readiness: `http://localhost:5000/api/v1/health/ready`

Local 200 responses observed during this audit used `lbi_demo`; they are not production deployment evidence.
