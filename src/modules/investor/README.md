# Investor Module (`investor`)

- **Owner:** Vijay Raju
- **Mount Path:** `${API_PREFIX}/investor`
- **Scope:** Investor onboarding & KYC profile, verified business discovery, investment pledges/deals, portfolio tracking, ROI/payout summaries, and investor notifications.

## Recommended Internal Structure
```text
src/modules/investor/
├── models/
├── controllers/
├── services/
├── routes/
├── validators/
└── index.ts
```

Import shared `AppError`, `sendSuccess`, `asyncHandler`, and `auth` RBAC middlewares from `src/core` and `src/modules/auth`. Read approved business listings via exported read-only service contracts from `src/modules/business-owner`.
