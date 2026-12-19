# LBI Authentication & RBAC Integration Report

**Outcome:** Authentication is not integrated into `lasya-backend`. A separate auth implementation exists on the unmerged `origin/srinu-backend` branch, but its API and identity contract differ from the active Business Owner backend.
**Date:** 2026-12-19
**Repository branch:** `lasya-backend`
**Database safety:** No database was accessed or changed as part of this inspection.

## Actual Module Inspected

The checked-out `lasya-backend` contains only `src/modules/auth/README.md`; it has no runnable auth implementation. A later branch-tree inspection found executable authentication code on `origin/srinu-backend` at `da5a78638b63b1a904432606be442eaf7a981860`, under `backend/src/modules/auth/` and `backend/src/middleware/`. That branch is not merged into `lasya-backend` and has a separate full-stack layout.

The candidate branch implements JWT issuance/verification, user and session checks, role permissions, and auth routes. It is not a drop-in `AuthMiddlewareContract`: it attaches `req.auth` rather than `req.user`, uses uppercase role names, and mounts a separate API (`/api/v1/auth`, `/api/v1/businesses`, `/api/v1/owner`, `/api/v1/investors`). No adapter or runtime integration was found in the active branch, and no other developer's implementation was modified.

The inspected candidate verifier pins `HS256`, checks configured issuer/audience and JWT expiration/type/claims, then checks active user status, token version, active session, and session expiry. Candidate route middleware applies named permissions and ownership checks. These are source findings on the unmerged branch, not guarantees about the active application.

## Existing Boundary

- Shared contract: `AuthMiddlewareContract` in `src/core/types/auth-contract.ts`.
- Required methods: Express `authenticate` and `authorizeRoles(...roles)` handlers.
- Optional method: `authorizePermissions(...permissions)`.
- Current default: `createFailClosedAuthContract()` in the Business Owner module returns `503 AUTH_DEPENDENCY_MISSING`.
- Business-owner router applies authentication before endpoint-specific role and business-access checks.
- Route-level identity is expected at `req.user`; the contract maps verified JWT `sub` to `userId`.
- Business access is checked from persisted business ownership or active representative records, not from caller-supplied business-owner IDs.

The expected JWT claims in the shared contract are `sub`, `role`, optional `roles`, `permissions`, `sessionId`, `iat`, and `exp`. These are types only; they do not prove any signature, issuer, audience, expiry, user-status, or revocation validation currently exists.

## RBAC Findings

- `business_owner`, `investor`, `admin`, and `super_admin` are the current `UserRole` values.
- `customer` is not present in the shared role union and has no current business-owner route policy.
- Business-owner endpoints are gated by owner-only, owner/admin, or admin-only role middleware plus business ownership/representative checks.
- Investors are not admitted by the business-owner routes.
- Admin routes are explicit in the route table, but `allowAdmin: true` bypasses owner/representative checks on those routes. The route tree does not currently prove per-permission authorization for all admin access.
- Representative permissions are persisted per business and include view, profile-edit, document-management, verification submission, financial, and operations capabilities.

The candidate branch contains a permission matrix and permission middleware, but these were not integrated with the active route contract. In the active Business Owner route tree, admin-role routes using `allowAdmin: true` do not require a separate named permission; review this before connecting any real admin middleware. See [LBI-AUTH-INTEGRATION-MAP.md](/C:/Users/Ammu/Downloads/lbi/capital-connect/LBI-AUTH-INTEGRATION-MAP.md) for the mapping and required handoff.

## Files Changed

- Added `LBI-AUTH-INTEGRATION-MAP.md`.
- Added `LBI-AUTH-RBAC-INTEGRATION-REPORT.md`.
- No application source, auth contract, route, or test implementation was changed. The only change made is documentation at the verified integration boundary.

## Security Tests and Verification

The active `lasya-backend` tests use test-only `x-test-user-*` middleware and cannot be represented as proof of production JWT integration. The candidate branch includes five auth integration tests and six RBAC isolation tests; those test files passed during the separate branch's partial suite run, but its full backend suite did not complete.

`tests/integration/business-owner/phase11-security-hardening.integration.test.ts` has existing tests for fail-closed application behavior, test-authenticated roles, cross-business access, and other security protections. Those tests are not real JWT tests.

## Remaining Security Gaps

1. The active application has no integrated JWT middleware and remains fail-closed with `503 AUTH_DEPENDENCY_MISSING`.
2. The candidate branch's `NODE_ENV=production` environment currently infers `LBI_ENV=dev` by default, and its database-name enum excludes `lbi_prod`; do not deploy that branch until this isolation defect is corrected and tested.
3. The candidate's auth and permissions contract needs a reviewed adapter/migration to the active `req.user`, role, route, and error conventions.
4. The active route's admin access still needs explicit permission-level review.
5. No current-branch valid-JWT route, IDOR, or protected document access test exists.

## Production Configuration Requirements

No production auth secrets or configuration were introduced. Before integration/deployment, Srinu's implementation must specify supported JWT algorithms, key or JWKS source, issuer, audience, access-token type, rotation, and secure secret delivery. If sessions are revocable, its persistence and failure behavior must be defined. Test signing keys must remain test-only.

**Production-readiness statement:** Authentication/RBAC integration is **not complete**. The fail-closed boundary is retained. Do not expose protected business-owner APIs as production-ready until the actual module is supplied, mapped, integrated, and tested.

## Execution Results

- Remote branch verification: `origin/srinu-backend` at `da5a78638b63b1a904432606be442eaf7a981860` contains a separate auth implementation; it is unmerged and structurally incompatible without an adapter.
- Source changes: none.
- `npm run typecheck`: exit code `0`.
- `npm run build`: exit code `0`.
- `npm test -- tests/integration/business-owner/phase11-security-hardening.integration.test.ts`: 1 file / 4 tests passed, exit code `0`. This is existing test-only-auth and fail-closed coverage, not a JWT integration test.
- Complete Vitest suite on `NODE_ENV=test`, `MONGODB_DB_NAME=lbi_test`: two attempts did not complete. First attempt: 21/23 files and 83/87 tests reported before 2 worker errors, exit code `1`. Serialized retry (`npm test -- --maxWorkers=1`): 22/23 files and 83/87 tests reported before a worker error, exit code `1`. Vitest did not identify a failed assertion; these are incomplete runs and are not passes.
- A prior run on this dependency set passed 23 files / 87 tests, but the current worker exits make the full-suite result non-reproducible in this execution. Do not claim a clean full-suite verification based solely on that earlier run.
- JWT-specific tests were not run against the active `lasya-backend` contract because it has no verifier or token fixtures. The separate candidate auth and RBAC test files passed, but do not validate interoperability with the active routes.
- Candidate-branch verification: backend typecheck/build passed; backend test run exited `1` after 3 integration suites timed out during MongoDB test-server startup (38 tests passed, 11 skipped); auth (5) and RBAC isolation (6) test files passed. Candidate frontend: 6 files / 14 tests passed, typecheck/build passed. Candidate Playwright tests were not run. Candidate production-dependency audit reported 0 advisories, while the full candidate audit reported 2 critical and 1 moderate dev-tool advisories (`vitest`, `tinypool`, `@vitest/mocker`).
