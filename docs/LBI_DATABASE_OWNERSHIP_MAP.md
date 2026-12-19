# LBI MongoDB Atlas and Data Ownership Map

**Audit date:** 2026-12-19  
**Scope:** Step 4 read-only source/configuration review for MongoDB Atlas and data ownership.  
**Data safety:** No database connection was available or attempted. No database records, collections, indexes, or environment-variable values were accessed or changed. No credentials, connection strings, keys, or tokens are included in this document.  
**Status:** BLOCKED pending identification of the canonical database owner and owner-provided, sanitized read-only evidence.

## 1. Executive finding

The accessible LBI sources do not establish an Atlas cluster, database, collection, model, index, database role, migration process, backup configuration, or production secret source.

- The local `vijayraju1018-lab/capital-connect` checkout is on `vijay-backend`, HEAD `16940bbfe04cd393d10d65b41c64e7b0039f40bc`. Its FastAPI dependency list does not include a MongoDB driver, and `capital-connect-investor/app/main.py` reports database readiness as `not_configured`.
- The accessible `thirumalasrinivas9573-cell/LBI` candidate branches (`main`, `backend-node.js`, `frontend-uiux`) contain only `.gitattributes`; no backend or database configuration is available to inspect.
- The canonical Lasya Business Owner repository and actual database owner have not been identified.
- The private frontend candidate, `vijayraju1018-lab/local-business-investor@main`, uses static fixture files and browser storage in inspected flows. Its `package.json` does not declare a MongoDB client. The assignment to Suprajah and completeness remain unconfirmed.
- `lbi_dev`, `lbi_test`, and `lbi_demo` are **not verified database names**. They were mentioned as possibilities only and must not be treated as existing databases.
- No MongoDB Atlas/MongoDB MCP connection was available in this session. Tool discovery returned no MongoDB database inspection tools.

These are source-access findings, not proof that no Atlas project or database exists elsewhere. No Atlas cluster, project, database, record, or permission state can be certified without access to the actual owner-controlled environment.

## 2. Repository and source evidence

| Repository / branch | Files inspected | Database-related evidence |
|---|---|---|
| `vijayraju1018-lab/capital-connect`, local `vijay-backend` | `capital-connect-investor/app/main.py`, `capital-connect-investor/requirements.txt`, root `.gitignore`, `README.md` | FastAPI app has no Mongo client, database configuration, model, or repository layer. Requirements contain no MongoDB driver. Readiness returns HTTP 503 and labels database/authentication `not_configured`. `.gitignore` excludes patterns such as `.env*` and credential/key files, but that is not proof of deployed secret management. |
| `thirumalasrinivas9573-cell/LBI`, `main`, `backend-node.js`, `frontend-uiux` | Repository root tree on each branch | Only `.gitattributes` is present at inspected commit `2217403ce9e4821676d38d477f3e4a9ccd05c6fc`; no package manifest, MongoDB configuration, schema, or migration source is available. |
| `vijayraju1018-lab/local-business-investor`, `main` | `package.json`, `src/data/*`, `src/lib/demo-storage.ts`, `src/lib/investment-storage.ts`, listed `app/`, `src/components/`, `src/data/`, and `src/lib/` trees | Frontend state and sample data are held in code/browser storage. No database client, API route, or persisted Atlas contract was identified in the inspected source. This repository's ownership as the complete team frontend is unconfirmed. |
| Lasya's Business Owner backend | No canonical repository/branch available | **BLOCKED:** cannot inspect models, collections, financial data, ownership, permissions, backup, or migrations. |

The backend source search for `mongodb`, `mongoose`, `MongoClient`, `pymongo`, `motor`, Mongo URI names, and Atlas terms found no matches under `capital-connect-investor/`. Repository configuration searches found no root `.env*` file, and the FastAPI service tree has no `.env*` file. No secret file contents were read. These checks cover only accessible local files; they do not inventory deployment environments or private repositories.

## 3. Verification matrix

| Area | Verified observation | Status | Evidence / limitation |
|---|---|---|---|
| Atlas organization, project, cluster | No cluster/project identifier, region, tier, topology, or cluster configuration is present in the accessible LBI source. | BLOCKED | No owner-provided Atlas inventory or read-only Atlas access. |
| Database names | No configured database name is present in the accessible FastAPI service. | BLOCKED | `lbi_dev`, `lbi_test`, and `lbi_demo` remain unverified and must not be assumed to exist. |
| Collections | No collection names or collection access code were found in accessible backend sources. | BLOCKED | The actual Atlas collection inventory is unavailable. |
| Models and schemas | No MongoDB/Mongoose/Pydantic persistence models, schema validators, or database model definitions were found in the accessible backend source. | BLOCKED | Lasya and canonical Express repositories are unavailable; no Atlas schema snapshot was supplied. |
| Indexes | No index definitions, index migrations, or Atlas index inventory is available. | BLOCKED | No `createIndex`/ODM schema index source or owner export available. |
| Relationships and references | No persisted relationships, MongoDB references, or cross-collection ownership rules are documented in accessible application source. | BLOCKED | Cannot infer entity relations from frontend fixtures as database relationships. |
| Data ownership | No database owner or collection owner was identified. The intended boundary previously documented assigns authoritative business/financial records to the Business Owner service, but that is a target proposal, not verified deployed ownership. | BLOCKED | Need owner confirmation and actual service/Atlas grants. |
| Development environment | No active development database configuration was found in the accessible source. | BLOCKED | `lbi_dev` is an unverified suggested name. |
| Test environment | No test database configuration or test DB isolation evidence was found. | BLOCKED | `lbi_test` is an unverified suggested name. |
| Demo environment | The frontend has browser-local demo state and static fixtures; no Atlas demo database configuration was found. | BLOCKED | `lbi_demo` is unverified. Local demo data does not establish a deployed database. |
| Financial data representation | No authoritative persisted financial schema, calculation service, or financial API contract is available. The frontend demo uses JavaScript `number` values and INR formatting; those values are not authoritative records. | BLOCKED | Relevant candidate files: frontend `src/data/financials.ts`, `src/lib/analytics.ts`, and `src/lib/investment-storage.ts`; canonical Business Owner source is unavailable. |
| Database users and permissions | No MongoDB roles, service accounts, grants, network access rules, or per-service permissions are present in accessible source. | BLOCKED | Requires a sanitized owner-side role/grant inventory; do not share passwords or connection strings. |
| Backup and recovery | No Atlas backup, snapshot, point-in-time recovery, retention, restore, or recovery-test configuration is present in accessible source. | BLOCKED | Requires owner-side backup policy and restore-test evidence. |
| Migration and rollback procedures | No database migration scripts, migration runner, schema/index migration history, or rollback process was found in accessible sources. | BLOCKED | Requires canonical migration repository/tool and owner-approved procedure. |
| Environment variables and secret handling | Root `.gitignore` excludes `.env*`, key/certificate patterns, and common credentials/secrets filenames. No `.env*` file was found in the inspected root/service tree. No secret values were read. | PARTIALLY IMPLEMENTED | Ignore rules reduce accidental tracking but do not prove secret storage, rotation, deployment injection, or production configuration. |
| Duplicate models / conflicting ownership | No database model is available in the accessible backend source, so no duplicate or conflicting MongoDB models can be confirmed or ruled out across the platform. Frontend fixture modules are not MongoDB models. | BLOCKED | Requires the Express, Business Owner, shared-auth, and database-owner inventories. |

## 4. Data ownership map

The table below distinguishes what was previously proposed from what this audit can verify.

| Data domain | Proposed/expected owner from prior planning | Verified implementation owner | Current evidence and boundary |
|---|---|---|---|
| User identity and authentication data | Shared authentication owner (Srinu) | **Not verified** | No canonical auth source or Atlas ownership/grants available. |
| Investor profiles, preferences, watchlists, applications, and conversations | Core Investor service, subject to owner approval | **Not verified** | Accessible FastAPI has no persistence; frontend uses fixtures and browser storage; Express source is blocked. |
| Business profiles, financial source records, disclosures, and authoritative calculations | Business Owner service (Lasya) | **Not verified** | Canonical Business Owner repository/API and DB ownership were not supplied. |
| Admin review and audit records | Admin/core service, subject to security-owner decision | **Not verified** | Accessible admin UI writes only browser-local demo state; no server audit store found. |
| Paper-trading/demo state | Explicitly simulated and separated from actual financial data | **Not verified as server data** | Current UI stores simulated data in `localStorage`; no Atlas demo dataset/config was found. |
| Uploaded business/customer documents | Business Owner service or an explicitly approved document owner | **Not verified** | Current UI only selects local files and displays sample metadata; no upload/storage service found. |

No shared-collection ownership is inferred. No service should be assumed to own or write a collection until the actual database owner and service owners confirm it.

## 5. Duplicate models and ownership conflicts

**No duplicate MongoDB models or conflicting collection ownership were verifiable** because no model/schema files or Atlas inventory were accessible for the canonical services.

Potential duplication cannot be evaluated between:

- The core Express service (canonical source unavailable).
- Lasya's Business Owner service (repository unavailable).
- Shared authentication/identity persistence (canonical source unavailable).
- Any external or private Atlas project.

The frontend does contain overlapping sample business and financial views, and the FastAPI shell has a static investor dashboard endpoint, but these are not evidence of duplicate MongoDB models. They must not be used to infer Atlas collections or real financial ownership.

## 6. Safe evidence required from the database owner

The actual database owner has not been identified in the accessible repository inventory. To complete this audit, the owner should provide the following **sanitized metadata only**, or enable an explicitly read-only, least-privilege inspection path. Do not send credentials, connection strings, API keys, tokens, private keys, or production document contents.

1. **Owner and Atlas scope**
   - Owner's name/team and responsibility for the Atlas organization/project.
   - Sanitized cluster identifiers, provider/region, tier, topology, and environment purpose.
   - Confirmation whether `lbi_dev`, `lbi_test`, and `lbi_demo` exist; provide actual database names instead of relying on these suggestions.
2. **Database/collection inventory**
   - Database and collection names, collection types/options, validators, and sanitized size/count metadata.
   - Sanitized schema samples or schema analysis that exclude personal, financial, and credential values.
   - Index metadata: key patterns and options such as unique, TTL, partial, collation, and sparse settings.
   - Documented relationships/references and collection-level data owner/read-write owner.
3. **Application ownership and access**
   - Canonical service repositories/branches that connect to Atlas.
   - Environment-to-database mapping and each service's required read/write scope.
   - Sanitized database-role names and grants; network/private endpoint and IP allow-list policy.
   - Environment-variable **names** and secret-manager locations/owners only; never values.
4. **Financial data**
   - Authoritative collection/service owner and source provenance.
   - Approved representation (for example Decimal128 or integer minor units), currency, reporting period, rounding, actual-versus-simulated distinction, and historical versioning policy.
5. **Operations and change control**
   - Backup/snapshot/PITR policy, retention period, recovery owner, and evidence/date of the latest restore test.
   - Migration tool and repository path, current migration version, approvals, rollback method, and index ownership.
   - Development/test/demo isolation evidence and confirmation that test procedures cannot target production.

Suitable evidence includes an owner-prepared inventory export, sanitized configuration/manifests, redacted role/grant reports, and read-only Atlas metadata. Do not provide a URI or secret value for this audit.

## 7. Actions not performed

- No Atlas project or cluster was accessed.
- No database connection was attempted.
- No database command or data query was run.
- No record was read, inserted, updated, deleted, reseeded, or overwritten.
- No collection, index, validator, migration, or database was created or changed.
- No credentials, connection strings, API keys, or tokens were requested, read, logged, or included.

## 8. Completion status and approval gate

| Audit area | Status |
|---|---|
| Accessible repository/configuration review | **COMPLETE — no Atlas connection/configuration was found in available source** |
| Actual Atlas cluster/database/collections inspection | **BLOCKED — owner and read-only access/inventory unavailable** |
| Database/collection ownership verification | **BLOCKED — owner and service ownership not confirmed** |
| Financial model and representation verification | **BLOCKED — Business Owner contract and schema unavailable** |
| Backup, recovery, migration, and permissions verification | **BLOCKED — no owner evidence or deployment configuration available** |

This completes the available Step 4 source-level audit. Do not make database changes or proceed to Step 5 until the actual database owner supplies the sanitized evidence/access above and the user separately approves the next step.
