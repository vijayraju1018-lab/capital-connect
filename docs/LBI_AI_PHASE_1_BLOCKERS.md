# LBI AI Phase 1 Blockers

**Phase:** 1 - Architecture design only

## Completed in Phase 1

- Shared AI foundation architecture documented.
- Orchestration and workflow design documented.
- Provider-independent adapter interface defined conceptually.
- Security boundaries documented.
- Conversation/task data requirements documented.
- Proposed file structure documented.

No implementation file, dependency, API, database object or provider integration was created.

## Blocking approvals and dependencies

| Dependency | Required evidence |
|---|---|
| Project owner | Written implementation scope and approval |
| Srinivas | Canonical Core/auth repository/branch and private/public service identity contract |
| Lasya | Canonical Business Owner repository/API and financial/provenance/disclosure contract |
| Suprajah | Canonical frontend and approved chatbot/agent UI/API contract |
| Database owner | Persistence ownership, collection/schema, environment, permissions and retention decisions |
| AI provider/platform owner | Provider/model abstraction, credentials path, data-egress, limits and fallback policy |
| Simulation owner | Approved synthetic instrument/price source and virtual-only separation |

## Missing verified implementation

- Express/Core source
- Shared auth
- API contract map
- MongoDB configuration/models
- Business Owner financial API
- AI provider abstraction
- AI routes
- conversation/task persistence
- frontend chat/agent UI
- isolated test environment

## Explicit no-change constraints

- Preserve `capital-connect-investor/app/main.py`
- do not create or replace any FastAPI application
- do not scaffold Express
- do not add dependencies
- do not add API routes
- do not create MongoDB collections/indexes
- do not call paid or external AI providers
- do not access credentials or production data
- do not modify branches, commit or push

## Next step

Wait for project-owner implementation approval and the listed owner decisions. Phase 2 may begin only after a separately approved implementation scope for the chatbot foundation.
