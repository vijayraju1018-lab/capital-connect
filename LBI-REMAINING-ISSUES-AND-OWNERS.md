# LBI Remaining Issues and Owners

**Audit date:** 2026-12-19  
**Current status:** **NOT READY**

Owners below follow the responsibility assignments in the existing integration
checklist. “Needs confirmation” means the repository does not establish an accepted
delivery commitment.

| Priority | Issue / required outcome | Proposed owner | Closure evidence |
|---|---|---|---|
| Critical | Integrate real JWT/auth middleware with active `AuthMiddlewareContract`; map `req.auth` to `req.user`, map role names/errors, verify expiry, issuer/audience, disabled users and session revocation on active routes. Keep fail-closed until complete. | Srinu (auth) + Lasya (adapter/Business Owner integration); coordination required | Active app mounts auth; missing/invalid/expired/tampered/valid token, role/permission, IDOR, session revocation and document tests pass on `lbi_test`. |
| Critical | Correct the candidate branch's production environment: production must resolve only to `lbi_prod`, reject dev/demo/test DB names, and require explicit production secrets/config. | Srinu (candidate backend) + Platform/DevOps | Production environment parsing/connection tests prove no path can select `lbi_dev`, `lbi_demo`, or `lbi_test`; review and deployment approval recorded. |
| Critical | Confirm Investor HTTP contract and integrate the Investor module with the active Business Owner disclosure boundary without overwriting Lasya's models/services. | Vijay Raju (Investor) + Lasya (Business Owner) | Approved API contract, mounted routes, ownership/disclosure tests and cross-module integration E2E pass. |
| Critical | Select the release branch/system architecture and integrate a compatible frontend/API/auth flow. Do not equate the separate candidate frontend with active-branch integration. | Suprajah (frontend) + Lasya (backend) + team leads | One agreed branch/release contains the compatible client and API; browser flows cover registration through owner, Investor and unauthorized cases. |
| High | Verify Atlas URI, private network/access policy, replica-set transactions, production indexes, connection pool/timeout and `lbi_prod` isolation. No credentials should enter source control. | Platform/DevOps (owner not identified in repo) + Lasya | Secret-store configuration, safe connection smoke test, index migration report, transaction test and database-isolation evidence. |
| High | Establish backups, retention, restore drills, RPO/RTO and disaster recovery. | Platform/DevOps (unassigned) | Dated restore exercise and approved recovery objectives. |
| High | Choose private document storage, implement/test adapter and authenticated short-lived download strategy; migrate local-file assumptions. | Platform/DevOps + Lasya | Private bucket/container policies, managed identity/secrets, ownership/access/expiry tests and multi-instance storage verification. |
| High | Select/configure email provider; implement provider idempotency and durable outbox/retry/dead-letter recovery. | Platform/DevOps + Lasya | Provider sandbox tests, deduplication verification, failure recovery tests and delivery observability. |
| High | Provision the production scheduler lock index, register jobs, validate lease duration/renewal, and test competing instances. | Lasya + Platform/DevOps | Production index migration plus multi-instance Atlas concurrency/expiry/failure test; no duplicate reminder side effects. |
| High | Define per-permission admin policy for all active routes that currently permit admin roles. | Lasya + Srinu | Route-by-route permission matrix and positive/negative authorization tests. |
| High | Establish structured telemetry, alerting, SLOs, health dependency policy, and operational incident response. | Platform/DevOps (unassigned) | Dashboards, alerts, health probe checks and runbooks exercised in staging. |
| High | Resolve candidate branch full audit findings before considering that branch for promotion. | Srinu (candidate dependency owner) | `npm audit --json` clean for the exact candidate lockfile, or reviewed remediation record with no critical/high findings. |
| Medium | Decide and configure the AI provider; verify data handling, timeout/rate limits, error mapping and non-advisory outputs. | Product/AI owner (unassigned) + Lasya | Approved provider/config, contract tests and privacy review. |
| Medium | Replace per-process AI limits with shared rate limiting for horizontally scaled deployments. | Lasya + Platform/DevOps | Multi-instance rate-limit test. |
| Medium | Load-test API, MongoDB, uploads, PDF rendering, and AI under expected deployment limits. | QA/Performance owner (unassigned) | Repeatable load report with latency/error/resource thresholds. |
| Medium | Align API mapping and browser E2E to the active release contract, not just the candidate branch paths. | Suprajah + QA | Browser suite runs against the same candidate build and isolated `lbi_test` backend. |

## Ownership caveats

- The candidate `origin/srinu-backend` branch contains auth, Investor, and frontend
  code, but it is a separate unmerged branch and must not be silently copied over the
  active worktree.
- Candidate backend auth/RBAC tests passed individually during a partial suite run;
  its complete test suite did not pass because three MongoDB setup hooks timed out.
- Candidate frontend tests/typecheck/build passed, but they validate the candidate
  monolith, not the active Business Owner API.
- No Atlas credentials, cloud-storage/email credentials, deployment platform, or
  operational owner were found in this repository. Assign these owners before a
  release date is committed.

## Final status

**NOT READY — Critical implementation or integration blockers remain.**

No code or business data in `lbi_dev` or `lbi_demo` was modified during this audit.
