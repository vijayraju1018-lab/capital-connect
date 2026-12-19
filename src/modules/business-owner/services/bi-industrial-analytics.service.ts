import { Types } from 'mongoose';
import { NotFoundError } from '../../../core/errors';
import {
  BusinessModel,
  InventoryItemModel,
  MaintenanceRecordModel,
  ProductionBatchModel,
  StockMovementModel,
  WorkOrderModel,
} from '../models';
import {
  buildChartPayload,
  paginateArray,
  resolveBiPeriod,
} from '../utils/chart-response.util';
import {
  decimal128ToMilliUnits,
  milliUnitsToDecimalString,
} from '../utils/inventory-math.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
} from '../utils/money.util';
import { calculatePercentageString } from '../utils/phase7-math.util';
import {
  InventoryAnalyticsQueryInput,
  OperationsAnalyticsQueryInput,
  ProductionAnalyticsQueryInput,
  ProjectsAnalyticsQueryInput,
} from '../validators/phase8-analytics.validators';
import {
  getLowStockAlertsReport,
  getPurchaseOrderStatusReport,
  getStockSummaryReport,
  getSupplierPurchaseSummaryReport,
} from './industrial-reports.service';
import {
  getMachineryUtilizationReport,
  getMaintenanceHistoryAndUpcomingReport,
  getMaterialConsumptionVarianceReport,
  getProductionEfficiencyReport,
  getProjectBudgetVsActualReport,
  getProjectProgressReport,
  getScrapAndWastageReport,
  getWorkOrderAnalysisReport,
} from './phase7-reports.service';

async function assertBusinessActive(businessId: string): Promise<void> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
}

const INBOUND_MOVEMENT_TYPES = new Set([
  'stock_in',
  'purchase_receipt',
  'adjustment_in',
  'work_order_return',
  'production_output',
]);

const OUTBOUND_MOVEMENT_TYPES = new Set([
  'stock_out',
  'adjustment_out',
  'work_order_issue',
  'production_consumption',
  'mark_damaged',
]);

const CONSUMPTION_MOVEMENT_TYPES = new Set(['work_order_issue', 'production_consumption']);

/**
 * Inventory & Supply Analytics: WAC valuation trend, stock-in/out trends, material consumption trend,
 * fast/slow/non-moving items, low-stock alerts, supplier purchase summary, and PO distribution.
 */
export async function getInventoryAnalytics(
  businessId: string,
  query: InventoryAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);

  const itemFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
  };
  if (query.inventoryCategory) {
    itemFilter.category = query.inventoryCategory;
  }

  const [stockSummary, lowStockReport, supplierSummary, poStatusReport, items] =
    await Promise.all([
      getStockSummaryReport(businessId, { currency: query.currency }),
      getLowStockAlertsReport(businessId),
      getSupplierPurchaseSummaryReport(businessId, {
        currency: query.currency,
        fromDate: period.fromDate,
        toDate: period.toDate,
      }),
      getPurchaseOrderStatusReport(businessId, {
        currency: query.currency,
        fromDate: period.fromDate,
        toDate: period.toDate,
      }),
      InventoryItemModel.find(itemFilter).sort({ itemCode: 1 }),
    ]);

  const itemIds = items.map((i) => i._id);
  const movements =
    itemIds.length > 0
      ? await StockMovementModel.find({
          businessId,
          itemId: { $in: itemIds },
          movementDate: { $lte: period.toDate },
        })
          .sort({ movementDate: 1, createdAt: 1 })
          .select('itemId movementType movementDate quantity totalCost totalValueAfter')
      : [];

  // Monthly Stock-In vs Stock-Out, Consumption, and Month-End Valuation Reconstruction
  const monthBuckets = new Map<
    string,
    { inMilli: bigint; outMilli: bigint; consumedMilli: bigint; consumedCostMinor: bigint }
  >(
    period.monthKeys.map((k) => [
      k,
      { inMilli: 0n, outMilli: 0n, consumedMilli: 0n, consumedCostMinor: 0n },
    ])
  );

  const monthEndCutoffs = period.monthKeys.map((k) => {
    const [y, m] = k.split('-').map((v) => Number.parseInt(v, 10));
    return new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  });

  const latestValueByItem = new Map<string, bigint>();
  const valuationByMonth: string[] = [];
  let mvIdx = 0;

  const outboundStatsByItem = new Map<string, { outboundCount: number; outboundQtyMilli: bigint }>();

  for (const cutoff of monthEndCutoffs) {
    while (mvIdx < movements.length && movements[mvIdx].movementDate.getTime() <= cutoff.getTime()) {
      const mv = movements[mvIdx];
      latestValueByItem.set(mv.itemId.toString(), decimal128ToMinorUnits(mv.totalValueAfter));

      if (mv.movementDate.getTime() >= period.fromDate.getTime()) {
        const mKey = `${mv.movementDate.getUTCFullYear()}-${String(
          mv.movementDate.getUTCMonth() + 1
        ).padStart(2, '0')}`;
        const bucket = monthBuckets.get(mKey);
        const qtyMilli = decimal128ToMilliUnits(mv.quantity);
        const costMinor = decimal128ToMinorUnits(mv.totalCost);

        if (bucket) {
          if (INBOUND_MOVEMENT_TYPES.has(mv.movementType)) {
            bucket.inMilli += qtyMilli;
          } else if (OUTBOUND_MOVEMENT_TYPES.has(mv.movementType)) {
            bucket.outMilli += qtyMilli;
          }
          if (CONSUMPTION_MOVEMENT_TYPES.has(mv.movementType)) {
            bucket.consumedMilli += qtyMilli;
            bucket.consumedCostMinor += costMinor;
          }
        }

        if (OUTBOUND_MOVEMENT_TYPES.has(mv.movementType)) {
          const idKey = mv.itemId.toString();
          const st = outboundStatsByItem.get(idKey) ?? {
            outboundCount: 0,
            outboundQtyMilli: 0n,
          };
          st.outboundCount += 1;
          st.outboundQtyMilli += qtyMilli;
          outboundStatsByItem.set(idKey, st);
        }
      }
      mvIdx += 1;
    }

    let totalMonthValMinor = 0n;
    for (const val of latestValueByItem.values()) {
      totalMonthValMinor += val;
    }
    valuationByMonth.push(minorUnitsToDecimalString(totalMonthValMinor));
  }

  // Classify Fast-Moving vs Slow-Moving vs Non-Moving
  const itemMovementProfiles = items.map((item) => {
    const idKey = item._id.toString();
    const st = outboundStatsByItem.get(idKey) ?? { outboundCount: 0, outboundQtyMilli: 0n };
    let velocityTier: 'fast_moving' | 'slow_moving' | 'non_moving' = 'non_moving';
    if (st.outboundCount >= 3 || st.outboundQtyMilli >= 20000n) {
      velocityTier = 'fast_moving';
    } else if (st.outboundCount > 0) {
      velocityTier = 'slow_moving';
    }

    return {
      itemId: idKey,
      itemCode: item.itemCode,
      name: item.name,
      category: item.category,
      itemType: item.itemType,
      unitOfMeasure: item.unitOfMeasure,
      availableQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(item.availableQuantity)),
      minimumStockQuantity: milliUnitsToDecimalString(
        decimal128ToMilliUnits(item.minimumStockQuantity)
      ),
      currentInventoryValue: minorUnitsToDecimalString(
        decimal128ToMinorUnits(item.totalInventoryValue)
      ),
      outboundMovementsInPeriod: st.outboundCount,
      outboundQuantityInPeriod: milliUnitsToDecimalString(st.outboundQtyMilli),
      velocityTier,
    };
  });

  const sortedByVelocity = itemMovementProfiles
    .slice()
    .sort((a, b) => b.outboundMovementsInPeriod - a.outboundMovementsInPeriod);

  const filteredLowStockAlerts = query.inventoryCategory
    ? lowStockReport.items.filter((i) => i.category === query.inventoryCategory)
    : lowStockReport.items;

  let filteredValuationMinor = 0n;
  for (const item of items) {
    filteredValuationMinor += decimal128ToMinorUnits(item.totalInventoryValue);
  }

  const hasMovements = movements.some(
    (m) => m.movementDate.getTime() >= period.fromDate.getTime()
  );

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    reportingPeriod: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    summary: {
      totalItems: items.length,
      totalInventoryValue: query.inventoryCategory
        ? minorUnitsToDecimalString(filteredValuationMinor)
        : stockSummary.totals.totalInventoryValue,
      lowStockAlertCount: filteredLowStockAlerts.length,
      fastMovingCount: itemMovementProfiles.filter((i) => i.velocityTier === 'fast_moving').length,
      slowMovingCount: itemMovementProfiles.filter((i) => i.velocityTier === 'slow_moving').length,
      nonMovingCount: itemMovementProfiles.filter((i) => i.velocityTier === 'non_moving').length,
      totalOrderedValue: supplierSummary.totals.totalOrderedValue,
      totalOutstandingPayable: supplierSummary.totals.totalOutstandingPayable,
    },
    lowStockAlerts: filteredLowStockAlerts,
    charts: {
      valuationTrend: buildChartPayload({
        metricName: 'inventory_valuation_trend',
        chartType: 'area',
        period,
        labels: period.monthKeys,
        values: valuationByMonth,
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'StockMovementModel (totalValueAfter)',
          calculationMethod:
            'Latest WAC inventory carrying value per item summed at each UTC month-end',
          accountingBasis: 'weighted_average_cost',
          hasData: items.length > 0 && movements.length > 0,
        },
      }),
      stockInOutTrend: buildChartPayload({
        metricName: 'stock_in_vs_stock_out_trend',
        chartType: 'bar',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) =>
          milliUnitsToDecimalString(monthBuckets.get(k)!.inMilli - monthBuckets.get(k)!.outMilli)
        ),
        series: [
          {
            name: 'Stock In',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.inMilli)
            ),
            unit: 'quantity',
          },
          {
            name: 'Stock Out',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.outMilli)
            ),
            unit: 'quantity',
          },
        ],
        unit: 'quantity',
        metadata: {
          source: 'StockMovementModel',
          calculationMethod: 'Monthly sum of inbound vs outbound quantities in milli-units',
          hasData: hasMovements,
        },
      }),
      materialConsumptionTrend: buildChartPayload({
        metricName: 'material_consumption_cost_trend',
        chartType: 'line',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) =>
          minorUnitsToDecimalString(monthBuckets.get(k)!.consumedCostMinor)
        ),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'StockMovementModel (work_order_issue, production_consumption)',
          calculationMethod: 'Monthly sum of WAC cost of consumed materials',
          hasData: hasMovements,
        },
      }),
      supplierPurchaseAnalysis: buildChartPayload({
        metricName: 'supplier_purchase_analysis',
        chartType: 'bar',
        period,
        labels: supplierSummary.suppliers.map((s) => s.name),
        values: supplierSummary.suppliers.map((s) => s.totalOrderedValue),
        series: [
          {
            name: 'Ordered Value',
            values: supplierSummary.suppliers.map((s) => s.totalOrderedValue),
            unit: 'currency',
          },
          {
            name: 'Paid Amount',
            values: supplierSummary.suppliers.map((s) => s.totalPaidAmount),
            unit: 'currency',
          },
          {
            name: 'Outstanding Payable',
            values: supplierSummary.suppliers.map((s) => s.outstandingPayableAmount),
            unit: 'currency',
          },
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'PurchaseOrderModel / SupplierModel',
          calculationMethod: 'Period purchase orders aggregated per supplier',
          hasData: supplierSummary.suppliers.length > 0,
        },
      }),
      purchaseOrderStatusDistribution: buildChartPayload({
        metricName: 'purchase_order_status_distribution',
        chartType: 'donut',
        period,
        labels: poStatusReport.byStatus.map((s) => s.status),
        values: poStatusReport.byStatus.map((s) => String(s.count)),
        unit: 'count',
        metadata: {
          source: 'PurchaseOrderModel',
          calculationMethod: 'Count of purchase orders grouped by lifecycle status',
          hasData: poStatusReport.totalOrders > 0,
        },
      }),
    },
    items: paginateArray(sortedByVelocity, query.page, query.limit),
  };
}

/**
 * Operations Analytics: Work Order performance, Machinery utilization & downtime,
 * Maintenance spend trend, and Operational cost trend.
 */
export async function getOperationsAnalytics(
  businessId: string,
  query: OperationsAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);

  const reportQuery = {
    fromDate: period.fromDate,
    toDate: period.toDate,
    projectId: query.projectId,
    machineryId: query.machineryId,
    upcomingDays: query.upcomingDays,
  };

  const woFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    createdAt: { $gte: period.fromDate, $lte: period.toDate },
  };
  if (query.projectId) woFilter.projectId = new Types.ObjectId(query.projectId);

  const maintFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    performedDate: { $gte: period.fromDate, $lte: period.toDate },
  };
  if (query.projectId) maintFilter.projectId = new Types.ObjectId(query.projectId);
  if (query.machineryId) maintFilter.machineryId = new Types.ObjectId(query.machineryId);

  const [
    woReport,
    machUtilReport,
    maintReport,
    materialVarianceReport,
    woDocs,
    maintDocs,
  ] = await Promise.all([
    getWorkOrderAnalysisReport(businessId, reportQuery),
    getMachineryUtilizationReport(businessId, reportQuery),
    getMaintenanceHistoryAndUpcomingReport(businessId, reportQuery),
    getMaterialConsumptionVarianceReport(businessId, reportQuery),
    WorkOrderModel.find(woFilter).select('createdAt status totalActualCost'),
    MaintenanceRecordModel.find(maintFilter).select('performedDate cost downtimeMinutes'),
  ]);

  const nonCancelledWo = woDocs.filter((w) => w.status !== 'cancelled');
  const completedWo = woDocs.filter((w) => w.status === 'completed');
  const workOrderCompletionRatePercent = calculatePercentageString(
    BigInt(completedWo.length),
    BigInt(nonCancelledWo.length)
  );

  const monthBuckets = new Map<
    string,
    { maintCostMinor: bigint; woCostMinor: bigint; downtimeMinutes: number }
  >(
    period.monthKeys.map((k) => [
      k,
      { maintCostMinor: 0n, woCostMinor: 0n, downtimeMinutes: 0 },
    ])
  );

  for (const mr of maintDocs) {
    const mKey = `${mr.performedDate.getUTCFullYear()}-${String(
      mr.performedDate.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    const b = monthBuckets.get(mKey);
    if (b) {
      b.maintCostMinor += decimal128ToMinorUnits(mr.cost);
      b.downtimeMinutes += mr.downtimeMinutes;
    }
  }

  for (const wo of nonCancelledWo) {
    const mKey = `${wo.createdAt.getUTCFullYear()}-${String(
      wo.createdAt.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    const b = monthBuckets.get(mKey);
    if (b) {
      b.woCostMinor += decimal128ToMinorUnits(wo.totalActualCost);
    }
  }

  const woStatusEntries = Object.entries(woReport.summary.statusBreakdown);
  const machStatusEntries = Object.entries(machUtilReport.summary.statusBreakdown);

  const unavailableMetrics: string[] = [];
  if (workOrderCompletionRatePercent === null) {
    unavailableMetrics.push('workOrderCompletionRatePercent (zero non-cancelled work orders)');
  }

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    reportingPeriod: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    summary: {
      totalWorkOrders: woReport.summary.totalWorkOrders,
      completedWorkOrders: completedWo.length,
      overdueWorkOrders: woReport.summary.overdueWorkOrders,
      workOrderCompletionRatePercent,
      totalWorkOrderCost: woReport.summary.totalActualCost,
      totalEquipment: machUtilReport.summary.totalEquipment,
      assignedEquipment: machUtilReport.summary.assignedEquipment,
      totalDowntimeMinutes: maintReport.summary.totalDowntimeMinutes,
      totalMaintenanceCost: maintReport.summary.totalMaintenanceCost,
      upcomingMaintenanceCount: maintReport.summary.upcomingCount,
      overdueMaintenanceCount: maintReport.summary.overdueCount,
      unavailableMetrics,
    },
    charts: {
      workOrderStatusDistribution: buildChartPayload({
        metricName: 'work_order_status_distribution',
        chartType: 'donut',
        period,
        labels: woStatusEntries.map(([status]) => status),
        values: woStatusEntries.map(([, count]) => String(count)),
        unit: 'count',
        metadata: {
          source: 'WorkOrderModel',
          calculationMethod: 'Count of work orders grouped by status in reporting period',
          hasData: woReport.summary.totalWorkOrders > 0,
        },
      }),
      machineryStatusDistribution: buildChartPayload({
        metricName: 'machinery_status_distribution',
        chartType: 'pie',
        period,
        labels: machStatusEntries.map(([status]) => status),
        values: machStatusEntries.map(([, count]) => String(count)),
        unit: 'count',
        metadata: {
          source: 'MachineryModel',
          calculationMethod: 'Current operational status counts across business machinery',
          hasData: machUtilReport.summary.totalEquipment > 0,
        },
      }),
      machineryDowntimeByEquipment: buildChartPayload({
        metricName: 'machinery_downtime_minutes',
        chartType: 'bar',
        period,
        labels: machUtilReport.equipment.map((e) => e.equipmentCode),
        values: machUtilReport.equipment.map((e) => String(e.totalDowntimeMinutes)),
        unit: 'minutes',
        metadata: {
          source: 'MachineryModel / MaintenanceRecordModel',
          calculationMethod: 'Cumulative recorded downtime minutes per machine',
          hasData: machUtilReport.equipment.length > 0,
        },
      }),
      maintenanceExpenseTrend: buildChartPayload({
        metricName: 'monthly_maintenance_expense_trend',
        chartType: 'bar',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) =>
          minorUnitsToDecimalString(monthBuckets.get(k)!.maintCostMinor)
        ),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'MaintenanceRecordModel',
          calculationMethod: 'Monthly sum of immutable maintenance record costs',
          hasData: maintDocs.length > 0,
        },
      }),
      operationalCostTrend: buildChartPayload({
        metricName: 'monthly_operational_cost_trend',
        chartType: 'line',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) => {
          const b = monthBuckets.get(k)!;
          return minorUnitsToDecimalString(b.woCostMinor + b.maintCostMinor);
        }),
        series: [
          {
            name: 'Work Order Cost',
            values: period.monthKeys.map((k) =>
              minorUnitsToDecimalString(monthBuckets.get(k)!.woCostMinor)
            ),
            unit: 'currency',
          },
          {
            name: 'Maintenance Cost',
            values: period.monthKeys.map((k) =>
              minorUnitsToDecimalString(monthBuckets.get(k)!.maintCostMinor)
            ),
            unit: 'currency',
          },
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'WorkOrderModel + MaintenanceRecordModel',
          calculationMethod: 'Sum of work order actual costs + maintenance expenses per month',
          hasData: nonCancelledWo.length > 0 || maintDocs.length > 0,
        },
      }),
    },
    maintenanceAlerts: {
      overdueMaintenance: maintReport.overdueMaintenance,
      upcomingMaintenance: maintReport.upcomingMaintenance,
    },
    materialVariance: paginateArray(materialVarianceReport.items, query.page, query.limit),
  };
}

/**
 * Production Analytics: monthly output trend (planned vs actual vs good), scrap & wastage trend,
 * efficiency ratios, and paginated batch breakdown.
 */
export async function getProductionAnalytics(
  businessId: string,
  query: ProductionAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);

  const reportQuery = {
    fromDate: period.fromDate,
    toDate: period.toDate,
    projectId: query.projectId,
    finishedGoodItemId: query.finishedGoodItemId,
    upcomingDays: query.upcomingDays,
  };

  const batchFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    status: { $ne: 'cancelled' },
    createdAt: { $gte: period.fromDate, $lte: period.toDate },
  };
  if (query.projectId) batchFilter.projectId = new Types.ObjectId(query.projectId);
  if (query.finishedGoodItemId) {
    batchFilter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }

  const [effReport, scrapReport, batches] = await Promise.all([
    getProductionEfficiencyReport(businessId, reportQuery),
    getScrapAndWastageReport(businessId, reportQuery),
    ProductionBatchModel.find(batchFilter).select(
      'createdAt completedAt plannedQuantity actualOutputQuantity goodOutputQuantity scrapQuantity rejectedQuantity'
    ),
  ]);

  const monthBuckets = new Map<
    string,
    {
      plannedMilli: bigint;
      actualMilli: bigint;
      goodMilli: bigint;
      scrapMilli: bigint;
      rejectedMilli: bigint;
    }
  >(
    period.monthKeys.map((k) => [
      k,
      { plannedMilli: 0n, actualMilli: 0n, goodMilli: 0n, scrapMilli: 0n, rejectedMilli: 0n },
    ])
  );

  for (const b of batches) {
    const refDate = b.completedAt ?? b.createdAt;
    const mKey = `${refDate.getUTCFullYear()}-${String(refDate.getUTCMonth() + 1).padStart(
      2,
      '0'
    )}`;
    const bucket = monthBuckets.get(mKey);
    if (!bucket) continue;

    bucket.plannedMilli += decimal128ToMilliUnits(b.plannedQuantity);
    bucket.actualMilli += decimal128ToMilliUnits(b.actualOutputQuantity);
    bucket.goodMilli += decimal128ToMilliUnits(b.goodOutputQuantity);
    bucket.scrapMilli += decimal128ToMilliUnits(b.scrapQuantity);
    bucket.rejectedMilli += decimal128ToMilliUnits(b.rejectedQuantity);
  }

  const unavailableMetrics: string[] = [];
  if (effReport.summary.overallYieldPercent === null) {
    unavailableMetrics.push('overallYieldPercent (zero actual production output)');
  }
  if (scrapReport.summary.overallScrapRatePercent === null) {
    unavailableMetrics.push('overallScrapRatePercent (zero completed batch output)');
  }

  const hasData = effReport.batches.length > 0;

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    reportingPeriod: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    summary: {
      ...effReport.summary,
      completedBatchesCount: scrapReport.summary.completedBatches,
      totalScrapQuantity: scrapReport.summary.totalScrapQuantity,
      totalRejectedQuantity: scrapReport.summary.totalRejectedQuantity,
      totalWastageQuantity: scrapReport.summary.totalWastageQuantity,
      overallScrapRatePercent: scrapReport.summary.overallScrapRatePercent,
      overallRejectionRatePercent: scrapReport.summary.overallRejectionRatePercent,
      unavailableMetrics,
    },
    charts: {
      productionOutputTrend: buildChartPayload({
        metricName: 'monthly_production_output_trend',
        chartType: 'bar',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) =>
          milliUnitsToDecimalString(monthBuckets.get(k)!.goodMilli)
        ),
        series: [
          {
            name: 'Planned Quantity',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.plannedMilli)
            ),
            unit: 'quantity',
          },
          {
            name: 'Actual Output',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.actualMilli)
            ),
            unit: 'quantity',
          },
          {
            name: 'Good Output',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.goodMilli)
            ),
            unit: 'quantity',
          },
        ],
        unit: 'quantity',
        metadata: {
          source: 'ProductionBatchModel (reusing getProductionEfficiencyReport)',
          calculationMethod: 'Planned vs actual vs good output quantities in milli-units per month',
          hasData,
          unavailableMetrics,
        },
      }),
      scrapAndWastageTrend: buildChartPayload({
        metricName: 'monthly_scrap_and_wastage_trend',
        chartType: 'area',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) => {
          const b = monthBuckets.get(k)!;
          return milliUnitsToDecimalString(b.scrapMilli + b.rejectedMilli);
        }),
        series: [
          {
            name: 'Scrap',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.scrapMilli)
            ),
            unit: 'quantity',
          },
          {
            name: 'Rejected',
            values: period.monthKeys.map((k) =>
              milliUnitsToDecimalString(monthBuckets.get(k)!.rejectedMilli)
            ),
            unit: 'quantity',
          },
        ],
        unit: 'quantity',
        metadata: {
          source: 'ProductionBatchModel (reusing getScrapAndWastageReport)',
          calculationMethod: 'Monthly sum of scrap + rejected output quantities',
          hasData,
        },
      }),
    },
    batches: paginateArray(effReport.batches, query.page, query.limit),
  };
}

/**
 * Projects Analytics: progress overview, budget vs actual cost chart, status distribution, and pagination.
 */
export async function getProjectsAnalytics(
  businessId: string,
  query: ProjectsAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);

  const reportQuery = {
    projectId: query.projectId,
    status: query.status,
    upcomingDays: query.upcomingDays,
  };

  const [progressReport, budgetReport] = await Promise.all([
    getProjectProgressReport(businessId, reportQuery),
    getProjectBudgetVsActualReport(businessId, reportQuery),
  ]);

  const progressMap = new Map(progressReport.projects.map((p) => [p.projectId, p]));
  const combinedRows = budgetReport.projects.map((b) => {
    const prog = progressMap.get(b.projectId);
    return {
      ...b,
      isOverdue: prog?.isOverdue ?? false,
      activeAssignmentsCount: prog?.activeAssignmentsCount ?? 0,
      milestoneCompletionPercent: prog?.milestoneProgress.completionPercent ?? '0.00',
      totalMilestones: prog?.milestoneProgress.totalMilestones ?? 0,
      completedMilestones: prog?.milestoneProgress.completedMilestones ?? 0,
    };
  });

  const statusEntries = Object.entries(progressReport.statusBreakdown);
  const hasData = combinedRows.length > 0;

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    reportingPeriod: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    accountingNote: budgetReport.accountingNote,
    summary: {
      ...budgetReport.summary,
      statusBreakdown: progressReport.statusBreakdown,
      overdueProjectsCount: combinedRows.filter((p) => p.isOverdue).length,
    },
    charts: {
      statusDistribution: buildChartPayload({
        metricName: 'project_status_distribution',
        chartType: 'pie',
        period,
        labels: statusEntries.map(([s]) => s),
        values: statusEntries.map(([, c]) => String(c)),
        unit: 'count',
        metadata: {
          source: 'ProjectModel',
          calculationMethod: 'Count of business projects grouped by lifecycle status',
          hasData,
        },
      }),
      budgetVsActualComparison: buildChartPayload({
        metricName: 'project_budget_vs_actual_cost',
        chartType: 'bar',
        period,
        labels: combinedRows.map((p) => p.projectCode),
        values: combinedRows.map((p) => p.totalActualCost),
        series: [
          {
            name: 'Planning Budget',
            values: combinedRows.map((p) => p.budgetAmount),
            unit: 'currency',
          },
          {
            name: 'Actual Cost',
            values: combinedRows.map((p) => p.totalActualCost),
            unit: 'currency',
          },
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'getProjectBudgetVsActualReport',
          calculationMethod:
            'Planning budget compared against stored work order and maintenance actual costs',
          hasData,
        },
      }),
      milestoneCompletionOverview: buildChartPayload({
        metricName: 'project_milestone_completion_percent',
        chartType: 'bar',
        period,
        labels: combinedRows.map((p) => p.projectCode),
        values: combinedRows.map((p) => p.milestoneCompletionPercent),
        unit: 'percent',
        metadata: {
          source: 'getProjectProgressReport',
          calculationMethod: 'Weighted or equal-weight BigInt milestone completion percentage',
          hasData,
        },
      }),
    },
    projects: paginateArray(combinedRows, query.page, query.limit),
  };
}
