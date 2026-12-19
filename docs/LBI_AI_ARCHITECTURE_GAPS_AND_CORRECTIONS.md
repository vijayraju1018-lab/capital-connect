# LBI AI Architecture Gaps and Corrections

**Phase:** 1 design review

## Confirmed design gaps

### 1. Private service identity is not specified

The foundation documents require delegated principal identity but do not define it. This is correct as a blocker, but it leaves the private contract too abstract for implementation.

**Correction:** Srinu must approve the exact service identity mechanism, delegated claim envelope, claim validation, token/session forwarding rules, expiry/revocation behavior and error codes. Do not implement a header or signed envelope without owner evidence.

### 2. Tool registry lacks source ownership

The proposed tool registry defines typed operations but not owner/repository/dependency fields.

**Correction:** Add approved owner, read/write classification, upstream API, required permission, source identifier, timeout, retry policy and response schema to each tool registration.

### 3. Memory persistence is not separable from the baseline

Conversation and task storage are discussed as architecture requirements before database ownership is known.

**Correction:** Treat memory as an optional approved extension. A first chatbot slice should be able to use explicit request context or an owner-approved, in-memory development adapter only if project policy permits. No MongoDB collection may be created.

### 4. Context replay can leak sensitive or stale data

Cross-turn memory may replay private records or source references outside the current authorization context.

**Correction:** Reauthorize conversation and resource access on every turn. Store source references and minimal result metadata, not raw private documents or financial values unless explicitly approved.

### 5. Prompt-injection protection is incomplete

User, document and tool text are separated conceptually, but moderation and prompt-template controls are not fully specified.

**Correction:** Add approved system prompt/version registry, user/document role separation, bounded context, tool-call allowlist, output/schema validation and provider abuse handling. Disallow instructions embedded in retrieved text.

### 6. Provider response validation is not precise

The provider adapter protocol uses general `dict` values and `messages`, but no canonical provider-neutral content or safety envelope exists.

**Correction:** Replace design-only dictionaries with approved Pydantic/typed contract classes for provider request, response, usage, cancellation and error. Validate provider output against the public/agent response schema after generation.

### 7. Financial provenance is insufficiently enforced

The design says citations and source metadata are required, but it does not define a mandatory provenance block.

**Correction:** Require source identifier/version, reporting period, currency, calculation source, retrieval timestamp, freshness/completeness status and actual/simulated label for every financial fact. Reject a fact lacking approved metadata in the Investor Agent response.

### 8. Streaming is underdefined

Streaming could expose partial unauthorized or unvalidated content before the response validator completes.

**Correction:** If approved, stream only after authentication/context authorization and emit validated text chunks. Do not stream raw provider tool arguments or provider output containing unverified financial claims. Plan a non-streaming MVP unless owner contracts support safe streaming.

### 9. Audit logging lacks log fields and privacy owner

The architecture says audit logging should be redacted but does not define sensitive fields or retention owner.

**Correction:** Srinu/security owner supplies the audit schema and privacy owner supplies log retention. Define actor, request ID, principal, operation, permission decision, resource, source, provider/model, status and duration, but exclude secrets, full prompts, KYC and unnecessary records by default.

### 10. Consequential confirmation is not end-to-end

The agent documents prohibited operations but does not require a signed/replayed confirmation token or human workflow.

**Correction:** If consequential operations are later approved, require an explicit confirmation operation, short-lived/idempotent intent, business/reviewer authorization and a mutation service. Chatbot/agent output alone is never execution authority.

### 11. Cost and denial handling is not measurable

The provider design lists limits but omits exact approved defaults and accounting.

**Correction:** Owners must approve numeric limits for timeout, concurrency, retry, tool calls, context tokens, provider tokens, cost, rate and message length. The implementation must test these limits.

### 12. File structure has unnecessary module fragmentation

The proposed file tree may create excessive classes/files before canonical source boundaries are known.

**Correction:** Start with the smallest approved vertical modules: existing app integration, private route, orchestration service, provider protocol, tool registry and response schemas. Add memory/provider-specific modules only after owner approval.

## Unsupported assumptions to remove

- Do not assume Express repository or route names exist.
- Do not assume Lasya's financial endpoints or provenance fields.
- Do not assume Suprajah's chat UI/API shape.
- Do not assume Atlas conversation collection or Mongo driver.
- Do not assume OpenAI or Grok is the selected provider.
- Do not assume local model quality or data isolation.
- Do not assume frontend IDs are authenticated identity.

## Required corrections before implementation approval

1. Approve a one-page private FastAPI/Core authentication and request-context contract.
2. Approve a tool catalog with owner, permission, source and timeout.
3. Approve the public and frontend chatbot response/error schemas.
4. Approve financial provenance and missing-data rules.
5. Decide whether conversation persistence is in scope for Phase 2.
6. Decide whether provider calls are in scope for Phase 2.
7. Approve no-provider/deterministic mock mode only if clearly separated from production data.
