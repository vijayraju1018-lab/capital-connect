# LBI Financial Calculation & Accounting Integrity Rules

Reference specification for all monetary calculations, double-entry ledger invariants, Profit vs Cash Flow separation, and cross-module financial contracts in `capital-connect`.

---

## 1. Monetary Representation & Zero Floating-Point Policy

- **No IEEE-754 floating-point math** (`number`, `parseFloat`, floating addition/multiplication) is permitted in monetary calculations.
- **API & JSON Serialization:** Monetary amounts are accepted and returned as **canonical decimal strings** with up to 2 decimal places on input (e.g., `"1250.50"`, `"50000.00"`) and strictly 2 decimal places on output (`minorUnitsToDecimalString`).
- **In-Memory Arithmetic:** `src/modules/business-owner/utils/money.util.ts` converts decimal strings to integer `BigInt` minor units (`scale = 2`, i.e., `1.00 = 100n`) for all additions, subtractions, and balance validations.
- **Database Storage:** Mongoose stores amounts and totals as `Schema.Types.Decimal128` (`Types.Decimal128.fromString(...)`).

---

## 2. Explicit Currency Rules

- Supported currencies (`SUPPORTED_CURRENCIES` in `src/core/types/financial-contract.ts`): `INR`, `USD`, `EUR`, `GBP`, `AED`.
- `currency` is stored explicitly on every `FinancialAccount` and `LedgerTransaction` (defaulting to `'INR'` only when omitted).
- **Single-Currency Ledger Invariant:** Every ledger line's referenced `FinancialAccount.currency` must strictly match `LedgerTransaction.currency`; mismatches are rejected with `422 CURRENCY_MISMATCH`.
- Reports (`trial-balance`, `summary`) always filter by an explicit `currency` parameter (default `'INR'`) and never sum values across different currencies.

---

## 3. Double-Entry Accounting & Normal Balances

Every `LedgerTransaction` must have at least 2 lines, strictly positive line amounts (`> 0.00`), at least one `debit` and one `credit`, and satisfy:

$$\sum \text{Debits (minor units)} = \sum \text{Credits (minor units)}$$

This invariant is enforced in three layers:
1. **API Validation:** Zod schemas (`src/modules/business-owner/validators/financial.validators.ts`)
2. **Service Layer:** `resolveAndValidateLines` (`src/modules/business-owner/services/ledger.service.ts`)
3. **Mongoose Schema Hook:** `ledgerTransactionSchema.pre('validate')` (`src/modules/business-owner/models/ledger-transaction.model.ts`)

### Account Normal Balances

| Account Type | Normal Balance | Net Balance Formula |
|---|---|---|
| `asset` | `debit` | `totalDebit - totalCredit` |
| `expense` | `debit` | `totalDebit - totalCredit` |
| `liability` | `credit` | `totalCredit - totalDebit` |
| `equity` | `credit` | `totalCredit - totalDebit` |
| `revenue` | `credit` | `totalCredit - totalDebit` |

---

## 4. Strict Separation of Profit vs Cash Flow

Profit and Cash Flow measure fundamentally different financial dimensions and are **never mixed**:

### Profit & Loss (`profitAndLoss`)
Derived **strictly** from `revenue` and `expense` accounts across active ledger entries (`status ∈ ['posted', 'reversed']`) within `[fromDate, toDate]`:
- `totalRevenue` = $\sum (\text{credit} - \text{debit})$ on `accountType === 'revenue'`
- `totalExpenses` = $\sum (\text{debit} - \text{credit})$ on `accountType === 'expense'`
- `netProfit` = $\text{totalRevenue} - \text{totalExpenses}$

### Cash Flow (`cashFlow`)
Derived **strictly** from accounts marked `isCashEquivalent: true` (typically `asset` accounts with `subType` `'cash'` or `'bank'`):
- `cashInflows` = $\sum \text{debit}$ on cash-equivalent accounts within `[fromDate, toDate]`
- `cashOutflows` = $\sum \text{credit}$ on cash-equivalent accounts within `[fromDate, toDate]`
- `netCashFlow` = $\text{cashInflows} - \text{cashOutflows}$
- `closingCashBalance` = cumulative $\sum (\text{debit} - \text{credit})$ on cash-equivalent accounts up to `toDate` (or current)

### Worked Example
1. **Credit Sale of ₹10,000.00** (`Debit Accounts Receivable`, `Credit Product Sales Revenue`):
   - `netProfit` increases by `+10000.00`
   - `cashFlow` changes by `0.00` (no cash received yet)
2. **Working Capital Loan Receipt of ₹50,000.00** (`Debit Bank`, `Credit Working Capital Loan`):
   - `netProfit` changes by `0.00` (loan proceeds are a liability, NOT revenue)
   - `cashInflows` increases by `+50000.00`, `netCashFlow` increases by `+50000.00`
3. **Raw Materials Paid in Cash of ₹2,500.00** (`Debit Raw Materials Expense`, `Credit Cash`):
   - `netProfit` changes by `-2500.00`
   - `cashOutflows` increases by `+2500.00`, `netCashFlow` changes by `-2500.00`
4. **Resulting Totals:**
   - `profitAndLoss`: `totalRevenue = "10000.00"`, `totalExpenses = "2500.00"`, `netProfit = "7500.00"`
   - `cashFlow`: `cashInflows = "50000.00"`, `cashOutflows = "2500.00"`, `netCashFlow = "47500.00"`

---

## 5. Immutable Financial History, Reversals & Adjustments

- **Drafts (`status: 'draft'`):** May be edited (`PATCH`), posted (`POST .../post`), or voided with a reason (`POST .../void`). Voided drafts are excluded from all balances, trial balances, P&L, and cash flow.
- **Posted Entries (`status: 'posted'`):** Strictly immutable (`409 IMMUTABLE_POSTED_TRANSACTION` on edit or void).
- **Reversals (`POST .../reverse`):**
  - Atomically creates a new `'posted'` transaction (`entryType: 'reversal'`, `reversesTransactionId`) with every line's `debit ↔ credit` flipped and marks the original `'reversed'` (`reversedByTransactionId`).
  - Both the original (`status: 'reversed'`) and the reversal (`status: 'posted'`) remain in the ledger so their opposing entries cancel out to `0.00` while preserving complete historical auditability.
  - A reversed transaction cannot be reversed twice (`409 ALREADY_REVERSED`).
- **Adjustments (`POST .../adjust`):**
  - Creates a new balanced `'posted'` transaction (`entryType: 'adjustment'`, `adjustsTransactionId`) linked to the posted original, without mutating the original record.

---

## 6. Transaction Consistency & Concurrency

- Multi-document mutations (`createLedgerTransaction`, `recordRevenueTransaction`, `recordExpenseTransaction`, `updateDraftTransaction`, `postDraftTransaction`, `voidDraftTransaction`, `reversePostedTransaction`, `createAdjustmentTransaction`) execute inside `runInTransaction()` (`src/config/transaction.ts`) alongside their `BusinessAuditLog` writes so ledger entries and audit records commit or roll back atomically.
- Duplicate submission protection is enforced via per-business unique indexes on `referenceNumber` (active `draft`/`posted`) and `idempotencyKey`.

---

## 7. Cross-Module Investor Read Contract

- `businessFinancialReadService.getApprovedBusinessFinancialSummary(businessId, options)` (`src/modules/business-owner/index.ts`) exposes `BusinessFinancialSummaryContract` strictly for businesses with `verificationStatus === 'approved'`.

---

## 8. Phase 4 – Asset Depreciation, Disposal, Liability Repayments & Net Worth Rules

### A. Asset Depreciation (`calculateDepreciationMinor`)
All depreciation math executes in `BigInt` minor units with `divideRoundHalfUp` and integer basis points (`0.00%`–`100.00%` → `0`–`10000` bps), capped so `closingBookValue >= salvageValue`:
- **Straight-Line (`straight_line`):**
  $$\text{Depreciation} = \text{roundHalfUp}\left(\frac{(\text{purchaseCost} - \text{salvageValue}) \times \text{periodMonths}}{\text{usefulLifeMonths}}\right)$$
- **Written-Down Value (`written_down_value`):**
  $$\text{Depreciation} = \text{roundHalfUp}\left(\frac{\text{currentBookValue} \times \text{annualRateBps} \times \text{periodMonths}}{10000 \times 12}\right)$$
- Duplicate depreciation for the same `(assetId, periodLabel)` is blocked (`409 DUPLICATE_DEPRECIATION_PERIOD`).
- Historical `purchaseCost` and `AssetDepreciationRecord` history remain permanently preserved even after full depreciation or disposal.

### B. Asset Disposal Gain / Loss
$$\text{Gain or Loss} = \text{disposalProceeds} - \text{currentBookValue}$$
- Positive (`> 0.00`): Gain credited to a `revenue` account (`gain_on_disposal`).
- Negative (`< 0.00`): Loss debited to an `expense` account (`loss_on_disposal`).

### C. Liability Repayments
- Repayments split `principalAmount` (`debit` on `liabilityAccountId`) and `interestAmount` (`debit` on `interestExpenseAccountId`) against `paymentAccountId` (`credit`).
- Overpayment beyond `outstandingPrincipal` is rejected (`422 OVERPAYMENT_NOT_ALLOWED`).
- Duplicate `(liabilityId, referenceNumber)` or `idempotencyKey` is rejected (`409`).

### D. Period Bucketing & Indian Financial Year (`formatPeriodBucket`)
- `day`: `YYYY-MM-DD` (UTC)
- `month`: `YYYY-MM` (UTC)
- `quarter`: `YYYY-Q1..Q4` (UTC calendar quarters)
- `financial_year`: Indian Financial Year (April 1 – March 31), e.g., `2026-03-31` → `FY2025-26`, `2026-04-01` → `FY2026-27`.

### E. Net Worth Calculation (`getFinancialOverview`)
- **Balance Sheet Net Worth:** $\text{totalAssets} - \text{totalLiabilities}$ computed from posted ledger balances.
- **Asset & Liability Register Net Worth:** $\text{assetRegister.totalBookValue} - \text{liabilityRegister.totalOutstandingPrincipal}$.
- Profit (`profitAndLoss`), Cash Flow (`cashFlow`), Assets (`assetRegister` / `balanceSheet.totalAssets`), and Liabilities (`liabilityRegister` / `balanceSheet.totalLiabilities`) are never merged or conflated.

---

## 9. Phase 5 – Indian FY Statements, Reconciliation & Period Closing Rules

### A. Indian Financial Year Boundaries (`financial-year.util.ts`)
- Each Indian Financial Year `FY{YYYY}-{YY}` spans strictly `YYYY-04-01T00:00:00.000Z` through `(YYYY+1)-03-31T23:59:59.999Z`.
- Financial Year Quarters:
  - `Q1`: Apr 1 – Jun 30
  - `Q2`: Jul 1 – Sep 30
  - `Q3`: Oct 1 – Dec 31
  - `Q4`: Jan 1 – Mar 31

### B. Profit & Loss Statement (`getProfitAndLossStatement`)
- **Operating Revenue:** `revenue` accounts excluding `other_income` and `gain_on_disposal`.
- **Direct Expenses (COGS):** `expense` accounts with `subType === 'cost_of_goods_sold'`.
- **Gross Profit:** $\text{operatingRevenue} - \text{directExpenses}$ when `cost_of_goods_sold` accounts are configured; otherwise **`null`** with `dataAvailability.grossProfitAvailable = false` (never fabricated).
- **Operating Profit:** $\text{operatingRevenue} - \text{directExpenses} - \text{indirectOperatingExpenses}$.
- **Net Profit:** $\text{totalRevenue} - \text{totalExpenses}$.

### C. Balance Sheet Statement & Accounting Equation (`getBalanceSheetStatement`)
- Cumulative posted/reversed ledger balances up to `asOfDate`:
  - **Current Assets:** `cash`, `bank`, `accounts_receivable`, `inventory`.
  - **Net Non-Current Assets:** `grossNonCurrentAssets` (`fixed_asset`, `other`) $-$ `accumulatedDepreciation` (`accumulated_depreciation`).
  - **Current Liabilities:** `accounts_payable`, `other`.
  - **Non-Current Liabilities:** `loan`.
  - **Total Equity:** `contributedEquity` (`equity` accounts) $+$ `retainedEarnings` (cumulative $\text{revenue} - \text{expense}$ through `asOfDate`).
- **Accounting Equation Check:** $\text{totalAssets} = \text{totalLiabilities} + \text{totalEquity}$ (`accountingEquation.isBalanced = (difference === "0.00")`).

### D. Cash Flow Statement (`getCashFlowStatement`)
- **Opening Cash Balance:** cumulative $(\text{debit} - \text{credit})$ on `isCashEquivalent: true` accounts strictly before `fromDate`.
- **Activity Classification:**
  - **Investing:** `asset_acquisition`, `asset_disposal`, or non-cash lines referencing `fixed_asset`.
  - **Financing:** `liability_origination`, `liability_repayment`, `capital_injection`, `owner_drawings`, or non-cash lines referencing `loan` / `owner_equity`.
  - **Operating:** all other cash-affecting transactions.
- **Reconciliation:** $\text{openingCashBalance} + \text{netChangeInCash} = \text{ledgerClosingCashBalance}$ (`reconciliation.isReconciled`).

### E. Read-Only Reconciliation (`runFinancialReconciliation`)
- Compares Trial Balance, per-transaction balance consistency, Revenue register vs ledger revenue, Expense register vs ledger operating expenses, Asset register book value vs ledger fixed assets, and Liability outstanding principal vs repayment schedules & ledger liability balances.
- Reports discrepancies with exact deltas and explanations without ever mutating historical records.

### F. Financial Period Closing (`financial-period.service.ts`)
- Periods are never closed automatically. Closing requires explicit `confirmClose: true`, zero `'draft'` transactions in the FY, balanced Trial Balance, and balanced Balance Sheet.
- Normal writes/edits/voids/reversals inside a `'closed'` FY are rejected (`409 FINANCIAL_PERIOD_CLOSED`). Authorized corrections require `POST .../adjustments` or explicit reopening (`POST .../reopen` with reason), with full audit logging.

---

## 10. Phase 6 – Inventory Valuation (Weighted Average Cost) & PO Accounting Rules

### A. Decimal-Safe Quantity & Cost Representation (`inventory-math.util.ts`)
- Quantities use `BigInt` milli-units (`scale = 3`, e.g., `"12.500"` = `12500n`).
- Line Cost = $\text{roundHalfUp}\left(\frac{\text{quantityMilli} \times \text{unitCostMinor}}{1000}\right)$.
- PO Line Totals: $\text{taxable} = \text{gross} - \text{discount}$, $\text{tax} = \text{roundHalfUp}\left(\frac{\text{taxable} \times \text{taxRateBps}}{10000}\right)$, $\text{lineTotal} = \text{taxable} + \text{tax}$.

### B. Weighted Average Cost (WAC) Valuation
- **Valued Quantity:** `availableQuantity + reservedQuantity` (damaged goods are excluded upon `mark_damaged`).
- **On Inbound (`stock_in`, `purchase_receipt`, `adjustment_in`):**
  $$\text{newValue} = \text{currentValue} + \text{incomingTotalCost}, \quad \text{newQty} = \text{currentQty} + \text{incomingQty}$$
  $$\text{newWAC} = \text{roundHalfUp}\left(\frac{\text{newValue} \times 1000}{\text{newQty}}\right)$$
- **On Outbound (`stock_out`, `adjustment_out`, `mark_damaged`):**
  - If `outgoingQty === currentQty`, `issuedCost = currentValue` and `newValue = 0.00` (exact exhaustion rule prevents rounding residue).
  - Otherwise `issuedCost = roundHalfUp((outgoingQty * currentWAC) / 1000)`, `newValue = currentValue - issuedCost`, and `newWAC` is recomputed from `newValue / newQty`.

### C. Accounting Timing & Valuation Separation
- Purchase Order creation and approval create **zero** ledger entries.
- Goods Receipt posts `Debit Inventory Asset / Credit Supplier Payable`; Supplier Payment posts `Debit Supplier Payable / Credit Cash/Bank`.
- Inventory Valuation represents asset carrying value and is kept strictly separate from Cash Flow and Profit calculations.

---

## 11. Phase 7 – Operational Costing, Project Budgets & Production Unit Costing

### A. Project Budgets vs Actual Financial Expenses
- Project `budgetAmount` and `allocatedBudget` are strictly **planning limits** stored on `ProjectModel` and never generate ledger transactions, P&L expenses, or cash outflows.
- Project **Actual Cost** in budget-vs-actual reports is dynamically aggregated solely from real stored records: non-cancelled `WorkOrder.totalActualCost` (material consumed + labour/operational costs) plus linked `MaintenanceRecord.cost`.
- $\text{varianceAmount} = \text{budgetAmount} - \text{actualCost}$, $\text{utilizationPercent} = \text{roundHalfUp}\left(\frac{\text{actualCost} \times 10000}{\text{budgetAmount}}\right)$ (`null` if budget $\le 0$).

### B. Work Order & Machinery Ledger Integration
- Operational ledger entry types (`work_order_cost`, `maintenance_expense`, `production_cost`) always post balanced double-entry transactions via `createPostedLedgerEntryInSession()`, enforcing active business accounts (`accountType === 'expense'` on the debit side) and `assertFinancialPeriodOpen()`.
- Because Phase 7 operational ledger postings do not duplicate Phase 4 `ExpenseRecord` rows, `runFinancialReconciliation` excludes `work_order_cost`, `maintenance_expense`, `production_cost`, and `inventory_receipt` (such as finished-goods WIP cost absorption) from the `ExpenseRecord`-vs-Ledger operating expense register comparison.
- Returning unused work order materials computes return cost proportionally from the BOM item's `consumedCost` divided by net issued quantity (`calculateUnitCostFromTotalMinor`), capped at `consumedCost`, ensuring net material cost remains consistent with Phase 6 WAC valuation.

### C. Production Batch Output Costing & Yield Math (`phase7-math.util.ts`)
- For each completed batch, $\text{totalBatchCost} = \text{totalMaterialCost} + \text{totalConversionCost}$.
- When $\text{goodOutputQuantity} > 0$, finished goods inventory is increased once via `production_output` using $\text{totalBatchCost}$ and unit cost:
  $$\text{outputUnitCostMinor} = \text{roundHalfUp}\left(\frac{\text{totalBatchCostMinor} \times 1000}{\text{goodOutputMilli}}\right)$$
- Batch output quantities strictly satisfy: $\text{goodOutputQuantity} + \text{scrapQuantity} + \text{rejectedQuantity} = \text{actualOutputQuantity}$.
- Yield % = $\text{good} / \text{actual}$, Plan Achievement % = $\text{good} / \text{planned}$, Scrap Rate % = $\text{scrap} / \text{actual}$, Rejection Rate % = $\text{rejected} / \text{actual}$ (returning `null` on zero denominator).

---

## 12. Phase 8 – Business Intelligence Ratios, Trends & Period Comparisons

### A. BigInt Period-over-Period Growth & Non-Fabrication (`chart-response.util.ts`)
- YoY Indian FY comparisons (`FY2026-27` vs `FY2025-26`) compute `absoluteChange = current - previous` and:
  $$\text{percentageChange} = \begin{cases} \text{null}, & |\text{previous}| = 0 \\ \text{roundHalfUp}\left(\frac{\text{absoluteChange} \times 10000}{|\text{previous}|}\right), & |\text{previous}| > 0 \end{cases}$$
- Zero-denominator ratios never return fabricated percentages or placeholder numbers; they return `null` and list the reason in `unavailableMetrics`.

### B. Financial Health Indicators (`getFinancialAnalytics`)
- `netProfitMarginPercent` = $\text{netProfit} / \text{totalRevenue}$ (`null` when `totalRevenue == 0`).
- `operatingProfitMarginPercent` = $\text{operatingProfit} / \text{totalRevenue}$ (`null` when `totalRevenue == 0`).
- `grossProfitMarginPercent` = $\text{grossProfit} / \text{totalRevenue}$ (`null` when no COGS accounts exist or `totalRevenue == 0`).
- `debtToAssetRatioPercent` = $\text{totalLiabilities} / \text{totalAssets}$ (`null` when `totalAssets == 0`).
- `currentRatio` = $\text{roundHalfUp}\left(\frac{\text{currentAssets} \times 100}{\text{currentLiabilities}}\right)$ (`null` when `currentLiabilities == 0`).
- `cashToLiabilitiesPercent` = $\text{closingCashBalance} / \text{totalLiabilities}$ (`null` when `totalLiabilities == 0`).

### C. Asset & Liability Monthly Trend & Cash Separation
- Monthly Asset and Liability trends walk cumulative posted/reversed `LedgerTransaction` entries chronologically up to each UTC month-end cutoff so Balance Sheet balances are strictly point-in-time.
- Accrual P&L (`RevenueRecord` / `ExpenseRecord` / `LedgerTransaction`) is always labeled and kept strictly separate from Cash Flow (`cash-equivalent` account movements).

---

## 13. Phase 9 – Evidence-Based Financial Root-Cause Thresholds & Integrity Rules

- **Non-Fabrication & Empty Data:** Root-cause detection runs strictly over stored Phase 2–8 calculations. When prior-year baselines or domain transactions are absent, affected triggers evaluate deterministically to zero findings rather than fabricating anomalies.
- **Deterministic Financial Triggers (`ai-root-cause.service.ts`):**
  - `revenue_decline`: Triggered when prior FY revenue $> 0$ and current FY revenue $<$ prior FY revenue. Severity escalates from `medium` to `high` if current revenue $< 50\%$ of prior revenue.
  - `expense_increase`: Triggered when prior FY expenses $> 0$ and current FY expenses $>$ prior FY expenses, OR when `expenses / revenue > 85%` (for positive revenue).
  - `profit_reduction`: Triggered on net loss (`netProfit < 0`) (`critical`) or YoY net profit contraction (`high`).
  - `cash_flow_pressure`: Triggered when `netCashFlow < 0`, OR `closingCashBalance < totalObligationsTracked`, OR accrual-vs-cash divergence (`netProfit > 0` while `netCashFlow < 0`).
  - `outstanding_supplier_obligations`: Triggered when `supplierPayablesOutstanding > 0` or `overdueBillsTotal > 0`.
- **Causation & Outcome Disclaimers:** Statistical threshold breaches never equate correlation with proven causation and never guarantee financial returns.

---

## 14. Phase 10 – Financial PDF Report Presentation & Reminder Deadlines

- **Single Calculation Source (`pdf-report.service.ts`):** Financial PDFs (`profit_and_loss`, `balance_sheet`, `cash_flow`, `financial_year_summary`, `revenue_report`, `expense_report`, `financial_reconciliation`) format outputs directly from Phase 3–8 calculation services (`BigInt` scale-2 currency and scale-3 quantities).
- **Non-Fabrication in PDFs:** Missing fields (such as `grossProfit` without `cost_of_goods_sold` accounts or `percentageChange` with a `0.00` baseline) render explicitly as `"Unavailable"` along with accompanying methodology notes.
- **Financial Period Deadline Reminders:** Evaluate current Indian FY close date (`March 31`) and open `draft` `LedgerTransaction` counts strictly in the configured business IANA timezone, deduplicated per FY per local calendar day.
