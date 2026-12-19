# Business Owner Module (`business-owner`)

- **Owner:** Lasya
- **Mount Path:** `${API_PREFIX}/business-owner` (or route contract agreed with Frontend)
- **Scope:** Business registration, owner profile, document management & verification workflow, financial management, accounting, revenue/expenses, assets/liabilities, ledger/transactions, operations/inventory, projects/machinery/suppliers, AI insights, PDF reporting, and owner notifications.

## Recommended Internal Structure
```text
src/modules/business-owner/
├── models/
├── controllers/
├── services/
├── routes/
├── validators/
└── index.ts
```

Import shared `AppError`, `sendSuccess`, `asyncHandler`, and `auth` RBAC middlewares from `src/core` and `src/modules/auth`. Expose read-only query helpers via `index.ts` for cross-module integration with `investor`.
