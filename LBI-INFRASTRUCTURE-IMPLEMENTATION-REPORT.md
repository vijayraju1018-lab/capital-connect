# LBI Infrastructure Implementation Report

## Summary

Prepared safe deployment configuration and hardened backend infrastructure paths
without inventing external credentials or claiming a live deployment. The backend
still has production blockers: Atlas, cloud storage, email delivery, scheduler
registration/index rollout, and the real authentication module are not configured.

## Changes implemented

- Added production environment checks: production requires a MongoDB URI, uses only
  `lbi_prod`, and accepts only exact HTTPS CORS origins that are not localhost.
- Added validated MongoDB startup retry settings (`MONGODB_CONNECT_MAX_RETRIES`,
  `MONGODB_CONNECT_RETRY_DELAY_MS`) and bounded exponential retries for transient
  network/server-selection failures. Non-transient failures are not retried.
- Added strict production database isolation in the connection bootstrap and
  documented production overrides in `.env.example`.
- Upgraded Multer from the lockfile-resolved `1.4.5-lts.2` to `2.5.0` and
  `@types/multer` from `1.4.13` to `2.3.0`. Existing upload APIs and middleware
  behavior remain unchanged; Node `>=20.19.0` meets Multer 2's runtime requirement.
- Added an over-limit upload regression test.
- Changed notification creation to persist the in-app record before external email
  delivery. Delivery failures no longer prevent in-app notifications. Configured
  sends use up to three in-process attempts with the same SHA-256 idempotency key;
  notifications record status and attempt count. Duplicate notification inserts are
  mapped to a conflict only when the duplicate key is for `dedupeKey`.
- Added an optional MongoDB lease-lock path for scheduled jobs. It uses atomic
  acquisition, owner-token release, expiry recovery, and refuses to run unless the
  required unique lock-name index exists. Existing per-process scheduling remains.
- Reduced MongoDB connection error log details to error name/code to avoid exposing
  potentially sensitive connection diagnostics.

## Regression and verification results

Commands were run from the backend repository. Test commands set
`NODE_ENV=test` and `MONGODB_DB_NAME=lbi_test`; integration tests use isolated
MongoDB in-memory replica sets configured with `lbi_test`.

| Check | Result | Exit code |
|---|---:|---:|
| `npm run typecheck` | Passed | 0 |
| `npm run build` | Passed | 0 |
| `npm test -- --pool=vmForks --maxWorkers=1` | 26 test files, 105 tests passed | 0 |
| Targeted config tests | 2 files, 12 tests passed | 0 |
| Phase 10 integration (email retry/persistence and lease-lock concurrency included in full run) | 3 tests passed | 0 |
| `npm audit --omit=dev --json` | 0 production vulnerabilities (0 critical/high/moderate/low) | 0 |

The production audit reported 104 production dependencies and 289 total dependency
entries (including dev/optional dependencies). This was a production-only audit;
it does not assert that development dependencies are vulnerability-free.

An initial full-suite attempt exposed order-dependent database unit tests: the
environment module had already been cached by another test file. The retry policy
was refactored for deterministic dependency-injected testing, after which the full
suite passed. No lbi_dev or lbi_demo database was used.

## Breaking changes and migration notes

- The Multer major-version upgrade is a dependency compatibility change. The backend's
  use of `memoryStorage`, `.single('file')`, file filters, size limits, and error
  handling passed the existing integration tests plus the oversized-file regression.
  No application API migration was needed.
- Production environment validation intentionally rejects prior insecure/ambiguous
  configurations (non-`lbi_prod` database names, localhost, wildcard, non-HTTPS, or
  path-bearing CORS entries).
- Email providers must accept the `idempotencyKey` in `EmailDeliveryRequest` and
  enforce provider-side deduplication for ambiguous network outcomes. No provider
  implementation is present to verify this behavior.
- Production deployments with `autoIndex=false` must apply declared indexes through
  a controlled migration. The distributed scheduler fails closed if its unique lock
  index is absent.

## Remaining advisories and production implications

- `npm audit --omit=dev --json` found no production dependency advisories at audit
  time. Re-run the audit against the exact release lockfile before deployment.
- Atlas credentials/connectivity and transaction/index checks are unverified.
- Private cloud storage and its authorized download adapter are not implemented.
- SMTP/API delivery is not configured; there is no durable outbox for crash recovery.
- The distributed lock helper was concurrency-tested in the test replica set, but the
  scheduler is not automatically registered, the production index has not been
  deployed, and no multi-instance Atlas test was possible.
- The real authentication/RBAC module remains unavailable; production access must
  remain fail-closed.
- Frontend source and a deployment platform are unavailable in this repository.

These results do not establish production readiness. Use `LBI-INFRASTRUCTURE-AUDIT.md`
for the component-by-component findings and deployment prerequisites.
