# LBI Production Infrastructure Audit

## Scope and evidence

Reviewed `.env.example`, package scripts and lockfile, `src/config/env.ts`,
`src/config/database.ts`, `src/server.ts`, `src/app.ts`, health handlers, document
storage and upload middleware, notification delivery, and the reminder scheduler.
No deployment manifests, Atlas credentials, cloud-storage account configuration, or
email-provider credentials are present in this workspace.

## Findings

| Area | Current implementation | Readiness / required action |
|---|---|---|
| Environment validation | Zod validates environment variables and selects isolated database defaults. Production now requires `lbi_prod`, a MongoDB URI, and exact HTTPS CORS origins; localhost and non-HTTPS production origins are rejected. | Safe configuration is prepared. Supply real production values through the deployment secret store; no credentials were created. |
| MongoDB | Mongoose uses the configured URI/database, pool size, and server-selection timeout. Initial transient connection errors now use bounded exponential retries; authentication/configuration errors fail immediately. Production disables automatic index creation. | No Atlas connection was attempted: credentials/network access were unavailable. Verify Atlas connectivity, replica-set transactions, and all required indexes before deployment. |
| Database isolation | Environment defaults are `lbi_dev`, `lbi_demo`, `lbi_test`, and `lbi_prod`; connection startup enforces `lbi_test` for tests and `lbi_prod` for production. | Tests were run only with `NODE_ENV=test` and `MONGODB_DB_NAME=lbi_test`; no development or demo database was used. |
| Transactions and indexes | Transaction helper supports transactions where available and reports standalone fallback. Schemas declare indexes; `autoIndex` is disabled in production. | Production must use a transaction-capable replica set where transaction-dependent operations are required. Apply and verify schema indexes using an approved migration process before serving traffic. |
| Document storage | `DocumentStorageProvider` is implemented by private local-filesystem storage. Files use generated names, checksum metadata, and path validation; download routes authorize access. No cloud adapter or signed-URL implementation exists. | Cloud provider selection and credentials are unavailable. Keep local storage only for development/testing; provision private cloud storage and implement/test its adapter before multi-instance production. |
| Uploads | Memory-backed Multer upload accepts configured PDF/image types, verifies extension and content, and enforces the configured size limit. Multer was upgraded from 1.x to 2.5.0; the existing middleware API is retained. | Upgrade and regression tests pass. Production memory sizing and reverse-proxy request limits still need deployment verification. |
| Email | The default provider is fail-honest and unconfigured. In-app notifications persist before email delivery. Configured delivery uses up to three bounded attempts with one stable idempotency key and records status/attempt count. | No SMTP/API adapter or credentials exist. A provider must honor the supplied idempotency key. There is no durable outbox worker for recovery after a process crash; external delivery is not production-ready. |
| Scheduler | Existing scheduler has a per-process overlap guard. An optional MongoDB lease lock now uses an atomic upsert, owner-token release, lease expiry, and a required unique `lockName` index; reminder notifications already have dedupe keys. | Concurrency and failure-release behavior passed against an isolated replica-set test database. The scheduler is not registered to run jobs automatically. Production requires the unique index to be provisioned and verified; tasks must finish within the lease or require renewal support. Distributed production safety is not yet established. |
| Health, shutdown, logging | Liveness and readiness endpoints report service and MongoDB state. SIGINT/SIGTERM graceful shutdown and structured JSON logging exist. Mongo connection failure logs avoid URI-bearing error messages. | Health/readiness currently do not report cloud-storage or email-provider readiness. Add deployment-specific dependency checks if those dependencies become required for serving traffic. |
| Security/authentication | Helmet, CORS allow-listing, validation, and fail-closed authentication contract remain in place. | Srinu's actual authentication module is still unavailable; protected production routes remain unavailable rather than bypassing authentication. |
| Build and start | `npm run build` emits `dist/`; `npm start` starts the compiled server. | Build verified locally. No hosting platform or production deployment manifest is available. |

## Production setup blockers

1. Provide an Atlas URI through a secret manager, validate network access and replica-set transaction support, and explicitly configure `lbi_prod`.
2. Deploy and verify all schema indexes with `autoIndex` disabled, including:
   `background_job_locks` unique index `{ lockName: 1 }` named
   `background_job_lock_name_unique` and the notification dedupe index.
3. Decide on a private cloud object-storage provider, provide credentials via managed
   identity/secret store, and implement short-lived authorized downloads if required.
4. Select and configure an email provider. Implement provider-side idempotency and a
   durable retry/outbox worker before relying on email delivery.
5. Register the reminder scheduler with a production job cadence, ensure job runtime
   remains below its lease or add lease renewal, and test with the actual deployment
   topology.
6. Integrate the real authentication/RBAC module; keep the existing fail-closed
   behavior until then.
7. Set exact HTTPS frontend origins and verify production CORS and ingress/proxy upload
   limits.

No live cloud service or production database was contacted during this audit.
