import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import { BusinessModel } from '../models';
import { buildChartPayload, resolveBiPeriod } from '../utils/chart-response.util';
import {
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { calculatePercentageString } from '../utils/phase7-math.util';
import { PerformanceAnalyticsQueryInput } from '../validators/phase8-analytics.validators';
import { getCashFlowStatement, getProfitAndLossStatement } from './financial-statements.service';
import { getOperationsAnalytics, getProductionAnalytics, getProjectsAnalytics } from './bi-industrial-analytics.service';

async function assertBusinessActive(businessId: string): Promise<void> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
}

function buildStmtArgs(resolved: ReturnType<typeof resolveBiPeriod>, currency: CurrencyCode) {
  if (resolved.financialYear && resolved.quarter) {
    return { financialYear: resolved.financialYear, quarter: resolved.quarter, currency };
  }
  if (resolved.financialYear && !resolved.month && resolved.monthKeys.length === 12) {
    return { financialYear: resolved.financialYear, currency };
  }
  return { fromDate: resolved.fromDate, toDate: resolved.toDate, currency };
}

/**
 * Cross-domain Business Performance Scorecard composing Financial P&L + Cash Flow,
 * Projects, Work Orders, Machinery, and Production analytics for any reporting period.
 */
export async function getBusinessPerformanceAnalytics(
  businessId: string,
  query: PerformanceAnalyticsQueryInput
) {
  await assertBusinessActive(businessId);
  const period = resolveBiPeriod(query);
  const stmtArgs = buildStmtArgs(period, query.currency);

  const [pnl, cashFlow, operations, production, projects] = await Promise.all([
    getProfitAndLossStatement(businessId, stmtArgs),
    getCashFlowStatement(businessId, stmtArgs),
    getOperationsAnalytics(businessId, {
      ...query,
      projectId: query.projectId,
    }),
    getProductionAnalytics(businessId, {
      ...query,
      projectId: query.projectId,
    }),
    getProjectsAnalytics(businessId, {
      ...query,
      projectId: query.projectId,
    }),
  ]);

  const revMinor = parseMoneyToMinorUnits(pnl.totals.totalRevenue, { allowZero: true });
  const netProfitMinor = parseSignedMoneyToMinorUnits(pnl.totals.netProfit);
  const netProfitMarginPercent = calculatePercentageString(netProfitMinor, revMinor);

  const unavailableMetrics = Array.from(
    new Set([
      ...pnl.dataAvailability.unavailableFields,
      ...operations.summary.unavailableMetrics,
      ...production.summary.unavailableMetrics,
      ...(netProfitMarginPercent === null
        ? ['netProfitMarginPercent (zero revenue in reporting period)']
        : []),
    ])
  );

  const calculatedMetrics: string[] = [
    'financial.totalRevenue',
    'financial.totalExpenses',
    'financial.netProfit',
    'financial.netCashFlow',
    'workOrders.totalWorkOrders',
    'projects.totalProjects',
    'machinery.totalDowntimeMinutes',
    'machinery.totalMaintenanceCost',
  ];
  if (netProfitMarginPercent !== null) calculatedMetrics.push('financial.netProfitMarginPercent');
  if (operations.summary.workOrderCompletionRatePercent !== null) {
    calculatedMetrics.push('workOrders.completionRatePercent');
  }
  if (production.summary.overallYieldPercent !== null) {
    calculatedMetrics.push('production.yieldPercent');
  }
  if (projects.summary.overallUtilizationPercent !== null) {
    calculatedMetrics.push('projects.budgetUtilizationPercent');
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
    scorecard: {
      financial: {
        totalRevenue: pnl.totals.totalRevenue,
        totalExpenses: pnl.totals.totalExpenses,
        grossProfit: pnl.totals.grossProfit,
        netProfit: pnl.totals.netProfit,
        netProfitMarginPercent,
        netCashFlow: cashFlow.netChangeInCash,
        closingCashBalance: cashFlow.closingCashBalance,
      },
      workOrders: {
        totalWorkOrders: operations.summary.totalWorkOrders,
        completedWorkOrders: operations.summary.completedWorkOrders,
        overdueWorkOrders: operations.summary.overdueWorkOrders,
        completionRatePercent: operations.summary.workOrderCompletionRatePercent,
        totalActualCost: operations.summary.totalWorkOrderCost,
      },
      production: {
        totalBatches: production.summary.totalBatches,
        completedBatchesCount: production.summary.completedBatchesCount,
        totalPlannedQuantity: production.summary.totalPlannedQuantity,
        totalActualOutputQuantity: production.summary.totalActualOutputQuantity,
        totalGoodOutputQuantity: production.summary.totalGoodOutputQuantity,
        yieldPercent: production.summary.overallYieldPercent,
        planAchievementPercent: production.summary.overallPlanAchievementPercent,
        scrapRatePercent: production.summary.overallScrapRatePercent,
      },
      projects: {
        totalProjects: projects.summary.totalProjects,
        statusBreakdown: projects.summary.statusBreakdown,
        overdueProjectsCount: projects.summary.overdueProjectsCount,
        totalBudgetAmount: projects.summary.totalBudgetAmount,
        totalActualCost: projects.summary.totalActualCost,
        budgetUtilizationPercent: projects.summary.overallUtilizationPercent,
      },
      machinery: {
        totalEquipment: operations.summary.totalEquipment,
        assignedEquipment: operations.summary.assignedEquipment,
        totalDowntimeMinutes: operations.summary.totalDowntimeMinutes,
        totalMaintenanceCost: operations.summary.totalMaintenanceCost,
      },
    },
    charts: {
      operationalAndMaintenanceCostTrend: operations.charts.operationalCostTrend,
      plannedVsActualProduction: buildChartPayload({
        metricName: 'planned_vs_actual_production_summary',
        chartType: 'bar',
        period,
        labels: ['Planned', 'Actual Output', 'Good Output'],
        values: [
          production.summary.totalPlannedQuantity,
          production.summary.totalActualOutputQuantity,
          production.summary.totalGoodOutputQuantity,
        ],
        unit: 'quantity',
        metadata: {
          source: 'getProductionAnalytics',
          calculationMethod: 'Aggregate planned, actual, and good production output in period',
          hasData: production.summary.totalBatches > 0,
        },
      }),
    },
    dataAvailability: {
      calculatedMetrics,
      unavailableMetrics,
    },
  };
}
