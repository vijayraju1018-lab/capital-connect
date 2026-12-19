# LBI Dependency Security Remediation

**Remediation date:** 2026-12-19
**Database:** `lbi_test` only
**Scope:** Production dependencies and affected development/test dependencies
**Audit scope:** `npm audit --omit=dev` and complete `npm audit`

## Original Production Vulnerabilities

The original `npm audit --omit=dev --json` found 3 production advisories:

| Package | Severity | Direct/transitive | Vulnerable range | Patched result | Dependency path |
|---|---|---|---|---|---|
| `mongoose` | Critical | Direct | `0.0.3 - 0.0.6` or `5.7.6 - 9.11.4` | `9.13.6` | `mongoose@8.24.15` |
| `mongodb` | Critical/High/Moderate advisories | Transitive | SRV advisory `<7.8.0`; timeout advisory `>=6.11.0 <6.22.0`; OIDC advisory `>=6.7.0 <7.9.0` | `7.9.1` through Mongoose | `mongoose@8.24.15 -> mongodb@6.20.0` |
| `zod` | High | Direct | `<4.6.6` | `4.6.7` | `zod@3.25.76` |

Original advisory identifiers:

- GHSA-qmhq-mh7j-xr7c: MongoDB Node.js driver SRV validation can redirect database traffic outside the expected domain.
- GHSA-77w5-j825-v4qm: MongoDB Node.js driver timeout can expose other users' database replies.
- GHSA-c5cf-gf4q-92vj: MongoDB Node.js Driver OIDC environment confusion.
- GHSA-mrhx-c7xc-m3w5: Zod can exhaust memory when validating oversized constrained collections.

The original npm report classified the package graph as 2 critical, 1 high, and 0 moderate under `--omit=dev`.

## Remediation Changes

### Production dependencies

- Upgraded `mongoose` from `^8.9.0` to `^9.13.6`.
- Mongoose 9.13.6 installs `mongodb@~7.9`; the lockfile resolved MongoDB to `7.9.1`.
- Upgraded `zod` from `^3.24.1` to `^4.6.7`.
- Updated Node engine requirement from `>=20.0.0` to `>=20.19.0`, matching Mongoose 9.13.6 and mongodb-memory-server 12.1.0.
- Replaced Mongoose validation middleware callbacks with modern synchronous hooks that throw validation errors.
- Replaced deprecated Mongoose `new: true` update options with `returnDocument: 'after'` in inventory and notification services.
- Switched Zod imports to `zod/v3` compatibility exports. This preserves the existing Zod 3 API and schemas while using the patched Zod 4.6.7 package.

### Development/test dependencies

A complete audit also identified critical development advisories in:

- `vitest` (direct), `@vitest/mocker` (transitive), and `tinypool` (transitive).
- `mongodb-memory-server` (direct), `mongodb-memory-server-core` (transitive), and its `mongodb` driver (transitive).

Remediation:

- Upgraded `vitest` from `^3.0.5` to `^4.1.12`, the earliest audited patched Vitest major. Version 4.1.12 is above the advisory's vulnerable range (`<4.1.11` for GHSA-82fw-gwwq-j7x9 and `<4.1.12` for GHSA-qxg6-89mg-rqv8).
- Upgraded `mongodb-memory-server` from `^10.1.4` to `^12.1.0`.
- `mongodb-memory-server-core` resolved to `12.1.0`; its driver resolves to `mongodb@7.10.1`. The advisories affect `mongodb-memory-server` versions through `10.4.3` and `11.6.0`; version 12.1.0 is outside those ranges.
- The final runtime dependency tree has separate driver copies: Mongoose uses `mongodb@7.9.1` and the test server uses `mongodb@7.10.1`.

No `npm audit fix --force` was used. Dependencies were upgraded explicitly to their verified patched releases.

## Breaking Changes and Migration Notes

### Mongoose 9

- Mongoose 9 requires Node `>=20.19.0`.
- Mongoose 9 removed callback-style support for the adjusted validation middleware patterns.
- Existing schemas and CRUD APIs otherwise remained compatible after changing only the three validation hooks.
- Mongoose 9 deprecates `new: true` for `findOneAndUpdate`; both application call sites now use `returnDocument: 'after'`.

### Zod 4 package with Zod 3 compatibility API

- Zod 4 is the installed package, but application imports use `zod/v3`.
- This avoids rewriting all Phase 2–12 validators and preserves the existing Zod 3 behavior.
- Zod 4.6.7 still contains the v3 compatibility surface.

### Vitest 5

The initial patched Vitest 5.1.2 candidate passed focused tests but intermittently crashed Windows worker processes during full-suite runs (exit code `3221226505`). It was replaced with the smaller patched major, Vitest 4.1.12, after compatibility verification.

### Vitest 4

- Vitest 4.1.12 supports Node `^20.0.0`, `^22.0.0`, or `>=24.0.0`, compatible with the project's declared Node floor and current runtime.
- Vitest 4.1.12 passed the relevant integrations and complete suite.
- Vitest emits a future Vite config-loader migration warning because the config uses ESM syntax in a CommonJS package. It did not affect test execution.

### mongodb-memory-server 12

- mongodb-memory-server 12 requires Node `>=20.19.0`.
- The existing replica-set test setup and `lbi_test` database isolation remained compatible.

## Verification Results

| Check | Result | Exit code |
|---|---|---|
| Initial `npm audit --omit=dev --json` | 3 production vulnerabilities: 2 critical, 1 high | `1` |
| `npm run typecheck` after remediation | Passed | `0` |
| `npm run build` after remediation | Passed | `0` |
| Focused Phase 6, Phase 10, and Phase 12 integrations using final Vitest 4.1.12 | 3 files, 11 tests passed | `0` |
| Phase 12 E2E tests (included in focused run) | 7/7 passed | `0` |
| Complete Vitest suite on `lbi_test`, final Vitest 4.1.12 | 23 files passed, 87 tests passed | `0` |
| Final `npm audit --omit=dev --json` | 0 vulnerabilities | `0` |
| Final complete `npm audit --json` | 0 vulnerabilities | `0` |

## Remaining Advisories

- Production dependency advisories: None.
- Development dependency advisories: None after the Vitest and mongodb-memory-server upgrades.
- The Vitest 4 run emits a future Vite config-loader warning; it is informational and not an npm security advisory.

## Deployment Implications

- Production runtime Node must be at least `20.19.0`.
- Deployment should use a lockfile-based install, for example `npm ci --omit=dev`.
- Mongoose 9.13.6 and MongoDB driver 7.9.1 must be compatible with the production MongoDB deployment; MongoDB SRV and OIDC configuration should use explicit, trusted cluster names.
- Zod 3 compatibility imports should remain in place unless all validators are migrated to Zod 4 syntax in a separate, reviewed change.
- The backend dependency security blocker is resolved, but this does not claim overall production readiness. Authentication integration, deployment configuration, and remaining operational/security review items must still be completed.
