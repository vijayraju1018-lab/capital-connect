# LBI — Investor Portal Architecture (Phase 4)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Architecture Summary

The Investor Portal extends Phases 0–3 without duplicating authentication, RBAC, financial calculation logic, or design tokens:

- **Backend Routes (`/api/v1/investors/*`):**
  - Reuses Phase 2 `investor.routes.ts` (`/profile`, `/preferences`, `/financial-profile`, `/kyc`, `/watchlist`, `/interests`).
  - Adds Phase 4 `investorPortal.routes.ts`:
    - `GET /onboarding-status` — persisted onboarding checklist.
    - `GET /opportunities` & `GET /opportunities/:businessId` — verified & disclosed business discovery + research dossier consuming `buildFinancialSummary()` (shared single financial source of truth).
    - `POST/GET/PATCH /due-diligence` — investor-isolated private notes & risk assessments.
    - `POST/GET /comparisons` — side-by-side business comparison & saved history.
    - `GET/POST /interests/:interestId/messages` — participant-authorized investor-owner conversation thread.
    - `GET /portfolio` — non-binding indicative commitments & research summary.
    - `POST /opportunities/:businessId/ai-research` — evidence-based AI research analyst with deterministic fallback.
- **Database Collections:** Reuses `investor_profiles`, `investor_preferences`, `investor_financial_profiles`, `investor_verifications`, `investor_watchlists`, `investor_business_interests`, `investor_enquiry_messages`, and adds `investor_due_diligence_notes` and `investor_comparisons`.
- **Frontend UI (`frontend/src/features/investor-portal/InvestorPortalPage.tsx` + `src/api/investorApi.ts`):** Preserves **Midnight Crisis** and **Barely Working** palettes (`tokens.css`) with zero hardcoded metrics.
