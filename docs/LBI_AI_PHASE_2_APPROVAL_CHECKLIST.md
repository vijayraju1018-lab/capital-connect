# LBI AI Phase 2 Approval Checklist

**Status:** Phase 2 implementation NOT authorized

## Project-owner approval

- [ ] Written approval for Phase 2 scope
- [ ] Named repositories and branches
- [ ] Named implementers
- [ ] Approved test environment
- [ ] Approved database scope: none for initial Phase 2, or separately documented
- [ ] Approved provider scope: none/provider selection explicitly documented
- [ ] Approval of frontend scope
- [ ] Deployment excluded unless separately approved

## Srinu / Core / authentication

- [ ] Canonical Express repository and branch provided
- [ ] Existing chatbot/Core module duplication check completed
- [ ] Shared auth implementation supplied
- [ ] Public chat auth/authorization contract approved
- [ ] Private Core-to-FastAPI service identity/delegated principal contract approved
- [ ] Tool/resource scope and errors approved
- [ ] Request-ID and audit conventions approved

## Vijay / FastAPI

- [ ] Existing `main.py` preservation plan approved
- [ ] Existing route/middleware compatibility baseline documented
- [ ] Private chat endpoint contract approved
- [ ] Minimal module placement approved
- [ ] Provider/deterministic mode scope approved
- [ ] No direct MongoDB access approved as the implementation baseline
- [ ] Unit, integration and security test scope approved

## Suprajah / frontend

- [ ] Canonical frontend repository and branch confirmed
- [ ] Chat widget placement and design approved
- [ ] Public Core API consumer contract approved
- [ ] Loading/typing/error/conversation controls approved
- [ ] Streaming/no-streaming decision approved
- [ ] Demo/live labels and theme preservation approved

## Lasya / business data

- [ ] No Business Owner financial tool is required for chatbot Phase 2
- [ ] If chatbot context includes business data, approved data/disclosure contract exists
- [ ] No demo/estimated/simulated value may be presented as actual
- [ ] Financial source/provenance rules apply to any later agent integration

## Database owner

- [ ] No database/persistence decision required for stateless MVP
- [ ] OR named collection owner, schema, least-privilege role, retention/deletion and isolated environment are approved
- [ ] Cross-investor conversation isolation requirements approved

## AI provider/platform owner

- [ ] No external provider is required for deterministic MVP
- [ ] OR provider/model, credentials path, data-egress, limits, fallback and usage policy approved
- [ ] No paid call is permitted unless separate written approval and budget exist

## Security gate

- [ ] Private FastAPI endpoint is not browser-public
- [ ] Authentication and resource authorization are enforced
- [ ] Prompt-injection controls are approved
- [ ] Sensitive prompt/source data redaction is approved
- [ ] Rate, timeout, concurrency and tool limits are approved
- [ ] Consequential operations remain disabled
- [ ] Audit fields and retention are approved

## Completion gate

Phase 2 may be considered for execution only after all relevant checklist items are approved and implementation scope is written. The completion of the design review does not create implementation authorization.
