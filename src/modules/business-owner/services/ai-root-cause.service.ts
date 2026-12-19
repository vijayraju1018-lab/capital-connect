import { AuthenticatedUser } from '../../../core/types';
import { logger } from '../../../core/utils';
import { env } from '../../../config';
import {
  AiNarrativeStructuredResponse,
  buildBoundedAiContextJson,
  parseAndValidateAiNarrativeResponse,
} from '../ai/ai-safety.util';
import { MasterAiAgentAdapter } from '../ai/master-ai-agent.interface';
import {
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import {
  AiInsightsQueryInput,
  AiRootCauseRequestInput,
  RootCauseCategory,
} from '../validators/phase9-ai.validators';
import { buildBusinessAiContext, BusinessAiContextSnapshot } from './ai-context.service';
import { recordAuditEvent } from './audit-log.service';

export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical';
export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface RootCauseFindingDto {
  issueCode: string;
  category: RootCauseCategory;
  title: string;
  severity: FindingSeverity;
  supportingMetrics: Record<string, string | number | null>;
  reportingPeriod: BusinessAiContextSnapshot['reportingPeriod'];
  evidenceSources: string[];
  possibleContributingFactors: string[];
  observedMovements?: string[];
  missingInformation?: string[];
  confidenceLevel: ConfidenceLevel;
  confidenceReason: string;
  recommendedNextSteps: string[];
  causationDisclaimer: string;
}

export interface BusinessRecommendationDto {
  recommendationId: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  domain: string;
  title: string;
  action: string;
  evidenceSummary: string;
  evidenceSources: string[];
  relatedIssueCode: string;
}

const CAUSATION_DISCLAIMER =
  'Observed metric correlations and threshold breaches do not prove direct causation without operational verification.';
const OUTCOME_DISCLAIMER =
  'Recommendations are operational reviews derived from historical records and do not guarantee profits, returns, or specific business outcomes.';

type CategoryComparison =
  NonNullable<BusinessAiContextSnapshot['financials']>['expenseCategoryComparisons'][number];

function categoryMovementEvidence(
  comparisons: readonly CategoryComparison[],
  direction?: 'increase' | 'decrease'
): string[] {
  return comparisons
    .filter((comparison) => {
      if (!comparison.isAvailable || comparison.absoluteChange === null) return false;
      const change = parseSignedMoneyToMinorUnits(comparison.absoluteChange);
      return change !== 0n && (!direction || (direction === 'increase' ? change > 0n : change < 0n));
    })
    .sort((left, right) => {
      const leftChange = parseSignedMoneyToMinorUnits(left.absoluteChange!);
      const rightChange = parseSignedMoneyToMinorUnits(right.absoluteChange!);
      const leftMagnitude = leftChange < 0n ? -leftChange : leftChange;
      const rightMagnitude = rightChange < 0n ? -rightChange : rightChange;
      return leftMagnitude === rightMagnitude ? 0 : leftMagnitude > rightMagnitude ? -1 : 1;
    })
    .slice(0, 3)
    .map(
      (comparison) =>
        `${comparison.category}: ${comparison.previousTotal} to ${comparison.currentTotal} ` +
        `(${comparison.absoluteChange}; ${comparison.percentageChange === null ? 'percentage unavailable' : `${comparison.percentageChange}%`})`
    );
}

function evaluateRootCauseRules(
  ctx: BusinessAiContextSnapshot,
  focusFilter?: Set<RootCauseCategory>
): RootCauseFindingDto[] {
  const findings: RootCauseFindingDto[] = [];
  const shouldCheck = (cat: RootCauseCategory) => !focusFilter || focusFilter.has(cat);

  const fin = ctx.financials;
  const inv = ctx.inventory;
  const ops = ctx.operations;
  const prod = ctx.production;
  const proj = ctx.projects;

  if (fin) {
    const periodComparison = fin.financialPeriodComparison;
    const comparisonAvailable =
      periodComparison.dataAvailability.selectedPeriodComplete &&
      periodComparison.dataAvailability.selectedPeriodHasTransactions &&
      periodComparison.dataAvailability.comparisonPeriodComplete &&
      periodComparison.dataAvailability.comparisonPeriodHasTransactions;

    const revenue = periodComparison.revenue;
    const revenueChange = parseSignedMoneyToMinorUnits(revenue.absoluteChange);
    if (comparisonAvailable && revenueChange !== 0n) {
      const isIncrease = revenueChange > 0n;
      const categoryMovements = categoryMovementEvidence(
        fin.revenueCategoryComparisons,
        isIncrease ? 'increase' : 'decrease'
      );
      const category = isIncrease ? 'revenue_increase' : 'revenue_decline';
      if (shouldCheck(category)) {
        findings.push({
          issueCode: isIncrease ? 'RC_REVENUE_INCREASE' : 'RC_REVENUE_DECLINE',
          category,
          title: `Revenue ${isIncrease ? 'increased' : 'decreased'} from ${revenue.previousTotal} to ${revenue.currentTotal} (${ctx.currency}) compared with ${revenue.comparisonPeriod}`,
          severity: isIncrease ? 'low' : 'medium',
          supportingMetrics: {
            currentRevenue: revenue.currentTotal,
            previousRevenue: revenue.previousTotal,
            absoluteChange: revenue.absoluteChange,
            percentageChange: revenue.percentageChange,
            categoryMovements: categoryMovements.length ? categoryMovements.join('; ') : null,
          },
          reportingPeriod: ctx.reportingPeriod,
          evidenceSources: [
            'Profit & Loss Statement (posted ledger entries)',
            'Revenue Analytics (RevenueRecordModel category comparison)',
          ],
          possibleContributingFactors: [],
          observedMovements: categoryMovements,
          confidenceLevel: 'high',
          confidenceReason: 'Current and comparison periods contain complete posted ledger totals.',
          recommendedNextSteps: [
            'Review the cited revenue category movements and source records; the data does not establish a causal driver.',
          ],
          causationDisclaimer: CAUSATION_DISCLAIMER,
        });
      }
    }

    const expenses = periodComparison.expenses;
    const expenseChange = parseSignedMoneyToMinorUnits(expenses.absoluteChange);
    if (comparisonAvailable && expenseChange > 0n && shouldCheck('expense_increase')) {
      const categoryMovements = categoryMovementEvidence(
        fin.expenseCategoryComparisons,
        'increase'
      );
      findings.push({
        issueCode: 'RC_EXPENSE_INCREASE',
        category: 'expense_increase',
        title: `Expenses increased from ${expenses.previousTotal} to ${expenses.currentTotal} (${ctx.currency}) compared with ${expenses.comparisonPeriod}`,
        severity: 'medium',
        supportingMetrics: {
          currentExpenses: expenses.currentTotal,
          previousExpenses: expenses.previousTotal,
          absoluteChange: expenses.absoluteChange,
          percentageChange: expenses.percentageChange,
          categoryMovements: categoryMovements.length ? categoryMovements.join('; ') : null,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: [
          'Profit & Loss Statement (posted ledger entries)',
          'Expense Analytics (ExpenseRecordModel category comparison)',
        ],
        possibleContributingFactors: [],
        observedMovements: categoryMovements,
        confidenceLevel: 'high',
        confidenceReason: 'Current and comparison periods contain complete posted ledger totals.',
        recommendedNextSteps: [
          'Review the cited expense category movements and source records; the data does not establish a causal driver.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }

    if (shouldCheck('expense_category_change')) {
      const categoryMovements = categoryMovementEvidence(fin.expenseCategoryComparisons);
      if (categoryMovements.length) {
        findings.push({
          issueCode: 'RC_EXPENSE_CATEGORY_CHANGE',
          category: 'expense_category_change',
          title: `Largest expense category movements compared with ${periodComparison.comparisonPeriod}`,
          severity: 'low',
          supportingMetrics: { categoryMovements: categoryMovements.join('; ') },
          reportingPeriod: ctx.reportingPeriod,
          evidenceSources: ['Expense Analytics (ExpenseRecordModel category comparison)'],
          possibleContributingFactors: [],
          observedMovements: categoryMovements,
          confidenceLevel: 'high',
          confidenceReason: 'Both selected and comparison periods have expense register records.',
          recommendedNextSteps: [
            'Review the listed category amounts and underlying expense records; no materiality cutoff is applied.',
          ],
          causationDisclaimer: CAUSATION_DISCLAIMER,
        });
      }
    }

    const profit = periodComparison.netProfit;
    const previousProfitMinor = parseSignedMoneyToMinorUnits(profit.previousTotal);
    const currentProfitMinor = parseSignedMoneyToMinorUnits(profit.currentTotal);
    if (
      comparisonAvailable &&
      (currentProfitMinor < 0n || currentProfitMinor < previousProfitMinor) &&
      shouldCheck('profit_reduction')
    ) {
      const movements = [
        `Revenue: ${periodComparison.revenue.previousTotal} to ${periodComparison.revenue.currentTotal}`,
        `Expenses: ${periodComparison.expenses.previousTotal} to ${periodComparison.expenses.currentTotal}`,
      ];
      findings.push({
        issueCode: 'RC_PROFIT_REDUCTION',
        category: 'profit_reduction',
        title:
          currentProfitMinor < 0n
            ? `Net loss recorded at ${profit.currentTotal} (${ctx.currency})`
            : `Net profit decreased from ${profit.previousTotal} to ${profit.currentTotal} (${ctx.currency})`,
        severity: currentProfitMinor < 0n ? 'critical' : 'high',
        supportingMetrics: {
          currentNetProfit: profit.currentTotal,
          previousNetProfit: profit.previousTotal,
          absoluteChange: profit.absoluteChange,
          percentageChange: profit.percentageChange,
          revenueCurrent: periodComparison.revenue.currentTotal,
          revenuePrevious: periodComparison.revenue.previousTotal,
          expensesCurrent: periodComparison.expenses.currentTotal,
          expensesPrevious: periodComparison.expenses.previousTotal,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Profit & Loss Statement (posted ledger entries)'],
        possibleContributingFactors: [],
        observedMovements: movements,
        confidenceLevel: 'high',
        confidenceReason: 'Current and comparison periods contain complete posted ledger totals.',
        recommendedNextSteps: [
          'Review revenue and expense movements alongside the statement detail; these movements do not establish causation.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }

    if (comparisonAvailable && shouldCheck('profit_margin_change')) {
      const marginComparisons = periodComparison.marginComparison;
      const changedMargins = Object.entries(marginComparisons)
        .filter(([, comparison]) => {
          if (comparison.current === null || comparison.previous === null) return false;
          return (
            parseSignedMoneyToMinorUnits(comparison.current) !==
            parseSignedMoneyToMinorUnits(comparison.previous)
          );
        })
        .map(
          ([name, comparison]) =>
            `${name}: ${comparison.previous}% to ${comparison.current}%`
        );
      if (changedMargins.length) {
        findings.push({
          issueCode: 'RC_PROFIT_MARGIN_CHANGE',
          category: 'profit_margin_change',
          title: `Profit margin changed compared with ${periodComparison.comparisonPeriod}`,
          severity: 'medium',
          supportingMetrics: { marginComparisons: changedMargins.join('; ') },
          reportingPeriod: ctx.reportingPeriod,
          evidenceSources: ['Profit & Loss Statement (posted ledger entries)'],
          possibleContributingFactors: [],
          observedMovements: changedMargins,
          confidenceLevel: 'high',
          confidenceReason: 'Margin percentages are calculated from complete current and comparison P&L values.',
          recommendedNextSteps: [
            'Review the cited revenue, expense, and profit totals before attributing the margin movement to a cause.',
          ],
          causationDisclaimer: CAUSATION_DISCLAIMER,
        });
      }
    }

    const workingCapitalMinor = parseSignedMoneyToMinorUnits(
      fin.healthIndicators.workingCapital
    );
    if (fin.hasFinancialData && workingCapitalMinor < 0n && shouldCheck('working_capital_pressure')) {
      findings.push({
        issueCode: 'RC_WORKING_CAPITAL_PRESSURE',
        category: 'working_capital_pressure',
        title: `Working capital is negative at ${fin.healthIndicators.workingCapital} (${ctx.currency})`,
        severity: 'high',
        supportingMetrics: {
          workingCapital: fin.healthIndicators.workingCapital,
          currentRatio: fin.healthIndicators.currentRatio,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Balance Sheet (posted ledger entries)'],
        possibleContributingFactors: [],
        observedMovements: [
          'The reported current liabilities exceed reported current assets by the working-capital deficit.',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Working capital is calculated as current assets less current liabilities.',
        recommendedNextSteps: [
          'Review the current-asset and current-liability account balances and their due dates.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }

    const netCfMinor = parseSignedMoneyToMinorUnits(fin.kpis.netCashFlow);
    if (fin.hasFinancialData && netCfMinor < 0n && shouldCheck('cash_flow_pressure')) {
      const activityMovements = Object.entries(fin.cashFlowActivities)
        .filter(([, activity]) => parseSignedMoneyToMinorUnits(activity.netCashFlow) < 0n)
        .map(([activity, value]) => `${activity} cash flow: ${value.netCashFlow}`);
      findings.push({
        issueCode: 'RC_CASH_FLOW_PRESSURE',
        category: 'cash_flow_pressure',
        title: `Net cash outflow of ${fin.kpis.netCashFlow} (${ctx.currency}) in the selected reporting period`,
        severity: 'medium',
        supportingMetrics: {
          closingCashBalance: fin.kpis.cashBalance,
          netCashFlow: fin.kpis.netCashFlow,
          netProfit: fin.kpis.netProfit,
          operatingCashFlow: fin.cashFlowActivities.operating.netCashFlow,
          investingCashFlow: fin.cashFlowActivities.investing.netCashFlow,
          financingCashFlow: fin.cashFlowActivities.financing.netCashFlow,
          unclassifiedCashFlow: fin.cashFlowActivities.unclassified.netCashFlow,
          previousPeriodNetCashFlow: fin.cashFlowComparison?.previousTotal ?? null,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Cash Flow Statement (cash-equivalent ledger movements)'],
        possibleContributingFactors: [],
        observedMovements: activityMovements,
        confidenceLevel: 'high',
        confidenceReason: 'Cash flow is calculated separately from accrual profit using cash-equivalent ledger movements.',
        recommendedNextSteps: [
          'Review the activity-level inflows and outflows and reconcile them to the cash-equivalent ledger.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 5. Inventory Shortages
  if (inv && shouldCheck('inventory_shortage') && inv.summary.lowStockAlertCount > 0) {
    findings.push({
      issueCode: 'RC_INVENTORY_SHORTAGE',
      category: 'inventory_shortage',
      title: `${inv.summary.lowStockAlertCount} active inventory item(s) are at or below minimum stock thresholds`,
      severity: inv.lowStockItems.some((i) => i.availableQuantity === '0.000') ? 'high' : 'medium',
      supportingMetrics: {
        lowStockAlertCount: inv.summary.lowStockAlertCount,
        sampleItems: inv.lowStockItems.slice(0, 3).map((i) => i.itemCode).join(', '),
      },
      reportingPeriod: ctx.reportingPeriod,
      evidenceSources: ['Inventory Low-Stock Alerts Report (InventoryItemModel)'],
      possibleContributingFactors: [
        'Outbound work order or production consumption outpaced recent goods receipts',
        'Reorder points or purchase order lead times need adjustment',
      ],
      confidenceLevel: 'high',
      confidenceReason: 'Evaluated against exact InventoryItem availableQuantity <= minimumStockQuantity.',
      recommendedNextSteps: [
        'Review items in /inventory/reports/low-stock and check open Purchase Orders.',
        'Coordinate supplier replenishment for zero-stock critical raw materials or consumables.',
      ],
      causationDisclaimer: CAUSATION_DISCLAIMER,
    });
  }

  // 6. Slow-Moving Stock
  if (inv && shouldCheck('slow_moving_stock')) {
    const idleCount = inv.summary.slowMovingCount + inv.summary.nonMovingCount;
    let lockedValueMinor = 0n;
    for (const item of inv.slowAndNonMovingItems) {
      lockedValueMinor += parseSignedMoneyToMinorUnits(item.currentInventoryValue);
    }
    if (idleCount > 0 && lockedValueMinor > 0n) {
      findings.push({
        issueCode: 'RC_SLOW_MOVING_STOCK',
        category: 'slow_moving_stock',
        title: `${idleCount} inventory item(s) showed slow or zero outbound movement while holding working capital`,
        severity: 'low',
        supportingMetrics: {
          slowMovingCount: inv.summary.slowMovingCount,
          nonMovingCount: inv.summary.nonMovingCount,
          sampleTiedInventoryValue: minorUnitsToDecimalString(lockedValueMinor),
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Inventory Analytics (StockMovementModel Velocity Classification)'],
        possibleContributingFactors: [
          'Over-purchasing relative to current work order or batch demand',
          'Newly stocked items or seasonal stock awaiting consumption',
        ],
        confidenceLevel: 'medium',
        confidenceReason: 'Derived from outbound stock movements within the selected reporting window.',
        recommendedNextSteps: [
          'Review slow/non-moving items in /analytics/inventory to avoid unnecessary reorders.',
          'Check whether idle raw materials can be reallocated to upcoming production batches.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 7. Production Inefficiency
  if (prod && shouldCheck('production_inefficiency') && prod.summary.totalBatches > 0) {
    const yieldPct = prod.summary.overallYieldPercent;
    const achievePct = prod.summary.overallPlanAchievementPercent;
    const lowYield =
      yieldPct !== null && parseSignedMoneyToMinorUnits(yieldPct) < 9000n;
    const lowAchieve =
      achievePct !== null && parseSignedMoneyToMinorUnits(achievePct) < 8500n;

    if (lowYield || lowAchieve) {
      findings.push({
        issueCode: 'RC_PRODUCTION_INEFFICIENCY',
        category: 'production_inefficiency',
        title: `Production efficiency below target benchmarks (yield: ${yieldPct ?? 'N/A'}%, plan achievement: ${achievePct ?? 'N/A'}%)`,
        severity: lowAchieve ? 'high' : 'medium',
        supportingMetrics: {
          totalBatches: prod.summary.totalBatches,
          totalPlannedQuantity: prod.summary.totalPlannedQuantity,
          totalGoodOutputQuantity: prod.summary.totalGoodOutputQuantity,
          overallYieldPercent: yieldPct,
          overallPlanAchievementPercent: achievePct,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Production Efficiency Report (ProductionBatchModel)'],
        possibleContributingFactors: [
          'Quality rejections or scrap reducing good output from completed batches',
          'Unscheduled machinery downtime or material availability delays slowing batch throughput',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Computed directly from stored ProductionBatch planned vs good output quantities.',
        recommendedNextSteps: [
          'Inspect batch-level yield & stage timings via /analytics/production.',
          'Cross-check material variance and equipment downtime logs on low-yield batches.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 8. High Scrap & Wastage
  if (prod && shouldCheck('high_scrap_wastage') && prod.summary.completedBatchesCount > 0) {
    const scrapPct = prod.summary.overallScrapRatePercent;
    const rejPct = prod.summary.overallRejectionRatePercent;
    const highScrap =
      scrapPct !== null && parseSignedMoneyToMinorUnits(scrapPct) >= 500n;
    const highRej =
      rejPct !== null && parseSignedMoneyToMinorUnits(rejPct) >= 500n;

    if (highScrap || highRej) {
      findings.push({
        issueCode: 'RC_HIGH_SCRAP_WASTAGE',
        category: 'high_scrap_wastage',
        title: `Production scrap/rejection wastage reached ${prod.summary.totalWastageQuantity} units (scrap: ${scrapPct ?? '0.00'}%, rejected: ${rejPct ?? '0.00'}%)`,
        severity: 'medium',
        supportingMetrics: {
          totalScrapQuantity: prod.summary.totalScrapQuantity,
          totalRejectedQuantity: prod.summary.totalRejectedQuantity,
          totalWastageQuantity: prod.summary.totalWastageQuantity,
          overallScrapRatePercent: scrapPct,
          overallRejectionRatePercent: rejPct,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Scrap & Wastage Report (ProductionBatchModel)'],
        possibleContributingFactors: [
          'Machine calibration drift, tooling wear, or raw material quality variance',
          'Process setup scrap during initial stage runs',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Derived from recorded scrap and quality-rejected batch output quantities.',
        recommendedNextSteps: [
          'Audit batches with highest wastage via /production/reports/scrap-analysis.',
          'Review quality inspection remarks and preventive calibration schedules on assigned machinery.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 9. Project Budget Overruns
  if (proj && shouldCheck('project_budget_overrun')) {
    const overOrNearBudget = proj.projectRows.filter(
      (p) =>
        p.isOverBudget ||
        (p.utilizationPercent !== null && parseSignedMoneyToMinorUnits(p.utilizationPercent) >= 9000n)
    );
    if (overOrNearBudget.length > 0) {
      const anyOver = overOrNearBudget.some((p) => p.isOverBudget);
      findings.push({
        issueCode: 'RC_PROJECT_BUDGET_OVERRUN',
        category: 'project_budget_overrun',
        title: anyOver
          ? `${overOrNearBudget.filter((p) => p.isOverBudget).length} project(s) exceeded their planning budget`
          : `${overOrNearBudget.length} project(s) reached >= 90% of their planning budget`,
        severity: anyOver ? 'high' : 'medium',
        supportingMetrics: {
          flaggedProjectsCount: overOrNearBudget.length,
          flaggedProjectCodes: overOrNearBudget.map((p) => p.projectCode).join(', '),
          totalBudgetAmount: proj.summary.totalBudgetAmount,
          totalActualCost: proj.summary.totalActualCost,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Project Budget vs Actual Report (ProjectModel, WorkOrderModel, MaintenanceRecordModel)'],
        possibleContributingFactors: [
          'Higher work order material consumption, overtime labour entries, or corrective maintenance charged to projects',
          'Initial planning budget may not reflect updated raw material unit costs',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Aggregated from actual posted work order costs and linked maintenance expenses.',
        recommendedNextSteps: [
          'Review cost breakdown by work order and material variance for each flagged project in /analytics/projects.',
          'Evaluate remaining milestones before approving additional budget allocations.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 10. Machinery Downtime & Overdue Maintenance
  if (
    ops &&
    shouldCheck('machinery_downtime') &&
    (ops.summary.totalDowntimeMinutes > 0 || ops.summary.overdueMaintenanceCount > 0)
  ) {
    findings.push({
      issueCode: 'RC_MACHINERY_DOWNTIME',
      category: 'machinery_downtime',
      title: `Machinery logged ${ops.summary.totalDowntimeMinutes} downtime minutes with ${ops.summary.overdueMaintenanceCount} overdue maintenance schedule(s)`,
      severity: ops.summary.overdueMaintenanceCount > 0 ? 'high' : 'low',
      supportingMetrics: {
        totalDowntimeMinutes: ops.summary.totalDowntimeMinutes,
        totalMaintenanceCost: ops.summary.totalMaintenanceCost,
        overdueMaintenanceCount: ops.summary.overdueMaintenanceCount,
        upcomingMaintenanceCount: ops.summary.upcomingMaintenanceCount,
      },
      reportingPeriod: ctx.reportingPeriod,
      evidenceSources: ['Machinery Utilization & Maintenance Reports (MachineryModel, MaintenanceRecordModel)'],
      possibleContributingFactors: [
        'Scheduled preventive servicing intervals passed or equipment required corrective repairs',
        'High utilization shifts without staggered maintenance windows',
      ],
      confidenceLevel: 'high',
      confidenceReason: 'Calculated directly from immutable MaintenanceRecord logs and equipment schedules.',
      recommendedNextSteps: [
        'Prioritize any overdue machinery maintenance immediately via /machinery/reports/maintenance.',
        'Schedule upcoming maintenance windows proactively to limit unplanned production stops.',
      ],
      causationDisclaimer: CAUSATION_DISCLAIMER,
    });
  }

  // 11. Outstanding Supplier Obligations & Unpaid Bills
  if (fin && shouldCheck('outstanding_supplier_obligations')) {
    const supPayMinor = parseSignedMoneyToMinorUnits(
      fin.outstandingPayments.supplierPayablesOutstanding
    );
    const overdueBillsMinor = parseSignedMoneyToMinorUnits(
      fin.outstandingPayments.overdueBillsTotal
    );

    if (supPayMinor > 0n || overdueBillsMinor > 0n) {
      findings.push({
        issueCode: 'RC_OUTSTANDING_OBLIGATIONS',
        category: 'outstanding_supplier_obligations',
        title: `Recorded supplier payables (${fin.outstandingPayments.supplierPayablesOutstanding}) and overdue bills (${fin.outstandingPayments.overdueBillsTotal}) require settlement planning`,
        severity: overdueBillsMinor > 0n ? 'high' : 'medium',
        supportingMetrics: {
          supplierPayablesOutstanding: fin.outstandingPayments.supplierPayablesOutstanding,
          overdueBillsTotal: fin.outstandingPayments.overdueBillsTotal,
          pendingBillsTotal: fin.outstandingPayments.pendingBillsTotal,
          closingCashBalance: fin.kpis.cashBalance,
          balanceBasis: 'Current recorded snapshot; historical payment-status balances are unavailable.',
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Supplier Purchase Summary (PurchaseOrderModel)', 'Expense Analytics (ExpenseRecordModel)'],
        possibleContributingFactors: [],
        observedMovements: [
          `Supplier payables currently total ${fin.outstandingPayments.supplierPayablesOutstanding} ${ctx.currency}.`,
          `Expense records currently show ${fin.outstandingPayments.overdueBillsTotal} ${ctx.currency} overdue and ${fin.outstandingPayments.pendingBillsTotal} ${ctx.currency} pending.`,
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Exact outstanding balances calculated from PO receipts minus payments and pending/overdue expenses.',
        recommendedNextSteps: [
          'Inspect overdue expense bills and supplier payable balances against available cash before payment runs.',
          'Record supplier payments cleanly through /purchase-orders/:poId/payments to keep AP reconciled.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  return findings;
}

async function generateOptionalAiNarrative(
  ctx: BusinessAiContextSnapshot,
  findings: RootCauseFindingDto[],
  masterAiAgent?: MasterAiAgentAdapter
): Promise<{
  narrative: AiNarrativeStructuredResponse | null;
  status:
    | 'generated'
    | 'skipped_unconfigured'
    | 'skipped_not_requested'
    | 'unavailable'
    | 'timeout';
}> {
  if (!masterAiAgent) {
    return { narrative: null, status: 'skipped_unconfigured' };
  }

  let timedOut = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const boundedCtx = buildBoundedAiContextJson(ctx.businessSummary.businessId, {
      businessSummary: { businessId: ctx.businessSummary.businessId },
      reportingPeriod: ctx.reportingPeriod,
      currency: ctx.currency,
      findings: findings.map((f) => ({
        issueCode: f.issueCode,
        category: f.category,
        severity: f.severity,
        supportingMetrics: f.supportingMetrics,
        evidenceSources: f.evidenceSources,
        observedMovements: f.observedMovements ?? [],
        missingInformation: f.missingInformation ?? [],
      })),
      missingInformation: ctx.unavailableMetrics,
    });

    if (!masterAiAgent.isAvailable()) {
      return { narrative: null, status: 'skipped_unconfigured' };
    }

    const controller = new AbortController();
    const timeoutResult = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new Error('MASTER_AI_AGENT_TIMEOUT'));
      }, masterAiAgent.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS);
    });
    const response = await Promise.race([
      masterAiAgent.analyzeFinancialFindings(
        {
          businessId: ctx.businessSummary.businessId,
          reportingPeriod: ctx.reportingPeriod,
          currency: ctx.currency,
          authorizedContextJson: boundedCtx,
          missingInformation: ctx.unavailableMetrics,
        },
        { signal: controller.signal }
      ),
      timeoutResult,
    ]);

    return {
      narrative: parseAndValidateAiNarrativeResponse(
        typeof response === 'string' ? response : JSON.stringify(response)
      ),
      status: 'generated',
    };
  } catch (err) {
    logger.warn('Master AI narrative unavailable; returning deterministic findings only', {
      businessId: ctx.businessSummary.businessId,
      errorCode: timedOut
        ? 'MASTER_AI_AGENT_TIMEOUT'
        : err instanceof Error
          ? err.name
          : 'UNKNOWN',
    });
    return { narrative: null, status: timedOut ? 'timeout' : 'unavailable' };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function runRootCauseAnalysis(
  businessId: string,
  input: AiRootCauseRequestInput,
  actor: AuthenticatedUser,
  masterAiAgent?: MasterAiAgentAdapter,
  requestId?: string
) {
  const ctx = await buildBusinessAiContext(businessId, {
    financialYear: input.financialYear,
    quarter: input.quarter,
    month: input.month,
    fromDate: input.fromDate,
    toDate: input.toDate,
    currency: input.currency,
    upcomingDays: input.upcomingDays,
  });

  const focusSet = input.focusCategories ? new Set(input.focusCategories) : undefined;
  const findings = evaluateRootCauseRules(ctx, focusSet).map((finding) => ({
    ...finding,
    missingInformation: ctx.unavailableMetrics,
  }));

  const aiResult = input.includeAiNarrative
    ? await generateOptionalAiNarrative(ctx, findings, masterAiAgent)
    : { narrative: null, status: 'skipped_not_requested' as const };
  const deterministicSummary =
    findings.length > 0
      ? `Verified calculations identified ${findings.length} finding(s): ${findings
          .map((finding) => finding.title)
          .join('; ')}`
      : ctx.unavailableMetrics.length > 0
        ? 'There is insufficient available data to identify a root-cause finding for this period.'
        : 'No configured root-cause conditions were detected in the selected data.';

  await recordAuditEvent({
    businessId: ctx.businessSummary.businessId,
    ownerId: ctx.businessSummary.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'AI_ROOT_CAUSE_ANALYSIS_RUN',
    entityType: 'ai_analysis',
    entityId: `${businessId}:${ctx.reportingPeriod.financialYear ?? 'custom'}`,
    newState: {
      findingsCount: findings.length,
      focusCategories: input.focusCategories ?? 'all',
      aiNarrativeStatus: aiResult.status,
    },
    requestId,
  });

  return {
    businessId,
    currency: ctx.currency,
    generatedAt: new Date().toISOString(),
    reportingPeriod: ctx.reportingPeriod,
    dataAvailability: {
      hasSufficientData: Boolean(
        ctx.financials?.hasFinancialData ||
          (ctx.inventory?.summary.totalItems ?? 0) > 0 ||
          (ctx.production?.summary.totalBatches ?? 0) > 0 ||
          (ctx.projects?.summary.totalProjects ?? 0) > 0
      ),
      availableSources: ctx.availableSources,
      unavailableMetrics: ctx.unavailableMetrics,
    },
    findingsCount: findings.length,
    findings,
    deterministicSummary,
    aiNarrative: aiResult.narrative,
    aiNarrativeStatus: aiResult.status,
    explanationProvenance: {
      findings: 'deterministic_analysis_of_verified_calculations',
      aiNarrative: aiResult.narrative ? 'ai_generated_interpretation' : 'not_generated',
      causalClaims: 'not_verified',
    },
    periodsRequiringAttention: findings.some(
      (finding) => finding.severity === 'high' || finding.severity === 'critical'
    )
      ? [
          {
            reportingPeriod: ctx.reportingPeriod,
            issueCodes: findings
              .filter((finding) => finding.severity === 'high' || finding.severity === 'critical')
              .map((finding) => finding.issueCode),
          },
        ]
      : [],
    disclaimers: {
      causation: CAUSATION_DISCLAIMER,
      outcomes: OUTCOME_DISCLAIMER,
    },
  };
}

export async function getBusinessInsights(
  businessId: string,
  query: AiInsightsQueryInput,
  actor: AuthenticatedUser,
  masterAiAgent?: MasterAiAgentAdapter,
  requestId?: string
) {
  const analysis = await runRootCauseAnalysis(
    businessId,
    {
      financialYear: query.financialYear,
      quarter: query.quarter,
      month: query.month,
      fromDate: query.fromDate,
      toDate: query.toDate,
      currency: query.currency,
      upcomingDays: query.upcomingDays,
      includeAiNarrative: query.includeAiNarrative,
    },
    actor,
    masterAiAgent,
    requestId
  );

  const severityPriorityMap: Record<FindingSeverity, BusinessRecommendationDto['priority']> = {
    critical: 'urgent',
    high: 'high',
    medium: 'medium',
    low: 'low',
  };

  const recommendations: BusinessRecommendationDto[] = analysis.findings.map((finding, idx) => ({
    recommendationId: `REC-${idx + 1}-${finding.issueCode}`,
    priority: severityPriorityMap[finding.severity],
    domain: finding.category,
    title: finding.title,
    action: finding.recommendedNextSteps[0] ?? 'Review underlying business records.',
    evidenceSummary: Object.entries(finding.supportingMetrics)
      .filter(([, val]) => val !== null)
      .map(([k, val]) => `${k}: ${val}`)
      .join('; '),
    evidenceSources: finding.evidenceSources,
    relatedIssueCode: finding.issueCode,
  }));

  return {
    businessId,
    currency: analysis.currency,
    generatedAt: analysis.generatedAt,
    reportingPeriod: analysis.reportingPeriod,
    dataAvailability: analysis.dataAvailability,
    recommendationsCount: recommendations.length,
    recommendations,
    findingsSummary: analysis.findings.map((f) => ({
      issueCode: f.issueCode,
      category: f.category,
      severity: f.severity,
      confidenceLevel: f.confidenceLevel,
      title: f.title,
    })),
    aiNarrative: analysis.aiNarrative,
    aiNarrativeStatus: analysis.aiNarrativeStatus,
    explanationProvenance: analysis.explanationProvenance,
    periodsRequiringAttention: analysis.periodsRequiringAttention,
    outcomeDisclaimer: OUTCOME_DISCLAIMER,
  };
}
