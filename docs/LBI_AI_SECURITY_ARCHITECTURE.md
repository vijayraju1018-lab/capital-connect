# LBI AI Security Architecture

**Phase:** 1 - Architecture design only

## Authentication and identity

The public Core API is the first authentication boundary. Srinu must supply the canonical auth implementation and contract. FastAPI must validate the approved private service identity and delegated principal context.

Required identity properties:

- verified investor subject/account
- issuer/audience or equivalent service trust
- roles/permissions
- delegated action/resource scope
- expiry/revocation status
- request correlation

Request body or message fields containing an investor ID are not identity evidence.

## Authorization

Validate authorization:

- before conversation/context retrieval
- before Business Owner or Core tool execution
- for each business/document/field disclosure
- before returning history/report data
- before every consequential action

Business Owner or an approved policy service owns business disclosure decisions. FastAPI must not infer disclosure rights from the model.

## Internal service communication

Use an owner-approved service trust mechanism and TLS/network boundary. Exact headers, certificates, tokens or mTLS are not invented. The internal service must:

- reject public/unauthenticated calls
- reject unknown source services
- verify delegated principal scope
- enforce tool allowlists
- propagate and validate request IDs

## Prompt-injection protection

- Retrieved documents and tool results are untrusted data.
- System and authorization policy is separate from retrieved content.
- Tool arguments must conform to typed schemas.
- Do not concatenate retrieved text into executable instructions.
- Reject instructions requesting tool bypass, role changes, database access or credential disclosure.
- Limit and sanitize context content.

## Sensitive-data redaction

Audit logs and errors must redact:

- provider/API secrets
- access tokens
- password/identity document fields
- unnecessary KYC data
- raw private financial records
- prompt/source content unless an approved audit policy requires it

## Rate limits and execution budgets

Define independently:

- per-investor chat rate
- per-conversation message limit
- tool-call limit
- wall-clock timeout
- provider timeout
- provider token/cost budget
- upstream API retry limit
- concurrent task limit
- retention and deletion schedule

## Consequential-action confirmation

The agent may prepare an explanation or draft but must not execute:

- investment application approval/rejection
- real or virtual trade execution
- money movement
- disclosure changes
- financial record updates
- external commitments

A consequential action requires an explicit approved confirmation step and a human-controlled/Core workflow.

## Fail-safe behavior

- fail closed on authorization uncertainty
- fail closed on unknown tools or invalid schemas
- return typed unavailable/error states
- do not fabricate missing source facts
- stop retries or tool execution after policy/time limits
- preserve request IDs for support/audit
