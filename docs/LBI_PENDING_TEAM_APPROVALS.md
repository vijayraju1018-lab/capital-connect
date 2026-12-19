# LBI Pending Team Approvals

**Date:** 2026-12-19  
**Purpose:** Separate source, ownership, contract and approval requests required before implementation.  
**Approval evidence:** No written approval from the named service owners or database owner was found in the reviewed audit documents. The user's target-architecture approval is for planning only and does not authorize implementation.

## 1. Thirumala Srinivas (Srinu) — Core Backend, authentication, admin and security

**Pending response and artifacts**

1. Identify the canonical populated Express/TypeScript Core Backend repository, owner, active/default branch and current commit. Confirm whether `thirumalasrinivas9573-cell/LBI` is intended to be canonical; inspected branches currently contain only `.gitattributes`.
2. Provide source access and identify actual entrypoints, routes, controllers, services, models, middleware, tests and existing integrations.
3. Identify the canonical shared-auth implementation and provide approved integration contracts for both Express and Python: trusted principal identity, roles/permissions, issuer/audience and token validation semantics, expiry/revocation, standard errors, service authentication, and delegated investor identity.
4. Confirm admin/security ownership and define server-enforced admin permissions, resource-level authorization, audit, rate-limit and sensitive-data handling conventions.
5. Confirm Core API responsibility for investor profiles, watchlists, applications/status, notifications, and any virtual-only simulation APIs; identify an existing module to reuse for each.
6. Review and approve the public Core API and private Express-to-FastAPI contract before any code changes.

**Acceptance for this owner gate:** Canonical source and branch are verifiable; current modules are mapped; auth/API/security contracts are written and approved; no duplicate Core or authentication service is proposed.

## 2. Lasya — Business Owner APIs, financial data authority and database ownership input

**Pending response and artifacts**

1. Identify the canonical Business Owner Backend repository, owner, branch and commit; provide source access.
2. Map existing business profile, document/disclosure, financial, calculation and business-side investment-review modules and their APIs.
3. Confirm that Lasya's service is authoritative for business financial source records and calculations; specify calculation definitions, source precedence, reporting periods, currency/precision/rounding, timestamps, completeness/freshness, and stale/missing-data behavior.
4. Provide approved financial/business read contracts, resource/field disclosure permissions, service authentication, error, timeout and safe retry conventions.
5. Clarify Lasya's database responsibility: identify owned collections/services or confirm the separate Atlas database owner. Do not assume Lasya owns the entire Atlas project.
6. Confirm the business-side owner for application review/approval and any KYC/document processes that fall under the Business Owner service.

**Acceptance for this owner gate:** Actual source modules and authoritative API/calculation/provenance contracts are reviewed; permissions and financial semantics are explicit; there is no proposed duplicate calculation engine.

## 3. Suprajah — Frontend API contracts and four-portal integration requirements

**Pending response and artifacts**

1. Confirm the canonical frontend repository/owner/branch and whether `vijayraju1018-lab/local-business-investor@main` is the complete frontend. The GitHub owner is Vijay; Suprajah's assignment is not confirmed by repository metadata.
2. Provide an actual source inventory for all four portals: Business Owner, Investor, Admin, Customer/public business experiences. Identify any missing or separate customer portal source.
3. Identify existing API clients, auth/session flows, state management, tests, current demo-only paths and any live integration that was not visible in the candidate tree.
4. Approve public Core API request/response/error/pagination/versioning needs, auth propagation and loading, empty, unavailable and permission-denied behavior.
5. Define UI distinction for actual business/financial data, AI-generated content, deterministic results, demo fixtures and virtual paper trading. Confirm citation/source display behavior.
6. Confirm no direct browser access to private FastAPI endpoints and retain demo behavior until matching live APIs are approved and available.

**Acceptance for this owner gate:** Canonical source and route coverage are verified; frontend consumers and response requirements are mapped; live-vs-demo and actual-vs-simulated presentation is approved.

## 4. Vijay Raju — Investor Backend scope and integration plan

**Pending response and artifacts**

1. Confirm that the local `capital-connect-investor` FastAPI shell is the canonical Investor Backend source and provide its intended repository/branch/commit and handling of untracked local files. The inspected remote branches do not contain this application source.
2. Confirm preservation of `capital-connect-investor/app/main.py` and its request-ID/logging/error/health behavior. No move, replacement, or new FastAPI app is proposed.
3. Review the [Investor Backend gap report](./LBI_INVESTOR_BACKEND_GAP_REPORT.md) and assign each private-business/simulation feature to the verified Core, Business Owner or FastAPI service. Confirm the separate virtual-only paper-trading boundary.
4. Confirm FastAPI's private AI/analytics role and the preferred first read-only integration slice. Choose no API paths or payloads until the owners approve contracts.
5. Identify/reuse an existing LBI provider abstraction, if one exists, and defer provider calls until provider ownership, data egress, secret handling and user approval are settled.
6. Approve the integration test plan for request IDs, auth propagation, source accuracy, explicit missing/stale data, errors, investor isolation, and simulated-vs-actual separation.

**Acceptance for this owner gate:** FastAPI path/ownership is confirmed; scope is mapped to canonical services; no duplicate investor/auth/financial service is proposed; first-slice acceptance criteria are agreed.

## 5. Database owner — Atlas access, ownership and environments

**Owner identity:** Not identified in available evidence. The team must name the accountable person before database work.

**Pending response and artifacts**

1. Identify the Atlas project/cluster/database owner and provide a sanitized read-only inventory. Do not send connection strings, credentials, API keys, tokens or customer/financial records.
2. Confirm actual database/collection names and service ownership. The names `lbi_dev`, `lbi_test`, and `lbi_demo` are unverified and must not be assumed.
3. Provide a sanitized per-service role/grant map, network access boundary, schema/index ownership, migration/rollback process and transaction requirements.
4. Define dev/test/demo/staging/production separation, synthetic test-data policy, and safeguards that prevent tests from reaching production.
5. Confirm backup/restore, retention/deletion, recovery and audit requirements.
6. Clarify ownership for investor profiles/workflows, virtual trading state, AI conversation metadata, business financial records and auth identity data.

**Acceptance for this owner gate:** Actual environment/collection/role ownership and safe test isolation are documented and approved; no persistent schema change is authorized by providing read-only inventory.

## 6. Additional owners to identify

- **AI provider/platform owner:** Locate any existing approved provider service/abstraction, identify provider/model, secret-management owner, allowed data egress, usage budgets, timeout/retry and telemetry policy.
- **Simulation/pricing owner:** Approve virtual instrument universe, synthetic/approved pricing source, timestamps/freshness and P/L conventions; prohibit live securities execution.
- **Platform/deployment owner:** Identify CI/CD, hosting/network, observability, secret injection, backups, rollback and release readiness ownership. No cloud environment is assumed.

## 7. Project-owner approval gate

Owner confirmations above are prerequisites, not implementation authorization. After evidence and contracts are reviewed, the project owner must provide **explicit written approval for a specific implementation scope**, repository/branch, service, test environment and acceptance criteria. Separate approval is required before any database write/schema change, provider call, repository move/publish, or production deployment.

Until then, all source collection, contract, database and implementation activities remain planning/review only.
