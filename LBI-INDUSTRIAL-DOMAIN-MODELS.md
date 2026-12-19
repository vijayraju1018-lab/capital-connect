# LBI — Mechanical & Industrial Domain Models (Phase 2)

**Workspace:** `C:\Projects\LBI\backend\src\modules\industrial`  
**Target Market:** Andhra Pradesh mechanical, fabrication, foundry, boiler/piping & manufacturing SMEs (Pan-India extensible)  
**Date:** 2026-12-18

---

## 1. Domain Coverage (All 14 Required Models Implemented)

### Asset, Catalog & Procurement Master (`industrialAssets.models.ts`)
1. **`IndustrialBusinessProfile` (`industrial_business_profiles`):** 1:1 with `Business`; captures `subSector` (`FABRICATION`, `MACHINING`, `FOUNDRY`, `BOILER_PLANT`, `PIPING`, `ASSEMBLY`, `MAINTENANCE`, `OTHER`), plant area (`sq_metres`), power load (`kVA`), shifts, ISO certifications, `defaultCurrency: 'INR'`, and `financialYearStartMonth: 4`.
2. **`Machine` (`industrial_machines`):** Machine register with per-business unique `machineCode`, type, manufacturer, capacity, `purchaseCostPaise`, status (`OPERATIONAL | MAINTENANCE | DOWN | RETIRED`), and service schedule dates.
3. **`Equipment` (`industrial_equipment`):** Tools and shop-floor equipment with `equipmentCode`, configurable `unit`, calibration/repair condition, and `unitCostPaise`.
4. **`Product` (`industrial_products`):** Manufactured products/assemblies with per-business unique `sku`, `unit`, `standardPricePaise`, and Indian `hsnCode`.
5. **`RawMaterial` (`industrial_raw_materials`):** Industrial materials with unique `materialCode`, `gradeSpec` (e.g., `IS 2062 E250`), configurable `unit`, `reorderLevel`, and `standardUnitCostPaise`.
6. **`Inventory` (`industrial_inventory`):** 1:1 per `(businessId, rawMaterialId)` tracking `openingQuantity`, `closingQuantity`, `reservedQuantity`, `weightedAvgUnitCostPaise`, and `valuationPaise`.
7. **`Supplier` (`industrial_suppliers`):** Supplier master with `supplierCode`, `gstinMasked`, Andhra Pradesh/Pan-India state/district, and payment terms.

### Procurement, Production & Project Execution (`industrialOperations.models.ts`)
8. **`PurchaseOrder` (`industrial_purchase_orders`):** Supplier PO with unique `poNumber`, `financialYear`, multi-item line breakdown (`rawMaterialId`, `quantity`, `unit`, `unitPricePaise`, `lineTotalPaise`), and `totalAmountPaise`.
9. **`StockMovement` (`industrial_stock_movements`):** Immutable stock movement ledger (`OPENING | RECEIPT | ISSUE | CONSUMPTION | ADJUSTMENT | RETURN`) linked via `referenceType`/`referenceId` to POs, Work Orders, or Production Orders.
10. **`ProductionOrder` (`industrial_production_orders`):** Product manufacturing runs tracking planned vs completed quantities, `materialCostPaise`, `labourCostPaise`, `overheadCostPaise`, and `totalCostPaise`.
11. **`Project` (`industrial_projects`):** Client contracts/projects tracking `projectCode`, `budgetPaise`, `actualCostPaise`, `contractValuePaise`, `status`, and `financialYear`.
12. **`WorkOrder` (`industrial_work_orders`):** Shop-floor execution orders linked to `projectId` (and optional `machineId`), tracking `estimatedCostPaise` vs `actualCostPaise`.
13. **`ProjectMilestone` (`industrial_project_milestones`):** Milestone schedule linked to `projectId` and optional `workOrderId` for delay monitoring.
14. **`MaterialConsumption` (`industrial_material_consumptions`):** Links `rawMaterialId`, `stockMovementId`, `workOrderId`, and `projectId` so material costs propagate cleanly from inventory to work orders and projects without double counting.

---

## 2. Configurable Units & Financial Conventions

- **Supported Units (`INDUSTRIAL_UNITS`):** `kg`, `tonnes`, `mm`, `metres`, `litres`, `pieces`, `hours`, `sq_metres`.
- **Monetary Representation:** All cost, budget, valuation, and contract fields use non-negative integer minor units (`*Paise`) validated via `Number.isSafeInteger(v) && v >= 0`.
- **Indian Financial Year:** Enforced via `^FY\d{4}-\d{2}$` (April 1 through March 31).

---

## 3. Verified Relational Workflow (Phase 2 API Foundation)

`POST /api/v1/industrial/:businessId/consumptions` executes atomically (via `withOptionalTransaction`):
1. Verifies caller owns `businessId`.
2. Verifies `workOrderId` and `rawMaterialId` inventory belong strictly to `businessId`.
3. Rejects over-consumption if `inventory.closingQuantity < quantity` (`400 VALIDATION_ERROR`).
4. Creates `StockMovement` (`CONSUMPTION`) and `MaterialConsumption` records.
5. Decrements `Inventory.closingQuantity` and recalculates `valuationPaise`.
6. Increments `WorkOrder.actualCostPaise` and `Project.actualCostPaise` by the exact integer `totalCostPaise` and logs `AuditLog`.
