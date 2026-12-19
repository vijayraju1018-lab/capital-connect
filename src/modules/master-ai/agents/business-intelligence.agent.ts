import { CurrencyCode } from '../../../core/types';
import { PERMISSIONS } from '../../auth/permissions';
import { MasterAiAgentAdapter } from '../../business-owner/ai/master-ai-agent.interface';
import {
  BusinessModel,
  ExpenseRecordModel,
  InventoryItemModel,
  ProjectModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  SupplierModel,
} from '../../business-owner/models';
import { getBusinessInsights, runRootCauseAnalysis } from '../../business-owner/services/ai-root-cause.service';
import {
  getExecutiveDashboardOverview,
  getExpenseAnalytics,
  getFinancialAnalytics,
  getRevenueAnalytics,
} from '../../business-owner/services/bi-financial-analytics.service';
import {
  getInventoryAnalytics,
  getProjectsAnalytics,
} from '../../business-owner/services/bi-industrial-analytics.service';
import { getBusinessPerformanceAnalytics } from '../../business-owner/services/bi-performance-analytics.service';
import {
  getPurchaseOrderStatusReport,
  getSupplierPurchaseSummaryReport,
} from '../../business-owner/services/industrial-reports.service';
import { ChartPayloadDto } from '../../business-owner/utils/chart-response.util';
import { parseMoneyToMinorUnits, parseSignedMoneyToMinorUnits } from '../../business-owner/utils/money.util';
import {
  AgentCapability,
  AgentEvidence,
  AgentInput,
  AgentOutput,
  MasterAiFinding,
  MasterAiMetric,
  MasterAiRecommendation,
  MasterAiRisk,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import {
  agentInputValidationSchema,
  agentOutputValidationSchema,
} from '../contracts/master-ai.validators';
import {
  detectAuthorizedBusinessAnomalies,
  ExplainableAnomalyFinding,
} from '../services/anomaly-detection.service';
import {
  ForecastTargetMetric,
  generateAuthorizedBusinessForecast,
} from '../services/forecasting.service';

function mapAnomalyToFinding(a: ExplainableAnomalyFinding): MasterAiFinding {
  return {
    category: a.anomalyType,
    title: a.title,
    severity: a.severity,
    explanation: `${a.observedValue} vs baseline ${a.comparisonBaseline}. Method: ${a.methodOrRule}. ${a.causationDisclaimer}`,
    observedValue: a.observedValue,
    comparisonBaseline: a.comparisonBaseline,
    methodOrRule: a.methodOrRule,
    affectedPeriod: a.affectedPeriod,
    isProvenRootCause: false,
    metrics: {
      ...(a.observedMinorUnits !== undefined ? { observedMinorUnits: a.observedMinorUnits } : {}),
      ...(a.baselineMinorUnits !== undefined ? { baselineMinorUnits: a.baselineMinorUnits } : {}),
    },
    evidenceRefs: a.sourceRecordIds,
  };
}

const BUSINESS_CAPABILITIES: readonly AgentCapability[] = [
  'business_financial_analysis',
  'business_revenue_analysis',
  'business_expense_analysis',
  'business_profit_analysis',
  'business_health_analysis',
  'business_risk_analysis',
  'business_project_performance',
  'business_inventory_intelligence',
  'business_supplier_intelligence',
  'business_root_cause_analysis',
  'business_forecasting',
  'business_report_generation',
];

function buildBiQuery(input: AgentInput) {
  const { analysisPeriod, financialYear, currency } = input.context;
  const base: {
    financialYear?: string;
    quarter?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
    month?: string;
    fromDate?: Date;
    toDate?: Date;
    currency: CurrencyCode;
    page: number;
    limit: number;
    upcomingDays: number;
  } = {
    currency,
    page: 1,
    limit: 20,
    upcomingDays: 30,
  };

  if (analysisPeriod.fromDate && analysisPeriod.toDate) {
    base.fromDate = new Date(analysisPeriod.fromDate);
    base.toDate = new Date(analysisPeriod.toDate);
  } else {
    base.financialYear = financialYear;
    if (analysisPeriod.quarter) base.quarter = analysisPeriod.quarter;
    if (analysisPeriod.month) base.month = analysisPeriod.month;
  }
  return base;
}

function safeMinor(value: string | undefined, signed = false): number | undefined {
  if (!value) return undefined;
  try {
    const minor = signed
      ? parseSignedMoneyToMinorUnits(value)
      : parseMoneyToMinorUnits(value, { allowZero: true });
    return Number(minor);
  } catch {
    return undefined;
  }
}

/**
 * Business Intelligence Agent Adapter (Owner: Lasya).
 * Reuses existing Phase 2-10 Business Owner services without duplicating accounting or BI math.
 */
export const businessIntelligenceAgent: RegisteredAgent = {
  agentId: 'business_intelligence_agent',
  agentName: 'Business Intelligence Agent',
  owner: 'Lasya',
  description:
    'Adapts verified LBI Business Owner financial, industrial, inventory, supplier, project, and root-cause analytics services.',
  version: '2.0.0',
  capabilities: BUSINESS_CAPABILITIES,
  supportedRoles: ['BUSINESS_OWNER'],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN,
    PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason:
      'Financial, revenue, expense, profit, health, risk, project, inventory, supplier, root-cause, anomaly detection, and explainable statistical forecasting services are live.',
  }),

  async execute(input: AgentInput): Promise<AgentOutput> {
    const { context, capability } = input;
    const nowIso = new Date().toISOString();

    if (!context.authorizedBusinessId) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: 'INSUFFICIENT_DATA',
        summary: 'No authorized active business was found for this business owner account.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [
          {
            priority: 'HIGH',
            action: 'Register or specify a valid businessId owned by your account',
            rationale: 'Business intelligence requires an authorized business scope.',
            targetDomain: 'business_onboarding',
          },
        ],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['No owned active business resolved in server context.'],
        dataAvailable: false,
      };
    }

    // Re-verify strict ownership inside the adapter (defense in depth)
    const ownedBiz = await BusinessModel.findOne({
      _id: context.authorizedBusinessId,
      ownerId: context.authenticatedUserId,
      isActive: true,
    })
      .select('_id businessName')
      .lean();

    if (!ownedBiz) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: 'UNAUTHORIZED',
        summary: 'Unauthorized business access blocked.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['Ownership validation failed inside Business Intelligence Agent.'],
        dataAvailable: false,
        error: {
          code: 'FORBIDDEN_BUSINESS_OWNERSHIP',
          message: 'Authenticated user does not own the requested business.',
          retryable: false,
        },
      };
    }

    const businessId = ownedBiz._id.toString();
    const biQuery = buildBiQuery(input);
    const metrics: MasterAiMetric[] = [];
    const findings: MasterAiFinding[] = [];
    const risks: MasterAiRisk[] = [];
    const recommendations: MasterAiRecommendation[] = [];
    const chartData: ChartPayloadDto[] = [];
    const evidence: AgentEvidence[] = [];
    const sourceRecordIds = new Set<string>([businessId]);
    const limitations: string[] = [];

    if (capability === 'business_forecasting') {
      const targetMetric: ForecastTargetMetric =
        input.parameters.forecastMetric === 'profit' || input.intent === 'PROFIT_FORECAST'
          ? 'profit'
          : 'revenue';
      const horizonMonths =
        typeof input.parameters.horizonMonths === 'number' &&
        Number.isFinite(input.parameters.horizonMonths)
          ? Math.max(1, Math.min(12, Math.trunc(input.parameters.horizonMonths)))
          : 3;

      const forecast = await generateAuthorizedBusinessForecast({
        businessId,
        ownerId: context.authenticatedUserId,
        metric: targetMetric,
        horizonMonths,
        currency: context.currency,
        syntheticData: context.syntheticDataFlag,
      });

      for (const id of forecast.sourceRecordIds) sourceRecordIds.add(id);

      if (forecast.status === 'INSUFFICIENT_DATA') {
        metrics.push(
          {
            key: 'observed_months_count',
            label: 'Observed Historical Months',
            value: forecast.historyDateRange.observedMonthsCount,
            source: 'generateAuthorizedBusinessForecast',
          },
          {
            key: 'missing_months_count',
            label: 'Missing Internal Months',
            value: forecast.historyDateRange.missingMonths.length,
            source: 'generateAuthorizedBusinessForecast',
          },
          {
            key: 'requested_horizon_months',
            label: 'Requested Forecast Horizon (Months)',
            value: forecast.horizonMonths,
            source: 'generateAuthorizedBusinessForecast',
          },
        );

        return {
          agentId: this.agentId,
          agentName: this.agentName,
          capability,
          status: 'INSUFFICIENT_DATA',
          summary:
            forecast.insufficientDataReason ??
            `Insufficient consecutive monthly history for a ${horizonMonths}-month ${targetMetric} forecast.`,
          metrics,
          findings: [],
          risks: [],
          recommendations: [
            {
              priority: 'MEDIUM',
              action: `Record complete consecutive monthly ${targetMetric} entries before running a ${horizonMonths}-month forecast`,
              rationale:
                'LBI never silently treats missing calendar months as zero or extrapolates annual projections from sparse history.',
              targetDomain: 'financial_records',
            },
          ],
          chartData: [],
          evidence: forecast.evidence,
          sourceRecordIds: Array.from(sourceRecordIds),
          limitations: forecast.limitations,
          dataAvailable: false,
        };
      }

      metrics.push(
        {
          key: `forecast_${targetMetric}_total`,
          label: `Forecast Total ${targetMetric === 'revenue' ? 'Revenue' : 'Net Profit'} (${horizonMonths} months)`,
          value: forecast.totalForecastFormatted,
          minorUnits: forecast.totalForecastMinorUnits ?? undefined,
          currency: context.currency,
          period: `${forecast.forecasts[0]?.month} to ${forecast.forecasts[forecast.forecasts.length - 1]?.month}`,
          source: `${forecast.method} v${forecast.version}`,
        },
        {
          key: 'forecast_method',
          label: 'Selected Statistical Method',
          value: `${forecast.method} (${forecast.version})`,
          source: 'runExplainableForecast',
        },
        {
          key: 'evaluation_selected_mae',
          label: 'Walk-Forward MAE (Selected)',
          value: forecast.evaluation.selectedModel?.maeFormatted ?? null,
          minorUnits: forecast.evaluation.selectedModel?.maeMinorUnits,
          currency: context.currency,
          source: 'walk_forward_chronological_evaluation',
        },
        {
          key: 'evaluation_selected_rmse',
          label: 'Walk-Forward RMSE (Selected)',
          value: forecast.evaluation.selectedModel?.rmseFormatted ?? null,
          minorUnits: forecast.evaluation.selectedModel?.rmseMinorUnits,
          currency: context.currency,
          source: 'walk_forward_chronological_evaluation',
        },
        {
          key: 'evaluation_baseline_mae',
          label: 'Walk-Forward MAE (Naive Baseline)',
          value: forecast.evaluation.baseline?.maeFormatted ?? null,
          minorUnits: forecast.evaluation.baseline?.maeMinorUnits,
          currency: context.currency,
          source: 'naive_last_value',
        },
        {
          key: 'evaluation_baseline_rmse',
          label: 'Walk-Forward RMSE (Naive Baseline)',
          value: forecast.evaluation.baseline?.rmseFormatted ?? null,
          minorUnits: forecast.evaluation.baseline?.rmseMinorUnits,
          currency: context.currency,
          source: 'naive_last_value',
        },
      );

      for (const pt of forecast.forecasts) {
        metrics.push({
          key: `forecast_${targetMetric}_${pt.month}`,
          label: `Forecast ${targetMetric === 'revenue' ? 'Revenue' : 'Net Profit'} (${pt.month} / ${pt.financialYear})`,
          value: pt.predictedFormatted,
          minorUnits: pt.predictedMinorUnits,
          currency: context.currency,
          period: pt.month,
          source: `${forecast.method} v${forecast.version}`,
        });
      }

      findings.push({
        category: `${targetMetric}_forecast`,
        title: `${horizonMonths}-month ${targetMetric} forecast for ${ownedBiz.businessName}`,
        severity: (forecast.totalForecastMinorUnits ?? 0) < 0 ? 'warning' : 'info',
        explanation: `Using explainable statistical method "${forecast.method}" (v${forecast.version}) on ${forecast.historyDateRange.observedMonthsCount} consecutive months (${forecast.historyDateRange.startMonth} to ${forecast.historyDateRange.endMonth}), projected ${horizonMonths}-month total ${targetMetric} is ₹${forecast.totalForecastFormatted}. Walk-forward RMSE: ₹${forecast.evaluation.selectedModel?.rmseFormatted} vs naive baseline RMSE ₹${forecast.evaluation.baseline?.rmseFormatted}. ${forecast.intervalsAvailable ? `80%/95% intervals: ${forecast.intervalMethod}.` : forecast.intervalUnavailableReason ?? ''}`,
        observedValue: `₹${forecast.totalForecastFormatted} (${horizonMonths}-month total)`,
        comparisonBaseline: `Naive baseline RMSE ₹${forecast.evaluation.baseline?.rmseFormatted}, MAE ₹${forecast.evaluation.baseline?.maeFormatted}`,
        methodOrRule: `${forecast.method} v${forecast.version} (${forecast.methodType})`,
        affectedPeriod: `${forecast.forecasts[0]?.month} to ${forecast.forecasts[forecast.forecasts.length - 1]?.month}`,
        isProvenRootCause: false,
        evidenceRefs: Array.from(sourceRecordIds).slice(0, 20),
      });

      if (forecast.chartData) {
        chartData.push(forecast.chartData);
      }

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: 'SUCCESS',
        summary: `Explainable ${horizonMonths}-month ${targetMetric} forecast for ${ownedBiz.businessName} (${forecast.method} v${forecast.version}): projected total ₹${forecast.totalForecastFormatted} across ${forecast.forecasts.map((f) => `${f.month}: ₹${f.predictedFormatted}`).join(', ')} (walk-forward MAE ₹${forecast.evaluation.selectedModel?.maeFormatted}, RMSE ₹${forecast.evaluation.selectedModel?.rmseFormatted} vs naive RMSE ₹${forecast.evaluation.baseline?.rmseFormatted}).`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence: forecast.evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: forecast.limitations,
        dataAvailable: true,
      };
    }

    if (
      capability === 'business_financial_analysis' ||
      capability === 'business_profit_analysis' ||
      capability === 'business_report_generation'
    ) {
      const [overview, financial, revSample, expSample] = await Promise.all([
        getExecutiveDashboardOverview(businessId, biQuery),
        getFinancialAnalytics(businessId, biQuery),
        RevenueRecordModel.find({ businessId }).select('_id').limit(20).lean(),
        ExpenseRecordModel.find({ businessId }).select('_id').limit(20).lean(),
      ]);

      for (const r of revSample) sourceRecordIds.add(r._id.toString());
      for (const e of expSample) sourceRecordIds.add(e._id.toString());

      const kpis = overview.kpis;
      metrics.push(
        {
          key: 'total_revenue',
          label: 'Total Revenue',
          value: kpis.totalRevenue,
          minorUnits: safeMinor(kpis.totalRevenue),
          currency: context.currency,
          period: context.analysisPeriod.label,
          source: 'getExecutiveDashboardOverview',
        },
        {
          key: 'total_expenses',
          label: 'Total Expenses',
          value: kpis.totalExpenses,
          minorUnits: safeMinor(kpis.totalExpenses),
          currency: context.currency,
          period: context.analysisPeriod.label,
          source: 'getExecutiveDashboardOverview',
        },
        {
          key: 'net_profit',
          label: 'Net Profit',
          value: kpis.netProfit,
          minorUnits: safeMinor(kpis.netProfit, true),
          currency: context.currency,
          period: context.analysisPeriod.label,
          source: 'getExecutiveDashboardOverview',
        },
        {
          key: 'net_cash_flow',
          label: 'Net Cash Flow',
          value: kpis.netCashFlow,
          minorUnits: safeMinor(kpis.netCashFlow, true),
          currency: context.currency,
          period: context.analysisPeriod.label,
          source: 'getExecutiveDashboardOverview',
        },
        {
          key: 'profit_margin_percent',
          label: 'Net Profit Margin',
          value: financial.healthIndicators.netProfitMarginPercent,
          unit: '%',
          period: context.analysisPeriod.label,
          source: 'getFinancialAnalytics',
        },
      );

      if (financial.charts?.monthlyRevenueAndExpenseTrend) {
        chartData.push(financial.charts.monthlyRevenueAndExpenseTrend);
      }
      if (financial.charts?.monthlyProfitAndLossTrend) {
        chartData.push(financial.charts.monthlyProfitAndLossTrend);
      }

      const hasData =
        (safeMinor(kpis.totalRevenue) ?? 0) > 0 || (safeMinor(kpis.totalExpenses) ?? 0) > 0;

      if (!hasData) {
        limitations.push(
          `No posted revenue or expense records were found for ${ownedBiz.businessName} during ${context.analysisPeriod.label}.`,
        );
      } else {
        findings.push({
          category: 'financial',
          title: `Financial performance for ${ownedBiz.businessName}`,
          severity: (safeMinor(kpis.netProfit, true) ?? 0) < 0 ? 'critical' : 'info',
          explanation: `Recorded revenue of ₹${kpis.totalRevenue}, expenses of ₹${kpis.totalExpenses}, and net profit of ₹${kpis.netProfit} (${financial.healthIndicators.netProfitMarginPercent ?? 'N/A'}% margin).`,
          metrics: {
            revenue: kpis.totalRevenue,
            expenses: kpis.totalExpenses,
            netProfit: kpis.netProfit,
          },
          evidenceRefs: [businessId],
        });
      }

      if ((safeMinor(kpis.netProfit, true) ?? 0) < 0) {
        risks.push({
          category: 'profitability',
          title: 'Operating loss detected',
          level: 'HIGH',
          description: `Total expenses (₹${kpis.totalExpenses}) exceeded total revenue (₹${kpis.totalRevenue}) in ${context.analysisPeriod.label}.`,
          mitigation: 'Review top expense categories, overdue receivables, and project budget overruns.',
        });
      }

      if (capability === 'business_report_generation') {
        recommendations.push({
          priority: 'MEDIUM',
          action: `Download persisted PDF via POST /api/v1/business-owner/businesses/${businessId}/reports/generate`,
          rationale: 'Verified financial metrics above match the canonical double-entry ledger used by the PDF report generator.',
          targetDomain: 'pdf_reports',
        });
      }

      evidence.push({
        sourceCollection: 'revenue_records,expense_records,ledger_transactions',
        serviceName: 'getExecutiveDashboardOverview + getFinancialAnalytics',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `${ownedBiz.businessName} (${context.analysisPeriod.label}): Revenue ₹${kpis.totalRevenue}, Expenses ₹${kpis.totalExpenses}, Net Profit ₹${kpis.netProfit}.`
          : `No financial transactions recorded for ${ownedBiz.businessName} in ${context.analysisPeriod.label}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations,
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_revenue_analysis') {
      const revenue = await getRevenueAnalytics(businessId, biQuery);
      const revRecords = await RevenueRecordModel.find({ businessId }).select('_id').limit(20).lean();
      for (const r of revRecords) sourceRecordIds.add(r._id.toString());

      metrics.push({
        key: 'total_revenue',
        label: 'Total Revenue',
        value: revenue.summary.totalRevenue,
        minorUnits: safeMinor(revenue.summary.totalRevenue),
        currency: context.currency,
        period: context.analysisPeriod.label,
        source: 'getRevenueAnalytics',
      });
      if (revenue.charts?.monthlyTrend) chartData.push(revenue.charts.monthlyTrend);
      if (revenue.charts?.categoryBreakdown) chartData.push(revenue.charts.categoryBreakdown);

      const hasData = (safeMinor(revenue.summary.totalRevenue) ?? 0) > 0;
      evidence.push({
        sourceCollection: 'revenue_records',
        serviceName: 'getRevenueAnalytics',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Revenue for ${ownedBiz.businessName} (${context.analysisPeriod.label}) totaled ₹${revenue.summary.totalRevenue}.`
          : `No revenue records found for ${ownedBiz.businessName} in ${context.analysisPeriod.label}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? [] : ['No posted revenue records available in selected period.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_expense_analysis') {
      const expense = await getExpenseAnalytics(businessId, biQuery);
      const expRecords = await ExpenseRecordModel.find({ businessId }).select('_id').limit(20).lean();
      for (const e of expRecords) sourceRecordIds.add(e._id.toString());

      metrics.push({
        key: 'total_expenses',
        label: 'Total Expenses',
        value: expense.summary.totalExpenses,
        minorUnits: safeMinor(expense.summary.totalExpenses),
        currency: context.currency,
        period: context.analysisPeriod.label,
        source: 'getExpenseAnalytics',
      });
      if (expense.charts?.monthlyTrend) chartData.push(expense.charts.monthlyTrend);
      if (expense.charts?.categoryBreakdown) chartData.push(expense.charts.categoryBreakdown);

      const hasData = (safeMinor(expense.summary.totalExpenses) ?? 0) > 0;
      evidence.push({
        sourceCollection: 'expense_records',
        serviceName: 'getExpenseAnalytics',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Expenses for ${ownedBiz.businessName} (${context.analysisPeriod.label}) totaled ₹${expense.summary.totalExpenses}.`
          : `No expense records found for ${ownedBiz.businessName} in ${context.analysisPeriod.label}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? [] : ['No expense records available in selected period.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_project_performance') {
      const [projectsAnalytics, rawProjects] = await Promise.all([
        getProjectsAnalytics(businessId, {
          ...biQuery,
          projectId: context.selectedProjectId,
        }),
        ProjectModel.find({ businessId })
          .select('_id projectCode name status budgetAmount totalActualCost targetEndDate')
          .limit(20)
          .lean(),
      ]);

      for (const p of rawProjects) sourceRecordIds.add(p._id.toString());

      const summary = projectsAnalytics.summary;
      const projectRows = projectsAnalytics.projects.items;
      const overBudgetProjectsCount = projectRows.filter((row) => row.isOverBudget).length;
      metrics.push(
        {
          key: 'total_projects',
          label: 'Total Projects',
          value: summary.totalProjects,
          source: 'getProjectsAnalytics',
        },
        {
          key: 'over_budget_projects',
          label: 'Over-Budget Projects',
          value: overBudgetProjectsCount,
          source: 'getProjectsAnalytics',
        },
        {
          key: 'overdue_projects',
          label: 'Overdue Projects',
          value: summary.overdueProjectsCount,
          source: 'getProjectsAnalytics',
        },
        {
          key: 'total_project_budget',
          label: 'Total Project Budget',
          value: summary.totalBudgetAmount,
          minorUnits: safeMinor(summary.totalBudgetAmount),
          currency: context.currency,
          source: 'getProjectsAnalytics',
        },
        {
          key: 'total_project_actual_cost',
          label: 'Total Actual Project Cost',
          value: summary.totalActualCost,
          minorUnits: safeMinor(summary.totalActualCost),
          currency: context.currency,
          source: 'getProjectsAnalytics',
        },
      );

      for (const row of projectRows) {
        if (row.isOverBudget) {
          findings.push({
            category: 'project_overrun',
            title: `Project ${row.name} (${row.projectCode}) is over budget`,
            severity: 'critical',
            explanation: `Actual cost ₹${row.totalActualCost} exceeds budget ₹${row.budgetAmount} (variance: ₹${row.varianceAmount}). Detected threshold overrun — not a proven root cause; operational verification required.`,
            observedValue: `${context.currency} ${row.totalActualCost} actual cost`,
            comparisonBaseline: `${context.currency} ${row.budgetAmount} approved budget`,
            methodOrRule: `Budget overrun rule: actual work-order cost exceeds budget by ${context.currency} ${row.varianceAmount}`,
            affectedPeriod: context.analysisPeriod.label,
            isProvenRootCause: false,
            metrics: {
              budget: row.budgetAmount,
              actualCost: row.totalActualCost,
              variance: row.varianceAmount,
            },
            evidenceRefs: [row.projectId],
          });
          risks.push({
            category: 'project_cost_overrun',
            title: `Budget overrun on ${row.name}`,
            level: 'HIGH',
            description: `Project ${row.projectCode} has exceeded its planned budget by ₹${row.varianceAmount}.`,
            mitigation: 'Audit work-order material consumption and renegotiate scope/pricing.',
          });
        }
        if (row.isOverdue) {
          risks.push({
            category: 'project_delay',
            title: `Schedule delay on ${row.name}`,
            level: 'MODERATE',
            description: `Project ${row.projectCode} is past its target end date with ${row.milestoneCompletionPercent}% milestones completed.`,
            mitigation: 'Reallocate shop-floor capacity and review pending material procurement.',
          });
        }
      }

      if (projectsAnalytics.charts?.budgetVsActualComparison) {
        chartData.push(projectsAnalytics.charts.budgetVsActualComparison);
      }

      const hasData = summary.totalProjects > 0;
      evidence.push({
        sourceCollection: 'projects,work_orders',
        serviceName: 'getProjectsAnalytics',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Analyzed ${summary.totalProjects} project(s): ${overBudgetProjectsCount} over budget, ${summary.overdueProjectsCount} overdue (Budget ₹${summary.totalBudgetAmount} vs Actual ₹${summary.totalActualCost}).`
          : `No projects recorded for ${ownedBiz.businessName}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? [] : ['No project records found for this business.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_inventory_intelligence') {
      const [inventory, rawItems] = await Promise.all([
        getInventoryAnalytics(businessId, biQuery),
        InventoryItemModel.find({ businessId }).select('_id itemCode name').limit(25).lean(),
      ]);
      for (const item of rawItems) sourceRecordIds.add(item._id.toString());

      metrics.push(
        {
          key: 'inventory_total_items',
          label: 'Active Inventory Items',
          value: inventory.summary.totalItems,
          source: 'getInventoryAnalytics',
        },
        {
          key: 'inventory_low_stock_count',
          label: 'Low-Stock Alerts',
          value: inventory.summary.lowStockAlertCount,
          source: 'getInventoryAnalytics',
        },
        {
          key: 'inventory_total_valuation',
          label: 'Total Inventory Valuation',
          value: inventory.summary.totalInventoryValue,
          minorUnits: safeMinor(inventory.summary.totalInventoryValue),
          currency: context.currency,
          source: 'getInventoryAnalytics',
        },
      );

      if (inventory.summary.lowStockAlertCount > 0) {
        risks.push({
          category: 'inventory',
          title: `${inventory.summary.lowStockAlertCount} item(s) at or below minimum stock`,
          level: 'HIGH',
          description: 'Low-stock raw materials or components may delay active work orders.',
          mitigation: 'Raise purchase orders for deficit materials with reliable suppliers.',
        });
      }

      if (inventory.charts?.valuationTrend) {
        chartData.push(inventory.charts.valuationTrend);
      }

      const hasData = inventory.summary.totalItems > 0;
      evidence.push({
        sourceCollection: 'inventory_items,stock_movements',
        serviceName: 'getInventoryAnalytics',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Inventory holds ${inventory.summary.totalItems} item(s) valued at ₹${inventory.summary.totalInventoryValue} with ${inventory.summary.lowStockAlertCount} low-stock alert(s).`
          : `No inventory items recorded for ${ownedBiz.businessName}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? [] : ['No inventory records available.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_supplier_intelligence') {
      const [supplierSummary, poStatus, suppliers, purchaseOrders] = await Promise.all([
        getSupplierPurchaseSummaryReport(businessId, {
          currency: context.currency,
          fromDate: biQuery.fromDate,
          toDate: biQuery.toDate,
        }),
        getPurchaseOrderStatusReport(businessId, { currency: context.currency }),
        SupplierModel.find({ businessId }).select('_id name').limit(20).lean(),
        PurchaseOrderModel.find({ businessId })
          .select('_id poNumber orderDate lines grandTotal status')
          .sort({ orderDate: 1 })
          .limit(50)
          .lean(),
      ]);

      for (const s of suppliers) sourceRecordIds.add(s._id.toString());
      for (const po of purchaseOrders) sourceRecordIds.add(po._id.toString());

      // Compute material unit price drift directly from persisted PurchaseOrder line items
      const priceHistory = new Map<string, Array<{ date: Date; unitCost: number; label: string }>>();
      for (const po of purchaseOrders) {
        for (const line of po.lines ?? []) {
          const label = line.itemName || line.itemCode || 'Material';
          const key = (line.itemCode || label).toLowerCase();
          const unitCost = Number(line.unitPrice?.toString() ?? '0');
          if (unitCost > 0) {
            const arr = priceHistory.get(key) ?? [];
            arr.push({ date: po.orderDate ?? new Date(), unitCost, label });
            priceHistory.set(key, arr);
          }
        }
      }

      const escalatingMaterials: Array<{ label: string; firstCost: number; latestCost: number; pctChange: number }> = [];
      for (const entries of priceHistory.values()) {
        if (entries.length >= 2) {
          const first = entries[0];
          const latest = entries[entries.length - 1];
          const pctChange = ((latest.unitCost - first.unitCost) / first.unitCost) * 100;
          if (pctChange >= 5) {
            escalatingMaterials.push({
              label: latest.label,
              firstCost: first.unitCost,
              latestCost: latest.unitCost,
              pctChange: Number(pctChange.toFixed(2)),
            });
          }
        }
      }

      metrics.push(
        {
          key: 'supplier_count',
          label: 'Suppliers Tracked',
          value: suppliers.length,
          source: 'SupplierModel',
        },
        {
          key: 'purchase_orders_count',
          label: 'Purchase Orders Analyzed',
          value: purchaseOrders.length,
          source: 'getPurchaseOrderStatusReport',
        },
        {
          key: 'escalating_materials_count',
          label: 'Materials with >=5% Price Increase',
          value: escalatingMaterials.length,
          source: 'PurchaseOrderModel',
        },
      );

      for (const mat of escalatingMaterials) {
        findings.push({
          category: 'material_price_escalation',
          title: `Material cost increase detected: ${mat.label}`,
          severity: mat.pctChange >= 15 ? 'critical' : 'warning',
          explanation: `Unit purchase cost for ${mat.label} rose from ₹${mat.firstCost.toFixed(2)} to ₹${mat.latestCost.toFixed(2)} (+${mat.pctChange}%).`,
          metrics: {
            initialUnitCost: mat.firstCost,
            latestUnitCost: mat.latestCost,
            percentIncrease: mat.pctChange,
          },
        });
        risks.push({
          category: 'procurement_inflation',
          title: `Rising procurement cost for ${mat.label}`,
          level: mat.pctChange >= 15 ? 'HIGH' : 'MODERATE',
          description: `${mat.label} unit cost increased by ${mat.pctChange}% across recorded purchase orders.`,
          mitigation: 'Compare alternate vendors, lock quarterly rate contracts, or adjust customer pricing.',
        });
      }

      const anomalyScan = await detectAuthorizedBusinessAnomalies({
        businessId,
        ownerId: context.authenticatedUserId,
        currency: context.currency,
        syntheticData: context.syntheticDataFlag,
        domains: ['material_prices', 'suppliers'],
      });

      for (const id of anomalyScan.sourceRecordIds) sourceRecordIds.add(id);
      for (const a of anomalyScan.findings) {
        if (a.anomalyType === 'material_price_escalation') {
          const itemLabel = (a.title.split(':')[1] ?? '').replace(/\([^)]*\)/g, '').trim();
          const existing = findings.find(
            (f) =>
              f.category === 'material_price_escalation' &&
              itemLabel.length > 0 &&
              f.title.includes(itemLabel),
          );
          if (existing) {
            existing.observedValue = a.observedValue;
            existing.comparisonBaseline = a.comparisonBaseline;
            existing.methodOrRule = a.methodOrRule;
            existing.affectedPeriod = a.affectedPeriod;
            existing.isProvenRootCause = false;
            existing.evidenceRefs = a.sourceRecordIds;
            continue;
          }
        }
        findings.push(mapAnomalyToFinding(a));
      }
      for (const lim of anomalyScan.limitations) limitations.push(lim);

      const hasData = suppliers.length > 0 || purchaseOrders.length > 0 || anomalyScan.findings.length > 0;
      evidence.push({
        sourceCollection: 'suppliers,purchase_orders,supplier_payments',
        serviceName: 'getSupplierPurchaseSummaryReport + getPurchaseOrderStatusReport + detectAuthorizedBusinessAnomalies',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Analyzed ${suppliers.length} supplier(s) and ${purchaseOrders.length} purchase order(s) (${poStatus.totalOrders} total POs; ${supplierSummary.suppliers.length} active spend records; ${escalatingMaterials.length} material(s) showing >=5% unit-price escalation).`
          : `No suppliers or purchase orders recorded for ${ownedBiz.businessName}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData,
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? [] : ['No supplier or purchase order records found.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'business_health_analysis') {
      const perf = await getBusinessPerformanceAnalytics(businessId, biQuery);
      metrics.push(
        {
          key: 'net_profit_margin_percent',
          label: 'Net Profit Margin',
          value: perf.scorecard.financial.netProfitMarginPercent,
          unit: '%',
          source: 'getBusinessPerformanceAnalytics',
        },
        {
          key: 'work_order_completion_rate',
          label: 'Work Order Completion Rate',
          value: perf.scorecard.workOrders.completionRatePercent,
          unit: '%',
          source: 'getBusinessPerformanceAnalytics',
        },
        {
          key: 'production_yield_percent',
          label: 'Production Yield',
          value: perf.scorecard.production.yieldPercent,
          unit: '%',
          source: 'getBusinessPerformanceAnalytics',
        },
      );

      const hasData = perf.dataAvailability.calculatedMetrics.length > 0;
      evidence.push({
        sourceCollection: 'ledger_transactions,projects,work_orders,production_batches',
        serviceName: 'getBusinessPerformanceAnalytics',
        recordIds: [businessId],
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: `Cross-domain scorecard for ${ownedBiz.businessName}: Revenue ₹${perf.scorecard.financial.totalRevenue}, Net Profit ₹${perf.scorecard.financial.netProfit}, ${perf.scorecard.projects.totalProjects} project(s).`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData: perf.charts ? Object.values(perf.charts).filter(Boolean) : [],
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: perf.dataAvailability.unavailableMetrics,
        dataAvailable: hasData,
      };
    }

    // business_root_cause_analysis | business_risk_analysis
    const actor = {
      userId: context.authenticatedUserId,
      role: 'business_owner' as const,
      roles: ['business_owner' as const],
      permissions: [...context.permissions],
      isVerified: true,
    };
    const deterministicOnlyAdapter: MasterAiAgentAdapter = {
      isAvailable: () => false,
      analyzeFinancialFindings: async () => null,
    };
    const rca =
      capability === 'business_root_cause_analysis'
        ? await runRootCauseAnalysis(
            businessId,
            {
              financialYear: biQuery.financialYear,
              quarter: biQuery.quarter,
              month: biQuery.month,
              fromDate: biQuery.fromDate,
              toDate: biQuery.toDate,
              currency: context.currency,
              upcomingDays: biQuery.upcomingDays,
              includeAiNarrative: false,
            },
            actor,
            deterministicOnlyAdapter,
            input.requestId,
          )
        : await getBusinessInsights(
            businessId,
            {
              financialYear: biQuery.financialYear,
              quarter: biQuery.quarter,
              month: biQuery.month,
              fromDate: biQuery.fromDate,
              toDate: biQuery.toDate,
              currency: context.currency,
              upcomingDays: biQuery.upcomingDays,
              includeAiNarrative: false,
            },
            actor,
            deterministicOnlyAdapter,
            input.requestId,
          );

    const rcaFindings = 'findings' in rca ? rca.findings : [];
    for (const item of rcaFindings) {
      findings.push({
        category: item.category,
        title: item.title,
        severity:
          item.severity === 'critical' || item.severity === 'high'
            ? 'critical'
            : item.severity === 'medium'
              ? 'warning'
              : 'info',
        explanation:
          item.possibleContributingFactors.join(' ') || item.confidenceReason,
        metrics: item.supportingMetrics,
        evidenceRefs: item.evidenceSources,
      });
      if (item.severity === 'critical' || item.severity === 'high' || item.severity === 'medium') {
        risks.push({
          category: item.category,
          title: item.title,
          level: item.severity === 'critical' || item.severity === 'high' ? 'HIGH' : 'MODERATE',
          description: item.possibleContributingFactors.join(' ') || item.confidenceReason,
          mitigation: item.recommendedNextSteps[0],
        });
      }
      for (const action of item.recommendedNextSteps.slice(0, 2)) {
        recommendations.push({
          priority: item.severity === 'critical' || item.severity === 'high' ? 'HIGH' : 'MEDIUM',
          action,
          rationale: item.title,
          targetDomain: item.category,
        });
      }
    }

    const anomalyScan = await detectAuthorizedBusinessAnomalies({
      businessId,
      ownerId: context.authenticatedUserId,
      currency: context.currency,
      syntheticData: context.syntheticDataFlag,
      domains: ['financial', 'material_prices', 'projects', 'inventory', 'suppliers'],
    });
    for (const id of anomalyScan.sourceRecordIds) sourceRecordIds.add(id);
    for (const a of anomalyScan.findings) {
      findings.push(mapAnomalyToFinding(a));
    }

    metrics.push(
      {
        key: 'root_causes_detected',
        label: 'Quantified Root Causes Detected',
        value: rcaFindings.length,
        source: 'runRootCauseAnalysis',
      },
      {
        key: 'anomalies_detected',
        label: 'Explainable Anomaly Signals Detected',
        value: anomalyScan.findings.length,
        source: 'detectAuthorizedBusinessAnomalies',
      },
    );

    evidence.push({
      sourceCollection: 'revenue_records,expense_records,inventory_items,projects,production_batches,maintenance_records,purchase_orders',
      serviceName:
        capability === 'business_root_cause_analysis'
          ? 'runRootCauseAnalysis + detectAuthorizedBusinessAnomalies'
          : 'getBusinessInsights + detectAuthorizedBusinessAnomalies',
      recordIds: Array.from(sourceRecordIds).slice(0, 30),
      reportingPeriod: context.analysisPeriod.label,
      computedAt: nowIso,
      syntheticData: context.syntheticDataFlag,
    });

    const mergedLimitations = Array.from(
      new Set([...rca.dataAvailability.unavailableMetrics, ...anomalyScan.limitations]),
    );

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability,
      status:
        rca.dataAvailability.hasSufficientData || anomalyScan.findings.length > 0
          ? 'SUCCESS'
          : 'INSUFFICIENT_DATA',
      summary:
        rcaFindings.length > 0 || anomalyScan.findings.length > 0
          ? `Identified ${rcaFindings.length} root-cause rule signal(s) and ${anomalyScan.findings.length} explainable anomaly signal(s) for ${ownedBiz.businessName}.`
          : `No critical root-cause or anomaly signals triggered for ${ownedBiz.businessName} in ${context.analysisPeriod.label}.`,
      metrics,
      findings,
      risks,
      recommendations,
      chartData,
      evidence,
      sourceRecordIds: Array.from(sourceRecordIds),
      limitations: mergedLimitations,
      dataAvailable: rca.dataAvailability.hasSufficientData || anomalyScan.findings.length > 0,
    };
  },
};
