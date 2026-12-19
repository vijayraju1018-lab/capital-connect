import { Types } from 'mongoose';
import { ForbiddenError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessDocumentRecordModel,
  BusinessLiabilityModel,
  BusinessModel,
  ExpenseRecordModel,
  RevenueRecordModel,
} from '../../business-owner/models';
import {
  getExecutiveDashboardOverview,
  getFinancialAnalytics,
} from '../../business-owner/services/bi-financial-analytics.service';
import { getProjectsAnalytics } from '../../business-owner/services/bi-industrial-analytics.service';
import { getBusinessPerformanceAnalytics } from '../../business-owner/services/bi-performance-analytics.service';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  decimal128ToMinorUnits,
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
} from '../../business-owner/utils/money.util';
import { AgentEvidence } from '../contracts/master-ai.types';
import { llmSynthesisResponseSchema } from '../contracts/master-ai.validators';
import { BusinessHealthSnapshotModel } from '../models/business-health-snapshot.model';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { detectAuthorizedBusinessAnomalies } from './anomaly-detection.service';
import { formatMinorUnits } from './forecasting.service';

export interface HealthComponentScore {
  key:
    | 'revenue_growth'
    | 'profit_margin'
    | 'expense_trend'
    | 'cash_flow'
    | 'project_performance'
    | 'operational_efficiency'
    | 'outstanding_obligations'
    | 'document_completeness';
  label: string;
  available: boolean;
  score: number | null; // 0-100; null when data is missing (NEVER treated as 0!)
  baseWeight: number;
  effectiveWeight: number; // Re-normalized weight across available components only
  observedMetric: string;
  explanation: string;
  missingReason?: string;
}

export interface BusinessHealthResult {
  status: 'SUCCESS' | 'INSUFFICIENT_DATA';
  businessId: string;
  businessName: string;
  financialYear: string;
  currency: CurrencyCode;
  computedAt: string;
  syntheticData: boolean;
  overallScore: number | null; // 0-100; null if INSUFFICIENT_DATA
  band: 'STRONG' | 'MODERATE' | 'WATCH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
  dataCoveragePercent: number;
  componentScores: HealthComponentScore[];
  methodology: {
    version: string;
    scale: '0-100';
    missingDataPolicy: string;
    minimumDataRequirement: string;
    formula: string;
  };
  missingDataWarnings: string[];
  historicalComparison: {
    hasPreviousSnapshot: boolean;
    previousScore: number | null;
    previousComputedAt: string | null;
    scoreDelta: number | null;
    trend: 'IMPROVED' | 'DECLINED' | 'UNCHANGED' | 'NO_HISTORY';
    recentSnapshots: Array<{
      score: number;
      band: string;
      financialYear: string;
      computedAt: string;
    }>;
  };
  keyFactors: {
    strengths: string[];
    concerns: string[];
  };
  explainability: {
    whatDetected: string;
    whyDetected: string;
    calculationsPerformed: string;
    missingInformation: string[];
    recommendedActions: string[];
  };
  evidence: AgentEvidence[];
  sourceRecordIds: string[];
  aiInterpretation: {
    available: boolean;
    provider: string;
    model: string | null;
    summary: string;
    narrative: string;
    note: string;
  };
}

const HEALTH_METHODOLOGY_VERSION = '1.0.0-weighted-renormalized';
const CORE_DOC_TYPES = ['pan_card', 'gst_certificate', 'incorporation_certificate'] as const;

function clamp(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function scoreToBand(score: number): 'STRONG' | 'MODERATE' | 'WATCH' | 'CRITICAL' {
  if (score >= 75) return 'STRONG';
  if (score >= 55) return 'MODERATE';
  if (score >= 35) return 'WATCH';
  return 'CRITICAL';
}

function isSyntheticBusiness(biz: { businessName?: string; description?: string }): boolean {
  const txt = `${biz.businessName ?? ''} ${biz.description ?? ''}`.toLowerCase();
  return txt.includes('[demo]') || txt.includes('synthetic demo');
}

/**
 * Computes a transparent 0-100 Business Health Score strictly from authorized persisted records.
 * - NEVER treats missing components as zero performance; weights are re-normalized over available components.
 * - Returns INSUFFICIENT_DATA (overallScore: null) when fewer than 2 components or < 25% raw weight have real data.
 * - Persists verified snapshots to `business_health_snapshots` for real historical score comparison.
 */
export async function computeAuthorizedBusinessHealth(params: {
  businessId: string;
  ownerId: string;
  financialYear?: string;
  currency?: CurrencyCode;
  providerService?: MasterAiProviderService;
  persistSnapshot?: boolean;
}): Promise<BusinessHealthResult> {
  const {
    businessId,
    ownerId,
    currency = 'INR',
    providerService,
    persistSnapshot = true,
  } = params;
  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const computedAt = new Date();
  const computedAtIso = computedAt.toISOString();

  const owned = await BusinessModel.findOne({
    _id: businessId,
    ownerId,
    isActive: true,
  })
    .select('_id businessName description verificationStatus')
    .lean();

  if (!owned) {
    throw new ForbiddenError(
      'Business not found or not owned by authenticated business owner',
      'FORBIDDEN_BUSINESS_OWNERSHIP',
    );
  }

  const syntheticData = isSyntheticBusiness(owned);
  const bizOid = new Types.ObjectId(businessId);
  const biQuery = { financialYear, currency, page: 1, limit: 50, upcomingDays: 30 };

  const [
    overview,
    financial,
    projects,
    performance,
    anomalies,
    revenues,
    expenses,
    liabilities,
    documents,
    priorSnapshots,
  ] = await Promise.all([
    getExecutiveDashboardOverview(businessId, biQuery),
    getFinancialAnalytics(businessId, biQuery),
    getProjectsAnalytics(businessId, biQuery),
    getBusinessPerformanceAnalytics(businessId, biQuery),
    detectAuthorizedBusinessAnomalies({
      businessId,
      ownerId,
      currency,
      syntheticData,
      domains: ['financial', 'suppliers'],
    }),
    RevenueRecordModel.find({ businessId: bizOid, status: 'posted', currency })
      .select('_id amount revenueDate')
      .sort({ revenueDate: 1 })
      .lean(),
    ExpenseRecordModel.find({
      businessId: bizOid,
      currency,
      paymentStatus: { $ne: 'cancelled' },
    })
      .select('_id amount expenseDate paymentStatus dueDate')
      .sort({ expenseDate: 1 })
      .lean(),
    BusinessLiabilityModel.find({ businessId: bizOid, status: { $ne: 'paid_off' } })
      .select('_id outstandingPrincipal')
      .lean(),
    BusinessDocumentRecordModel.find({ businessId: bizOid, isDeleted: { $ne: true } })
      .select('_id documentType verificationStatus')
      .lean(),
    BusinessHealthSnapshotModel.find({ businessId: bizOid })
      .sort({ computedAt: -1 })
      .limit(5)
      .lean(),
  ]);

  const sourceRecordIds = new Set<string>([businessId]);
  for (const r of revenues.slice(0, 20)) sourceRecordIds.add(r._id.toString());
  for (const e of expenses.slice(0, 20)) sourceRecordIds.add(e._id.toString());
  for (const l of liabilities) sourceRecordIds.add(l._id.toString());
  for (const d of documents) sourceRecordIds.add(d._id.toString());
  for (const p of projects.projects.items) sourceRecordIds.add(p.projectId);

  const revenueMinor = Number(parseMoneyToMinorUnits(overview.kpis.totalRevenue, { allowZero: true }));
  const expensesMinor = Number(parseMoneyToMinorUnits(overview.kpis.totalExpenses, { allowZero: true }));
  const netCashFlowMinor = Number(parseSignedMoneyToMinorUnits(overview.kpis.netCashFlow));
  const liabilitiesMinor = liabilities.reduce(
    (sum, l) => sum + Number(decimal128ToMinorUnits(l.outstandingPrincipal)),
    0,
  );

  // Build monthly revenue & expense buckets for chronological trend evaluation
  const revByMonth = new Map<string, number>();
  for (const r of revenues) {
    const m = r.revenueDate.toISOString().slice(0, 7);
    revByMonth.set(m, (revByMonth.get(m) ?? 0) + Number(decimal128ToMinorUnits(r.amount)));
  }
  const expByMonth = new Map<string, number>();
  for (const e of expenses) {
    const m = e.expenseDate.toISOString().slice(0, 7);
    expByMonth.set(m, (expByMonth.get(m) ?? 0) + Number(decimal128ToMinorUnits(e.amount)));
  }
  const sortedRevMonths = Array.from(revByMonth.entries()).sort(([a], [b]) => a.localeCompare(b));
  const sortedExpMonths = Array.from(expByMonth.entries()).sort(([a], [b]) => a.localeCompare(b));

  const rawComponents: Array<Omit<HealthComponentScore, 'effectiveWeight'>> = [];

  // 1. Revenue Growth (baseWeight 18)
  if (sortedRevMonths.length >= 2) {
    const first = sortedRevMonths[0][1];
    const last = sortedRevMonths[sortedRevMonths.length - 1][1];
    const pct = first > 0 ? ((last - first) / first) * 100 : last > 0 ? 15 : 0;
    const score = clamp(60 + pct * 1.4);
    rawComponents.push({
      key: 'revenue_growth',
      label: 'Revenue Growth',
      available: true,
      score,
      baseWeight: 18,
      observedMetric: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% across ${sortedRevMonths.length} months`,
      explanation: `Monthly revenue moved from INR ${formatMinorUnits(first)} (${sortedRevMonths[0][0]}) to INR ${formatMinorUnits(last)} (${sortedRevMonths[sortedRevMonths.length - 1][0]}).`,
    });
  } else {
    rawComponents.push({
      key: 'revenue_growth',
      label: 'Revenue Growth',
      available: false,
      score: null,
      baseWeight: 18,
      observedMetric: 'Unavailable',
      explanation: 'Excluded from score weighting because fewer than 2 monthly revenue periods exist.',
      missingReason: 'Requires posted revenue across at least 2 distinct months.',
    });
  }

  // 2. Profit Margin (baseWeight 18)
  const marginStr = financial.healthIndicators.netProfitMarginPercent;
  if (revenueMinor > 0 && marginStr !== null) {
    const margin = Number(marginStr);
    const score = margin < 0 ? clamp(35 + margin * 1.5) : clamp(45 + margin * 2.0);
    rawComponents.push({
      key: 'profit_margin',
      label: 'Profit Margin',
      available: true,
      score,
      baseWeight: 18,
      observedMetric: `${margin.toFixed(2)}% (Net Profit INR ${overview.kpis.netProfit})`,
      explanation: `Calculated from posted FY revenue INR ${overview.kpis.totalRevenue} and expenses INR ${overview.kpis.totalExpenses}.`,
    });
  } else if (expensesMinor > 0 && revenueMinor === 0) {
    rawComponents.push({
      key: 'profit_margin',
      label: 'Profit Margin',
      available: true,
      score: 15,
      baseWeight: 18,
      observedMetric: `Operating loss INR ${overview.kpis.netProfit} (zero revenue)`,
      explanation: 'Expenses recorded with zero posted revenue in period.',
    });
  } else {
    rawComponents.push({
      key: 'profit_margin',
      label: 'Profit Margin',
      available: false,
      score: null,
      baseWeight: 18,
      observedMetric: 'Unavailable',
      explanation: 'Excluded from score weighting because no P&L transactions exist.',
      missingReason: 'No revenue or expense records posted.',
    });
  }

  // 3. Expense Trend (baseWeight 12)
  if (sortedExpMonths.length >= 2) {
    const prevAvg =
      sortedExpMonths
        .slice(0, sortedExpMonths.length - 1)
        .reduce((s, [, v]) => s + v, 0) /
      (sortedExpMonths.length - 1);
    const latestExp = sortedExpMonths[sortedExpMonths.length - 1][1];
    const driftPct = prevAvg > 0 ? ((latestExp - prevAvg) / prevAvg) * 100 : 0;
    const score = clamp(80 - Math.max(0, driftPct) * 1.5);
    rawComponents.push({
      key: 'expense_trend',
      label: 'Expense Control & Trend',
      available: true,
      score,
      baseWeight: 12,
      observedMetric: `${driftPct >= 0 ? '+' : ''}${driftPct.toFixed(1)}% vs prior monthly average`,
      explanation: `Latest month expenses (INR ${formatMinorUnits(latestExp)}) compared against prior ${sortedExpMonths.length - 1}-month average (INR ${formatMinorUnits(prevAvg)}).`,
    });
  } else {
    rawComponents.push({
      key: 'expense_trend',
      label: 'Expense Control & Trend',
      available: false,
      score: null,
      baseWeight: 12,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because fewer than 2 monthly expense periods exist.',
      missingReason: 'Requires expense records across at least 2 months.',
    });
  }

  // 4. Cash Flow (baseWeight 14)
  if (revenues.length > 0 || expenses.length > 0) {
    const cfRatio =
      revenueMinor > 0 ? (netCashFlowMinor / revenueMinor) * 100 : netCashFlowMinor >= 0 ? 10 : -30;
    const score = netCashFlowMinor >= 0 ? clamp(65 + cfRatio * 1.2) : clamp(40 + cfRatio);
    rawComponents.push({
      key: 'cash_flow',
      label: 'Cash Flow Health',
      available: true,
      score,
      baseWeight: 14,
      observedMetric: `Net Cash Flow INR ${overview.kpis.netCashFlow}`,
      explanation: `Derived from canonical cash-flow statement for ${financialYear}.`,
    });
  } else {
    rawComponents.push({
      key: 'cash_flow',
      label: 'Cash Flow Health',
      available: false,
      score: null,
      baseWeight: 14,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because no cash/bank inflows or outflows exist.',
      missingReason: 'No posted cash/bank transactions.',
    });
  }

  // 5. Project Performance (baseWeight 12)
  if (projects.summary.totalProjects > 0) {
    const total = projects.summary.totalProjects;
    const overBudget = projects.projects.items.filter((p) => p.isOverBudget).length;
    const overdue = projects.summary.overdueProjectsCount;
    const penalty = ((overBudget * 50 + overdue * 35) / total);
    const score = clamp(92 - penalty);
    rawComponents.push({
      key: 'project_performance',
      label: 'Project Performance',
      available: true,
      score,
      baseWeight: 12,
      observedMetric: `${total} project(s): ${overBudget} over budget, ${overdue} overdue`,
      explanation: `Budget INR ${projects.summary.totalBudgetAmount} vs Actual Cost INR ${projects.summary.totalActualCost}.`,
    });
  } else {
    rawComponents.push({
      key: 'project_performance',
      label: 'Project Performance',
      available: false,
      score: null,
      baseWeight: 12,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because no projects are tracked.',
      missingReason: 'No project records exist.',
    });
  }

  // 6. Operational Efficiency (baseWeight 10)
  const wo = performance.scorecard.workOrders;
  const prod = performance.scorecard.production;
  if (wo.totalWorkOrders > 0 || prod.totalBatches > 0) {
    let score = 80;
    if (wo.overdueWorkOrders > 0) score -= Math.min(35, wo.overdueWorkOrders * 15);
    if (prod.yieldPercent !== null) {
      score = Math.round((score + Number(prod.yieldPercent)) / 2);
    }
    rawComponents.push({
      key: 'operational_efficiency',
      label: 'Operational Efficiency',
      available: true,
      score: clamp(score),
      baseWeight: 10,
      observedMetric: `${wo.totalWorkOrders} work order(s), ${wo.overdueWorkOrders} overdue; yield ${prod.yieldPercent ?? 'N/A'}%`,
      explanation: 'Derived from work-order completion and production batch yield metrics.',
    });
  } else {
    rawComponents.push({
      key: 'operational_efficiency',
      label: 'Operational Efficiency',
      available: false,
      score: null,
      baseWeight: 10,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because no work orders or production batches exist.',
      missingReason: 'No operational execution records found.',
    });
  }

  // 7. Outstanding Obligations (baseWeight 8)
  const overduePayables = anomalies.findings.filter((a) => a.anomalyType === 'supplier_payment_delay');
  if (liabilities.length > 0 || expenses.length > 0) {
    let score = 88;
    if (overduePayables.length > 0) score -= Math.min(50, overduePayables.length * 25);
    if (revenueMinor > 0 && liabilitiesMinor > revenueMinor * 0.5) score -= 25;
    rawComponents.push({
      key: 'outstanding_obligations',
      label: 'Outstanding Obligations',
      available: true,
      score: clamp(score),
      baseWeight: 8,
      observedMetric: `Liabilities INR ${formatMinorUnits(liabilitiesMinor)}; ${overduePayables.length} overdue payable alert(s)`,
      explanation: 'Evaluates active liability load and past-due supplier/expense obligations.',
    });
  } else {
    rawComponents.push({
      key: 'outstanding_obligations',
      label: 'Outstanding Obligations',
      available: false,
      score: null,
      baseWeight: 8,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because no liability or payable records exist.',
      missingReason: 'No liabilities or bills recorded.',
    });
  }

  // 8. Document Completeness (baseWeight 8) — ONLY counted as available if at least 1 doc exists OR business has other data
  const uploadedTypes = new Set(documents.map((d) => String(d.documentType)));
  const coreUploadedCount = CORE_DOC_TYPES.filter((t) => uploadedTypes.has(t)).length;
  const verifiedCount = documents.filter((d) => d.verificationStatus === 'approved').length;
  if (documents.length > 0) {
    const score = clamp(
      (coreUploadedCount / CORE_DOC_TYPES.length) * 65 +
        (verifiedCount > 0 ? 20 : 0) +
        (owned.verificationStatus === 'approved' ? 15 : 0),
    );
    rawComponents.push({
      key: 'document_completeness',
      label: 'Document Completeness',
      available: true,
      score,
      baseWeight: 8,
      observedMetric: `${documents.length} uploaded (${coreUploadedCount}/${CORE_DOC_TYPES.length} core types, ${verifiedCount} verified)`,
      explanation: 'Metadata-based completeness check (automated OCR pending Sahithi Document Intelligence).',
    });
  } else {
    rawComponents.push({
      key: 'document_completeness',
      label: 'Document Completeness',
      available: false,
      score: null,
      baseWeight: 8,
      observedMetric: 'Unavailable',
      explanation: 'Excluded because no compliance/registration documents have been uploaded yet.',
      missingReason: 'No business documents uploaded.',
    });
  }

  const availableComponents = rawComponents.filter((c) => c.available && c.score !== null);
  const totalAvailableWeight = availableComponents.reduce((sum, c) => sum + c.baseWeight, 0);
  const missingDataWarnings = rawComponents
    .filter((c) => !c.available)
    .map((c) => `${c.label}: ${c.missingReason ?? 'Missing data'} (excluded, not scored as zero).`);

  const componentScores: HealthComponentScore[] = rawComponents.map((c) => ({
    ...c,
    effectiveWeight:
      c.available && totalAvailableWeight > 0
        ? Number(((c.baseWeight / totalAvailableWeight) * 100).toFixed(2))
        : 0,
  }));

  const hasSufficientData = availableComponents.length >= 2 && totalAvailableWeight >= 25;
  const overallScore = hasSufficientData
    ? clamp(
        componentScores.reduce(
          (sum, c) => sum + (c.score !== null ? (c.score * c.effectiveWeight) / 100 : 0),
          0,
        ),
      )
    : null;
  const band: BusinessHealthResult['band'] =
    overallScore !== null ? scoreToBand(overallScore) : 'INSUFFICIENT_DATA';

  // Historical comparison from previously persisted snapshots
  const prev = priorSnapshots[0] ?? null;
  const scoreDelta =
    overallScore !== null && prev ? overallScore - prev.overallScore : null;
  const trend: BusinessHealthResult['historicalComparison']['trend'] =
    scoreDelta === null
      ? 'NO_HISTORY'
      : scoreDelta > 0
        ? 'IMPROVED'
        : scoreDelta < 0
          ? 'DECLINED'
          : 'UNCHANGED';

  if (persistSnapshot && overallScore !== null && band !== 'INSUFFICIENT_DATA') {
    await BusinessHealthSnapshotModel.create({
      businessId: bizOid,
      ownerId,
      financialYear,
      overallScore,
      band,
      dataCoveragePercent: totalAvailableWeight,
      componentScores: componentScores.map((c) => ({
        key: c.key,
        label: c.label,
        available: c.available,
        score: c.score,
        baseWeight: c.baseWeight,
        effectiveWeight: c.effectiveWeight,
      })),
      syntheticDataFlag: syntheticData,
      computedAt,
    });
  }

  const strengths = componentScores
    .filter((c) => c.available && (c.score ?? 0) >= 70)
    .map((c) => `${c.label}: ${c.score}/100 (${c.observedMetric})`);
  const concerns = componentScores
    .filter((c) => c.available && (c.score ?? 100) < 55)
    .map((c) => `${c.label}: ${c.score}/100 (${c.observedMetric})`);

  const recommendedActions: string[] = [];
  if (!hasSufficientData) {
    recommendedActions.push(
      'Record monthly revenues, expenses, projects, and registration documents to generate a reliable Business Health Score.',
    );
  } else {
    for (const c of componentScores.filter((x) => x.available && (x.score ?? 100) < 60)) {
      recommendedActions.push(`Improve ${c.label} (${c.score}/100): ${c.explanation}`);
    }
    if (missingDataWarnings.length > 0) {
      recommendedActions.push(
        'Populate missing operational/document domains to increase health score data coverage toward 100%.',
      );
    }
  }

  const deterministicSummary =
    overallScore !== null
      ? `${owned.businessName} Business Health Score (${financialYear}): ${overallScore}/100 (${band}) based on ${availableComponents.length}/8 available components (${totalAvailableWeight}% weight coverage).`
      : `Insufficient data to calculate a reliable Business Health Score for ${owned.businessName} (${availableComponents.length}/8 components available; minimum 2 components and 25% weight required).`;

  let aiAvailable = false;
  let aiProvider = 'deterministic_fallback';
  let aiModel: string | null = null;
  let aiSummary = deterministicSummary;
  let aiNarrative =
    overallScore !== null
      ? `${deterministicSummary}${strengths.length > 0 ? ` Strengths: ${strengths.join('; ')}.` : ''}${concerns.length > 0 ? ` Areas needing attention: ${concerns.join('; ')}.` : ''}`
      : deterministicSummary;
  let aiNote =
    'Deterministic weighted formula with re-normalization over available data. External AI explanation unavailable or unconfigured.';

  if (providerService?.isConfigured() && overallScore !== null) {
    const llm = await providerService.completeStructured(
      {
        temperature: 0.1,
        maxTokens: 400,
        messages: [
          {
            role: 'system',
            content:
              'You are LBI Business Health Analyst. Explain ONLY the provided calculated Business Health Score and component breakdown. Never alter scores. Return strict JSON: {"summary":"...","answer":"..."}.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              businessName: owned.businessName,
              financialYear,
              overallScore,
              band,
              dataCoveragePercent: totalAvailableWeight,
              strengths,
              concerns,
              missingDataWarnings: missingDataWarnings.slice(0, 4),
            }),
          },
        ],
      },
      llmSynthesisResponseSchema,
    );
    if (llm.usedExternalProvider && llm.data) {
      aiAvailable = true;
      aiProvider = llm.provider;
      aiModel = llm.model;
      aiSummary = llm.data.summary;
      aiNarrative = llm.data.answer;
      aiNote =
        'AI explanation grounded on deterministic health score calculations; AI did not alter any component or overall score.';
    } else if (llm.fallbackReason) {
      aiNote = `${llm.fallbackReason} Deterministic health score returned intact.`;
    }
  }

  return {
    status: hasSufficientData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
    businessId,
    businessName: owned.businessName,
    financialYear,
    currency,
    computedAt: computedAtIso,
    syntheticData,
    overallScore,
    band,
    dataCoveragePercent: totalAvailableWeight,
    componentScores,
    methodology: {
      version: HEALTH_METHODOLOGY_VERSION,
      scale: '0-100',
      missingDataPolicy:
        'Missing components are excluded and remaining available component weights are re-normalized to 100%. Missing data is NEVER scored as zero.',
      minimumDataRequirement: 'At least 2 available components totaling >= 25% base weight.',
      formula: 'OverallScore = round(sum(componentScore_i * effectiveWeight_i / 100))',
    },
    missingDataWarnings,
    historicalComparison: {
      hasPreviousSnapshot: Boolean(prev),
      previousScore: prev ? prev.overallScore : null,
      previousComputedAt: prev ? prev.computedAt.toISOString() : null,
      scoreDelta,
      trend,
      recentSnapshots: priorSnapshots.map((s) => ({
        score: s.overallScore,
        band: s.band,
        financialYear: s.financialYear,
        computedAt: s.computedAt.toISOString(),
      })),
    },
    keyFactors: { strengths, concerns },
    explainability: {
      whatDetected: deterministicSummary,
      whyDetected:
        'Evaluated available financial growth, profitability, expense control, cash flow, project performance, operations, obligations, and document metadata.',
      calculationsPerformed: `Weighted sum over ${availableComponents.length} available component(s) with total base weight ${totalAvailableWeight}% re-normalized to 100%.`,
      missingInformation: missingDataWarnings,
      recommendedActions,
    },
    evidence: [
      {
        sourceCollection:
          'revenue_records,expense_records,business_liabilities,projects,work_orders,business_documents,business_health_snapshots',
        serviceName: 'computeAuthorizedBusinessHealth',
        recordIds: Array.from(sourceRecordIds).slice(0, 35),
        reportingPeriod: financialYear,
        computedAt: computedAtIso,
        syntheticData,
      },
    ],
    sourceRecordIds: Array.from(sourceRecordIds),
    aiInterpretation: {
      available: aiAvailable,
      provider: aiProvider,
      model: aiModel,
      summary: aiSummary,
      narrative: aiNarrative,
      note: aiNote,
    },
  };
}
