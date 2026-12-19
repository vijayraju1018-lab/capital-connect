# LBI Master AI Agent Execution Flow (Phase 2)

**Branch:** `feature/srinu-master-ai`  
**Core Files:**
- `src/modules/master-ai/services/context-builder.service.ts`
- `src/modules/master-ai/services/intent-classifier.service.ts`
- `src/modules/master-ai/services/task-planner.service.ts`
- `src/modules/master-ai/services/plan-executor.service.ts`
- `src/modules/master-ai/services/master-ai-orchestrator.service.ts`

---

## 1. End-to-End Pipeline

```mermaid
flowchart TD
    REQ["HTTP Request (/api/v1/ai/master/chat)"] --> AUTH["createAuthenticateMiddleware (JWT + Session + Account Status)"]
    AUTH --> VAL["Zod Request Validation"]
    VAL --> IC["IntentClassifierService (25 Intents + Entity Extraction)"]
    IC --> CTX["buildVerifiedAgentContext (Server Ownership / Visibility / FY / Synthetic Flag)"]
    CTX --> CLAR{"Clarification / General / Unsupported?"}
    CLAR -- Yes --> TRACK["Track in master_ai_executions & Respond"]
    CLAR -- No --> PLAN["TaskPlannerService.buildPlan (Role + Permission Check + DAG Validation)"]
    PLAN --> AUTHZ{"Blocked by RBAC?"}
    AUTHZ -- Yes --> UNAUTH["403 UNAUTHORIZED + Track"]
    AUTHZ -- No --> EXEC["PlanExecutorService.executePlan (Parallel Layers + Timeout + Retries)"]
    EXEC --> AGG["Aggregate Metrics, Findings, Risks, Charts, Evidence & Verify Data Quality"]
    AGG --> PROV["Optional MasterAiProviderService Narrative Synthesis (OpenAI/Grok -> Deterministic Fallback)"]
    PROV --> TRACK
```

---

## 2. DAG Planning & Safety Guards (`TaskPlannerService` + `PlanExecutorService`)

- **Parallel & Sequential Layers:** Steps with zero unresolved dependencies execute concurrently via `Promise.all`; dependent steps (such as `step_root_cause_risks` depending on financial, project, and supplier steps) execute only after upstream steps finish.
- **Circular Dependency Prevention:** `validateExecutionPlanDag` runs Kahn's topological sort and throws `PLAN_CIRCULAR_DEPENDENCY` on self-loops or cycles.
- **Execution Bounds:** `MAX_PLAN_STEPS = 8`, `MAX_PLAN_DURATION_MS = 30000`, default per-step timeout `8000ms`, controlled retries (`retryLimit <= 2`), `AbortSignal` cancellation, and `maxRecursionDepth = 1` recursion guard.
- **Partial Failure Handling:** If one step times out, fails, or is unavailable while another step succeeds, the orchestrator aggregates verified facts from successful steps and returns `status: 'PARTIAL_SUCCESS'` with explicit `limitations`.
- **Execution Tracking (`master_ai_executions`):** Persists `requestId`, `conversationId`, `userId`, `userRole`, `authorizedBusinessId`, `intent`, `selectedAgents`, `executionSteps`, timings, `status`, `providerUsed`, `executionErrors`, and `dataSourceRefs` (no credentials or raw document contents).
