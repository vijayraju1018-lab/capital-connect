import { AuthenticatedUser } from '../../../core/types';
import { logger } from '../../../core/utils';
import { AiProviderContract } from '../ai/ai-provider.interface';
import {
  AiNarrativeStructuredResponse,
  buildBoundedAiContextJson,
  parseAndValidateAiNarrativeResponse,
} from '../ai/ai-safety.util';
import {
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { calculatePercentageString } from '../utils/phase7-math.util';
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

  // 1. Revenue Decline
  if (fin && shouldCheck('revenue_decline')) {
    const comp = fin.fyComparison.revenue;
    const prevMinor = parseSignedMoneyToMinorUnits(comp.previousTotal);
    const curMinor = parseSignedMoneyToMinorUnits(comp.currentTotal);
    if (prevMinor > 0n && curMinor < prevMinor) {
      const pctDrop = comp.percentageChange;
      findings.push({
        issueCode: 'RC_REVENUE_DECLINE',
        category: 'revenue_decline',
        title: `Revenue declined from ${comp.previousTotal} to ${comp.currentTotal} (${ctx.currency}) compared to ${comp.comparisonPeriod}`,
        severity: curMinor * 2n < prevMinor ? 'high' : 'medium',
        supportingMetrics: {
          currentRevenue: comp.currentTotal,
          previousRevenue: comp.previousTotal,
          absoluteChange: comp.absoluteChange,
          percentageChange: pctDrop,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Profit & Loss Statement', 'Revenue Analytics (RevenueRecordModel)'],
        possibleContributingFactors: [
          'Lower order volume or seasonal demand shift compared to prior financial year',
          'Key revenue sources or customer contracts slowed during the current period',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Both prior and current financial year posted revenue records exist.',
        recommendedNextSteps: [
          'Review revenue breakdown by source and category via /analytics/revenue to pinpoint which streams contracted.',
          'Compare customer contract renewals and order backlog against prior year periods.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 2. Expense Increase
  if (fin && shouldCheck('expense_increase')) {
    const comp = fin.fyComparison.expenses;
    const prevMinor = parseSignedMoneyToMinorUnits(comp.previousTotal);
    const curMinor = parseSignedMoneyToMinorUnits(comp.currentTotal);
    const revMinor = parseSignedMoneyToMinorUnits(fin.kpis.totalRevenue);

    if ((prevMinor > 0n && curMinor > prevMinor) || (revMinor > 0n && curMinor * 100n > revMinor * 85n)) {
      const expenseToRevPct = calculatePercentageString(curMinor, revMinor);
      const topCat = fin.expensesByCategory
        .slice()
        .sort((a, b) =>
          Number(parseSignedMoneyToMinorUnits(b.amount) - parseSignedMoneyToMinorUnits(a.amount))
        )[0];

      findings.push({
        issueCode: 'RC_EXPENSE_INCREASE',
        category: 'expense_increase',
        title:
          prevMinor > 0n && curMinor > prevMinor
            ? `Operating & total expenses rose from ${comp.previousTotal} to ${comp.currentTotal} (${ctx.currency})`
            : `Expenses account for ${expenseToRevPct}% of total revenue`,
        severity: curMinor > revMinor && revMinor > 0n ? 'high' : 'medium',
        supportingMetrics: {
          currentExpenses: comp.currentTotal,
          previousExpenses: comp.previousTotal,
          expenseToRevenuePercent: expenseToRevPct,
          topExpenseCategory: topCat ? `${topCat.category}: ${topCat.amount}` : null,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Profit & Loss Statement', 'Expense Analytics (ExpenseRecordModel)'],
        possibleContributingFactors: [
          'Higher spend in top expense categories or operational/maintenance cost entries',
          'Fixed overhead spread over lower sales volume if revenue was flat or declining',
        ],
        confidenceLevel: prevMinor > 0n ? 'high' : 'medium',
        confidenceReason:
          prevMinor > 0n
            ? 'Direct comparison between posted prior-year and current-year expenses.'
            : 'Based on current-year expense-to-revenue ratio without prior-year baseline.',
        recommendedNextSteps: [
          'Inspect the highest expense categories in /analytics/expenses to verify rate increases or unplanned spend.',
          'Review recurring bills and vendor invoices for cost optimization opportunities.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 3. Profit Reduction / Loss
  if (fin && shouldCheck('profit_reduction')) {
    const comp = fin.fyComparison.netProfit;
    const prevMinor = parseSignedMoneyToMinorUnits(comp.previousTotal);
    const curMinor = parseSignedMoneyToMinorUnits(comp.currentTotal);
    if (curMinor < 0n || (prevMinor > 0n && curMinor < prevMinor)) {
      findings.push({
        issueCode: 'RC_PROFIT_REDUCTION',
        category: 'profit_reduction',
        title:
          curMinor < 0n
            ? `Net loss recorded at ${comp.currentTotal} (${ctx.currency})`
            : `Net profit decreased from ${comp.previousTotal} to ${comp.currentTotal} (${ctx.currency})`,
        severity: curMinor < 0n ? 'critical' : 'high',
        supportingMetrics: {
          currentNetProfit: comp.currentTotal,
          previousNetProfit: comp.previousTotal,
          netProfitMarginPercent: fin.healthIndicators.netProfitMarginPercent,
          totalRevenue: fin.kpis.totalRevenue,
          totalExpenses: fin.kpis.totalExpenses,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Profit & Loss Statement', 'Financial Analytics Health Indicators'],
        possibleContributingFactors: [
          'Combined impact of revenue movement and higher COGS or operating expenses',
          'Non-operating disposal losses, depreciation, or maintenance charges in the period',
        ],
        confidenceLevel: fin.hasFinancialData ? 'high' : 'low',
        confidenceReason: 'Derived directly from double-entry posted revenue and expense accounts.',
        recommendedNextSteps: [
          'Review gross vs operating margin breakdown in /analytics/financial.',
          'Cross-check major direct COGS and indirect expense drivers before adjusting pricing or budgets.',
        ],
        causationDisclaimer: CAUSATION_DISCLAIMER,
      });
    }
  }

  // 4. Cash-Flow Pressure
  if (fin && shouldCheck('cash_flow_pressure')) {
    const netCfMinor = parseSignedMoneyToMinorUnits(fin.kpis.netCashFlow);
    const cashMinor = parseSignedMoneyToMinorUnits(fin.kpis.cashBalance);
    const netProfitMinor = parseSignedMoneyToMinorUnits(fin.kpis.netProfit);
    const totalObligMinor = parseSignedMoneyToMinorUnits(
      fin.outstandingPayments.totalObligationsTracked
    );

    if (
      netCfMinor < 0n ||
      (totalObligMinor > 0n && cashMinor < totalObligMinor) ||
      (netProfitMinor > 0n && netCfMinor < 0n)
    ) {
      findings.push({
        issueCode: 'RC_CASH_FLOW_PRESSURE',
        category: 'cash_flow_pressure',
        title:
          netCfMinor < 0n
            ? `Net cash outflow of ${fin.kpis.netCashFlow} (${ctx.currency}) creates liquidity pressure`
            : `Cash balance (${fin.kpis.cashBalance}) is below tracked obligations (${fin.outstandingPayments.totalObligationsTracked})`,
        severity: cashMinor < totalObligMinor ? 'high' : 'medium',
        supportingMetrics: {
          closingCashBalance: fin.kpis.cashBalance,
          netCashFlow: fin.kpis.netCashFlow,
          netProfit: fin.kpis.netProfit,
          totalObligationsTracked: fin.outstandingPayments.totalObligationsTracked,
          operatingCashFlow: fin.cashFlowActivities.operating.netCashFlow,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Cash Flow Statement', 'Financial Analytics (Outstanding Obligations)'],
        possibleContributingFactors: [
          'Credit sales recognized in revenue not yet collected into cash/bank accounts',
          'Capital expenditures, loan repayments, or supplier settlements consuming cash faster than inflows',
        ],
        confidenceLevel: 'high',
        confidenceReason: 'Reconciled against cash-equivalent ledger account movements.',
        recommendedNextSteps: [
          'Review accounts receivable collections and aging of credit sales separately from accrual profit.',
          'Prioritize upcoming payable schedules using /analytics/cash-flow and /analytics/financial.',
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
        title: `Outstanding supplier payables (${fin.outstandingPayments.supplierPayablesOutstanding}) and overdue bills (${fin.outstandingPayments.overdueBillsTotal}) require settlement planning`,
        severity: overdueBillsMinor > 0n ? 'high' : 'medium',
        supportingMetrics: {
          supplierPayablesOutstanding: fin.outstandingPayments.supplierPayablesOutstanding,
          overdueBillsTotal: fin.outstandingPayments.overdueBillsTotal,
          pendingBillsTotal: fin.outstandingPayments.pendingBillsTotal,
          closingCashBalance: fin.kpis.cashBalance,
        },
        reportingPeriod: ctx.reportingPeriod,
        evidenceSources: ['Supplier Purchase Summary (PurchaseOrderModel)', 'Expense Analytics (ExpenseRecordModel)'],
        possibleContributingFactors: [
          'Goods receipts recorded on credit terms awaiting scheduled UTR/bank payments',
          'Expense bills whose due dates have elapsed without recorded settlement',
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
  aiProvider: AiProviderContract
): Promise<{
  narrative: AiNarrativeStructuredResponse | null;
  status: 'generated' | 'skipped_unconfigured' | 'skipped_not_requested' | 'unavailable';
}> {
  if (!aiProvider.isConfigured()) {
    return { narrative: null, status: 'skipped_unconfigured' };
  }

  try {
    const boundedCtx = buildBoundedAiContextJson(ctx.businessSummary.businessId, {
      businessSummary: ctx.businessSummary,
      reportingPeriod: ctx.reportingPeriod,
      currency: ctx.currency,
      findingsSummary: findings.map((f) => ({
        issueCode: f.issueCode,
        severity: f.severity,
        title: f.title,
        supportingMetrics: f.supportingMetrics,
        evidenceSources: f.evidenceSources,
      })),
    });

    const resp = await aiProvider.generateCompletion({
      messages: [
        {
          role: 'system',
          content:
            'You are an evidence-based financial and operational analyst. Summarize ONLY the provided business metrics and findings in strict JSON matching {"executiveSummary": string, "keyObservations": string[], "caveats": string[]}. Never invent metrics, never state correlation as proven causation, and never guarantee profits or outcomes.',
        },
        {
          role: 'user',
          content: `Summarize these authorized findings as strict JSON:\n<BUSINESS_FINDINGS_JSON>\n${boundedCtx}\n</BUSINESS_FINDINGS_JSON>`,
        },
      ],
      responseFormat: 'json_object',
      temperature: 0.2,
    });

    return {
      narrative: parseAndValidateAiNarrativeResponse(resp.rawText),
      status: 'generated',
    };
  } catch (err) {
    logger.warn('Optional AI narrative generation failed; returning deterministic findings only', {
      businessId: ctx.businessSummary.businessId,
      provider: aiProvider.providerName,
      errorCode: (err as { code?: string })?.code ?? 'UNKNOWN',
    });
    return { narrative: null, status: 'unavailable' };
  }
}

export async function runRootCauseAnalysis(
  businessId: string,
  input: AiRootCauseRequestInput,
  actor: AuthenticatedUser,
  aiProvider: AiProviderContract,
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
  const findings = evaluateRootCauseRules(ctx, focusSet);

  const aiResult = input.includeAiNarrative
    ? await generateOptionalAiNarrative(ctx, findings, aiProvider)
    : { narrative: null, status: 'skipped_not_requested' as const };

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
    aiNarrative: aiResult.narrative,
    aiNarrativeStatus: aiResult.status,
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
  aiProvider: AiProviderContract,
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
    aiProvider,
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
    outcomeDisclaimer: OUTCOME_DISCLAIMER,
  };
}
