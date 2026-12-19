import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessLiabilityModel,
  BusinessModel,
  ExpenseRecordModel,
  FinancialAccountModel,
  LedgerTransactionModel,
  ProductionBatchModel,
  ProjectModel,
  RevenueRecordModel,
  WorkOrderModel,
} from '../models';
import {
  buildChartPayload,
  ChartPayloadDto,
  computePeriodComparison,
  getPreviousFinancialYear,
  paginateArray,
  resolveBiPeriod,
} from '../utils/chart-response.util';
import {
  FY_QUARTERS,
  FinancialYearQuarter,
  getFinancialYearForDate,
  getFinancialYearQuarterForDate,
  parseFinancialYear,
} from '../utils/financial-year.util';
import {
  decimal128ToMilliUnits,
  milliUnitsToDecimalString,
} from '../utils/inventory-math.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { calculatePercentageString } from '../utils/phase7-math.util';
import {
  CashFlowAnalyticsQueryInput,
  DashboardOverviewQueryInput,
  ExpenseAnalyticsQueryInput,
  FinancialAnalyticsQueryInput,
  RevenueAnalyticsQueryInput,
} from '../validators/phase8-analytics.validators';
import { getExpenseSummary, toExpenseRecordDto } from './expense.service';
import { getFinancialDashboard } from './financial-dashboard.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from './financial-statements.service';
import { getLowStockAlertsReport, getStockSummaryReport, getSupplierPurchaseSummaryReport } from './industrial-reports.service';
import { getMaintenanceHistoryAndUpcomingReport } from './phase7-reports.service';
import { getRevenueSummary, toRevenueRecordDto } from './revenue.service';

async function assertBusinessActive(businessId: string): Promise<void> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
}

function buildPeriodArgsForStatements(
  resolved: ReturnType<typeof resolveBiPeriod>,
  currency: CurrencyCode
) {
  if (resolved.financialYear && resolved.quarter) {
    return { financialYear: resolved.financialYear, quarter: resolved.quarter, currency };
  }
  if (resolved.financialYear && !resolved.month && resolved.monthKeys.length === 12) {
    return { financialYear: resolved.financialYear, currency };
  }
  return { fromDate: resolved.fromDate, toDate: resolved.toDate, currency };
}

/**
 * Unified Executive Dashboard Overview composing Phase 2-7 metrics & chart summaries.
 */
export async function getExecutiveDashboardOverview(
  businessId: string,
  query: DashboardOverviewQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const stmtArgs = buildPeriodArgsForStatements(period, query.currency);
  const isCustomNarrowWindow =
    Boolean(period.quarter) || Boolean(period.month) || Boolean(query.fromDate) || Boolean(query.toDate);

  const [
    fyDashboard,
    scopedPnl,
    scopedCashFlow,
    stockSummary,
    lowStockReport,
    supplierSummary,
    projects,
    workOrders,
    batches,
    maintenanceReport,
  ] = await Promise.all([
    getFinancialDashboard(businessId, { financialYear: targetFy, currency: query.currency }),
    isCustomNarrowWindow
      ? getProfitAndLossStatement(businessId, stmtArgs)
      : Promise.resolve(null),
    isCustomNarrowWindow
      ? getCashFlowStatement(businessId, stmtArgs)
      : Promise.resolve(null),
    getStockSummaryReport(businessId, { currency: query.currency }),
    getLowStockAlertsReport(businessId),
    getSupplierPurchaseSummaryReport(businessId, { currency: query.currency }),
    ProjectModel.find({ businessId }).select('status budgetAmount targetEndDate milestones'),
    WorkOrderModel.find({ businessId }).select('status dueDate totalActualCost'),
    ProductionBatchModel.find({
      businessId,
      createdAt: { $gte: period.fromDate, $lte: period.toDate },
    }).select('status plannedQuantity actualOutputQuantity goodOutputQuantity scrapQuantity rejectedQuantity'),
    getMaintenanceHistoryAndUpcomingReport(businessId, { upcomingDays: query.upcomingDays }),
  ]);

  const effectivePnl = scopedPnl ?? fyDashboard.annualSummary.profitAndLoss;
  const effectiveCashFlow = scopedCashFlow ?? fyDashboard.annualSummary.cashFlow;

  const activeProjects = projects.filter(
    (p) => p.status === 'planning' || p.status === 'active' || p.status === 'on_hold'
  );
  const activeWorkOrders = workOrders.filter(
    (w) => w.status === 'draft' || w.status === 'approved' || w.status === 'in_progress'
  );
  const now = Date.now();
  const overdueWorkOrdersCount = activeWorkOrders.filter((w) => w.dueDate.getTime() < now).length;

  let plannedProdMilli = 0n;
  let actualProdMilli = 0n;
  let goodProdMilli = 0n;
  let scrapProdMilli = 0n;
  let completedBatches = 0;

  for (const b of batches) {
    if (b.status === 'cancelled') continue;
    plannedProdMilli += decimal128ToMilliUnits(b.plannedQuantity);
    actualProdMilli += decimal128ToMilliUnits(b.actualOutputQuantity);
    goodProdMilli += decimal128ToMilliUnits(b.goodOutputQuantity);
    scrapProdMilli += decimal128ToMilliUnits(b.scrapQuantity);
    if (b.status === 'completed') completedBatches += 1;
  }

  const unavailableMetrics = [...effectivePnl.dataAvailability.unavailableFields];
  if (batches.length === 0 || actualProdMilli <= 0n) {
    unavailableMetrics.push('productionYieldPercent (no completed production output in period)');
  }

  const filteredMonthlySeries = fyDashboard.monthlySeries.filter((p) =>
    period.monthKeys.includes(p.period)
  );

  const revenueVsExpenseChart: ChartPayloadDto = buildChartPayload({
    metricName: 'monthly_revenue_vs_expenses',
    chartType: 'line',
    period,
    labels: filteredMonthlySeries.map((m) => m.period),
    values: filteredMonthlySeries.map((m) => m.netProfit),
    series: [
      { name: 'Revenue', values: filteredMonthlySeries.map((m) => m.revenue), unit: 'currency' },
      { name: 'Expenses', values: filteredMonthlySeries.map((m) => m.expenses), unit: 'currency' },
      { name: 'Net Profit', values: filteredMonthlySeries.map((m) => m.netProfit), unit: 'currency' },
    ],
    unit: 'currency',
    currency: query.currency,
    metadata: {
      source: 'LedgerTransactionModel / financial-dashboard.service',
      calculationMethod: 'Monthly Indian FY aggregation using BigInt minor units',
      accountingBasis: 'accrual_ledger',
      hasData: effectivePnl.dataAvailability.hasTransactions,
      unavailableMetrics,
    },
  });

  const cashInOutChart: ChartPayloadDto = buildChartPayload({
    metricName: 'monthly_cash_inflow_vs_outflow',
    chartType: 'bar',
    period,
    labels: filteredMonthlySeries.map((m) => m.period),
    values: filteredMonthlySeries.map((m) => m.netCashFlow),
    series: [
      {
        name: 'Cash Inflows',
        values: filteredMonthlySeries.map((m) => m.cashInflows),
        unit: 'currency',
      },
      {
        name: 'Cash Outflows',
        values: filteredMonthlySeries.map((m) => m.cashOutflows),
        unit: 'currency',
      },
      {
        name: 'Net Cash Flow',
        values: filteredMonthlySeries.map((m) => m.netCashFlow),
        unit: 'currency',
      },
    ],
    unit: 'currency',
    currency: query.currency,
    metadata: {
      source: 'LedgerTransactionModel (cash-equivalent accounts)',
      calculationMethod: 'Cash-equivalent debit/credit delta summed per UTC month',
      accountingBasis: 'cash_equivalent_movements',
      hasData: effectivePnl.dataAvailability.hasTransactions,
    },
  });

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
    kpis: {
      totalRevenue: effectivePnl.totals.totalRevenue,
      totalExpenses: effectivePnl.totals.totalExpenses,
      grossProfit: effectivePnl.totals.grossProfit,
      netProfit: effectivePnl.totals.netProfit,
      cashBalance: effectiveCashFlow.closingCashBalance,
      netCashFlow: effectiveCashFlow.netChangeInCash,
      totalAssets: fyDashboard.kpis.totalAssets,
      totalLiabilities: fyDashboard.kpis.totalLiabilities,
      netWorth: fyDashboard.kpis.netWorth,
      inventoryValuation: stockSummary.totals.totalInventoryValue,
      outstandingSupplierPayments: supplierSummary.totals.totalOutstandingPayable,
      activeProjectsCount: activeProjects.length,
      totalProjectsCount: projects.length,
      activeWorkOrdersCount: activeWorkOrders.length,
      overdueWorkOrdersCount,
      lowStockAlertCount: lowStockReport.alertCount,
      upcomingMaintenanceCount: maintenanceReport.summary.upcomingCount,
      overdueMaintenanceCount: maintenanceReport.summary.overdueCount,
    },
    productionOverview: {
      totalBatches: batches.length,
      completedBatches,
      plannedQuantity: milliUnitsToDecimalString(plannedProdMilli),
      actualOutputQuantity: milliUnitsToDecimalString(actualProdMilli),
      goodOutputQuantity: milliUnitsToDecimalString(goodProdMilli),
      scrapQuantity: milliUnitsToDecimalString(scrapProdMilli),
      yieldPercent: calculatePercentageString(goodProdMilli, actualProdMilli),
    },
    financialYearSummary: {
      financialYear: targetFy,
      periodStatus: fyDashboard.selectedPeriod.periodStatus,
      reconciliationHealth: fyDashboard.reconciliationHealth,
      monthlySeries: filteredMonthlySeries,
      quarterlySeries: fyDashboard.quarterlySeries,
    },
    alerts: {
      lowStockAlerts: lowStockReport.items.slice(0, 10),
      upcomingMaintenance: maintenanceReport.upcomingMaintenance.slice(0, 10),
      overdueMaintenance: maintenanceReport.overdueMaintenance.slice(0, 10),
    },
    charts: {
      revenueVsExpense: revenueVsExpenseChart,
      cashInflowVsOutflow: cashInOutChart,
    },
    dataAvailability: {
      hasFinancialData: effectivePnl.dataAvailability.hasTransactions,
      hasInventoryData: stockSummary.totalItems > 0,
      hasOperationsData: projects.length > 0 || workOrders.length > 0 || batches.length > 0,
      unavailableMetrics,
    },
  };
}

/**
 * Comprehensive Financial Analytics: monthly/quarterly trends, YoY FY comparison, asset/liability trend,
 * outstanding payments, and non-fabricated health indicators.
 */
export async function getFinancialAnalytics(
  businessId: string,
  query: FinancialAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const prevFy = getPreviousFinancialYear(targetFy);
  const fyBounds = parseFinancialYear(targetFy);

  const [
    fyDashboard,
    prevPnl,
    prevBs,
    expenseSummary,
    supplierSummary,
    activeLiabilities,
    cumulativeLedgerTxs,
  ] = await Promise.all([
    getFinancialDashboard(businessId, { financialYear: targetFy, currency: query.currency }),
    getProfitAndLossStatement(businessId, { financialYear: prevFy, currency: query.currency }),
    getBalanceSheetStatement(businessId, { financialYear: prevFy, currency: query.currency }),
    getExpenseSummary(businessId, {
      currency: query.currency,
      groupBy: 'month',
      fromDate: period.fromDate,
      toDate: period.toDate,
    }),
    getSupplierPurchaseSummaryReport(businessId, { currency: query.currency }),
    BusinessLiabilityModel.find({
      businessId,
      currency: query.currency,
      status: { $in: ['active', 'partially_paid', 'overdue'] },
    }).select('outstandingPrincipal'),
    LedgerTransactionModel.find({
      businessId,
      currency: query.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lte: fyBounds.endDate },
    })
      .sort({ transactionDate: 1 })
      .select('transactionDate lines'),
  ]);

  const seriesMonths = fyDashboard.monthlySeries.filter((m) => period.monthKeys.includes(m.period));

  // Build cumulative month-end Assets & Liabilities series safely from ledger entries
  const assetLiabLabels = period.monthKeys;
  const monthEndCutoffs = assetLiabLabels.map((k) => {
    const [y, m] = k.split('-').map((v) => Number.parseInt(v, 10));
    return new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  });

  const assetTrendValues: string[] = [];
  const liabilityTrendValues: string[] = [];
  let runningAssetMinor = 0n;
  let runningLiabMinor = 0n;
  let txIdx = 0;

  for (const cutoff of monthEndCutoffs) {
    while (
      txIdx < cumulativeLedgerTxs.length &&
      cumulativeLedgerTxs[txIdx].transactionDate.getTime() <= cutoff.getTime()
    ) {
      for (const line of cumulativeLedgerTxs[txIdx].lines) {
        const amt = decimal128ToMinorUnits(line.amount);
        if (line.accountType === 'asset') {
          runningAssetMinor += line.side === 'debit' ? amt : -amt;
        } else if (line.accountType === 'liability') {
          runningLiabMinor += line.side === 'credit' ? amt : -amt;
        }
      }
      txIdx += 1;
    }
    assetTrendValues.push(minorUnitsToDecimalString(runningAssetMinor));
    liabilityTrendValues.push(minorUnitsToDecimalString(runningLiabMinor));
  }

  const curPnl = fyDashboard.annualSummary.profitAndLoss;
  const curBs = fyDashboard.annualSummary.balanceSheet;
  const curRevMinor = parseMoneyToMinorUnits(curPnl.totals.totalRevenue, { allowZero: true });
  const prevRevMinor = parseMoneyToMinorUnits(prevPnl.totals.totalRevenue, { allowZero: true });
  const curExpMinor = parseMoneyToMinorUnits(curPnl.totals.totalExpenses, { allowZero: true });
  const prevExpMinor = parseMoneyToMinorUnits(prevPnl.totals.totalExpenses, { allowZero: true });
  const curProfitMinor = parseSignedMoneyToMinorUnits(curPnl.totals.netProfit);
  const prevProfitMinor = parseSignedMoneyToMinorUnits(prevPnl.totals.netProfit);
  const curOpProfitMinor = parseSignedMoneyToMinorUnits(curPnl.totals.operatingProfit);
  const curAssetsMinor = parseMoneyToMinorUnits(curBs.assets.totalAssets, { allowZero: true });
  const curCurrentAssetsMinor = parseMoneyToMinorUnits(curBs.assets.currentAssets, { allowZero: true });
  const curLiabMinor = parseMoneyToMinorUnits(curBs.liabilities.totalLiabilities, {
    allowZero: true,
  });
  const curCurrentLiabMinor = parseMoneyToMinorUnits(curBs.liabilities.currentLiabilities, {
    allowZero: true,
  });
  const curCashMinor = parseSignedMoneyToMinorUnits(fyDashboard.kpis.closingCashBalance);

  const unavailableMetrics: string[] = [...curPnl.dataAvailability.unavailableFields];

  const netProfitMarginPercent = calculatePercentageString(curProfitMinor, curRevMinor);
  if (netProfitMarginPercent === null) unavailableMetrics.push('netProfitMarginPercent (zero revenue)');

  const operatingProfitMarginPercent = calculatePercentageString(curOpProfitMinor, curRevMinor);
  if (operatingProfitMarginPercent === null) {
    unavailableMetrics.push('operatingProfitMarginPercent (zero revenue)');
  }

  let grossProfitMarginPercent: string | null = null;
  if (curPnl.totals.grossProfit !== null) {
    grossProfitMarginPercent = calculatePercentageString(
      parseSignedMoneyToMinorUnits(curPnl.totals.grossProfit),
      curRevMinor
    );
  }
  if (grossProfitMarginPercent === null) {
    unavailableMetrics.push('grossProfitMarginPercent (requires COGS accounts and non-zero revenue)');
  }

  const debtToAssetRatioPercent = calculatePercentageString(curLiabMinor, curAssetsMinor);
  if (debtToAssetRatioPercent === null) {
    unavailableMetrics.push('debtToAssetRatioPercent (zero total assets)');
  }

  // Current ratio as 2-decimal multiple (assets * 100 / liabilities)
  const currentRatio =
    curCurrentLiabMinor > 0n
      ? minorUnitsToDecimalString((curCurrentAssetsMinor * 100n + curCurrentLiabMinor / 2n) / curCurrentLiabMinor)
      : null;
  if (currentRatio === null) {
    unavailableMetrics.push('currentRatio (zero current liabilities)');
  }

  const cashToLiabilitiesPercent = calculatePercentageString(curCashMinor, curLiabMinor);
  if (cashToLiabilitiesPercent === null) {
    unavailableMetrics.push('cashToLiabilitiesPercent (zero liabilities)');
  }

  let activeLoansPrincipalMinor = 0n;
  for (const liab of activeLiabilities) {
    activeLoansPrincipalMinor += decimal128ToMinorUnits(liab.outstandingPrincipal);
  }

  const pendingBillsMinor = parseMoneyToMinorUnits(expenseSummary.pendingTotal, { allowZero: true });
  const overdueBillsMinor = parseMoneyToMinorUnits(expenseSummary.overdueTotal, { allowZero: true });
  const supplierOutstandingMinor = parseMoneyToMinorUnits(
    supplierSummary.totals.totalOutstandingPayable,
    { allowZero: true }
  );

  const revenueComparison = computePeriodComparison(prevFy, prevRevMinor, curRevMinor);
  const expenseComparison = computePeriodComparison(prevFy, prevExpMinor, curExpMinor);
  const profitComparison = computePeriodComparison(prevFy, prevProfitMinor, curProfitMinor);

  const hasData = curPnl.dataAvailability.hasTransactions || cumulativeLedgerTxs.length > 0;

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    reportingPeriod: {
      financialYear: targetFy,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    financialYearComparison: {
      currentFinancialYear: targetFy,
      previousFinancialYear: prevFy,
      revenue: revenueComparison,
      expenses: expenseComparison,
      netProfit: profitComparison,
      previousYearTotalAssets: prevBs.assets.totalAssets,
      previousYearTotalLiabilities: prevBs.liabilities.totalLiabilities,
    },
    outstandingPayments: {
      pendingBillsTotal: expenseSummary.pendingTotal,
      overdueBillsTotal: expenseSummary.overdueTotal,
      unpaidBillsTotal: minorUnitsToDecimalString(pendingBillsMinor + overdueBillsMinor),
      supplierPayablesOutstanding: supplierSummary.totals.totalOutstandingPayable,
      activeLoansPrincipalOutstanding: minorUnitsToDecimalString(activeLoansPrincipalMinor),
      totalObligationsTracked: minorUnitsToDecimalString(
        pendingBillsMinor + overdueBillsMinor + supplierOutstandingMinor + activeLoansPrincipalMinor
      ),
    },
    healthIndicators: {
      netProfitMarginPercent,
      operatingProfitMarginPercent,
      grossProfitMarginPercent,
      debtToAssetRatioPercent,
      currentRatio,
      cashToLiabilitiesPercent,
      reconciliationStatus: fyDashboard.reconciliationHealth.status,
      unavailableMetrics,
    },
    charts: {
      monthlyRevenueAndExpenseTrend: buildChartPayload({
        metricName: 'monthly_revenue_and_expense_trend',
        chartType: 'line',
        period,
        labels: seriesMonths.map((m) => m.period),
        values: seriesMonths.map((m) => m.revenue),
        series: [
          { name: 'Revenue', values: seriesMonths.map((m) => m.revenue), unit: 'currency' },
          { name: 'Expenses', values: seriesMonths.map((m) => m.expenses), unit: 'currency' },
        ],
        unit: 'currency',
        currency: query.currency,
        comparison: revenueComparison,
        metadata: {
          source: 'LedgerTransactionModel',
          calculationMethod: 'Indian FY monthly revenue & expense account delta',
          accountingBasis: 'accrual_ledger',
          hasData,
        },
      }),
      monthlyProfitAndLossTrend: buildChartPayload({
        metricName: 'monthly_profit_and_loss_trend',
        chartType: 'area',
        period,
        labels: seriesMonths.map((m) => m.period),
        values: seriesMonths.map((m) => m.netProfit),
        unit: 'currency',
        currency: query.currency,
        comparison: profitComparison,
        metadata: {
          source: 'LedgerTransactionModel',
          calculationMethod: 'Revenue minus expenses per month (distinct from cash flow)',
          accountingBasis: 'accrual_ledger',
          hasData,
        },
      }),
      quarterlyPerformance: buildChartPayload({
        metricName: 'quarterly_financial_performance',
        chartType: 'bar',
        period,
        labels: fyDashboard.quarterlySeries.map((q) => q.period),
        values: fyDashboard.quarterlySeries.map((q) => q.netProfit),
        series: [
          {
            name: 'Revenue',
            values: fyDashboard.quarterlySeries.map((q) => q.revenue),
            unit: 'currency',
          },
          {
            name: 'Expenses',
            values: fyDashboard.quarterlySeries.map((q) => q.expenses),
            unit: 'currency',
          },
          {
            name: 'Net Profit',
            values: fyDashboard.quarterlySeries.map((q) => q.netProfit),
            unit: 'currency',
          },
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'LedgerTransactionModel',
          calculationMethod: 'Indian FY Q1 (Apr-Jun) through Q4 (Jan-Mar)',
          accountingBasis: 'accrual_ledger',
          hasData,
        },
      }),
      assetAndLiabilityTrend: buildChartPayload({
        metricName: 'asset_and_liability_trend',
        chartType: 'line',
        period,
        labels: assetLiabLabels,
        values: assetTrendValues,
        series: [
          { name: 'Total Assets', values: assetTrendValues, unit: 'currency' },
          { name: 'Total Liabilities', values: liabilityTrendValues, unit: 'currency' },
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'LedgerTransactionModel',
          calculationMethod: 'Cumulative month-end ledger balances for asset & liability accounts',
          accountingBasis: 'cumulative_balance_sheet',
          hasData,
        },
      }),
    },
  };
}

/**
 * Revenue Analytics: monthly/quarterly trends, source & category breakdowns, FY comparison, and pagination.
 */
export async function getRevenueAnalytics(
  businessId: string,
  query: RevenueAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const prevFy = getPreviousFinancialYear(targetFy);
  const prevBounds = parseFinancialYear(prevFy);

  const filter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    status: 'posted',
    revenueDate: { $gte: period.fromDate, $lte: period.toDate },
  };
  const prevFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    status: 'posted',
    revenueDate: { $gte: prevBounds.startDate, $lte: prevBounds.endDate },
  };

  if (query.revenueCategory) {
    filter.category = query.revenueCategory;
    prevFilter.category = query.revenueCategory;
  }

  const [baseSummary, currentRecords, prevRecords] = await Promise.all([
    !query.revenueCategory
      ? getRevenueSummary(businessId, {
          currency: query.currency,
          groupBy: 'month',
          fromDate: period.fromDate,
          toDate: period.toDate,
        })
      : Promise.resolve(null),
    RevenueRecordModel.find(filter).sort({ revenueDate: -1 }),
    RevenueRecordModel.find(prevFilter).select('amount'),
  ]);

  let currentTotalMinor = 0n;
  const monthBuckets = new Map<string, bigint>(period.monthKeys.map((k) => [k, 0n]));
  const quarterBuckets = new Map<FinancialYearQuarter, bigint>(
    FY_QUARTERS.map((q) => [q, 0n])
  );
  const sourceBuckets = new Map<string, bigint>();
  const categoryBuckets = new Map<string, bigint>();

  for (const rec of currentRecords) {
    const amt = decimal128ToMinorUnits(rec.amount);
    currentTotalMinor += amt;

    const mKey = `${rec.revenueDate.getUTCFullYear()}-${String(
      rec.revenueDate.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    if (monthBuckets.has(mKey)) {
      monthBuckets.set(mKey, (monthBuckets.get(mKey) ?? 0n) + amt);
    }
    const qKey = getFinancialYearQuarterForDate(rec.revenueDate);
    quarterBuckets.set(qKey, (quarterBuckets.get(qKey) ?? 0n) + amt);
    sourceBuckets.set(rec.source, (sourceBuckets.get(rec.source) ?? 0n) + amt);
    categoryBuckets.set(rec.category, (categoryBuckets.get(rec.category) ?? 0n) + amt);
  }

  let prevTotalMinor = 0n;
  for (const r of prevRecords) {
    prevTotalMinor += decimal128ToMinorUnits(r.amount);
  }

  const comparison = computePeriodComparison(prevFy, prevTotalMinor, currentTotalMinor);
  const hasData = currentRecords.length > 0;
  const paginatedRecords = paginateArray(
    currentRecords.map(toRevenueRecordDto),
    query.page,
    query.limit
  );

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    accountingNote:
      'Represents posted RevenueRecord entries (recognized revenue), strictly distinct from cash inflows.',
    summary: {
      totalRevenue: baseSummary ? baseSummary.totalRevenue : minorUnitsToDecimalString(currentTotalMinor),
      recordCount: currentRecords.length,
      comparison,
    },
    charts: {
      monthlyTrend: buildChartPayload({
        metricName: 'monthly_revenue_trend',
        chartType: 'line',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) => minorUnitsToDecimalString(monthBuckets.get(k) ?? 0n)),
        unit: 'currency',
        currency: query.currency,
        comparison,
        metadata: {
          source: 'RevenueRecordModel (reusing getRevenueSummary)',
          calculationMethod: 'Posted revenue records aggregated by UTC month',
          accountingBasis: 'accrual_revenue_register',
          hasData,
        },
      }),
      quarterlyTrend: buildChartPayload({
        metricName: 'quarterly_revenue_trend',
        chartType: 'bar',
        period,
        labels: FY_QUARTERS.map((q) => `${targetFy}-${q}`),
        values: FY_QUARTERS.map((q) => minorUnitsToDecimalString(quarterBuckets.get(q) ?? 0n)),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'RevenueRecordModel',
          calculationMethod: 'Indian FY Q1-Q4 aggregation',
          accountingBasis: 'accrual_revenue_register',
          hasData,
        },
      }),
      sourceBreakdown: buildChartPayload({
        metricName: 'revenue_by_source',
        chartType: 'donut',
        period,
        labels: Array.from(sourceBuckets.keys()),
        values: Array.from(sourceBuckets.values()).map(minorUnitsToDecimalString),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'RevenueRecordModel',
          calculationMethod: 'Grouped by revenue source',
          hasData,
        },
      }),
      categoryBreakdown: buildChartPayload({
        metricName: 'revenue_by_category',
        chartType: 'pie',
        period,
        labels: Array.from(categoryBuckets.keys()),
        values: Array.from(categoryBuckets.values()).map(minorUnitsToDecimalString),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'RevenueRecordModel',
          calculationMethod: 'Grouped by revenue category',
          hasData,
        },
      }),
    },
    records: paginatedRecords,
  };
}

/**
 * Expense Analytics: monthly/quarterly trends, category & payment-status breakdowns, FY comparison, and pagination.
 */
export async function getExpenseAnalytics(
  businessId: string,
  query: ExpenseAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const prevFy = getPreviousFinancialYear(targetFy);
  const prevBounds = parseFinancialYear(prevFy);

  const filter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    paymentStatus: { $ne: 'cancelled' },
    expenseDate: { $gte: period.fromDate, $lte: period.toDate },
  };
  const prevFilter: Record<string, unknown> = {
    businessId,
    currency: query.currency,
    paymentStatus: { $ne: 'cancelled' },
    expenseDate: { $gte: prevBounds.startDate, $lte: prevBounds.endDate },
  };

  if (query.expenseCategory) {
    filter.category = query.expenseCategory;
    prevFilter.category = query.expenseCategory;
  }

  const [baseSummary, currentRecords, prevRecords] = await Promise.all([
    !query.expenseCategory
      ? getExpenseSummary(businessId, {
          currency: query.currency,
          groupBy: 'month',
          fromDate: period.fromDate,
          toDate: period.toDate,
        })
      : Promise.resolve(null),
    ExpenseRecordModel.find(filter).sort({ expenseDate: -1 }),
    ExpenseRecordModel.find(prevFilter).select('amount'),
  ]);

  let currentTotalMinor = 0n;
  let paidMinor = 0n;
  let pendingMinor = 0n;
  let overdueMinor = 0n;
  let recurringCount = 0;

  const monthBuckets = new Map<string, bigint>(period.monthKeys.map((k) => [k, 0n]));
  const quarterBuckets = new Map<FinancialYearQuarter, bigint>(
    FY_QUARTERS.map((q) => [q, 0n])
  );
  const categoryBuckets = new Map<string, bigint>();
  const now = Date.now();

  for (const rec of currentRecords) {
    const amt = decimal128ToMinorUnits(rec.amount);
    currentTotalMinor += amt;
    if (rec.isRecurring) recurringCount += 1;

    const effStatus =
      rec.paymentStatus === 'pending' && rec.dueDate && rec.dueDate.getTime() < now
        ? 'overdue'
        : rec.paymentStatus;
    if (effStatus === 'paid') paidMinor += amt;
    else if (effStatus === 'overdue') overdueMinor += amt;
    else if (effStatus === 'pending') pendingMinor += amt;

    const mKey = `${rec.expenseDate.getUTCFullYear()}-${String(
      rec.expenseDate.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    if (monthBuckets.has(mKey)) {
      monthBuckets.set(mKey, (monthBuckets.get(mKey) ?? 0n) + amt);
    }
    const qKey = getFinancialYearQuarterForDate(rec.expenseDate);
    quarterBuckets.set(qKey, (quarterBuckets.get(qKey) ?? 0n) + amt);
    categoryBuckets.set(rec.category, (categoryBuckets.get(rec.category) ?? 0n) + amt);
  }

  let prevTotalMinor = 0n;
  for (const r of prevRecords) {
    prevTotalMinor += decimal128ToMinorUnits(r.amount);
  }

  const comparison = computePeriodComparison(prevFy, prevTotalMinor, currentTotalMinor);
  const hasData = currentRecords.length > 0;
  const paginatedRecords = paginateArray(
    currentRecords.map(toExpenseRecordDto),
    query.page,
    query.limit
  );

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    accountingNote:
      'Represents ExpenseRecord entries (incurred expenses including pending/overdue payables), distinct from cash outflows.',
    summary: {
      totalExpenses: baseSummary
        ? baseSummary.totalExpenses
        : minorUnitsToDecimalString(currentTotalMinor),
      paidTotal: baseSummary ? baseSummary.paidTotal : minorUnitsToDecimalString(paidMinor),
      pendingTotal: baseSummary ? baseSummary.pendingTotal : minorUnitsToDecimalString(pendingMinor),
      overdueTotal: baseSummary ? baseSummary.overdueTotal : minorUnitsToDecimalString(overdueMinor),
      recurringCount: baseSummary ? baseSummary.recurringCount : recurringCount,
      recordCount: currentRecords.length,
      comparison,
    },
    charts: {
      monthlyTrend: buildChartPayload({
        metricName: 'monthly_expense_trend',
        chartType: 'line',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) => minorUnitsToDecimalString(monthBuckets.get(k) ?? 0n)),
        unit: 'currency',
        currency: query.currency,
        comparison,
        metadata: {
          source: 'ExpenseRecordModel (reusing getExpenseSummary)',
          calculationMethod: 'Non-cancelled expenses aggregated by UTC month',
          accountingBasis: 'expense_register',
          hasData,
        },
      }),
      quarterlyTrend: buildChartPayload({
        metricName: 'quarterly_expense_trend',
        chartType: 'bar',
        period,
        labels: FY_QUARTERS.map((q) => `${targetFy}-${q}`),
        values: FY_QUARTERS.map((q) => minorUnitsToDecimalString(quarterBuckets.get(q) ?? 0n)),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'ExpenseRecordModel',
          calculationMethod: 'Indian FY Q1-Q4 aggregation',
          hasData,
        },
      }),
      categoryBreakdown: buildChartPayload({
        metricName: 'expenses_by_category',
        chartType: 'donut',
        period,
        labels: Array.from(categoryBuckets.keys()),
        values: Array.from(categoryBuckets.values()).map(minorUnitsToDecimalString),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'ExpenseRecordModel',
          calculationMethod: 'Grouped by expense category',
          hasData,
        },
      }),
      paymentStatusBreakdown: buildChartPayload({
        metricName: 'expenses_by_payment_status',
        chartType: 'pie',
        period,
        labels: ['paid', 'pending', 'overdue'],
        values: [
          minorUnitsToDecimalString(paidMinor),
          minorUnitsToDecimalString(pendingMinor),
          minorUnitsToDecimalString(overdueMinor),
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'ExpenseRecordModel',
          calculationMethod: 'Classified by effective payment status against current timestamp',
          hasData,
        },
      }),
    },
    records: paginatedRecords,
  };
}

/**
 * Cash Flow Analytics: monthly/quarterly inflows & outflows, operating/investing/financing breakdown,
 * opening/closing cash reconciliation.
 */
export async function getCashFlowAnalytics(
  businessId: string,
  query: CashFlowAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const prevFy = getPreviousFinancialYear(targetFy);
  const stmtArgs = buildPeriodArgsForStatements(period, query.currency);

  const [cashFlowStmt, prevCashFlowStmt, cashAccounts, periodTxs] = await Promise.all([
    getCashFlowStatement(businessId, stmtArgs),
    getCashFlowStatement(businessId, { financialYear: prevFy, currency: query.currency }),
    FinancialAccountModel.find({
      businessId,
      currency: query.currency,
      isCashEquivalent: true,
    }).select('_id'),
    LedgerTransactionModel.find({
      businessId,
      currency: query.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $gte: period.fromDate, $lte: period.toDate },
    })
      .sort({ transactionDate: 1 })
      .select('transactionDate lines'),
  ]);

  const cashAccountIds = new Set(cashAccounts.map((a) => a._id.toString()));
  const monthBuckets = new Map<string, { inMinor: bigint; outMinor: bigint }>(
    period.monthKeys.map((k) => [k, { inMinor: 0n, outMinor: 0n }])
  );
  const quarterBuckets = new Map<FinancialYearQuarter, { inMinor: bigint; outMinor: bigint }>(
    FY_QUARTERS.map((q) => [q, { inMinor: 0n, outMinor: 0n }])
  );

  for (const tx of periodTxs) {
    let delta = 0n;
    for (const line of tx.lines) {
      if (cashAccountIds.has(line.accountId.toString())) {
        const amt = decimal128ToMinorUnits(line.amount);
        delta += line.side === 'debit' ? amt : -amt;
      }
    }
    if (delta === 0n) continue;

    const mKey = `${tx.transactionDate.getUTCFullYear()}-${String(
      tx.transactionDate.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    const qKey = getFinancialYearQuarterForDate(tx.transactionDate);
    const mBucket = monthBuckets.get(mKey);
    const qBucket = quarterBuckets.get(qKey);

    if (delta > 0n) {
      if (mBucket) mBucket.inMinor += delta;
      if (qBucket) qBucket.inMinor += delta;
    } else {
      if (mBucket) mBucket.outMinor += -delta;
      if (qBucket) qBucket.outMinor += -delta;
    }
  }

  const curNetCashMinor = parseSignedMoneyToMinorUnits(cashFlowStmt.netChangeInCash);
  const prevNetCashMinor = parseSignedMoneyToMinorUnits(prevCashFlowStmt.netChangeInCash);
  const comparison = computePeriodComparison(prevFy, prevNetCashMinor, curNetCashMinor);
  const hasData = periodTxs.length > 0;

  return {
    businessId,
    currency: query.currency,
    calculatedAt: new Date().toISOString(),
    accountingNote:
      'Cash flow reflects actual movements on cash/bank equivalent accounts and is strictly separate from accrual net profit.',
    summary: {
      openingCashBalance: cashFlowStmt.openingCashBalance,
      closingCashBalance: cashFlowStmt.closingCashBalance,
      netChangeInCash: cashFlowStmt.netChangeInCash,
      reconciliation: cashFlowStmt.reconciliation,
      activities: cashFlowStmt.activities,
      comparison,
    },
    charts: {
      monthlyCashInflowVsOutflow: buildChartPayload({
        metricName: 'monthly_cash_flow',
        chartType: 'bar',
        period,
        labels: period.monthKeys,
        values: period.monthKeys.map((k) => {
          const b = monthBuckets.get(k)!;
          return minorUnitsToDecimalString(b.inMinor - b.outMinor);
        }),
        series: [
          {
            name: 'Cash Inflows',
            values: period.monthKeys.map((k) => minorUnitsToDecimalString(monthBuckets.get(k)!.inMinor)),
            unit: 'currency',
          },
          {
            name: 'Cash Outflows',
            values: period.monthKeys.map((k) => minorUnitsToDecimalString(monthBuckets.get(k)!.outMinor)),
            unit: 'currency',
          },
          {
            name: 'Net Cash Flow',
            values: period.monthKeys.map((k) => {
              const b = monthBuckets.get(k)!;
              return minorUnitsToDecimalString(b.inMinor - b.outMinor);
            }),
            unit: 'currency',
          },
        ],
        unit: 'currency',
        currency: query.currency,
        comparison,
        metadata: {
          source: 'LedgerTransactionModel / getCashFlowStatement',
          calculationMethod: 'Cash-equivalent account net deltas grouped by month',
          accountingBasis: 'cash_equivalent_movements',
          hasData,
        },
      }),
      quarterlyCashFlow: buildChartPayload({
        metricName: 'quarterly_cash_flow',
        chartType: 'bar',
        period,
        labels: FY_QUARTERS.map((q) => `${targetFy}-${q}`),
        values: FY_QUARTERS.map((q) => {
          const b = quarterBuckets.get(q)!;
          return minorUnitsToDecimalString(b.inMinor - b.outMinor);
        }),
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'LedgerTransactionModel',
          calculationMethod: 'Indian FY Q1-Q4 net cash movement',
          accountingBasis: 'cash_equivalent_movements',
          hasData,
        },
      }),
      activityBreakdown: buildChartPayload({
        metricName: 'cash_flow_by_activity',
        chartType: 'bar',
        period,
        labels: ['operating', 'investing', 'financing'],
        values: [
          cashFlowStmt.activities.operating.netCashFlow,
          cashFlowStmt.activities.investing.netCashFlow,
          cashFlowStmt.activities.financing.netCashFlow,
        ],
        unit: 'currency',
        currency: query.currency,
        metadata: {
          source: 'getCashFlowStatement',
          calculationMethod: 'Classified into Operating, Investing, and Financing cash flows',
          accountingBasis: 'cash_equivalent_movements',
          hasData,
        },
      }),
    },
  };
}
