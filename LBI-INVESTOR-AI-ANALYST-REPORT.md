# LBI — Investor AI Analyst Report (Phase 4)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Implementation & Guardrails

- `POST /api/v1/investors/opportunities/:businessId/ai-research` reuses the shared server-side `AiProvider` abstraction (`backend/src/modules/ai/aiProvider.ts`) for OpenAI and Grok — API keys remain strictly server-side.
- Verifies `INVESTOR_AI_ANALYST_USE_OWN` and ensures the target business is verified and disclosed (`loadDisclosedBusiness`).
- Computes deterministic financial figures (Indian FY, integer paise), operational risk signals (low stock, over-budget projects), data gaps, and concrete due-diligence questions before invoking any external LLM.
- Returns clear `ai.available: false` fallback with deterministic facts and an explicit disclaimer separating database facts from AI-generated opinions when no provider is configured.
- Live upstream OpenAI/Grok network calls are **BLOCKED** pending server-side API keys.
