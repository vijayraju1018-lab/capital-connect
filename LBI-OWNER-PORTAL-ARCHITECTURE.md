# LBI — Business Owner Portal Architecture (Phase 3)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Architecture Summary

The Business Owner Portal extends Phases 0–2 cleanly without replacing authentication, RBAC, or design tokens:

- **Backend APIs:**
  - `/api/v1/businesses/*` (`backend/src/modules/business/business.routes.ts`) — Registration, profiles, documents, verification submission.
  - `/api/v1/owner/:businessId/*` (`backend/src/modules/finance/owner.routes.ts`) — Financial records & payments, financial & operational BI analytics, AI Business Analyst, investor enquiry threads.
  - `/api/v1/industrial/:businessId/*` (`backend/src/modules/industrial/industrial.routes.ts`) — Industrial profile, raw materials, inventory, stock movements, suppliers, purchase orders (approve & goods receipt), machines, products, production orders, projects, milestones, work orders, material consumption.
- **Authorization & Isolation:** Every endpoint enforces `authenticate` + granular `requirePermission(...)` (`business:finance:*`, `business:analytics:read:own`, `business:ai:use:own`, `business:industrial:*`, `business:investor-relations:manage:own`) + `assertOwnership(business.ownerUserId)`.
- **Frontend UI (`frontend/src/features/owner-portal/`):**
  - Preserves **Theme A (Midnight Crisis)** and **Theme B (Barely Working)** in `frontend/src/design-system/tokens.css`.
  - Shared typed client `frontend/src/api/ownerApi.ts` — zero hardcoded metrics or fabricated arrays.
  - Modular sections: `OwnerPortalPage.tsx` (Overview & tab shell), `BusinessOnboardingWizard.tsx`, `OwnerFinanceSection.tsx`, `OwnerIndustrialSection.tsx`, `OwnerAnalyticsAiSection.tsx`, `OwnerInvestorSettingsSection.tsx`.
