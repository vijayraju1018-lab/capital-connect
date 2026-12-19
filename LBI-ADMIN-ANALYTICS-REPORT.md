# LBI Phase 5 — Admin Business Intelligence & AI Analyst Report

## 1. Database-Backed Dashboard & BI Analytics

All dashboard KPIs and BI charts are computed dynamically via MongoDB aggregation pipelines (`backend/src/modules/admin/adminAnalyticsAi.service.ts`) — zero hardcoded statistics:

- **Admin Dashboard (`GET /api/v1/admin/dashboard`):**
  - Total users by role (`BUSINESS_OWNER`, `INVESTOR`, `CUSTOMER`, admin roles).
  - Registered businesses, verified businesses, pending business & investor verifications.
  - Active published opportunities, pending opportunity reviews, investor enquiries, open support tickets, open compliance cases.
  - Monthly platform growth series (users & businesses) and recent administrative activity feed.
- **Platform BI Analytics (`GET /api/v1/admin/analytics`, requires `admin:analytics:read`):**
  - Business registrations over time & investor registrations over time.
  - Industry/category distribution & state/district geographic distribution.
  - Verification turnaround averages (hours between `submittedAt`/`createdAt` and `reviewedAt`).
  - Opportunity publication activity (counts & target capital sums in integer paise).
  - Investor engagement breakdown by interest status.
  - Aggregate business financial performance distribution from `FinancialRecordModel`.

## 2. Admin AI Governance Analyst (`POST /api/v1/admin/ai-analyst`)

- Requires `admin:ai:use` (`COMPLIANCE_REVIEWER`, `ADMIN`, `SUPER_ADMIN`).
- Modes: `PLATFORM_SUMMARY`, `VERIFICATION_WORKLOAD`, `GROWTH_INSIGHTS`, `OPPORTUNITY_ACTIVITY`, `COMPLIANCE_ASSIST`, `MONTHLY_REPORT`.
- Reuses existing server-side `AiProvider` abstraction (`OpenAI` / `Grok`).
- **Safety guarantees:**
  - `advisoryOnly: true` and `autonomousActionsPermitted: false` — AI can never approve, reject, suspend, or verify users/businesses/opportunities.
  - Only PII-free aggregate counts and integer paise totals are passed to external AI providers (never emails, PANs, GSTINs, or private documents).
  - Deterministic database-backed findings and explicit `dataGaps` are always returned; when AI keys are unconfigured, returns `aiStatus: "UNAVAILABLE"` clearly.
