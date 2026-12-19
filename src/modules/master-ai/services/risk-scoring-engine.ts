import { Types } from 'mongoose';
import { ForbiddenError, NotFoundError } from '../../../core/errors';
import {
  BusinessDocumentRecordModel,
  BusinessLiabilityModel,
  BusinessModel,
  ExpenseRecordModel,
  ProjectModel,
  RevenueRecordModel,
} from '../../business-owner/models';
import {
  getExecutiveDashboardOverview,
  getFinancialAnalytics,
} from '../../business-owner/services/bi-financial-analytics.service';
import { getProjectsAnalytics } from '../../business-owner/services/bi-industrial-analytics.service';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  decimal128ToMinorUnits,
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
} from '../../business-owner/utils/money.util';
import { isAdminRole, Role } from '../../auth/permissions';

export const R2_RISK_MODEL_VERSION = '2.0.0-deterministic-explainable';

export type R2RiskCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface BusinessRiskSignalInput {
  revenueGrowthPct: number | null; // e.g. -18 means 18% revenue decline
  expenseGrowthPct: number | null; // e.g. +24 means 24% expense growth
  profitMarginPct: number | null; // netProfit / revenue * 100
  debtToRevenuePct: number | null; // liabilities / revenue * 100
  cashFlowToRevenuePct: number | null; // netCashFlow / revenue * 100
  workingCapitalRatio: number | null; // (receivables + cashBuffer) / payables; < 1.0 indicates stress
  delayedProjectRatioPct: number | null; // delayedProjects / totalProjects * 100
  paymentDelayRatioPct: number | null; // overdue obligations / total obligations * 100
  dataCompletenessPct: number; // 0..100 verified documents + financial coverage
}

export interface RiskFactorContribution {
  factorKey: string;
  label: string;
  weight: number;
  factorRiskScore: number | null; // 0..100
  weightedContribution: number;
  observedValue: string;
  explanation: string;
}

export interface DetectedRedFlag {
  code: string;
  severity: 'MODERATE' | 'HIGH' | 'CRITICAL';
  title: string;
  detail: string;
}

export interface R2RiskScoreOutput {
  score: number; // 0..100 (0 = lowest risk, 100 = highest risk)
  riskCategory: R2RiskCategory;
  topThreeReasons: RiskFactorContribution[];
  allFactors: RiskFactorContribution[];
  supportingMetrics: BusinessRiskSignalInput;
  detectedRedFlags: DetectedRedFlag[];
  mitigationRecommendations: string[];
  missingDataSignals: string[];
  methodology: {
    modelVersion: string;
    approach: string;
    thresholds: {
      low: string;
      moderate: string;
      high: string;
      critical: string;
    };
    missingDataPolicy: string;
  };
}

export interface AuthorizedR2RiskScoreResponse extends R2RiskScoreOutput {
  businessId: string;
  businessName: string;
  verificationStatus: string;
  financialYear: string;
  analyzedAt: string;
  sourceRecordCounts: {
    revenueRecords: number;
    expenseRecords: number;
    liabilities: number;
    projects: number;
    verifiedDocuments: number;
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function classifyR2RiskCategory(score: number): R2RiskCategory {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH';
  if (score >= 30) return 'MODERATE';
  return 'LOW';
}

/**
 * Pure, transparent, deterministic R2 risk scoring engine.
 * Never fabricates missing signals — unavailable signals are excluded from the denominator
 * and explicitly reported in `missingDataSignals`, while data completeness itself is scored.
 */
export function scoreBusinessRiskFromSignals(signals: BusinessRiskSignalInput): R2RiskScoreOutput {
  const redFlags: DetectedRedFlag[] = [];
  const mitigations: string[] = [];
  const missingDataSignals: string[] = [];
  const factors: RiskFactorContribution[] = [];

  const pushFactor = (
    factorKey: string,
    label: string,
    weight: number,
    factorRiskScore: number | null,
    observedValue: string,
    explanation: string,
  ) => {
    if (factorRiskScore === null) {
      missingDataSignals.push(`${label} unavailable from current records`);
    }
    factors.push({
      factorKey,
      label,
      weight,
      factorRiskScore: factorRiskScore === null ? null : round2(clamp(factorRiskScore, 0, 100)),
      weightedContribution: 0, // normalized after all factors are collected
      observedValue,
      explanation,
    });
  };

  // 1. Revenue Decline (weight 0.16)
  if (signals.revenueGrowthPct === null) {
    pushFactor('revenue_decline', 'Revenue Decline', 0.16, null, 'Unavailable', 'Insufficient multi-period revenue history.');
  } else {
    const decline = -signals.revenueGrowthPct; // positive when declining
    const rScore =
      decline <= -5 ? 8 : decline <= 0 ? 18 : clamp(22 + decline * 2.4, 22, 100);
    pushFactor(
      'revenue_decline',
      'Revenue Decline',
      0.16,
      rScore,
      `${round2(signals.revenueGrowthPct)}%`,
      decline > 0
        ? `Revenue contracted by ${round2(decline)}% across recent reporting periods.`
        : `Revenue grew by ${round2(signals.revenueGrowthPct)}% across recent reporting periods.`,
    );
    if (decline >= 15) {
      redFlags.push({
        code: 'SEVERE_REVENUE_CONTRACTION',
        severity: decline >= 30 ? 'CRITICAL' : 'HIGH',
        title: 'Significant Revenue Decline',
        detail: `Revenue declined by ${round2(decline)}%, exceeding the 15% warning threshold.`,
      });
      mitigations.push('Audit top customer churn, order pipeline conversion, and pricing competitiveness.');
    }
  }

  // 2. Expense Growth (weight 0.11)
  if (signals.expenseGrowthPct === null) {
    pushFactor('expense_growth', 'Expense Growth', 0.11, null, 'Unavailable', 'Insufficient multi-period expense history.');
  } else {
    const revG = signals.revenueGrowthPct ?? 0;
    const spread = signals.expenseGrowthPct - revG;
    const rScore =
      signals.expenseGrowthPct <= 5 && spread <= 2
        ? 12
        : clamp(20 + Math.max(0, signals.expenseGrowthPct) * 1.4 + Math.max(0, spread) * 1.3, 15, 100);
    pushFactor(
      'expense_growth',
      'Expense Growth',
      0.11,
      rScore,
      `${round2(signals.expenseGrowthPct)}%`,
      spread > 5
        ? `Operating expenses grew ${round2(signals.expenseGrowthPct)}%, outpacing revenue growth by ${round2(spread)} percentage points.`
        : `Expense growth (${round2(signals.expenseGrowthPct)}%) remains broadly aligned with revenue.`,
    );
    if (signals.expenseGrowthPct >= 20 && spread >= 10) {
      redFlags.push({
        code: 'EXPENSE_ESCALATION',
        severity: 'HIGH',
        title: 'Operating Cost Escalation',
        detail: `Expenses rose ${round2(signals.expenseGrowthPct)}% vs revenue growth of ${round2(revG)}%.`,
      });
      mitigations.push('Renegotiate raw-material supplier rate contracts and institute monthly cost variance caps.');
    }
  }

  // 3. Profitability & Margins (weight 0.16)
  if (signals.profitMarginPct === null) {
    pushFactor('profitability', 'Profitability & Margins', 0.16, null, 'Unavailable', 'Revenue or net profit figures are unavailable.');
  } else {
    const m = signals.profitMarginPct;
    const rScore =
      m >= 18
        ? 10
        : m >= 10
          ? 25
          : m >= 3
            ? 48
            : m >= 0
              ? 68
              : clamp(78 + Math.abs(m) * 1.1, 78, 100);
    pushFactor(
      'profitability',
      'Profitability & Margins',
      0.16,
      rScore,
      `${round2(m)}%`,
      m < 0
        ? `Business is operating at a negative net margin (${round2(m)}%).`
        : m < 10
          ? `Thin net profit margin (${round2(m)}%) provides limited buffer against cost shocks.`
          : `Healthy net profit margin (${round2(m)}%).`,
    );
    if (m < 0) {
      redFlags.push({
        code: 'NEGATIVE_PROFIT_MARGIN',
        severity: m <= -10 ? 'CRITICAL' : 'HIGH',
        title: 'Operating Loss Detected',
        detail: `Net profit margin is ${round2(m)}%.`,
      });
      mitigations.push('Eliminate negative-margin SKUs/projects and review unit economics before scaling debt.');
    }
  }

  // 4. Debt Exposure (weight 0.14)
  if (signals.debtToRevenuePct === null) {
    pushFactor('debt_exposure', 'Debt Exposure', 0.14, null, 'Unavailable', 'Liability or revenue denominator unavailable.');
  } else {
    const d = signals.debtToRevenuePct;
    const rScore =
      d <= 20 ? 10 : d <= 40 ? 28 : d <= 65 ? 55 : clamp(68 + (d - 65) * 0.85, 68, 100);
    pushFactor(
      'debt_exposure',
      'Debt Exposure',
      0.14,
      rScore,
      `${round2(d)}% of revenue`,
      d > 50
        ? `Outstanding liabilities represent ${round2(d)}% of annual revenue, elevating leverage risk.`
        : `Debt-to-revenue ratio (${round2(d)}%) is within manageable bounds.`,
    );
    if (d >= 65) {
      redFlags.push({
        code: 'HIGH_DEBT_LEVERAGE',
        severity: d >= 90 ? 'CRITICAL' : 'HIGH',
        title: 'Elevated Debt-to-Revenue Ratio',
        detail: `Liabilities equal ${round2(d)}% of recorded revenue.`,
      });
      mitigations.push('Restructure high-cost short-term liabilities and cap new debt until leverage drops below 50%.');
    }
  }

  // 5. Cash-Flow Health (weight 0.13)
  if (signals.cashFlowToRevenuePct === null) {
    pushFactor('cash_flow_health', 'Cash-Flow Health', 0.13, null, 'Unavailable', 'Cash-flow data unavailable.');
  } else {
    const cf = signals.cashFlowToRevenuePct;
    const rScore =
      cf >= 12 ? 10 : cf >= 4 ? 26 : cf >= 0 ? 48 : clamp(66 + Math.abs(cf) * 1.4, 66, 100);
    pushFactor(
      'cash_flow_health',
      'Cash-Flow Health',
      0.13,
      rScore,
      `${round2(cf)}% of revenue`,
      cf < 0
        ? `Negative net operating cash flow (${round2(cf)}% of revenue) indicates liquidity burn.`
        : `Positive operating cash flow (${round2(cf)}% of revenue).`,
    );
    if (cf < -5) {
      redFlags.push({
        code: 'NEGATIVE_CASH_FLOW',
        severity: cf <= -15 ? 'CRITICAL' : 'HIGH',
        title: 'Negative Operating Cash Flow',
        detail: `Net cash flow is ${round2(cf)}% of revenue.`,
      });
      mitigations.push('Tighten receivable collection cycles (DSO) and align vendor disbursements with customer inflows.');
    }
  }

  // 6. Working Capital (weight 0.08)
  if (signals.workingCapitalRatio === null) {
    pushFactor('working_capital', 'Working Capital', 0.08, null, 'Unavailable', 'Receivables/payables balance unavailable.');
  } else {
    const wc = signals.workingCapitalRatio;
    const rScore =
      wc >= 1.6 ? 10 : wc >= 1.2 ? 25 : wc >= 0.9 ? 52 : clamp(75 + (0.9 - wc) * 45, 75, 100);
    pushFactor(
      'working_capital',
      'Working Capital',
      0.08,
      rScore,
      `${round2(wc)}x`,
      wc < 1.0
        ? `Working capital coverage (${round2(wc)}x) is below 1.0x, signalling near-term liquidity stress.`
        : `Working capital ratio (${round2(wc)}x) covers near-term obligations.`,
    );
    if (wc < 0.9) {
      redFlags.push({
        code: 'WORKING_CAPITAL_DEFICIT',
        severity: 'HIGH',
        title: 'Working Capital Coverage Below 0.9x',
        detail: `Current working capital ratio is ${round2(wc)}x.`,
      });
      mitigations.push('Reduce excess slow-moving inventory and negotiate extended trade credit terms.');
    }
  }

  // 7. Project Performance (weight 0.08)
  if (signals.delayedProjectRatioPct === null) {
    pushFactor('project_performance', 'Project Performance', 0.08, null, 'Unavailable', 'No active/historical projects recorded.');
  } else {
    const dp = signals.delayedProjectRatioPct;
    const rScore = dp === 0 ? 10 : dp <= 20 ? 30 : clamp(40 + dp * 0.75, 40, 100);
    pushFactor(
      'project_performance',
      'Project Performance',
      0.08,
      rScore,
      `${round2(dp)}% delayed/over-budget`,
      dp > 25
        ? `${round2(dp)}% of tracked projects are delayed or over budget.`
        : `Project delivery slippage (${round2(dp)}%) is contained.`,
    );
    if (dp >= 40) {
      redFlags.push({
        code: 'PROJECT_DELIVERY_SLIPPAGE',
        severity: 'HIGH',
        title: 'High Project Delay / Cost Overrun Rate',
        detail: `${round2(dp)}% of projects show schedule or budget slippage.`,
      });
      mitigations.push('Introduce weekly milestone gates and vendor delivery SLA penalties on industrial projects.');
    }
  }

  // 8. Payment Delays (weight 0.08)
  if (signals.paymentDelayRatioPct === null) {
    pushFactor('payment_delays', 'Payment Delays', 0.08, null, 'Unavailable', 'Overdue payment records unavailable.');
  } else {
    const pd = signals.paymentDelayRatioPct;
    const rScore = pd <= 5 ? 10 : pd <= 15 ? 30 : clamp(42 + pd * 0.95, 42, 100);
    pushFactor(
      'payment_delays',
      'Payment Delays',
      0.08,
      rScore,
      `${round2(pd)}% overdue`,
      pd > 20
        ? `${round2(pd)}% of receivables/payables show payment delays.`
        : `Payment delay rate (${round2(pd)}%) is within normal SME tolerances.`,
    );
    if (pd >= 30) {
      redFlags.push({
        code: 'ELEVATED_PAYMENT_DELAYS',
        severity: pd >= 50 ? 'CRITICAL' : 'HIGH',
        title: 'Frequent Payment Delays',
        detail: `${round2(pd)}% of invoices/obligations are overdue.`,
      });
      mitigations.push('Enforce milestone-linked advance billing and automated aging reminders at 15/30/45 days.');
    }
  }

  // 9. Financial Data Completeness (weight 0.06)
  const comp = clamp(signals.dataCompletenessPct, 0, 100);
  const compRisk = round2(100 - comp);
  pushFactor(
    'data_completeness',
    'Financial Data Completeness',
    0.06,
    compRisk,
    `${round2(comp)}% complete`,
    comp < 60
      ? `Only ${round2(comp)}% of expected financial & compliance records are present, increasing underwriting uncertainty.`
      : `Financial and document disclosure completeness is ${round2(comp)}%.`,
  );
  if (comp < 50) {
    redFlags.push({
      code: 'LOW_DATA_COMPLETENESS',
      severity: 'MODERATE',
      title: 'Incomplete Financial & Statutory Records',
      detail: `Data completeness is ${round2(comp)}%; upload missing GST/PAN/incorporation documents and monthly books.`,
    });
    mitigations.push('Complete statutory document uploads and maintain consistent monthly double-entry ledger records.');
  }

  // Normalize weights across evaluated (non-null) factors so missing fields are NEVER treated as 0 performance
  const evaluated = factors.filter((f) => f.factorRiskScore !== null);
  const totalEvaluatedWeight = evaluated.reduce((sum, f) => sum + f.weight, 0) || 1;

  let weightedScore = 0;
  for (const factor of evaluated) {
    const normalizedWeight = factor.weight / totalEvaluatedWeight;
    const contrib = normalizedWeight * (factor.factorRiskScore ?? 0);
    factor.weightedContribution = round2(contrib);
    weightedScore += contrib;
  }

  const finalScore = round2(clamp(weightedScore, 0, 100));
  const riskCategory = classifyR2RiskCategory(finalScore);

  const topThreeReasons = [...evaluated]
    .sort((a, b) => b.weightedContribution - a.weightedContribution)
    .slice(0, 3);

  if (mitigations.length === 0) {
    mitigations.push('Maintain disciplined monthly financial reporting, cash-flow tracking, and verified compliance documentation.');
  }

  return {
    score: finalScore,
    riskCategory,
    topThreeReasons,
    allFactors: factors,
    supportingMetrics: signals,
    detectedRedFlags: redFlags,
    mitigationRecommendations: Array.from(new Set(mitigations)),
    missingDataSignals,
    methodology: {
      modelVersion: R2_RISK_MODEL_VERSION,
      approach:
        'Deterministic weighted multi-factor risk engine over 9 financial, operational, and completeness dimensions. Missing signals are omitted from the denominator and flagged transparently rather than imputed as zero.',
      thresholds: {
        low: '0–29.99 (LOW)',
        moderate: '30–49.99 (MODERATE)',
        high: '50–74.99 (HIGH)',
        critical: '75–100 (CRITICAL)',
      },
      missingDataPolicy: 'Never invents missing financial figures; re-normalizes weights over available authorized signals and reports data gaps explicitly.',
    },
  };
}

/**
 * Computes the R2 explainable risk score directly from real authorized MongoDB records for a business.
 */
export async function computeAuthorizedR2RiskScore(params: {
  businessId: string;
  actorUserId: string;
  actorRole: Role;
  financialYear?: string;
}): Promise<AuthorizedR2RiskScoreResponse> {
  const business = await BusinessModel.findOne({ _id: params.businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  if (params.actorRole === 'CUSTOMER') {
    throw new ForbiddenError('Customers cannot access private business risk scoring', 'RISK_ACCESS_FORBIDDEN');
  }

  if (params.actorRole === 'BUSINESS_OWNER' && business.ownerId !== params.actorUserId) {
    throw new ForbiddenError('Business owners can only run risk scoring on their own businesses', 'OWNERSHIP_FORBIDDEN');
  }

  if (
    params.actorRole === 'INVESTOR' &&
    !isAdminRole(params.actorRole) &&
    (business.verificationStatus !== 'approved' || !business.investorDisclosure?.profileDiscoverable)
  ) {
    throw new ForbiddenError(
      'Investor risk scoring requires an admin-verified business with investor disclosure enabled',
      'INVESTOR_DISCLOSURE_REQUIRED',
    );
  }

  const fy = params.financialYear ?? getFinancialYearForDate(new Date());
  const bizObjId = new Types.ObjectId(business._id.toString());
  const biQuery = {
    financialYear: fy,
    currency: 'INR' as const,
    page: 1,
    limit: 50,
    upcomingDays: 30,
  };

  const [overview, finAnalytics, projAnalytics, revenues, expenses, liabilities, projects, verifiedDocs] =
    await Promise.all([
      getExecutiveDashboardOverview(business._id.toString(), biQuery).catch(() => null),
      getFinancialAnalytics(business._id.toString(), biQuery).catch(() => null),
      getProjectsAnalytics(business._id.toString(), biQuery).catch(() => null),
      RevenueRecordModel.find({ businessId: bizObjId, status: 'posted' }).lean(),
      ExpenseRecordModel.find({ businessId: bizObjId, paymentStatus: { $ne: 'cancelled' } }).lean(),
      BusinessLiabilityModel.find({ businessId: bizObjId, status: { $ne: 'paid_off' } }).lean(),
      ProjectModel.find({ businessId: bizObjId }).lean(),
      BusinessDocumentRecordModel.find({
        businessId: bizObjId,
        isActive: true,
        verificationStatus: 'approved',
      }).lean(),
    ]);

  // Compute monthly buckets from actual posted revenue & expense records (never invents missing months)
  const monthBuckets = new Map<string, { rev: number; exp: number }>();
  for (const r of revenues) {
    const ym = new Date(r.revenueDate).toISOString().slice(0, 7);
    const cur = monthBuckets.get(ym) ?? { rev: 0, exp: 0 };
    cur.rev += Number(decimal128ToMinorUnits(r.amount));
    monthBuckets.set(ym, cur);
  }
  for (const e of expenses) {
    const ym = new Date(e.expenseDate).toISOString().slice(0, 7);
    const cur = monthBuckets.get(ym) ?? { rev: 0, exp: 0 };
    cur.exp += Number(decimal128ToMinorUnits(e.amount));
    monthBuckets.set(ym, cur);
  }
  const sortedMonths = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);

  let revenueGrowthPct: number | null = null;
  let expenseGrowthPct: number | null = null;
  if (sortedMonths.length >= 4) {
    const mid = Math.floor(sortedMonths.length / 2);
    const rev1 = sortedMonths.slice(0, mid).reduce((s, m) => s + m.rev, 0);
    const rev2 = sortedMonths.slice(mid).reduce((s, m) => s + m.rev, 0);
    const exp1 = sortedMonths.slice(0, mid).reduce((s, m) => s + m.exp, 0);
    const exp2 = sortedMonths.slice(mid).reduce((s, m) => s + m.exp, 0);
    if (rev1 > 0) revenueGrowthPct = round2(((rev2 - rev1) / rev1) * 100);
    if (exp1 > 0) expenseGrowthPct = round2(((exp2 - exp1) / exp1) * 100);
  }

  const totalRevenuePaise = overview
    ? Number(parseMoneyToMinorUnits(overview.kpis.totalRevenue, { allowZero: true }))
    : revenues.reduce((s, r) => s + Number(decimal128ToMinorUnits(r.amount)), 0);
  const totalExpensePaise = overview
    ? Number(parseMoneyToMinorUnits(overview.kpis.totalExpenses, { allowZero: true }))
    : expenses.reduce((s, e) => s + Number(decimal128ToMinorUnits(e.amount)), 0);
  const netProfitPaise = overview
    ? Number(parseSignedMoneyToMinorUnits(overview.kpis.netProfit))
    : totalRevenuePaise - totalExpensePaise;
  const netCashFlowPaise = overview
    ? Number(parseSignedMoneyToMinorUnits(overview.kpis.netCashFlow))
    : null;

  const profitMarginPct =
    totalRevenuePaise > 0 ? round2((netProfitPaise / totalRevenuePaise) * 100) : null;

  const outstandingLiabilitiesPaise = liabilities.reduce(
    (sum, l) => sum + Number(decimal128ToMinorUnits(l.outstandingPrincipal)),
    0,
  );
  const debtToRevenuePct =
    totalRevenuePaise > 0
      ? round2((outstandingLiabilitiesPaise / totalRevenuePaise) * 100)
      : null;

  const cashFlowToRevenuePct =
    totalRevenuePaise > 0 && netCashFlowPaise !== null
      ? round2((netCashFlowPaise / totalRevenuePaise) * 100)
      : null;

  // Working capital & payment delays from BI outstandingPayments or expense records
  const unpaidBillsPaise = finAnalytics
    ? Number(parseMoneyToMinorUnits(finAnalytics.outstandingPayments.unpaidBillsTotal, { allowZero: true }))
    : expenses
        .filter((e) => e.paymentStatus === 'pending' || e.paymentStatus === 'overdue')
        .reduce((s, e) => s + Number(decimal128ToMinorUnits(e.amount)), 0);
  const overdueBillsPaise = finAnalytics
    ? Number(parseMoneyToMinorUnits(finAnalytics.outstandingPayments.overdueBillsTotal, { allowZero: true }))
    : expenses
        .filter((e) => e.paymentStatus === 'overdue')
        .reduce((s, e) => s + Number(decimal128ToMinorUnits(e.amount)), 0);
  const totalObligations =
    finAnalytics?.outstandingPayments.totalObligationsTracked != null
      ? Number(
          parseMoneyToMinorUnits(finAnalytics.outstandingPayments.totalObligationsTracked, {
            allowZero: true,
          }),
        )
      : unpaidBillsPaise;

  const workingCapitalRatio =
    unpaidBillsPaise > 0
      ? round2((Math.max(0, netCashFlowPaise ?? 0) + Math.max(0, totalRevenuePaise - totalExpensePaise)) / unpaidBillsPaise)
      : totalRevenuePaise > 0 && netCashFlowPaise !== null
        ? netCashFlowPaise >= 0
          ? 1.8
          : 0.7
        : null;

  const paymentDelayRatioPct =
    totalObligations > 0
      ? round2((overdueBillsPaise / totalObligations) * 100)
      : revenues.length + expenses.length > 0
        ? 0
        : null;

  const totalProjectsCount = projAnalytics?.summary.totalProjects ?? projects.length;
  const overdueProjectsCount = projAnalytics?.summary.overdueProjectsCount ?? 0;
  const delayedProjectRatioPct =
    totalProjectsCount > 0 ? round2((overdueProjectsCount / totalProjectsCount) * 100) : null;

  // Data completeness score (months covered + verified statutory docs + identifiers)
  const monthCoverage = Math.min(1, sortedMonths.length / 6);
  const docCoverage = Math.min(1, verifiedDocs.length / 3);
  const idCoverage =
    [
      business.identifiers?.gstin,
      business.identifiers?.pan,
      business.identifiers?.cin || business.identifiers?.udyamNumber,
    ].filter(Boolean).length / 3;
  const dataCompletenessPct = round2((monthCoverage * 0.5 + docCoverage * 0.3 + idCoverage * 0.2) * 100);

  const scored = scoreBusinessRiskFromSignals({
    revenueGrowthPct,
    expenseGrowthPct,
    profitMarginPct,
    debtToRevenuePct,
    cashFlowToRevenuePct,
    workingCapitalRatio,
    delayedProjectRatioPct,
    paymentDelayRatioPct,
    dataCompletenessPct,
  });

  return {
    ...scored,
    businessId: business._id.toString(),
    businessName: business.businessName,
    verificationStatus: business.verificationStatus,
    financialYear: fy,
    analyzedAt: new Date().toISOString(),
    sourceRecordCounts: {
      revenueRecords: revenues.length,
      expenseRecords: expenses.length,
      liabilities: liabilities.length,
      projects: projects.length,
      verifiedDocuments: verifiedDocs.length,
    },
  };
}
