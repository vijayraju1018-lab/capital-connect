# LBI Industrial Operations Implementation (Phase 6)

Architecture and operational specification for **Inventory, Materials, Suppliers, Purchase Orders, Goods Receipts, Valuation, and Industrial Reporting** inside `src/modules/business-owner/`.

---

## 1. Models & Collections

| Model | Collection | Key Indexes | Purpose |
|---|---|---|---|
| `InventoryItemModel` | `inventory_items` | `{ businessId, itemCode }` (unique), `{ businessId, itemType, status }`, `{ businessId, category }` | Tracks raw materials, components, finished goods, consumables (`available`, `reserved`, `damaged`, `minimumStockQuantity`, WAC cost & value, optimistic `version`) |
| `StockMovementModel` | `stock_movements` | `{ businessId, itemId, movementDate, createdAt }`, `{ businessId, idempotencyKey }` (unique partial) | Immutable stock & valuation audit trail |
| `SupplierModel` | `suppliers` | `{ businessId, supplierCode }` (unique), `{ businessId, status }` | Business-scoped vendor profiles, GSTIN/PAN, payment terms, supplied items |
| `PurchaseOrderModel` | `purchase_orders` | `{ businessId, poNumber }` (unique), `{ businessId, supplierId, status }` | Multi-line POs (`draft` → `approved` → `partially_received` → `received` \| `cancelled`) |
| `GoodsReceiptModel` | `goods_receipts` | `{ businessId, receiptNumber }` (unique), `{ businessId, idempotencyKey }` (unique partial), `{ businessId, supplierId, supplierInvoiceNumber }` (unique partial) | Partial & complete goods receipts linked to stock movements and ledger |
| `SupplierPaymentModel` | `supplier_payments` | `{ businessId, supplierId, paymentDate }`, `{ businessId, idempotencyKey }` (unique partial), `{ businessId, referenceNumber }` (unique partial) | Supplier payable settlements linked to POs and posted ledger entries |

---

## 2. Concurrency, Integrity & Accounting Protections

- **Decimal-Safe Arithmetic (`inventory-math.util.ts`):**
  - Quantities use `BigInt` milli-units (`scale = 3`, formatted `"10.000"`).
  - Currency totals, unit prices, taxes, and discounts use `BigInt` minor units (`scale = 2`, formatted `"120.00"`) and `Schema.Types.Decimal128`.
- **Optimistic Locking + Transaction Retries:**
  - `applyStockMutationInSession()` updates `InventoryItem` with `{ _id, businessId, version }` + `$inc: { version: 1 }` inside `runInTransaction()`.
  - `recordStockMovement()` retries transient `CONCURRENT_STOCK_CONFLICT` / `WriteConflict` up to 4 times so concurrent stock-outs serialize cleanly without negative stock or lost updates.
- **Negative Stock Prevention:**
  - `stock_out` and `adjustment_out` fail with `409 INSUFFICIENT_STOCK` when `availableQuantity < quantity`, unless `allowNegativeStock === true` is explicitly configured on the item.
- **PO vs Financial Accounting Timing:**
  - Creating or approving a Purchase Order **never** creates a ledger transaction.
  - Financial postings occur only upon **Goods Receipt** (`entryType: 'inventory_receipt'`, Debit Inventory Asset / Credit Supplier Payable), **Supplier Payment** (`entryType: 'supplier_payment'`, Debit Supplier Payable / Credit Cash/Bank), or **Ledger-Linked Stock Movements** (`stock_in`, `stock_out`, `adjustment_in`, `adjustment_out`, `mark_damaged`).
  - All ledger postings call `createPostedLedgerEntryInSession()`, enforcing `assertFinancialPeriodOpen()` (`409 FINANCIAL_PERIOD_CLOSED`).
- **Idempotency & Over-Receipt/Overpayment Guards:**
  - Goods receipts check `idempotencyKey` (`409 DUPLICATE_GOODS_RECEIPT`), duplicate supplier invoice (`409 DUPLICATE_SUPPLIER_INVOICE`), and remaining line quantities (`422 OVER_RECEIPT_NOT_ALLOWED`).
  - Supplier payments check `idempotencyKey`, `referenceNumber`, and `amount <= outstandingPayableAmount` (`422 OVERPAYMENT_NOT_ALLOWED`).
- **Business Ownership & RBAC:**
  - Every endpoint enforces `auth.authenticate`, `auth.authorizeRoles(...)`, and `requireBusinessAccess` (`manage_operations` for writes, `view_operations` for reads).

---

# Phase 7 Extension: Projects, Work Orders, Machinery & Production Management

## 3. Phase 7 Models & Collections

| Model | Collection | Key Indexes | Purpose |
|---|---|---|---|
| `ProjectModel` | `projects` | `{ businessId, projectCode }` (unique), `{ businessId, status, createdAt }` | Business project profiles, objectives, planning budgets (non-expense), milestones, assignments |
| `WorkOrderModel` | `work_orders` | `{ businessId, workOrderNumber }` (unique), `{ businessId, projectId, status }`, `{ businessId, status, dueDate }` | Production/job work orders linked to BOM inventory items, equipment, and operational costs |
| `MachineryModel` | `machinery_equipment` | `{ businessId, equipmentCode }` (unique), `{ businessId, operationalStatus }`, `{ businessId, maintenanceSchedule.nextMaintenanceDueDate }` | Industrial machinery & equipment, optional `BusinessAsset` link, assignments, cumulative downtime & spend |
| `MaintenanceRecordModel` | `maintenance_records` | `{ businessId, machineryId, performedDate }`, `{ businessId, idempotencyKey }` (unique partial) | **Immutable** preventive, corrective, calibration, and inspection service records with downtime & ledger linkage |
| `ProductionPlanModel` | `production_plans` | `{ businessId, planCode }` (unique), `{ businessId, status, scheduledStartDate }` | Production target schedules tracking planned vs produced quantities for finished goods |
| `ProductionBatchModel` | `production_batches` | `{ businessId, batchNumber }` (unique), `{ businessId, status, createdAt }`, `{ businessId, planId }`, `{ businessId, projectId }` | Multi-stage batch tracking, material consumptions, QA inspection, scrap/rejected wastage, single-post finished output |

---

## 4. State Machines & Phase 6 Inventory Integration

- **Strict State Transitions (`phase7-operations.constants.ts`):**
  - `Project`: `planning -> active | cancelled`; `active -> on_hold | completed | cancelled`; `on_hold -> active | cancelled`; `completed` and `cancelled` are terminal (`409 INVALID_PROJECT_TRANSITION`).
  - `WorkOrder`: `draft -> approved | cancelled`; `approved -> in_progress | cancelled`; `in_progress -> completed | cancelled`; `completed` and `cancelled` are terminal (`409 INVALID_WORK_ORDER_TRANSITION`).
  - `ProductionBatch`: `planned -> in_progress | cancelled`; `in_progress -> quality_check | completed | cancelled`; `quality_check -> completed | cancelled`; `completed` and `cancelled` are terminal (`409 INVALID_BATCH_TRANSITION`).
- **Single Inventory Engine (`applyStockMutationInSession`):**
  - Work orders never mutate `InventoryItem` directly. Reserves (`reserve`), issues (`work_order_issue`, with optional `consumeFromReserved: true`), returns (`work_order_return`), and auto-releases on work order completion/cancellation (`release_reservation`) all execute atomically inside `runInTransaction` through `applyStockMutationInSession`.
  - Production batches consume raw materials exclusively via `applyStockMutationInSession({ movementType: 'production_consumption' })` with `idempotencyKey` guards.
  - Batch completion posts finished goods inventory via `applyStockMutationInSession({ movementType: 'production_output' })` **strictly once** per batch, guarded by `outputStockMovementId` (`409 PRODUCTION_OUTPUT_ALREADY_RECORDED`), `good + scrap + rejected === actualOutputQuantity`, and quality failure checks (`409 QUALITY_INSPECTION_FAILED`).
- **Immutable Maintenance & Accounting Period Enforcement:**
  - `MaintenanceRecordModel` has `updatedAt: false` and exposes append-only creation/listing only; historical maintenance records cannot be overwritten.
  - Ledger-linked work order costs (`work_order_cost`), maintenance expenses (`maintenance_expense`), production conversion costs (`production_cost`), and inventory movements (`inventory_issue`, `inventory_receipt`, `inventory_adjustment`) route through `createPostedLedgerEntryInSession()`, enforcing `assertFinancialPeriodOpen()`.

---

## 5. Phase 7 Reports & Analytics (Computed Strictly from Stored Records)

1. `getProjectProgressReport` — Milestone completion (weighted or equal-weight `BigInt` percentages), delayed milestones, overdue flags, and active assignments.
2. `getProjectBudgetVsActualReport` — Compares project `budgetAmount` & `allocatedBudget` against actual stored `WorkOrder` and `MaintenanceRecord` costs (`totalActualCost`, `varianceAmount`, `isOverBudget`, `utilizationPercent`).
3. `getWorkOrderAnalysisReport` — Work order status/priority breakdown, overdue count, planned vs actual completion %, material vs labour cost totals.
4. `getMaterialConsumptionVarianceReport` — Planned vs actual net consumed quantities & variance across all active/completed work orders and production batches grouped by item.
5. `getProductionEfficiencyReport` — Aggregate and batch-level yield %, plan achievement %, unit cost, and production costs.
6. `getScrapAndWastageReport` — Scrap, rejected, and total wastage quantities plus scrap/rejection rates on completed production batches.
7. `getMachineryUtilizationReport` — Equipment operational breakdown, project/WO assignments, cumulative downtime minutes, maintenance spend, and event counts.
8. `getMaintenanceHistoryAndUpcomingReport` — Chronological maintenance history, spend/downtime totals, overdue maintenance alerts, and upcoming scheduled maintenance (`upcomingDays`).
9. `getProductionBatchHistoryReport` — Full batch history with stage completion counts, QA status, material consumption counts, output metrics, and unit/batch costs.

---

# Phase 8 Extension: Inventory, Operations, Production & Project Analytics

## 6. Phase 8 Analytics Architecture & Metric Rules (`bi-industrial-analytics.service.ts`)

- **Inventory Valuation Trend (`area` chart):** Reconstructs each item's latest `StockMovement.totalValueAfter` up to each UTC month-end cutoff inside the reporting window without modifying stored records.
- **Stock-In vs Stock-Out & Material Consumption Trends:** Classifies all Phase 6 & 7 `StockMovementType` values using exact `BigInt` milli-units and WAC costs (`work_order_issue` + `production_consumption` feed consumption trends).
- **Item Velocity Tier Classification:** Calculated from actual outbound stock movements inside `[fromDate, toDate]`:
  - `fast_moving`: `outboundCount >= 3` or `outboundQty >= 20.000`
  - `slow_moving`: `outboundCount > 0` (below fast-moving threshold)
  - `non_moving`: `outboundCount === 0`
- **Operations, Production & Projects BI (`getOperationsAnalytics`, `getProductionAnalytics`, `getProjectsAnalytics`, `getBusinessPerformanceAnalytics`):**
  - Composes Phase 7 report services directly and returns standardized `ChartPayloadDto` objects (`donut`, `pie`, `bar`, `line`, `area`) plus paginated operational tables (`paginateArray`) with explicit `unavailableMetrics` whenever denominators are zero.

---

# Phase 9 Extension: Operational & AI Root-Cause Diagnostics

## 7. Operational Root-Cause Triggers (`ai-root-cause.service.ts`)

- `inventory_shortage`: Triggered when `lowStockAlertCount > 0` (`availableQuantity <= minimumStockQuantity` on active items). Escalates to `high` if any item reaches `0.000`.
- `slow_moving_stock`: Triggered when items classified as `slow_moving` or `non_moving` hold positive `currentInventoryValue`.
- `production_inefficiency`: Triggered on non-empty batches when `overallYieldPercent < 90.00%` or `overallPlanAchievementPercent < 85.00%`.
- `high_scrap_wastage`: Triggered on completed batches when `overallScrapRatePercent >= 5.00%` or `overallRejectionRatePercent >= 5.00%`.
- `project_budget_overrun`: Triggered when any project reaches `isOverBudget === true` (`actualCost > budgetAmount`) or `utilizationPercent >= 90.00%`.
- `machinery_downtime`: Triggered when `totalDowntimeMinutes > 0` or `overdueMaintenanceCount > 0` (`severity: 'high'` when maintenance is overdue).
- Every finding cites exact Phase 6–8 evidence sources (`InventoryItemModel`, `StockMovementModel`, `ProductionBatchModel`, `ProjectModel`, `WorkOrderModel`, `MachineryModel`, `MaintenanceRecordModel`).

---

# Phase 10 Extension: Operational PDF Reports & Automated Reminders

## 8. Operational PDF Reports & Idempotent Alerts (`pdf-report.service.ts`, `reminder-scheduler.service.ts`)

- **9 Operational PDF Reports:** `inventory_summary`, `inventory_valuation`, `stock_movement`, `supplier_purchase_summary`, `purchase_order_summary`, `project_progress`, `work_order_summary`, `production_report`, and `machinery_maintenance`.
- **Automated Operational Reminders (Business-Scoped & Deduplicated per IANA Date Key):**
  - `supplier_payments`: Flags non-cancelled received/partially received Purchase Orders with `outstandingPayableAmount > 0.00`.
  - `project_milestones`: Flags non-completed project milestones overdue or due within `projectMilestoneDays`.
  - `machinery_maintenance`: Reuses `getMaintenanceHistoryAndUpcomingReport` for overdue and upcoming (`machineryMaintenanceDays`) equipment maintenance.
  - `low_inventory`: Reuses `getLowStockAlertsReport` (`availableQuantity <= minimumStockQuantity`) on active items.
