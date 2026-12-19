# LBI Authentication Integration Map

**Status:** Blocked at the dependency boundary; Srinu's authentication implementation is not present.
**Repository:** `vijayraju1018-lab/capital-connect`
**Inspected branch:** `origin/srinu-backend` at `16940bbfe04cd393d10d65b41c64e7b0039f40bc`
**Branch verification:** `git ls-remote origin refs/heads/srinu-backend` matched the local remote-tracking ref.

## Availability Evidence

The current workspace contains the shared auth contract and a fail-closed adapter, but no `src/modules/auth/` implementation. The complete file listing of `origin/srinu-backend` contains only `README.md`. That branch has no JWT verifier, signing/verification configuration, auth router, user model, session/revocation store, RBAC middleware, or module exports to integrate.

No authentication implementation has been copied, synthesized, or assumed. Production integration and JWT-based security tests cannot proceed until the actual module is supplied or merged.

## Existing Integration Boundary

| Location | Verified behavior |
|---|---|
| `src/core/types/auth-contract.ts` | Defines `AuthMiddlewareContract` with required `authenticate` and `authorizeRoles(...roles)` Express handlers; `authorizePermissions(...permissions)` is optional. |
| `src/modules/business-owner/middlewares/auth-integration.middleware.ts` | `createFailClosedAuthContract()` forwards `503 AUTH_DEPENDENCY_MISSING` for authentication and role checks. |
| `src/modules/business-owner/routes/business-owner.routes.ts` | Runs `router.use(auth.authenticate)` before business-owner endpoints, then applies route role checks and business-access checks. |
| `src/routes/index.ts` | Accepts an injected auth contract and passes it into the business-owner router. No auth module is registered or mounted at `/api/v1/auth`. |
| `src/modules/business-owner/middlewares/business-ownership.middleware.ts` | Loads an active business by route `businessId`, derives ownership from the database, and checks active representative membership/permissions. It does not treat the URL business ID as proof of ownership. |

## Mapping for the Eventual Real Module

| Concern | Backend contract / current behavior | Required evidence from Srinu's module before adapter implementation |
|---|---|---|
| JWT verification interface | `authenticate: RequestHandler`; intended verified claims are represented by `JwtPayloadContract`. | Actual middleware/export name and construction requirements; verification key or JWKS configuration; supported algorithms; issuer and audience; access-token versus refresh-token distinction. |
| Claims and identity | Contract fields: `sub`, `role`, optional `roles`, `permissions`, `sessionId`, `iat`, `exp`. Express `req.user` fields: `userId`, optional email, `role`, optional `roles`, `permissions`, `isVerified`, and `sessionId`. | Confirm claim semantics and map only claims from a successfully verified access token. `userId` must derive from verified `sub`, not a request header/body. |
| Expiration / invalidity | Shared error middleware maps `TokenExpiredError` to `401 TOKEN_EXPIRED`, `JsonWebTokenError` to `401 INVALID_TOKEN`, and `NotBeforeError` to `401 TOKEN_NOT_ACTIVE`. | Confirm actual verifier emits compatible errors or provide a documented mapping. Verify signature, `exp`, `nbf`, issuer, audience, and algorithm restrictions; missing, malformed, tampered, expired, and not-yet-active tokens must fail. |
| Roles | Contract currently permits `business_owner`, `investor`, `admin`, and `super_admin`. | Confirm the module's source of truth for roles and whether authorization is based on a single role, role set, or both. Unknown roles must be denied. |
| Customer role | Not present in `USER_ROLES` or `UserRole`. | Customer access is unsupported until an approved shared contract and route policy are provided. Do not cast or coerce customer to another role. |
| Business ownership | `requireBusinessAccess()` fetches the business, compares persisted `business.ownerId` with verified `req.user.userId`, or checks an active representative in the owner's profile. | Ensure verified `sub` corresponds to the same stable identity namespace as persisted `ownerId`; clarify representative identities. Never accept a client-supplied owner ID. |
| Business roles / permissions | Route middleware uses `ownerOnly`, `ownerOrAdmin`, and `adminOnly`. Representative capabilities come from persisted permissions such as `view`, `edit_profile`, `manage_documents`, `submit_verification`, `view_financials`, `manage_financials`, `view_operations`, and `manage_operations`. | Define whether the auth module's `authorizePermissions` is global permission authorization or distinct from per-business representative permissions. Preserve the latter database checks. |
| RBAC execution order | Auth middleware is mounted router-wide before route handlers. Route role middleware follows; resource-specific ownership and representative checks follow role authorization. Admin verification routes use `adminOnly`. | Ensure auth populates the identity before RBAC and both complete before controllers or document upload/stream operations. |
| Administrative permissions | The route tree explicitly admits `admin`/`super_admin` only at `ownerOrAdmin`/`adminOnly` routes. `allowAdmin: true` bypasses owner/representative checks at those routes. | Current route design does not demonstrate per-permission admin authorization. Confirm the approved admin permission model before asserting that admin access is least-privilege. Do not infer explicit permissions from an admin role alone. |
| Investors | Investor is in the contract's role union but is not in the business-owner route allowlists. | A valid investor token must still be denied from business-owner APIs unless a future route explicitly grants access to approved, non-private data. |
| Sessions / revocation | `sessionId` is optional in the contract; no session store or revocation mechanism is present in this workspace or branch. | Establish whether the real module checks disabled users, revoked sessions, or token revocation and how that check behaves. |
| Error response | Central handler returns the standard `{ success: false, error: { code, message }, requestId? }` envelope. Current fail-closed dependency error is 503. | Confirm auth middleware calls `next(error)` with `AppError` or compatible JWT errors; avoid leaking token/parser details. |

## Least-Privilege Route Policy Observed

- Business-owner profile and business creation/list routes require `business_owner`.
- Business-specific routes additionally require persisted owner identity or active representative access; representatives must hold the route's named capability.
- Investor is not admitted by business-owner route role middleware.
- Verification review and document verification require `admin` or `super_admin`.
- Some read and write routes explicitly admit admins and set `allowAdmin: true`; those routes currently do not apply a separate auth permission check. This policy requires review against Srinu's actual permission model.
- Customer is not a supported role in the current shared contract; customer requests must not be admitted by coercion or fallback.
- Document reads/downloads require route authentication, the route's owner/admin role gate, and business-access middleware before the document controller. The real JWT verifier and document ownership tests remain unverified.

## Test Boundary

Existing security integration tests inject a test-only middleware that trusts `x-test-user-id` and `x-test-user-role`; those headers are test fixtures and are not an authentication implementation. Existing production-default coverage checks that absent injected auth fails closed with `503 AUTH_DEPENDENCY_MISSING`.

Without Srinu's module, it is not possible to validly exercise real missing/invalid/expired/tampered/valid JWTs, permission claims, or revoked/disabled sessions. Such tests must be added after the real verifier and its test-token utilities/configuration are available. No tests in this repository establish that real JWT authentication currently works.

## Required Handoff to Unblock Integration

Provide or merge the actual auth module, including:

1. Auth router and public exports.
2. JWT access-token verification middleware and configuration (algorithm, key/JWKS, issuer, audience).
3. User model/repository and persisted role/status semantics.
4. `AuthMiddlewareContract` implementation or adapter guidance.
5. RBAC role/permission definitions and error classes/codes.
6. Session revocation/disabled-user behavior, if supported.
7. Test-only signing/verifying fixtures that use isolated test configuration and never production credentials.

Until then, retain `createFailClosedAuthContract()` and do not claim JWT/RBAC integration is complete.
