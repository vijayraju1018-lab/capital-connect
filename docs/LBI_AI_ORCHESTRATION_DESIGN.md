# LBI AI Orchestration Design

**Phase:** 1 - Architecture design only

## Chatbot workflow

```text
User
  -> public Core API
  -> canonical authentication and authorization
  -> private FastAPI chat operation
  -> Intent Detector
  -> Assistant Router
  -> Context Manager
  -> Memory Manager
  -> AI Provider Adapter or deterministic fallback
  -> Response Validator
  -> audit log
  -> Core API
  -> frontend
```

Rules:

- Authentication and authorization happen before context retrieval.
- Conversation lookup is scoped to the authenticated principal.
- Conversation history is context, not authority or a financial fact.
- Follow-up questions require the verified conversation state and intent from the current request.
- General investment education must state that it is educational, not personalized advice.
- The chatbot may hand off only to a preapproved Investor Agent operation.

## Investor Agent workflow

```text
User request
  -> intent detection
  -> typed task plan
  -> permission validation for principal and each resource
  -> approved tool execution
  -> data validation and source freshness check
  -> deterministic analysis and/or provider narrative
  -> response validation
  -> sourced final report
```

For each tool:

- exact operation name
- typed input
- required permission
- output schema
- timeout
- safe retry policy
- audit event

Unknown tools, invalid arguments, unauthorized resources and denied business disclosures stop the plan.

## Permission-denial flow

1. Return a typed authorization/dependency error.
2. Stop further tool execution.
3. Do not reveal hidden resources or unrelated data.
4. Record a redacted audit event.
5. Return a safe message and request ID.

## Provider-failure flow

1. Stop provider retry after bounded policy.
2. Use a deterministic result only if it is source-backed and approved.
3. Mark `is_ai_generated=false` for a deterministic fallback.
4. If no safe fallback exists, return provider unavailable or analysis unavailable.
5. Never generate missing financial values or label estimates as actuals.

## Execution loop

```text
receive verified request
  -> detect intent
  -> plan
  -> validate every required permission
  -> execute next approved tool
  -> validate tool output
  -> reconcile any source limitations
  -> analyze
  -> validate final schema/source/citation labels
  -> return
```

Step limits, wall-clock limits, tool-call limits, provider token/cost limits and cancellation are mandatory.

## Consequential operations

The agent may draft, compare and explain. It may not approve applications, execute trades or payments, mutate financial records, alter disclosures or send external commitments without explicit user confirmation and an authorized human-controlled workflow.
