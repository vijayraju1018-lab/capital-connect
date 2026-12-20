# LBI Deployment Readiness Report

**Assessment date:** 2026-12-19  
**Decision:** **NOT READY FOR PRODUCTION DEPLOYMENT**  
**Cloud deployment, account authorization, paid-plan selection, database writes, and Git push were not performed.**

## Repository and runtime

- Current branch at inspection: `feature/srinu-master-ai`, tracking `origin/feature/srinu-master-ai`. The worktree was clean before this preparation; the deployment changes are now uncommitted.
- The active backend is the repository-root package: `src/server.ts`, root `package.json`, and root `tsconfig.json`. Its production commands are `npm ci`, `npm run build`, and `npm start` (`node dist/server.js`).
- The separate `backend/` directory contains another package and is not used by the root package scripts. Do not select it as Render's service root for this integrated application.
- Node is pinned to `24.24.0` by root `.node-version` and `.nvmrc`. Root backend `engines.node` is `>=24.15.0`; frontend `engines.node` is `>=24.0.0`.
- Backend TypeScript uses strict checking, CommonJS, ES2022, and emits `src` to `dist`. Frontend build is `tsc -b && vite build`; Vite outputs `frontend/dist`.
- No cloud public URLs exist yet. The local frontend is `http://localhost:3000`; local API base is `http://localhost:5000/api/v1`.
- The existing `LBI-PRODUCTION-READINESS-CHECKLIST.md` names a different release candidate (`lasya-backend`). Its results were not treated as proof for this branch.

## Prepared deployment configuration

- [`render.yaml`](./render.yaml) defines the root Node service, `npm ci && npm run build`, `npm start`, readiness check `/api/v1/health/ready`, Node `24.24.0`, production database name `lbi_prod`, generated distinct JWT secrets, and secret prompts for MongoDB, CORS origins, and Gemini. Automatic deployments are disabled. No instance plan is pinned; review the plan and price before applying.
- [`frontend/vercel.json`](./frontend/vercel.json) defines the Vite build, `dist` output, deterministic `npm ci`, and SPA fallback routing.
- The frontend requires `VITE_API_BASE_URL` for production and rejects missing, non-HTTPS, or localhost production URLs. Development retains the localhost default.
- Existing sanitized templates: [root `.env.example`](./.env.example) and [frontend `.env.example`](./frontend/.env.example). `.gitignore` excludes real `.env*` files while allowing `.env.example`; no actual secrets were added.
- Render/Vercel configuration syntax was parsed/formatted. A production frontend build completed, and the generated JS bundle contains no `http://localhost:5000/api/v1` fallback.

## Environment checklist

### Render backend

**Required for startup**

| Variable             | Production value                                                                        |
| -------------------- | --------------------------------------------------------------------------------------- |
| `NODE_ENV`           | `production`                                                                            |
| `PORT`               | Leave to Render's injected value                                                        |
| `API_PREFIX`         | `/api/v1`                                                                               |
| `MONGODB_URI`        | Atlas connection string for the approved production cluster; enter only in Render       |
| `MONGODB_DB_NAME`    | `lbi_prod`                                                                              |
| `CORS_ORIGINS`       | Exact HTTPS Vercel/custom frontend origin(s), comma-separated; no wildcard or localhost |
| `JWT_ACCESS_SECRET`  | Distinct random secret, at least 32 characters; Blueprint generates it                  |
| `JWT_REFRESH_SECRET` | Different random secret, at least 32 characters; Blueprint generates it                 |

**Gemini**

| Variable         | Production value                           |
| ---------------- | ------------------------------------------ |
| `AI_PROVIDER`    | `gemini`                                   |
| `GEMINI_API_KEY` | Google AI Studio key; enter only in Render |
| `GEMINI_MODEL`   | `gemini-2.5-flash` (or approved model)     |

**Auth/runtime settings with code defaults**

`JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `JWT_ISSUER`, `JWT_AUDIENCE`, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `REQUIRE_EMAIL_VERIFICATION`, `EMAIL_VERIFY_TTL_MINUTES`, `PASSWORD_RESET_TTL_MINUTES`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_MINUTES`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_AUTH_MAX`, `LOG_LEVEL`, `MONGODB_MAX_POOL_SIZE`, `MONGODB_SERVER_SELECTION_TIMEOUT_MS`, `MONGODB_CONNECT_MAX_RETRIES`, `MONGODB_CONNECT_RETRY_DELAY_MS`, `UPLOAD_DIR`, `MAX_DOCUMENT_SIZE_MB`, `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`, `AI_RATE_LIMIT_MAX_PER_MINUTE`, `REPORT_EXPIRY_HOURS`, `DEFAULT_BUSINESS_TIMEZONE`, and `EMAIL_PROVIDER`.

The Blueprint sets `COOKIE_SECURE=true` and `COOKIE_SAMESITE=none` for cross-origin Vercel/Render calls. Browser third-party cookie restrictions may still interfere with refresh cookies; custom frontend and API domains under the same registrable domain are preferable.

### Vercel frontend

| Variable            | Value                                                                       |
| ------------------- | --------------------------------------------------------------------------- |
| `VITE_API_BASE_URL` | `https://<render-service>.onrender.com/api/v1` after the backend URL exists |
| `VITE_APP_NAME`     | Optional; defaults to the existing LBI app name                             |
| `VITE_APP_ENV`      | Optional; set to the chosen deployment environment                          |

Set the Vercel project Node.js runtime to `24.x`; the frontend package currently declares `>=24.0.0`.

Vite exposes `VITE_*` variables in browser code. **Never add MongoDB credentials, JWT secrets, or Gemini keys to Vercel.**

## Local connectivity and service state

`GET http://localhost:5000/api/v1/health` returned HTTP 200. It reported `NODE_ENV=development`, Mongo connection `connected`, and database name `lbi_demo`. This is the synthetic demonstration database; it does not verify Atlas identity, the production `lbi_prod` database, or production network access.

The health response reported:

- Active AI provider: `none`
- Gemini: `NOT_CONFIGURED`; live verification: `NOT_TESTED`
- Document storage: `private_local_storage`
- Email delivery: `NOT_CONFIGURED`

The production health URL will be `https://<render-service>.onrender.com/api/v1/health`; readiness is `https://<render-service>.onrender.com/api/v1/health/ready`. Readiness returns 503 unless MongoDB is connected.

## Existing production controls inspected

- Production environment validation requires an Atlas URI, restricts the DB name to `lbi_prod`, and accepts only exact HTTPS CORS origins.
- The Express app uses Helmet, NoSQL sanitization, credentialed CORS allowlisting, request IDs, rate limiting, and centralized error/not-found middleware.
- Production auth rejects missing/short JWT secrets and identical access/refresh secrets. An earlier separate focused auth/security integration run was reported as passing (2 files / 5 tests); the latest broad integration run failed and did not verify these targets successfully.
- Server startup connects to MongoDB before listening; shutdown handles `SIGINT`/`SIGTERM` and disconnects Mongoose.
- `/api/v1/health` is liveness; `/api/v1/health/ready` checks the database before serving traffic.

## Security and production blockers

1. **Production Atlas is not configured or verified.** Create/select the approved production cluster and `lbi_prod` database, add a least-privilege database user, configure Atlas Network Access for Render's documented outbound addresses, and verify backups/restore. No seed script is included in the Render service.
2. **Document files are local-only.** `LocalDocumentStorageProvider` writes to the service filesystem. Render service filesystems are not a durable document store by default. Choose and implement approved private object storage or approve a persistent disk/service plan before accepting production documents.
3. **Registration email is not production-ready.** Production requires email verification by default, but the mounted auth router defaults to `SafeNoopAuthEmailAdapter`; no SMTP/API delivery adapter or credentials are configured. Do not disable verification merely to bypass this blocker.
4. **Gemini is not verified.** The current local server uses `AI_PROVIDER=none`. Add the key securely to Render and run a post-deploy provider smoke test; the current local fallback is not evidence that Gemini responds.
5. **Cross-origin refresh cookies need validation.** The configured `SameSite=None; Secure` is necessary for separate Vercel/Render sites but can still be blocked by browser privacy settings. Prefer same-site custom domains and test login, refresh, logout, and expiry in real browsers.
6. **Integration suite is not green.** The latest attempt collected 33 files: 22 failed, 11 passed, with 15 tests passed and 81 skipped. MongoDB Memory Server processes exited unexpectedly with code `3221225785`, followed by 60-second hook timeouts. A prior isolated Document Intelligence run reported a category mismatch (`profit_and_loss_statement` expected, `balance_sheet` received) at `tests/integration/documents/phase4-document-intelligence.integration.test.ts:296`.
7. **Operations/release controls remain unverified.** Production indexes/migrations, Atlas backups and restore, monitoring/alerts, upload limits, rollback, and cloud ingress have not been tested.
8. **No approved release branch or cloud authorization is available in this task.** Changes remain local and uncommitted; no push, merge, or deploy was made.

## Deployment and service URLs

| Service                   | Status / URL                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| Vercel frontend           | Not deployed; URL pending Vercel project/domain creation                                      |
| Render backend            | Not deployed; URL pending Render service creation                                             |
| API base                  | `https://<render-service>.onrender.com/api/v1` after deployment                               |
| Health                    | `https://<render-service>.onrender.com/api/v1/health` after deployment                        |
| Readiness                 | `https://<render-service>.onrender.com/api/v1/health/ready` after deployment                  |
| Atlas production          | Not configured or verified                                                                    |
| Gemini production         | Not configured or verified                                                                    |
| Production authentication | Not verified; an earlier focused local JWT/security run passed, but the latest full integration attempt failed; production secrets and email delivery are blockers |
| Production dashboard      | Not verified against production data                                                          |

## Test results

| Check                                        | Result                                                                                                                                                                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend `npm run typecheck`                  | Passed                                                                                                                                                                                                                                   |
| Backend `npm run build`                      | Passed                                                                                                                                                                                                                                   |
| Backend unit suite `npm run test:unit`       | **21 files / 98 tests passed**                                                                                                                                                                                                           |
| Earlier focused JWT/security integration    | **2 files / 5 tests passed**, historical result; log was not retained                                                                                                                                                                    |
| Prior isolated Document Intelligence run    | **Failed category assertion**; expected `profit_and_loss_statement`, received `balance_sheet`                                                                                                                                           |
| Latest full backend integration attempt     | **Failed:** 22 files failed, 11 passed (33 total); 15 tests passed, 81 skipped. MongoDB Memory Server processes exited with code `3221225785`; hooks timed out. See [`backend-integration-suite.log`](./docs/evidence/test-results/backend-integration-suite.log). |
| Frontend `npm run typecheck`                 | Passed                                                                                                                                                                                                                                   |
| Frontend `npm test`                          | **14 files / 35 tests passed**                                                                                                                                                                                                           |
| Frontend `npm run build`                     | Passed; Vite warns the main JS chunk is about 767 kB (>500 kB)                                                                                                                                                                           |
| Render/Vercel config syntax                  | Passed local parse/format checks                                                                                                                                                                                                         |
| Local API health                             | HTTP 200; connected to `lbi_demo`, not production                                                                                                                                                                                        |

The JWT integration fixture now explicitly enables email verification to match that test's registration/verification expectation; this changes test setup only, not runtime authentication behavior.

## Files changed

- `render.yaml`
- `frontend/vercel.json`
- `frontend/src/api/client.ts`
- `frontend/src/App.tsx`
- `tests/integration/business-owner-jwt-auth.integration.test.ts`
- `DEPLOYMENT_READINESS_REPORT.md`

## Exact account setup steps (stop before creating billable services)

1. **Git approval first:** approve committing/pushing these local configuration changes to the intended release branch. The current checkout is `feature/srinu-master-ai`; no push was made.
2. **Render authorization:** open `https://dashboard.render.com`, choose **Log in with GitHub**, and authorize the repository/workspace. Then **New + → Blueprint**, select the approved repository branch containing `render.yaml`, and review the service plan and all prompted environment variables. Do not click **Apply** until the plan/cost, durable document storage, email delivery, production Atlas, and deployment are explicitly approved; applying a Blueprint can create and deploy a service.
3. **MongoDB Atlas:** use the approved Atlas account/cluster, configure the production database/user and Render network access, and provide only the production URI in Render's `MONGODB_URI` prompt. Do not reuse `lbi_demo` or seed demonstration records.
4. **Vercel authorization:** open `https://vercel.com/new`, choose **Continue with GitHub**, authorize the repository, and select the approved release branch. Set **Root Directory** to `frontend`, **Node.js Version** to `24.x`, and use Vite, `npm ci`, `npm run build`, and output `dist`. Add only `VITE_API_BASE_URL` with the HTTPS Render API URL. Do not click **Deploy** until the backend exists, exact CORS origin is configured, and deployment is approved.
5. After approval/deploy, verify `/api/v1/health/ready`, then execute login/refresh, ownership-isolation, dashboard, charts, documents, Gemini, all portals, and language-switch tests against the deployed endpoints. Do not report production success until these checks pass.

## References

- [Render Node version](https://render.com/docs/node-version)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite)
