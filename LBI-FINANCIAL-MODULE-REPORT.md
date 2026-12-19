# LBI — Financial Module Report (Phase 3)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Data Model & Precision

- **Model:** `FinancialRecordModel` (`backend/src/modules/finance/finance.models.ts`, collection `financial_records`).
- **Transaction Kinds:** `SALE`, `INCOME`, `PURCHASE` (COGS), `EXPENSE` (operating).
- **Monetary Precision:** All amounts stored strictly as safe integers in **Indian paise (`*Paise`)** (`1 INR = 100 paise`). Fractional or negative amounts are rejected (`400 VALIDATION_ERROR`).
- **Indian Financial Year:** Automatically derived from `occurredOn` using April–March boundaries (`getIndianFinancialYear()`).
- **Payments, Receivables & Payables:** Supports `CASH`, `BANK`, `UPI`, `CHEQUE`, `CREDIT` with `bankReference`, partial payments via `POST /api/v1/owner/:businessId/finance/records/:recordId/payments`, overpayment protection (`400`), and `?outstanding=true` filtering (`mongoose.trusted({ $in: ['UNPAID', 'PARTIAL'] })`).

## 2. Deterministic Calculation Engine (`finance.calc.ts`)

- `revenue = sum(SALE + INCOME)` (accrual by `occurredOn` month)
- `cogs = sum(PURCHASE)`
- `grossProfit = revenue - cogs`
- `netProfit = grossProfit - sum(EXPENSE)`
- `netCashFlow = cashIn(paid SALE/INCOME) - cashOut(paid PURCHASE/EXPENSE)`
- `receivables = sum(unpaid SALE/INCOME)` | `payables = sum(unpaid PURCHASE/EXPENSE)`
- All formulas are returned alongside API responses in `formulaNotes`.
