import { z } from 'zod/v3';
import { Types } from 'mongoose';
import {
  BadGatewayError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../../core/errors';
import { AuthenticatedUser, BusinessAccessRole } from '../../../core/types';
import {
  CentralRiskAssessmentAdapter,
  FinancialRiskAssessmentRequest,
  FinancialRiskMetric,
} from '../ai/central-risk-adapter.interface';
import {
  BusinessLiabilityModel,
  BusinessModel,
  FinancialAccountModel,
  LedgerTransactionModel,
  PurchaseOrderModel,
} from '../models';
import {
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { BusinessRiskAssessmentRequestInput } from '../validators/business-risk.validators';
import {
  getCashFlowAnalytics,
  getExecutiveDashboardOverview,
  getExpenseAnalytics,
  getFinancialAnalytics,
} from './bi-financial-analytics.service';
import { runFinancialReconciliation } from './financial-reconciliation.service';
import { recordAuditEvent } from './audit-log.service';

const centralRiskAssessmentSchema = z
  .object({
    score: z.number().finite(),
    category: z.string().trim().min(1),
    topReasons: z.tuple([
      z.string().trim().min(1),
      z.string().trim().min(1),
      z.string().trim().min(1),
    ]),
    redFlags: z.array(z.string().trim().min(1)),
    modelVersion: z.string().trim().min(1),
  })
  .strict();

export type CentralRiskAssessment = z.infer<typeof centralRiskAssessmentSchema>;

type ExecutiveOverview = Awaited<ReturnType<typeof getExecutiveDashboardOverview>>;
type FinancialAnalytics = Awaited<ReturnType<typeof getFinancialAnalytics>>;
type CashFlowAnalytics = Awaited<ReturnType<typeof getCashFlowAnalytics>>;
type ExpenseAnalytics = Awaited<ReturnType<typeof getExpenseAnalytics>>;

interface FinancialRiskSourceCounts {
  periodLedgerTransactions: number;
  cumulativeLedgerTransactions: number;
  cashAccountTransactions: number;
  cumulativeCashAccountTransactions: number;
  periodExpenseRecords: number;
  activeLiabilities: number;
  nonCancelledPurchaseOrders: number;
}

interface FinancialRiskAnalyticsSnapshot {
  overview: ExecutiveOverview;
  financial: FinancialAnalytics;
  cashFlow: CashFlowAnalytics;
  expenses: ExpenseAnalytics;
  sourceCounts: FinancialRiskSourceCounts;
  reconciliation: Awaited<ReturnType<typeof runFinancialReconciliation>>;
}

function createMetric(
  value: string | null,
  isAvailable: boolean,
  basis: FinancialRiskMetric['basis'],
  sourceCollections: string[],
  sourceRecordCount: number | null,
  calculationMethod: string,
  missingReason?: string
): FinancialRiskMetric {
  if (!isAvailable || value === null) {
    return {
      value: null,
      availability: 'missing',
      basis,
      sourceCollections,
      sourceRecordCount,
      calculationMethod,
      missingReason: missingReason ?? 'Source records or a valid calculation are unavailable.',
    };
  }
  return {
    value,
    availability: 'actual',
    basis,
    sourceCollections,
    sourceRecordCount,
    calculationMethod,
  };
}

function sumCashActivity(
  activities: CashFlowAnalytics['summary']['activities'],
  field: 'inflows' | 'outflows'
): string {
  const totalMinor = Object.values(activities).reduce(
    (total, activity) => total + parseSignedMoneyToMinorUnits(activity[field]),
    0n
  );
  return minorUnitsToDecimalString(totalMinor);
}

export function buildFinancialRiskAssessmentRequest(
  businessId: string,
  snapshot: FinancialRiskAnalyticsSnapshot
): FinancialRiskAssessmentRequest {
  const { overview, financial, cashFlow, expenses, sourceCounts, reconciliation } = snapshot;
  const period = financial.reportingPeriod;
  const periodDto = {
    financialYear: period.financialYear,
    quarter: period.quarter,
    month: period.month,
    fromDate: period.fromDate,
    toDate: period.toDate,
  };
  const hasLedgerActivity = sourceCounts.periodLedgerTransactions > 0;
  const totalsComplete =
    hasLedgerActivity && financial.healthIndicators.financialTotalsComplete;
  const comparisonComplete =
    hasLedgerActivity && financial.financialPeriodComparison.dataAvailability.comparisonPeriodComplete;
  const hasCashActivity = sourceCounts.cashAccountTransactions > 0;
  const hasCashBalanceSource = sourceCounts.cumulativeCashAccountTransactions > 0;
  const hasExpenseData = sourceCounts.periodExpenseRecords > 0;
  const hasLiabilityData = sourceCounts.activeLiabilities > 0;
  const hasPurchaseOrderData = sourceCounts.nonCancelledPurchaseOrders > 0;
  const snapshotDate = new Date().toISOString();
  const missingMetrics: string[] = [];

  const metric = (
    key: string,
    value: string | null,
    available: boolean,
    basis: FinancialRiskMetric['basis'],
    sourceCollections: string[],
    sourceRecordCount: number | null,
    calculationMethod: string,
    missingReason?: string
  ) => {
    const result = createMetric(
      value,
      available,
      basis,
      sourceCollections,
      sourceRecordCount,
      calculationMethod,
      missingReason
    );
    if (result.availability === 'missing') missingMetrics.push(key);
    return result;
  };

  const pnlSources = ['FinancialAccountModel', 'LedgerTransactionModel'];
  const incompleteReason = totalsComplete
    ? undefined
    : 'Selected-period ledger data is absent or contains unclassified financial lines.';
  const currentPnl = (key: string, value: string | null) =>
    metric(
      key,
      value,
      totalsComplete,
      'period_flow',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      'Existing P&L statement totals from posted/reversed double-entry ledger lines.',
      incompleteReason
    );

  const metrics: FinancialRiskAssessmentRequest['metrics'] = {
    revenueGrowthPercent: metric(
      'revenueGrowthPercent',
      financial.financialPeriodComparison.revenue.percentageChange,
      comparisonComplete && financial.financialPeriodComparison.revenue.percentageChange !== null,
      'comparison',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      `Existing period comparison (${financial.financialPeriodComparison.comparisonPeriod}).`,
      'Current or comparison-period revenue is incomplete or the growth rate is not calculable.'
    ),
    totalRevenue: currentPnl('totalRevenue', overview.kpis.totalRevenue),
    totalExpenses: currentPnl('totalExpenses', overview.kpis.totalExpenses),
    grossProfit: metric(
      'grossProfit',
      overview.kpis.grossProfit,
      totalsComplete && overview.kpis.grossProfit !== null,
      'period_flow',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      'Existing P&L gross profit; only available when COGS accounts and classified totals exist.',
      'Gross profit is unavailable because COGS data is absent or the selected-period totals are incomplete.'
    ),
    operatingProfit: currentPnl(
      'operatingProfit',
      overview.dataAvailability.financialTotalsComplete
        ? financial.financialPeriodComparison.operatingProfit.currentTotal
        : null
    ),
    netProfit: currentPnl('netProfit', overview.kpis.netProfit),
    grossProfitMarginPercent: metric(
      'grossProfitMarginPercent',
      financial.healthIndicators.grossProfitMarginPercent,
      totalsComplete && financial.healthIndicators.grossProfitMarginPercent !== null,
      'period_flow',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      'Existing financial analytics gross profit divided by revenue.',
      financial.healthIndicators.unavailableMetrics.find((item) =>
        item.toLowerCase().includes('gross profit margin')
      ) ?? 'Gross profit margin is unavailable for this period.'
    ),
    operatingProfitMarginPercent: metric(
      'operatingProfitMarginPercent',
      financial.healthIndicators.operatingProfitMarginPercent,
      totalsComplete && financial.healthIndicators.operatingProfitMarginPercent !== null,
      'period_flow',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      'Existing financial analytics operating profit divided by revenue.',
      'Operating profit margin is unavailable, including when revenue is zero.'
    ),
    netProfitMarginPercent: metric(
      'netProfitMarginPercent',
      financial.healthIndicators.netProfitMarginPercent,
      totalsComplete && financial.healthIndicators.netProfitMarginPercent !== null,
      'period_flow',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      'Existing financial analytics net profit divided by revenue.',
      'Net profit margin is unavailable, including when revenue is zero.'
    ),
    expenseGrowthPercent: metric(
      'expenseGrowthPercent',
      financial.financialPeriodComparison.expenses.percentageChange,
      comparisonComplete && financial.financialPeriodComparison.expenses.percentageChange !== null,
      'comparison',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      `Existing period comparison (${financial.financialPeriodComparison.comparisonPeriod}).`,
      'Current or comparison-period expense totals are incomplete or growth is not calculable.'
    ),
    netProfitGrowthPercent: metric(
      'netProfitGrowthPercent',
      financial.financialPeriodComparison.netProfit.percentageChange,
      comparisonComplete && financial.financialPeriodComparison.netProfit.percentageChange !== null,
      'comparison',
      pnlSources,
      sourceCounts.periodLedgerTransactions,
      `Existing period comparison (${financial.financialPeriodComparison.comparisonPeriod}).`,
      'Current or comparison-period profit totals are incomplete or growth is not calculable.'
    ),
    activeLoanPrincipalOutstanding: metric(
      'activeLoanPrincipalOutstanding',
      financial.outstandingPayments.activeLoansPrincipalOutstanding,
      hasLiabilityData,
      'current_snapshot',
      ['BusinessLiabilityModel'],
      sourceCounts.activeLiabilities,
      'Existing aggregate of active, partially paid, and overdue liability principal balances as observed now; historical balances are unavailable.',
      'No active liability records are available.'
    ),
    supplierPayablesOutstanding: metric(
      'supplierPayablesOutstanding',
      financial.outstandingPayments.supplierPayablesOutstanding,
      hasPurchaseOrderData,
      'current_snapshot',
      ['PurchaseOrderModel', 'SupplierPaymentModel'],
      sourceCounts.nonCancelledPurchaseOrders,
      'Existing supplier purchase summary after recorded payments as observed now; historical balances are unavailable.',
      'No non-cancelled supplier purchase orders are available.'
    ),
    paidExpenseTotal: metric(
      'paidExpenseTotal',
      expenses.summary.paidTotal,
      hasExpenseData,
      'current_snapshot',
      ['ExpenseRecordModel'],
      sourceCounts.periodExpenseRecords,
      'Selected-period expense records with their current payment status; historical payment status is unavailable.',
      'No expense records are available for the selected period.'
    ),
    pendingExpenseTotal: metric(
      'pendingExpenseTotal',
      expenses.summary.pendingTotal,
      hasExpenseData,
      'current_snapshot',
      ['ExpenseRecordModel'],
      sourceCounts.periodExpenseRecords,
      'Selected-period expense records currently marked pending; historical payment status is unavailable.',
      'No expense records are available for the selected period.'
    ),
    overdueExpenseTotal: metric(
      'overdueExpenseTotal',
      expenses.summary.overdueTotal,
      hasExpenseData,
      'current_snapshot',
      ['ExpenseRecordModel'],
      sourceCounts.periodExpenseRecords,
      'Selected-period expense records currently marked overdue; historical payment status is unavailable.',
      'No expense records are available for the selected period.'
    ),
    cashInflows: metric(
      'cashInflows',
      sumCashActivity(cashFlow.summary.activities, 'inflows'),
      hasCashActivity,
      'period_flow',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cashAccountTransactions,
      'Sum of classified cash-equivalent inflows from the existing cash-flow statement.',
      'No cash-equivalent transactions are available in the selected period.'
    ),
    cashOutflows: metric(
      'cashOutflows',
      sumCashActivity(cashFlow.summary.activities, 'outflows'),
      hasCashActivity,
      'period_flow',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cashAccountTransactions,
      'Sum of classified cash-equivalent outflows from the existing cash-flow statement.',
      'No cash-equivalent transactions are available in the selected period.'
    ),
    netCashFlow: metric(
      'netCashFlow',
      cashFlow.summary.netChangeInCash,
      hasCashActivity,
      'period_flow',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cashAccountTransactions,
      'Existing cash-flow statement net change in cash.',
      'No cash-equivalent transactions are available in the selected period.'
    ),
    openingCashBalance: metric(
      'openingCashBalance',
      cashFlow.summary.openingCashBalance,
      hasCashBalanceSource,
      'period_end_balance',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cumulativeCashAccountTransactions,
      'Existing cash-flow statement opening cash balance.',
      'No cash-account ledger history is available through the selected period.'
    ),
    closingCashBalance: metric(
      'closingCashBalance',
      cashFlow.summary.closingCashBalance,
      hasCashBalanceSource,
      'period_end_balance',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cumulativeCashAccountTransactions,
      'Existing cash-flow statement closing cash balance.',
      'No cash-account ledger history is available through the selected period.'
    ),
    workingCapital: metric(
      'workingCapital',
      financial.healthIndicators.workingCapital,
      sourceCounts.cumulativeLedgerTransactions > 0,
      'period_end_balance',
      ['FinancialAccountModel', 'LedgerTransactionModel'],
      sourceCounts.cumulativeLedgerTransactions,
      'Existing balance sheet current assets less current liabilities as of the period end.',
      'No ledger history is available to establish period-end working capital.'
    ),
    totalObligationsTracked: metric(
      'totalObligationsTracked',
      null,
      false,
      'current_snapshot',
      ['ExpenseRecordModel', 'PurchaseOrderModel', 'BusinessLiabilityModel'],
      null,
      'Not calculated: existing analytics explicitly marks the combined total unavailable to prevent double counting.',
      financial.outstandingPayments.totalObligationsUnavailableReason
    ),
  };

  return {
    businessId,
    reportingPeriod: periodDto,
    financialYear: period.financialYear,
    currency: financial.currency,
    metrics,
    completeness: {
      hasLedgerActivity,
      hasCashActivity,
      currentPeriodTotalsComplete: totalsComplete,
      comparisonPeriodTotalsComplete: comparisonComplete,
      missingMetrics,
      unavailableMetrics: Array.from(
        new Set([
          ...financial.healthIndicators.unavailableMetrics,
          ...financial.financialPeriodComparison.dataAvailability.unavailableMetrics,
        ])
      ),
    },
    financialStatementConsistency: {
      available: hasLedgerActivity,
      status: hasLedgerActivity ? reconciliation.status : null,
      discrepancyCount: hasLedgerActivity ? reconciliation.discrepancies.length : null,
      sourcePeriod: { fromDate: period.fromDate, toDate: period.toDate },
      ...(hasLedgerActivity ? {} : { missingReason: 'No ledger activity in the selected period.' }),
    },
    dataSources: [
      {
        collection: 'ledger_transactions',
        recordCount: sourceCounts.periodLedgerTransactions,
        period: { fromDate: period.fromDate, toDate: period.toDate },
        observationDate: null,
      },
      {
        collection: 'ledger_transactions',
        recordCount: sourceCounts.cumulativeLedgerTransactions,
        period: { fromDate: null, toDate: period.toDate },
        observationDate: null,
      },
      {
        collection: 'expense_records',
        recordCount: sourceCounts.periodExpenseRecords,
        period: { fromDate: period.fromDate, toDate: period.toDate },
        observationDate: snapshotDate,
      },
      {
        collection: 'ledger_transactions',
        recordCount: sourceCounts.cashAccountTransactions,
        period: { fromDate: period.fromDate, toDate: period.toDate },
        observationDate: null,
      },
      {
        collection: 'ledger_transactions',
        recordCount: sourceCounts.cumulativeCashAccountTransactions,
        period: { fromDate: null, toDate: period.toDate },
        observationDate: null,
      },
      {
        collection: 'business_liabilities',
        recordCount: sourceCounts.activeLiabilities,
        period: { fromDate: null, toDate: snapshotDate },
        observationDate: snapshotDate,
      },
      {
        collection: 'purchase_orders',
        recordCount: sourceCounts.nonCancelledPurchaseOrders,
        period: { fromDate: null, toDate: snapshotDate },
        observationDate: snapshotDate,
      },
    ],
  };
}

export async function buildFinancialRiskData(
  businessId: string,
  params: BusinessRiskAssessmentRequestInput
): Promise<FinancialRiskAssessmentRequest> {
  const query = {
    ...params,
    page: 1,
    limit: 1,
    upcomingDays: 30,
  };
  const financial = await getFinancialAnalytics(businessId, query);
  const periodStart = new Date(financial.reportingPeriod.fromDate);
  const periodEnd = new Date(financial.reportingPeriod.toDate);

  const [overview, cashFlow, expenses, reconciliation, accounts] = await Promise.all([
    getExecutiveDashboardOverview(businessId, query),
    getCashFlowAnalytics(businessId, query),
    getExpenseAnalytics(businessId, query),
    runFinancialReconciliation(businessId, {
      fromDate: periodStart,
      toDate: periodEnd,
      currency: params.currency,
    }),
    FinancialAccountModel.find({
      businessId,
      currency: params.currency,
      isCashEquivalent: true,
    }).select('_id'),
  ]);
  const accountIds = accounts.map((account) => account._id);
  const [
    periodLedgerTransactions,
    cumulativeLedgerTransactions,
    cashAccountTransactions,
    cumulativeCashAccountTransactions,
    activeLiabilities,
    nonCancelledPurchaseOrders,
  ] = await Promise.all([
    LedgerTransactionModel.countDocuments({
      businessId,
      currency: params.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $gte: periodStart, $lte: periodEnd },
    }),
    LedgerTransactionModel.countDocuments({
      businessId,
      currency: params.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lte: periodEnd },
    }),
    accountIds.length === 0
      ? Promise.resolve(0)
      : LedgerTransactionModel.countDocuments({
          businessId,
          currency: params.currency,
          status: { $in: ['posted', 'reversed'] },
          transactionDate: { $gte: periodStart, $lte: periodEnd },
          lines: { $elemMatch: { accountId: { $in: accountIds } } },
        }),
    accountIds.length === 0
      ? Promise.resolve(0)
      : LedgerTransactionModel.countDocuments({
          businessId,
          currency: params.currency,
          status: { $in: ['posted', 'reversed'] },
          transactionDate: { $lte: periodEnd },
          lines: { $elemMatch: { accountId: { $in: accountIds } } },
        }),
    BusinessLiabilityModel.countDocuments({
      businessId,
      currency: params.currency,
      status: { $in: ['active', 'partially_paid', 'overdue'] },
    }),
    PurchaseOrderModel.countDocuments({
      businessId,
      currency: params.currency,
      status: { $ne: 'cancelled' },
    }),
  ]);

  return buildFinancialRiskAssessmentRequest(businessId, {
    overview,
    financial,
    cashFlow,
    expenses,
    reconciliation,
    sourceCounts: {
      periodLedgerTransactions,
      cumulativeLedgerTransactions,
      cashAccountTransactions,
      cumulativeCashAccountTransactions,
      periodExpenseRecords: expenses.summary.recordCount,
      activeLiabilities,
      nonCancelledPurchaseOrders,
    },
  });
}

export async function requestCentralFinancialRiskAssessment(params: {
  businessId: string;
  actor: AuthenticatedUser;
  authorizedOwnerId: string;
  authorizedAccessRole: BusinessAccessRole;
  query: BusinessRiskAssessmentRequestInput;
  adapter?: CentralRiskAssessmentAdapter;
  requestId?: string;
}) {
  const {
    businessId,
    actor,
    authorizedOwnerId,
    authorizedAccessRole,
    query,
    adapter,
    requestId,
  } = params;
  if (!['business_owner', 'admin', 'super_admin'].includes(actor.role)) {
    throw new ForbiddenError('Financial risk assessment access is not permitted', 'FORBIDDEN_ROLE');
  }
  if (!Types.ObjectId.isValid(businessId)) {
    throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER');
  }
  if (
    authorizedAccessRole !== 'primary_owner' &&
    authorizedAccessRole !== 'authorized_representative' &&
    !['admin', 'super_admin'].includes(actor.role)
  ) {
    throw new ForbiddenError('Financial risk assessment access is not permitted', 'FORBIDDEN_ROLE');
  }
  const business = await BusinessModel.findOne({
    _id: businessId,
    ownerId: authorizedOwnerId,
    isActive: true,
  }).select('_id ownerId');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  if (!adapter) {
    throw new ServiceUnavailableError(
      'Central risk assessment service is not configured',
      'CENTRAL_RISK_SERVICE_UNAVAILABLE'
    );
  }

  const financialData = await buildFinancialRiskData(businessId, query);
  const rawAssessment = await adapter.assessFinancialRisk(financialData);
  const parsedAssessment = centralRiskAssessmentSchema.safeParse(rawAssessment);
  if (!parsedAssessment.success) {
    throw new BadGatewayError(
      'Central risk service returned an invalid normalized assessment',
      'INVALID_CENTRAL_RISK_RESPONSE'
    );
  }

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'CENTRAL_FINANCIAL_RISK_ASSESSMENT_REQUESTED',
    entityType: 'ai_analysis',
    entityId: `${businessId}:${financialData.financialYear}:${financialData.reportingPeriod.fromDate}`,
    newState: {
      modelVersion: parsedAssessment.data.modelVersion,
      missingMetrics: financialData.completeness.missingMetrics,
      reportingPeriod: financialData.reportingPeriod,
    },
    requestId,
  });

  return {
    businessId,
    currency: financialData.currency,
    financialYear: financialData.financialYear,
    reportingPeriod: financialData.reportingPeriod,
    financialMetrics: financialData,
    riskAssessment: {
      ...parsedAssessment.data,
      explanationType: 'central_ai_generated' as const,
    },
  };
}
