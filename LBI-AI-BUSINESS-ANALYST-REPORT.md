# LBI — AI Business Analyst Report (Phase 3)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Provider Abstraction & Security Boundaries (`backend/src/modules/ai/aiProvider.ts`)

- Supports **`openai`** (`https://api.openai.com/v1/chat/completions`) and **`grok`** (`https://api.x.ai/v1/chat/completions`) exclusively via server-side environment configuration (`AI_PROVIDER`, `OPENAI_API_KEY`, `GROK_API_KEY`).
- Provider credentials never reach frontend bundles, API responses, or audit logs.
- **Strict Tenant Isolation:** `POST /api/v1/owner/:businessId/ai/analysis` verifies `BUSINESS_AI_ANALYST_USE_OWN` + `assertOwnership(business.ownerUserId)` before querying MongoDB, and sends **only aggregate integer-paise facts for that single business** to the AI provider (verified in `phase3-owner.integration.test.ts` with `CapturingProvider`).

## 2. Deterministic-First Analytics & Unavailable Fallback

- Before calling any AI provider, the backend computes deterministic findings: net loss detection, expense anomaly detection (`detectExpenseAnomalies` requires `>= 3` months of data and flags months `> 1.5x` the average of other months), low-stock risks, over-budget projects, delayed milestones, receivables, and explicit `dataGaps`.
- When `AI_PROVIDER=none` or no API key is configured (or if the upstream provider errors/times out), the endpoint returns HTTP `200` with `ai.available: false`, a clear reason, full deterministic analytics, and an explicit non-advice disclaimer.
- **Live Upstream API Status:** Live OpenAI/Grok network calls are **BLOCKED** pending user-supplied API keys in `backend/.env`; isolation and fallback behavior are verified by automated integration tests.
