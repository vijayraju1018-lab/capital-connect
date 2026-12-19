# LBI — Business Owner Analytics Report (Phase 3)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Database-Backed BI Endpoints

- **`GET /api/v1/owner/:businessId/analytics/financial-summary`:**
  - Accepts Indian Financial Year (`?fy=FY2026-27`) or explicit date range (`?from=YYYY-MM-DD&to=YYYY-MM-DD`).
  - Aggregates persisted `financial_records` in MongoDB by `YYYY-MM` and `kind`, then computes monthly & total revenue, COGS, operating expenses, gross profit, net profit, cash inflows/outflows, net cash flow, receivables, and payables via `buildFinancialSummary()`.
- **`GET /api/v1/owner/:businessId/analytics/operations`:**
  - Computes real low-stock material alerts (`closingQuantity <= reorderLevel`), project budget variance (`actualCostPaise - budgetPaise`), overdue milestones (`status !== 'COMPLETED' && dueDate < now`), and production order status/quantity summaries.

## 2. Frontend Visualization (`OwnerAnalyticsAiSection.tsx`)

- Renders a responsive SVG Monthly Revenue vs Costs bar chart exclusively from persisted API arrays (`summary.months`) using LBI theme tokens (`--lbi-accent-primary`, `--lbi-accent-soft`).
- Displays an explicit empty state when no records exist for the selected Indian Financial Year — never fabricates chart arrays.
