# LBI Production Readiness Checklist

**Audit date:** 2026-12-19  
**Current release candidate:** `lasya-backend`  
**Decision:** **NOT READY**

Severity describes the impact on the requested production system, not whether a
local test passes.

## Critical blockers

- [ ] **Authentication/RBAC is not integrated into the active app.** Default protected
  API requests fail closed with `503 AUTH_DEPENDENCY_MISSING`. No real JWT workflow
  can serve active Business Owner routes.
- [ ] **Business Owner, Investor, and frontend systems are not one integrated
  runtime.** The active branch has no Investor API or frontend source; the alternative
  source is on an unmerged branch with different paths, request/identity types, roles,
  and data models.
- [ ] **No production MongoDB connection/configuration was verified.** Atlas URI,
  network access, replica-set transactions, production index migration, and recovery
  are unverified. No production secret or deployment configuration is present.
- [ ] **Do not deploy the candidate `origin/srinu-backend` branch as-is.** Its
  production environment inference defaults `LBI_ENV` to `dev`, resolves to
  `lbi_dev`, and its schema does not allow `lbi_prod`.

## High priority

- [ ] **Administrative authorization:** active routes using `allowAdmin: true` do not
  demonstrate named permission enforcement for each administrative operation. Review
  and test least-privilege permission mapping before supplying real admin auth.
- [ ] **Private cloud documents:** only local filesystem storage is implemented.
  Select/provision a private provider, implement the adapter and authorized downloads,
  then test ownership, expiry and recovery.
- [ ] **Email reliability:** no SMTP/API adapter or credentials are configured. The
  service retries synchronously but has no durable outbox/recovery worker for process
  failure; provider-side idempotency is unverified.
- [ ] **Distributed reminders:** optional Mongo lease-lock code is tested in-memory,
  but production unique index is not deployed, jobs are not registered automatically,
  lease renewal is absent, and no multi-instance Atlas test exists.
- [ ] **Backup/recovery:** no deployment backup policy, restore test, RPO/RTO, or
  disaster-recovery evidence was found.
- [ ] **Monitoring/operations:** JSON logs and liveness/readiness exist, but no
  production telemetry, alerting, or storage/email readiness probes were verified.
- [ ] **Deployment pipeline:** no active-branch Docker/IaC/CI deployment manifests
  were found. Production startup, secrets injection, migrations, rollback, and
  ingress settings remain untested.
- [ ] **Candidate dependency maintenance:** candidate full audits reported 2 critical
  and 1 moderate dev-tool advisories. The active release lockfile audit is clean.

## Medium priority

- [ ] AI defaults to `none`; choose/configure an external provider and verify its
  operational limits, privacy requirements and failure handling before promising
  generated AI analysis.
- [ ] Active AI rate limiting is process-local; use shared/distributed limiting for
  multiple backend instances.
- [ ] Performance tests use bounded in-memory MongoDB workloads. Run representative
  load tests against the selected deployment topology before setting capacity.
- [ ] Uploads use memory storage. Set reverse-proxy limits and test memory usage,
  request timeouts, and concurrent upload behavior in deployment.
- [ ] Health readiness checks MongoDB only. Add dependency readiness policy if cloud
  storage or external email becomes mandatory for a request path.
- [ ] Align frontend API paths, auth refresh/expiry behavior, errors, document flows,
  and browser E2E against the active API contract.
- [ ] Candidate backend full integration suite is incomplete: 3 suites timed out
  during MongoDB test-server startup (38 passed / 11 skipped, exit `1`). Resolve
  test-server startup and rerun before considering that branch for integration.

## Low priority

- [ ] Resolve the informational Vite config-loader warning in the active backend's
  Vitest configuration as a separate maintenance change.

## Verified controls and tests

- [x] Active dependency audit (`npm audit --json`): zero advisories, exit `0`.
- [x] Active production dependency audit (`npm audit --omit=dev --json`): zero
  advisories, exit `0`.
- [x] Active backend unit tests: 13 files / 57 tests passed.
- [x] Active backend integration tests: 13 files / 48 tests passed on `lbi_test`.
- [x] Active Phase 12 backend E2E: 7/7 workflows passed.
- [x] Active backend typecheck and production build passed.
- [x] Candidate frontend unit tests: 6 files / 14 tests passed; typecheck/build passed.
  This is candidate-branch evidence and does not establish integration with the active
  API.
- [x] Active business ownership/IDOR tests, upload checks, NoSQL sanitizer, secret
  redaction, AI rate-limit, ledger, inventory concurrency, idempotency, and reminder
  tests pass in the active suite.

## Go-live gate

Do not promote until all critical items are closed, high-priority controls are
implemented or formally accepted, the exact release tree passes its complete backend
and browser regression suites, production Atlas and index migrations are verified,
and a tested backup/restore and deployment rollback process exists.
