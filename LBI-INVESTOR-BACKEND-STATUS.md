# LBI — Investor Backend Status Report

**Authoritative Location:** `src/modules/investor/investor-foundation.module.ts` & `src/modules/investor/investment-opportunity.model.ts`  
**Owner-Side Investor Relations Bridge:** `createOwnerInvestorRelationsSubRouter` mounted under `/api/v1/business-owner`  
**Preserved Reference Artifact:** `capital-connect-investor/` (Vijay's FastAPI shell & 42 docs preserved untouched)

---

## Investor Backend Feature Matrix

| Module / Capability | Status | Canonical Collection(s) | Auth & Isolation |
| --- | --- | --- | --- |
| **Investor Registration & Onboarding Checklist** | **PASS** | `users`, `investor_profiles`, `investor_preferences`, `investor_financial_profiles`, `investor_verifications`, `user_agreements` | Shared JWT + `investor:profile:read:own` |
| **Investor Profile, Preferences & Financial Suitability** | **PASS** | `investor_profiles`, `investor_preferences`, `investor_financial_profiles` | Owner-scoped by `req.auth.userId` |
| **Investor KYC Submission & Admin Review** | **PASS** | `investor_verifications` (SHA-256 `panHash`, `panMasked`, `complianceFlags`) | `investor:verification:manage:own` + `admin:investor:kyc:review` |
| **Opportunity Discovery, Search & Filters** | **PASS** | `businesses` + `investment_opportunities` (`PUBLISHED` only) | Excludes private/draft/unverified/suspended businesses |
| **Research Dossier & Lasya Financial Reports** | **PASS** | `businesses`, `revenue_records`, `expense_records`, `inventory_items`, `projects`, `production_plans`, `business_documents` | Enforces `investorDisclosure.financialSummaryEnabled` + integer paise |
| **Side-by-Side Business Comparison** | **PASS** | `investor_comparisons` | 2–4 verified businesses; strict per-investor isolation |
| **Investor Watchlists (Folders & Notes)** | **PASS** | `investor_watchlists` | Unique `{ investorUserId, businessId }`; isolated per investor |
| **Deterministic Risk Assessment Engine** | **PASS** | Computed live from canonical financial & operational collections | Evidence factors + data gaps; non-advisory disclaimer |
| **AI Investor Analyst & Persisted Research Reports** | **PASS (Deterministic) / BLOCKED (Live LLM)** | `investor_research_reports` | Real DB facts + integer paise + DD questions + graceful fallback |
| **Non-Binding Expressions of Interest (EOI)** | **PASS** | `investor_business_interests` | Strictly `isNonBindingExpressionOnly: true`; audited |
| **Owner Opportunity Submission & EOI Review** | **PASS** | `investment_opportunities`, `investor_business_interests`, `investor_notifications`, `admin_action_logs` | Strict business ownership guard (`ownerId === userId`) |
| **Bi-Directional Investor–Owner Messaging** | **PASS** | `investor_owner_messages`, `investor_notifications` | Strict participant isolation (non-participants receive `403`) |
| **Portfolio Overview, Analytics & Notifications** | **PASS** | `investor_business_interests`, `investor_watchlists`, `investor_comparisons`, `investor_research_reports`, `investor_notifications` | Integer paise totals; `NON_BINDING_INFORMATIONAL_ONLY` |
| **Due Diligence Notes** | **PASS** | `investor_due_diligence_notes` | Strictly isolated per `investorUserId` |
| **Virtual / Simulated Paper Trading** | **NOT IMPLEMENTED (Deferred)** | None | Not present on `vijay-backend`; deferred cleanly so zero fake/unregulated trading is introduced without explicit approval |
