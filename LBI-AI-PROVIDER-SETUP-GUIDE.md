# LBI — OpenAI & Grok AI Provider Setup Guide

## 1. Architecture & Safety Guarantees

All three AI analysts (**Business Owner AI Analyst**, **Investor AI Analyst**, and **Admin AI Governance Analyst**) share one server-side provider boundary: `backend/src/modules/ai/aiProvider.ts`.

- **Server-Side Keys Only:** `OPENAI_API_KEY` and `GROK_API_KEY` are read exclusively by the Node.js backend from `backend/.env` and are NEVER sent to the React frontend or printed to logs.
- **No Fabricated Numbers:** Only deterministic, database-computed integer `paise` summaries and aggregate counts are passed in the JSON payload.
- **Advisory Only:** Admin AI explicitly sets `advisoryOnly: true` and `autonomousActionsPermitted: false`; AI cannot approve, reject, suspend, or verify users or businesses.
- **Deterministic Fallback:** When `AI_PROVIDER=none`, keys are absent, or the upstream provider fails, all three analysts return `aiStatus: "UNAVAILABLE"` alongside deterministic database findings and explicit `dataGaps`.

## 2. Configure OpenAI

In `backend/.env` (gitignored):

```env
AI_PROVIDER=openai
OPENAI_API_KEY=sk-proj-...your-server-key...
OPENAI_MODEL=gpt-4o-mini
```

## 3. Configure Grok (xAI)

In `backend/.env` (gitignored):

```env
AI_PROVIDER=grok
GROK_API_KEY=xai-...your-server-key...
GROK_MODEL=grok-2-latest
```

## 4. Disable External AI (Deterministic Mode)

```env
AI_PROVIDER=none
```

## 5. Verification Steps After Adding Keys

1. Restart the backend (`npm.cmd run dev` in `backend/`).
2. Sign in to Owner Portal (`/owner` → **BI Analytics & AI**), Investor Portal (`/investor` → **Research & AI Analyst**), or Admin Portal (`/admin` → **Admin AI Analyst**) and trigger an analysis.
3. Confirm the response badge changes from `UNAVAILABLE` to `AVAILABLE` and verify the browser DevTools Network tab contains no API keys.
