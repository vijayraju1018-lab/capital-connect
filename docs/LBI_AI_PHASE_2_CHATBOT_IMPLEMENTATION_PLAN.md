# LBI AI Phase 2 Chatbot Implementation Plan

**Status:** PLANNED ONLY - NOT AUTHORIZED  
**Scope:** Proposed chatbot implementation sequence after written owner approval

This plan does not authorize code changes, dependencies, routes, database work or paid provider calls.

## Phase 2 objective

Add a narrow, authenticated chatbot capability to the existing FastAPI application and the existing canonical Core/frontend boundary. The first implementation should prove a safe conversational vertical slice before Investor Agent or financial tools.

## Proposed sequence

### Step 1 - Contract freeze

- Freeze the public Core chat request/response/error contract.
- Freeze private Core-to-FastAPI authentication/delegated-principal contract.
- Freeze Suprajah's frontend behavior and streaming/no-streaming decision.
- Preserve `capital-connect-investor/app/main.py` and existing routes/middleware.

**Dependencies:** Srinivas, Suprajah, Vijay, project owner.

### Step 2 - Baseline and no-duplicate check

- Verify canonical Express, FastAPI, frontend and provider source.
- Confirm no equivalent chat/provider/conversation module exists.
- Record branch/commit/worktree before implementation.
- Reuse existing service patterns only after source verification.

**Dependencies:** canonical repositories/branches and owner approvals.

### Step 3 - Minimal provider-independent foundation

- Add an internal provider protocol and approved local/test adapter only if approved.
- Add deterministic platform-guidance responses without external financial or business facts.
- Defer OpenAI/Grok/local-runtime selection until the provider owner approves a provider.

**Dependencies:** provider/platform owner only if provider mode is in scope.

### Step 4 - Minimal orchestration

- Add intent detector limited to approved chatbot intents.
- Add assistant router selecting chatbot only.
- Add typed request/response and error models.
- Add request-ID propagation and audit hooks.
- Add response schema validation and redaction.
- Keep Investor Agent routing disabled until separate approval.

**Dependencies:** approved private/public contracts.

### Step 5 - Authentication and authorization

- Reuse canonical authentication rather than adding JWT verification.
- Validate the private caller and delegated principal.
- Reauthorize conversation access on every turn.
- Reject caller-supplied investor IDs used as authority.
- Add tool and resource allowlists even though Phase 2 chat may have no financial tools.

**Dependencies:** Srinivas' canonical auth/service identity contract.

### Step 6 - Conversation memory decision

- Prefer no persistent memory for the first implementation.
- If approved, use only owner-specified persistence and minimal context.
- Never connect directly to MongoDB unless database-owner approval and least-privilege access exist.
- Add investor-level conversation isolation and deletion if persistence is included.

**Dependencies:** database owner and privacy/security owner.

### Step 7 - Frontend integration

- Add the approved floating chat experience to the canonical frontend.
- Preserve existing UI/theme/components.
- Add typing/loading/error states and conversation controls.
- Do not call private FastAPI directly.
- Keep demo/live labels accurate.

**Dependencies:** Suprajah, canonical frontend, public Core API contract.

### Step 8 - Tests

After implementation approval only:

- FastAPI unit/route tests
- auth and private-caller tests
- conversation isolation tests
- prompt-injection tests
- invalid/provider unavailable tests
- response schema/redaction tests
- request-ID and error propagation tests
- frontend contract tests
- Core-to-FastAPI integration tests

No test may claim PASS until executed successfully in an approved environment.

### Step 9 - Baseline verification

- Compile Python and run only existing/approved test commands.
- Verify existing routes and health behavior remain unchanged.
- Verify no credential or private source data appears in logs.
- Verify no database or paid provider call occurred unless explicitly approved.
- Record any failures and stop before deploying.

## Minimum acceptance criteria

- Existing FastAPI app is preserved and existing routes remain compatible.
- Chat is reachable only through approved public Core API.
- Private FastAPI rejects unauthenticated/unknown callers.
- User identity comes from verified auth context.
- Conversation isolation rejects cross-investor access.
- Prompt injection cannot change policy or call tools.
- Response schema and redaction validation pass.
- Provider unavailable/deterministic fallback behavior is explicit.
- No financial values are fabricated.
- No consequential mutation or arbitrary tool/database access exists.
- Phase 2 tests pass in isolated approved environments.

## Explicitly excluded from Phase 2

- Investor Agent execution
- Financial tools
- MongoDB persistence
- paid provider integration
- Express/Core scaffolding
- live data retrieval
- consequential operations
- deployment or production rollout
