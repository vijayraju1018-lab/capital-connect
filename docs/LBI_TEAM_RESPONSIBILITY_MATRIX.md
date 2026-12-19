# LBI Team Responsibility Matrix

**Date:** 2026-12-19  
**Purpose:** Assign responsibility for the proposed LBI hybrid architecture using the available repository/source audits.  
**Status:** Planning only. This matrix does not authorize code, database, repository, or deployment changes.

## 1. Current evidence and assignment caveat

The four roles below reflect the assignments in the Step 9 request. They do not prove that the repositories or implementations are available:

- The accessible `thirumalasrinivas9573-cell/LBI` branches contain only `.gitattributes`; Srinu's canonical populated Express/auth repository remains unidentified.
- Lasya's canonical Business Owner backend was not identified.
- `vijayraju1018-lab/local-business-investor@main` is an accessible Next.js/React/TypeScript demo candidate, but it is owned by Vijay's GitHub account and Suprajah's assignment/completeness is unconfirmed.
- Vijay's local `vijayraju1018-lab/capital-connect@vijay-backend` contains the FastAPI shell at `capital-connect-investor/app/main.py`; the local FastAPI files are uncommitted/untracked and absent from the inspected remote branch trees.
- No shared authentication implementation, Atlas database ownership/configuration, approved API contract, or integrated service deployment was verified.

Therefore, distinguish **assigned responsibility** from **verified source ownership**. Where the source is missing, the responsible person must identify and provide the canonical repository/branch and contract before implementation planning is considered ready.

## 2. Individual responsibility matrix

| Person | Assigned responsibility | Existing source to preserve/reuse | Decisions and deliverables owned | Boundaries / not assumed |
|---|---|---|---|---|
| **Thirumala Srinivas (Srinu)** | Core Backend; shared authentication and authorization; admin/security. | No canonical populated LBI Express/auth source was found. The public `LBI` candidate exposes only `.gitattributes`; it is evidence of an access/source gap, not reusable code. | Identify the canonical Express/TypeScript repo and branch; provide auth/security implementation and contracts; define identity/permission semantics, service identity/delegation, API security/error conventions, admin authorization, audit and rate-limit policy; own or assign core API route/service responsibility. | Do not create a replacement Express service while a canonical one may exist. Do not copy Dream Wave auth/code. Do not claim auth is implemented based on frontend role gates. Business financial calculations remain Lasya's authority. |
| **Lasya** | Business Owner Backend; business and financial source records; authoritative financial services and business disclosures. | No Lasya repository/source was available to inspect. No Business Owner API, financial model, calculation engine, or disclosure implementation can currently be reused. | Identify canonical repository/branch; document business/profile/document APIs; define disclosure permissions; provide authoritative calculations, source provenance, reporting period/currency/precision, freshness/completeness and service error/retry conventions; identify business-side application review ownership. | Do not infer source APIs or calculations from frontend fixtures. Do not delegate financial authority to the AI service or duplicate calculations in Express/FastAPI. |
| **Suprajah** | Frontend owner for all four portals: Business Owner, Investor, Admin, Customer/public business experiences. | Candidate Next.js source `vijayraju1018-lab/local-business-investor@main` may be a UX reference after Suprajah confirms ownership and completeness. Existing fixture UI and demo flows must remain labeled as demos; no live API contract was verified. | Confirm canonical frontend repositories/branches and four-portal coverage; own frontend request/response consumption, auth integration with Srinu, loading/error states, accessibility and navigation; display actual vs simulated data and source/citation details; define client contract needs with API owners. | Browser storage, fixture data and client-side role gates are not production authentication, persistence, or authoritative financial data. Do not silently remove demo behavior or make direct calls to private FastAPI endpoints. |
| **Vijay Raju** | Investor Backend; existing FastAPI service; AI and analytical services within the approved FastAPI target boundary. | Preserve `capital-connect-investor/app/main.py`, its four routes, request-ID propagation, structured request logging, generic unexpected-error handler and health endpoints. Reuse `app/tests/test_main.py` as shell-level test coverage, not as evidence of feature coverage. | Confirm canonical FastAPI repository/branch; own investor requirements and feature mapping; coordinate Express/FastAPI boundaries with Srinu; own AI/analytical design and tests after provider/auth/data contracts are approved; keep business source data authoritative in Lasya's service; define paper-trading semantics as virtual only. | Do not move/recreate the FastAPI app, create duplicate core/auth/database/financial systems, expose the internal AI API publicly, or use demo values as actual financial facts. No AI provider is currently verified. |

## 3. Shared responsibility and consultation

| Work area | Accountable lead | Required collaborators | Shared outcome |
|---|---|---|---|
| Canonical repository inventory and no-duplication check | Each repository owner for their source; Srinu coordinates core/auth | Lasya, Suprajah, Vijay | Verified URL, owner, branch, commit, entrypoints, modules, dirty state where locally available, and reuse decision. |
| Public Investor/Core API contracts | Srinu/core API owner | Suprajah, Vijay, Lasya where business data/disclosure is involved | Approved versioned schemas, auth, errors, request IDs, pagination, idempotency, timeouts and frontend compatibility. |
| Shared authentication and service identity | Srinu | Vijay, Suprajah, Lasya | Canonical authentication integration and approved delegated identity/service-to-service behavior; no duplicate issuer. |
| Business/financial API and provenance | Lasya | Srinu, Vijay, Suprajah | Authorized business read/disclosure contracts and authoritative financial result metadata; no invented facts or calculations. |
| FastAPI AI/analytics boundary | Vijay | Srinu, Lasya, provider/platform owner, Suprajah | Private authenticated contract, allowlisted source-backed operations, validated responses, citations/limitations, and safe provider policy. |
| Database ownership and isolation | **Database owner not identified** | Srinu, Lasya, Vijay | Actual Atlas inventory, per-service collection ownership/roles, environment separation, migrations, retention, backup/recovery. |
| Frontend across four portals | Suprajah (assignment to be confirmed) | Srinu, Lasya, Vijay | Approved API consumption for every portal; trusted auth; correct financial and simulation labels; loading/error behavior. |
| Virtual stock-market simulation | Vijay (feature requirements) | Srinu/core API owner, Suprajah, database owner, simulation/pricing owner (unidentified) | A separated, auditable virtual-only sandbox; no real-money deposits/withdrawals or securities execution. |
| Test/security evidence | Service owner for each service; Srinu coordinates cross-service security | Lasya, Suprajah, Vijay, database owner | Executed service and contract tests, authorization/isolation evidence, integration tests and clear pass/fail/blocker reporting. |
| Deployment/CI/CD and operations | **Platform/deployment owner not identified** | All service owners and database owner | Separate service releases, environment config, monitoring, recovery, rollback and deployment readiness; no cloud platform assumed. |

## 4. Owner decisions required

1. **Srinu:** Is `thirumalasrinivas9573-cell/LBI` intended to be canonical despite its currently empty application tree? If not, provide the populated Express/auth repository and branch.
2. **Lasya:** Provide the canonical Business Owner repository/branch and confirm owners for financial calculations, disclosures, document access, and business-side application review.
3. **Suprajah:** Confirm whether `local-business-investor@main` is the complete four-portal frontend and provide the approved API consumer contract.
4. **Vijay:** Confirm whether the local FastAPI shell/branch is the canonical Investor Backend source for future work and how its uncommitted source should be handled; do not publish or move it without approval.
5. **Database owner:** Identify the Atlas owner and provide sanitized, read-only ownership/environment evidence. The names `lbi_dev`, `lbi_test`, and `lbi_demo` remain unverified.
6. **AI provider/platform owner:** Identify any existing provider abstraction/service, approved model/provider, data-processing/egress policy and secret-management path. No credentials should be sent.
7. **Simulation/pricing owner:** Decide whether paper-trading prices are synthetic or from an approved data feed, define the virtual instrument universe, and keep it separate from actual investment/financial data.
8. **Platform/deployment owner:** Identify CI/CD, hosting, network, operational monitoring and recovery ownership; no cloud/deployment environment was verified.

## 5. Evidence documents

- [LBI_COMPLETE_REPOSITORY_INVENTORY.md](./LBI_COMPLETE_REPOSITORY_INVENTORY.md)
- [LBI_SOURCE_CODE_INSPECTION_REPORT.md](./LBI_SOURCE_CODE_INSPECTION_REPORT.md)
- [LBI_PORTAL_FEATURE_MATRIX.md](./LBI_PORTAL_FEATURE_MATRIX.md)
- [LBI_DATABASE_OWNERSHIP_MAP.md](./LBI_DATABASE_OWNERSHIP_MAP.md)
- [LBI_AI_INTEGRATION_AUDIT.md](./LBI_AI_INTEGRATION_AUDIT.md)
- [LBI_INVESTOR_BACKEND_GAP_REPORT.md](./LBI_INVESTOR_BACKEND_GAP_REPORT.md)
- [LBI_HYBRID_ARCHITECTURE_FINAL.md](./LBI_HYBRID_ARCHITECTURE_FINAL.md)

No application changes are authorized by this matrix. Obtain explicit user approval before any code, contract, database, repository, or deployment changes.
