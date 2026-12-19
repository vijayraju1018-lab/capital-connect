# Vijay Backend Security and Integration Audit

**Audit date:** 2026-12-19
**Scope:** source-based security and integration evidence across Vijay, Srinu and Lasya branches
**Restriction:** no exploit, database, external API or runtime test was performed

## 1. Vijay FastAPI security

On `vijay-backend`:

- no authentication dependency
- no authorization or resource ownership check
- no database access
- no AI provider
- no investor record model
- no protected endpoint
- request logging and request IDs exist
- generic unexpected-error handler exists

The static dashboard route is not sensitive, but the service is not protected and readiness clearly reports authentication as unconfigured.

## 2. Srinu branch security source

The Srinu branch includes:

- bearer access-token middleware
- user lookup and account-status check
- token-version revocation check
- active session lookup
- permission middleware
- ownership helper
- security-event recording
- Helmet, CORS, JSON limits, sanitization and request-ID middleware
- Mongoose index and isolated-test work

Evidence is source-level. It is not integrated with Vijay's branch or the Lasya branch in a verified consolidated runtime.

Potential corrections:

- verify issuer/audience/claim and secret configuration in an owner-approved environment
- verify refresh/session revocation behavior in integrated tests
- verify password reset and KYC document access paths
- verify every investor route uses ownership checks
- verify test/production environment separation

## 3. Lasya branch security source

The Lasya branch includes:

- fail-closed auth contract option
- role authorization
- business ownership middleware
- AI safety/rate-limit middleware
- NoSQL sanitizer and error handling
- disclosure checks for investor financial and document access
- financial precision utilities
- audit and notification models

Potential corrections:

- confirm its auth contract is compatible with Srinu's canonical auth implementation
- confirm document storage and download authorization in a real environment
- confirm source-role access and representative permissions
- verify live MongoDB transaction and audit behavior
- verify AI provider response validation and prompt boundaries

## 4. Investor-to-investor isolation

The Srinu branch defines investor-owned models and uses `assertOwnership` in several routes. It also includes source-level cross-investor security tests in branch reports.

However:

- Vijay FastAPI has no isolation implementation
- no integrated runtime test was executed
- no live database was inspected
- no common consolidation branch was verified

Final: **NOT VERIFIED across Vijay/Srinu/Lasya integration.**

## 5. KYC document access

Srinu source includes a verification model with:

- hidden `panHash`
- masked PAN
- document storage keys
- reviewer, reason and history

No secure upload/download workflow is established on Vijay's branch. This is blocked until the owner-approved KYC/document storage contract exists.

## 6. Paper-trading integrity

No paper-trading implementation was found in the Vijay, Srinu or Lasya source searches.

The Srinu model explicitly defines investment interests as non-binding expressions of interest and states that LBI does not execute securities trades or hold custody of funds.

Final: **NOT IMPLEMENTED; no evidence of real-money trading, and no virtual wallet/order module exists.**

## 7. Lasya financial disclosure

Lasya's investor integration service has:

- profile-discovery checks
- financial-summary disclosure checks
- approved document-disclosure checks
- an INR financial summary contract

This is strong source evidence for disclosure boundaries. It is not an executed integration with Vijay or the Srinu branch.

## 8. AI security

Srinu branch:

- server-side provider key
- OpenAI/Grok chat-completions provider
- 20-second timeout
- deterministic fallback
- facts-only prompt
- no external provider call was executed

Lasya branch:

- AI safety utility
- AI rate limiting
- read-only analyst boundaries
- OpenAI/Grok-compatible provider

Missing from both as an integrated Investor Agent:

- multi-step orchestrator
- intent detector
- typed tool registry
- approved source-tool catalog
- confirmation workflow
- source-citation validation
- centralized conversation/task isolation
- integrated provider fallback across the complete platform

## 9. IDOR and AI tool authorization findings

Potential unresolved risks:

- any unmerged route may differ from the consolidated branch
- FastAPI has no auth and must not be exposed
- user-supplied investor IDs must never override `req.auth`
- AI tools must be explicit allowlisted operations
- retrieved documents must remain untrusted context
- external provider responses must be validated before use

No exploitation was attempted.

## 10. Integration blockers

- canonical branch consolidation missing
- shared auth contract not integrated with Vijay FastAPI
- Lasya API contract not integrated
- database owner and live environment missing
- Suprajah/Stitch frontend contract not integrated with Vijay
- no FastAPI service URL or private authentication contract
- no API contract tests across branches

## 11. Required Srinu corrections

- merge ownership decision
- auth contract propagation to FastAPI
- route/model reconciliation
- remove duplicate auth or data modules
- approve public/internal API compatibility
- approve AI provider boundary
- approve branch and handover process
