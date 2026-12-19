# LBI AI Data and Memory Design

**Phase:** 1 - Architecture design only

## Data ownership

No MongoDB collection, schema or database role is approved. The database owner must decide all persistence.

Candidate domains:

| Data | Proposed owner |
|---|---|
| Identity/account/auth state | Srinu/shared-auth owner |
| Authorized business source records | Lasya/Business Owner |
| Investor domain records | Approved Core service |
| Conversation/task metadata | Only after an explicitly named owner and collection policy |
| Provider usage/audit metadata | Approved observability/security owner |
| Virtual simulation data | Separate Core/simulation owner and data environment |

FastAPI should not directly access MongoDB by default. An owner-approved repository/API adapter may be used only when data ownership permits it.

## Conversation memory

If approved, persist the minimum:

- generated conversation ID
- authenticated principal ID
- created/updated timestamps
- role/message type
- assistant result status
- redacted or reference-only source identifiers
- provider/model/version
- response validation status
- usage metadata
- retention/deletion status

Avoid storing raw KYC, private financial documents or provider secrets. Prefer source references to document copies.

## Agent task state

Candidate task records:

- generated task ID
- authenticated principal
- intent and plan
- approved tool names
- tool status and timestamps
- source identifiers
- validation result
- analysis/report status
- retry/cancellation status
- errors

Store only approved fields. Task plans must not contain executable code or arbitrary database queries.

## Context isolation

- every conversation and task lookup includes verified principal context
- resource authorization is checked again before context retrieval
- cross-investor access is denied by default
- conversation deletion and task deletion require investor/user authorization and owner policy
- concurrency updates require optimistic or owner-approved locking
- request and conversation IDs do not grant cross-user access

## Data retention

Database owner, privacy/security owner and service owners must approve:

- retention period
- deletion/anonymization method
- export policy
- audit-log retention
- conversation/task purge
- backup recovery behavior
- provider transcript retention

No migration, collection creation, index creation or TTL setup is authorized here.
