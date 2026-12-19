# LBI AI Provider Adapter Design

**Phase:** 1 - Architecture design only

## Interface principles

Provider adapters shall implement a provider-independent interface:

- system policy
- bounded messages/context
- typed request metadata
- structured output/request schema
- timeout/cancellation
- token/cost metadata
- redacted error type
- provider/model identifier

The orchestrator must not depend on SDK-specific response types.

## Candidate provider implementations

| Provider type | Implementation status |
|---|---|
| OpenAI-compatible | Adapter interface only; no SDK or credential approved |
| Grok/xAI-compatible | Adapter interface only; no SDK or credential approved |
| Compatible local model | Adapter interface only; must bind to an approved local runtime and network boundary |
| Other approved providers | Add an adapter only after provider/security/data-egress approval |

No provider is mandatory. Paid APIs must not be required for core chatbot/deterministic flows.

## Provider-independent contract

```python
class AIProvider(Protocol):
    async def generate(
        self,
        *,
        messages: list[dict],
        response_schema: dict,
        timeout_seconds: float,
        metadata: dict,
    ) -> dict:
        ...
```

The exact Python/SDK implementation requires approval. This is a design interface, not a proposed file/API.

## Configuration requirements

Before implementation, owners must approve:

- provider/model allowlist
- environment-specific model selection
- secret manager path
- permitted data categories and data-egress restrictions
- timeout and retry limits
- token/cost/rate limits
- usage accounting
- provider/model/prompt version metadata
- cancellation behavior
- fallback behavior
- logging/redaction policy

## Local/free options

Free/local models may support:

- platform guidance
- investor education
- deterministic tool orchestration
- development-only chat

They must not be assumed suitable for authoritative financial analysis or sensitive work. A local model does not remove authorization, provenance or output-validation requirements.

## Credentials

- Secrets remain server-side.
- Frontend code and public API responses must not receive provider credentials.
- Provider secrets must not appear in prompts/logs/errors.
- Provider failure must not expose provider keys or upstream internals.

## Deterministic fallback

A provider-independent deterministic engine may format approved source facts and calculations already supplied by Lasya or another authoritative service. It must identify itself separately from AI-generated content and include limitations/source metadata.
