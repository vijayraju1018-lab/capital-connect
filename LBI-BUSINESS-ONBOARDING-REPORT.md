# LBI — Business Onboarding & Verification Report (Phase 3)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Implemented Onboarding Flow

- **Frontend Wizard:** `frontend/src/features/owner-portal/BusinessOnboardingWizard.tsx`
  - Step 1: Legal Business Name, URL Slug, Category, Entity Type (`PROPRIETORSHIP`, `PARTNERSHIP`, `LLP`, `PRIVATE_LIMITED`, `PUBLIC_LIMITED`, `OPC`), Industrial flag.
  - Step 2: Andhra Pradesh / Pan-India Location (`state`, `district`, `city`) and **conditional Indian registration fields**:
    - `GSTIN` shown only when GST-registered.
    - `CIN / LLPIN` shown only for `PRIVATE_LIMITED`, `PUBLIC_LIMITED`, `OPC`, and `LLP`.
    - Optional `PAN` and `Udyam` registration numbers.
  - Step 3: Review & Register (`POST /api/v1/businesses` → creates `Business`, `BusinessProfile`, `BusinessOwnership`, `BusinessVerification` in `DRAFT` status, and securely hashed + masked `BusinessRegistration`).
- **Verification Submission & Review:**
  - Owner submits via `POST /api/v1/businesses/:businessId/verification/submit` (`DRAFT` → `PENDING`).
  - Admin reviews via `POST /api/v1/admin/businesses/:businessId/verification/review` (`VERIFIED` / `REJECTED` / `ACTION_REQUIRED`) with mandatory `reason` persisted in `admin_action_logs`.
- **Honesty Guardrail:** Both UI and documentation explicitly state that LBI stores registration identifiers for manual admin review and **does not claim automated government registry (MCA/GSTN) verification**.
