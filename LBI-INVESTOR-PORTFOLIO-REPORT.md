# LBI — Investor Portfolio & Indicative Commitments Report (Phase 4)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Legally Cautious Portfolio & Communication Model

- `GET /api/v1/investors/portfolio` aggregates caller's persisted `InvestorBusinessInterest` records (`mode: 'NON_BINDING_INDICATIVE_ONLY'`), watchlist count, open due-diligence tasks, and saved comparisons.
- Supports owner decision updates (`PATCH /api/v1/owner/:businessId/investor-interests/:interestId/decision` → `UNDER_REVIEW | ACCEPTED | DECLINED`) and bidirectional participant-authorized messaging (`GET/POST /api/v1/investors/interests/:interestId/messages`).
- **Strict Regulatory Guardrail:** No real-money securities trading, brokerage execution, fund custody, deposit, or withdrawal endpoints exist. Every response includes an explicit legal notice that commitments are non-binding indicative expressions of interest only.
