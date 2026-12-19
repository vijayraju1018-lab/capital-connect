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
import {
  getInventoryAnalytics,
  getProjectsAnalytics,
} from '../../business-owner/services/bi-industrial-analytics.service';
import { getBusinessPerformanceAnalytics } from '../../business-owner/services/bi-performance-analytics.service';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  decimal128ToMinorUnits,
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
} from '../../business-owner/utils/money.util';
import { AgentEvidence } from '../contracts/master-ai.types';
import { llmSynthesisResponseSchema } from '../contracts/master-ai.validators';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { detectAuthorizedBusinessAnomalies } from './anomaly-detection.service';
import { formatMinorUnits, generateAuthorizedBusinessForecast } from './forecasting.service';

export const RISK_CATEGORIES = [
  'financial_risk',
  'revenue_decline_risk',
  'profitability_risk',
  'cash_flow_risk',
  'operational_risk',
  'project_delay_risk',
  'material_shortage_risk',
  'cost_escalation_risk',
  'business_growth_risk',
  'document_completeness_risk',
] as const;

export type MasterRiskCategory = (typeof RISK_CATEGORIES)[number];
export type RiskSeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface RiskScoringConfig {
  version: string;
  severityThresholds: {
    moderate: number;
    high: number;
    critical: number;
  };
  requiredCoreDocuments: readonly string[];
  highDebtToRevenuePercent: number;
  lowMarginPercent: number;
}

export const DEFAULT_RISK_SCORING_CONFIG: RiskScoringConfig = Object.freeze({
  version: '1.0.0-transparent-rules',
  severityThresholds: {
    moderate: 30,
    high: 60,
    critical: 80,
  },
  requiredCoreDocuments: ['pan_card', 'gst_certificate', 'incorporation_certificate'],
  highDebtToRevenuePercent: 50,
  lowMarginPercent: 10,
});

export interface RiskExplainability {
  whatDetected: string;
  whyDetected: string;
  calculationsPerformed: string;
  missingInformation: string[];
}

export interface MasterRiskItem {
  category: MasterRiskCategory;
  title: string;
  status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  severity: RiskSeverity;
  riskScore: number | null; // 0 (lowest risk) to 100 (highest risk); null when data missing
  evidence: string[];
  explanation: RiskExplainability;
  sourceRecordIds: string[];
  suggestedMitigation: string[];
  confidenceLevel: ConfidenceLevel;
  analyzedAt: string;
}

export interface AgentCoordinationStatus {
  agentId: string;
  agentName: string;
  status: 'EXECUTED' | 'PARTIAL' | 'UNAVAILABLE';
  note: string;
}

export interface MasterRiskAnalysisResult {
  status: 'SUCCESS' | 'PARTIAL_SUCCESS' | 'INSUFFICIENT_DATA';
  businessId: string;
  businessName: string;
  financialYear: string;
  currency: CurrencyCode;
  analyzedAt: string;
  syntheticData: boolean;
  overallRiskScore: number | null;
  overallSeverity: RiskSeverity | 'UNKNOWN';
  scoringMethodology: {
    version: string;
    description: string;
    severityThresholds: RiskScoringConfig['severityThresholds'];
  };
  factualRecords: {
    revenueMinorUnits: number;
    expensesMinorUnits: number;
    netProfitMinorUnits: number;
    netCashFlowMinorUnits: number;
    outstandingLiabilitiesMinorUnits: number;
    totalProjects: number;
    lowStockItemsCount: number;
    uploadedDocumentsCount: number;
    verifiedDocumentsCount: number;
  };
  calculatedMetrics: {
    evaluatedCategoriesCount: number;
    insufficientDataCategoriesCount: number;
    anomaliesDetectedCount: number;
    forecastStatus: 'SUCCESS' | 'INSUFFICIENT_DATA';
    forecastMethod: string;
  };
  risks: MasterRiskItem[];
  agentCoordination: AgentCoordinationStatus[];
  evidence: AgentEvidence[];
  sourceRecordIds: string[];
  missingInformation: string[];
  aiInterpretation: {
    available: boolean;
    provider: string;
    model: string | null;
    summary: string;
    narrative: string;
    note: string;
  };
}

export function classifyRiskSeverity(
  score: number,
  config: RiskScoringConfig = DEFAULT_RISK_SCORING_CONFIG,
): RiskSeverity {
  if (score >= config.severityThresholds.critical) return 'CRITICAL';
  if (score >= config.severityThresholds.high) return 'HIGH';
  if (score >= config.severityThresholds.moderate) return 'MODERATE';
  return 'LOW';
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isSyntheticBusiness(biz: { businessName?: string; description?: string }): boolean {
  const txt = `${biz.businessName ?? ''} ${biz.description ?? ''}`.toLowerCase();
  return txt.includes('[demo]') || txt.includes('synthetic demo');
}

/**
 * Master Risk Intelligence Engine.
 * Evaluates 10 transparent risk categories strictly from authorized persisted MongoDB records.
 * Reuses Lasya's analytics services, Phase 3 anomaly detection, Phase 3 forecasting, and document metadata.
 */
export async function runMasterRiskAnalysis(params: {
  businessId: string;
  ownerId: string;
  financialYear?: string;
  currency?: CurrencyCode;
  config?: RiskScoringConfig;
  providerService?: MasterAiProviderService;
  syntheticDataOverride?: boolean;
}): Promise<MasterRiskAnalysisResult> {
  const {
    businessId,
    ownerId,
    currency = 'INR',
    config = DEFAULT_RISK_SCORING_CONFIG,
    providerService,
  } = params;
  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const analyzedAt = new Date().toISOString();

  // Strict server-side ownership enforcement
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

  const syntheticData =
    params.syntheticDataOverride === true || isSyntheticBusiness(owned);
  const bizOid = new Types.ObjectId(businessId);
  const biQuery = {
    financialYear,
    currency,
    page: 1,
    limit: 50,
    upcomingDays: 30,
  };

  const [
    overview,
    financial,
    projects,
    inventory,
    performance,
    anomalies,
    revForecast,
    liabilities,
    documents,
    revCount,
    expCount,
  ] = await Promise.all([
    getExecutiveDashboardOverview(businessId, biQuery),
    getFinancialAnalytics(businessId, biQuery),
    getProjectsAnalytics(businessId, biQuery),
    getInventoryAnalytics(businessId, biQuery),
    getBusinessPerformanceAnalytics(businessId, biQuery),
    detectAuthorizedBusinessAnomalies({
      businessId,
      ownerId,
      currency,
      syntheticData,
    }),
    generateAuthorizedBusinessForecast({
      businessId,
      ownerId,
      metric: 'revenue',
      horizonMonths: 3,
      currency,
      syntheticData,
    }),
    BusinessLiabilityModel.find({ businessId: bizOid, status: { $ne: 'paid_off' } })
      .select('_id outstandingPrincipal')
      .lean(),
    BusinessDocumentRecordModel.find({ businessId: bizOid, isDeleted: { $ne: true } })
      .select('_id documentType verificationStatus')
      .lean(),
    RevenueRecordModel.countDocuments({ businessId: bizOid, status: 'posted', currency }),
    ExpenseRecordModel.countDocuments({
      businessId: bizOid,
      currency,
      paymentStatus: { $ne: 'cancelled' },
    }),
  ]);

  const revenueMinor = Number(parseMoneyToMinorUnits(overview.kpis.totalRevenue, { allowZero: true }));
  const expensesMinor = Number(parseMoneyToMinorUnits(overview.kpis.totalExpenses, { allowZero: true }));
  const netProfitMinor = Number(parseSignedMoneyToMinorUnits(overview.kpis.netProfit));
  const netCashFlowMinor = Number(parseSignedMoneyToMinorUnits(overview.kpis.netCashFlow));
  const liabilitiesMinor = liabilities.reduce(
    (sum, l) => sum + Number(decimal128ToMinorUnits(l.outstandingPrincipal)),
    0,
  );
  const hasFinancialRecords = revCount > 0 || expCount > 0 || revenueMinor > 0 || expensesMinor > 0;
  const verifiedDocs = documents.filter((d) => d.verificationStatus === 'approved');
  const uploadedDocTypes = new Set(documents.map((d) => String(d.documentType)));
  const missingCoreDocs = config.requiredCoreDocuments.filter((t) => !uploadedDocTypes.has(t));

  const allRecordIds = new Set<string>([businessId, ...anomalies.sourceRecordIds]);
  for (const l of liabilities) allRecordIds.add(l._id.toString());
  for (const d of documents) allRecordIds.add(d._id.toString());
  for (const id of revForecast.sourceRecordIds) allRecordIds.add(id);

  const risks: MasterRiskItem[] = [];
  const globalMissing = new Set<string>();

  // Helper to fetch anomalies of given types
  const byAnomaly = (...types: string[]) =>
    anomalies.findings.filter((f) => types.includes(f.anomalyType));

  // 1. Financial Risk (Debt/Liabilities + Overdue Payables + Overall Leverage)
  const paymentDelays = byAnomaly('supplier_payment_delay');
  if (!hasFinancialRecords && liabilities.length === 0 && paymentDelays.length === 0) {
    globalMissing.add('No posted financial transactions or liabilities recorded.');
    risks.push({
      category: 'financial_risk',
      title: 'Overall Financial & Leverage Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Insufficient financial records to score overall financial leverage risk.',
        whyDetected: 'No revenue, expense, or liability records exist in the authorized ledger.',
        calculationsPerformed: 'Checked revenue_records, expense_records, and business_liabilities counts.',
        missingInformation: ['Posted revenue records', 'Posted expense records', 'Liability balances'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Record opening balances, revenues, expenses, and active liabilities.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    let score = 15;
    const ev: string[] = [];
    const debtToRevPct =
      revenueMinor > 0 ? (liabilitiesMinor / revenueMinor) * 100 : liabilitiesMinor > 0 ? 100 : 0;
    if (debtToRevPct >= config.highDebtToRevenuePercent) {
      score += 35;
      ev.push(`Outstanding liabilities (${debtToRevPct.toFixed(1)}% of recorded revenue) exceed ${config.highDebtToRevenuePercent}% threshold.`);
    } else if (liabilitiesMinor > 0) {
      score += 12;
      ev.push(`Outstanding liabilities total INR ${formatMinorUnits(liabilitiesMinor)}.`);
    }
    if (netProfitMinor < 0) {
      score += 25;
      ev.push(`Operating loss recorded: INR ${formatMinorUnits(netProfitMinor)}.`);
    }
    if (paymentDelays.length > 0) {
      score += Math.min(25, paymentDelays.length * 15);
      ev.push(`${paymentDelays.length} payment delay signal(s) detected.`);
    }
    score = clampScore(score);
    risks.push({
      category: 'financial_risk',
      title: 'Overall Financial & Leverage Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev.length > 0 ? ev : ['No severe leverage or overdue payable breaches detected.'],
      explanation: {
        whatDetected: `Composite financial risk scored ${score}/100 (${classifyRiskSeverity(score, config)}).`,
        whyDetected: 'Evaluates liabilities-to-revenue ratio, operating profit sign, and overdue payables.',
        calculationsPerformed: `Base 15 + leverage(${debtToRevPct.toFixed(1)}%) + loss flag + overdue payables(${paymentDelays.length}).`,
        missingInformation: liabilities.length === 0 ? ['No formal debt/loan liabilities registered.'] : [],
      },
      sourceRecordIds: [
        businessId,
        ...liabilities.map((l) => l._id.toString()),
        ...paymentDelays.flatMap((p) => p.sourceRecordIds),
      ].slice(0, 20),
      suggestedMitigation: [
        'Reconcile overdue vendor payables and maintain debt service coverage above 1.25x.',
      ],
      confidenceLevel: hasFinancialRecords ? 'HIGH' : 'MEDIUM',
      analyzedAt,
    });
  }

  // 2. Revenue Decline Risk
  const revDeclines = byAnomaly('revenue_decline');
  const revYoY = financial.financialYearComparison.revenue.percentageChange;
  if (revCount === 0) {
    globalMissing.add('No posted revenue records available.');
    risks.push({
      category: 'revenue_decline_risk',
      title: 'Revenue Decline Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Cannot evaluate revenue decline risk without posted revenue history.',
        whyDetected: 'Zero posted revenue records found.',
        calculationsPerformed: 'Counted posted revenue_records.',
        missingInformation: ['Posted revenue records across >= 2 periods'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Record sales invoices and contract revenues consistently.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    let score = 12;
    const ev: string[] = [`Recorded FY revenue: INR ${overview.kpis.totalRevenue}.`];
    if (revDeclines.length > 0) {
      score += 48;
      ev.push(...revDeclines.map((d) => `${d.title}: ${d.observedValue} vs ${d.comparisonBaseline}.`));
    }
    if (revYoY !== null && Number(revYoY) < -10) {
      score += 25;
      ev.push(`FY-over-FY revenue change: ${revYoY}%.`);
    }
    score = clampScore(score);
    risks.push({
      category: 'revenue_decline_risk',
      title: 'Revenue Decline Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev,
      explanation: {
        whatDetected: `Revenue decline risk scored ${score}/100.`,
        whyDetected:
          revDeclines.length > 0
            ? 'Monthly revenue dropped sharply below prior baseline.'
            : 'No statistically unusual monthly revenue decline detected.',
        calculationsPerformed: 'Combined Phase 3 MAD/threshold revenue_decline detector with FY comparison.',
        missingInformation: revYoY === null ? ['Prior financial year baseline revenue unavailable.'] : [],
      },
      sourceRecordIds: [businessId, ...revDeclines.flatMap((d) => d.sourceRecordIds)].slice(0, 20),
      suggestedMitigation: [
        'Audit customer churn, order pipeline conversion, and repeat-account billing cadence.',
      ],
      confidenceLevel: revCount >= 4 ? 'HIGH' : 'MEDIUM',
      analyzedAt,
    });
  }

  // 3. Profitability Risk
  const marginDrops = byAnomaly('profit_margin_deterioration');
  const marginPct = financial.healthIndicators.netProfitMarginPercent;
  if (!hasFinancialRecords) {
    risks.push({
      category: 'profitability_risk',
      title: 'Profitability & Margin Erosion Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Cannot evaluate profitability risk without revenue and expense records.',
        whyDetected: 'No financial P&L records found.',
        calculationsPerformed: 'Checked revenue and expense totals.',
        missingInformation: ['Revenue and expense ledger records'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Record monthly sales and operating expenses to track net margin.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    let score = 15;
    const ev: string[] = [
      `Net Profit: INR ${overview.kpis.netProfit} (Margin: ${marginPct ?? 'N/A'}%).`,
    ];
    if (netProfitMinor < 0) {
      score += 55;
      ev.push('Business is currently operating at a net loss.');
    } else if (marginPct !== null && Number(marginPct) < config.lowMarginPercent) {
      score += 30;
      ev.push(`Net margin (${marginPct}%) is below the ${config.lowMarginPercent}% buffer threshold.`);
    }
    if (marginDrops.length > 0) {
      score += 20;
      ev.push(...marginDrops.map((m) => `${m.title}: ${m.observedValue} vs ${m.comparisonBaseline}.`));
    }
    score = clampScore(score);
    risks.push({
      category: 'profitability_risk',
      title: 'Profitability & Margin Erosion Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev,
      explanation: {
        whatDetected: `Profitability risk scored ${score}/100.`,
        whyDetected: 'Assesses net profit sign, net margin buffer, and recent margin deterioration anomalies.',
        calculationsPerformed: `NetProfit = Revenue(${overview.kpis.totalRevenue}) - Expenses(${overview.kpis.totalExpenses}); Margin=${marginPct ?? 'null'}%.`,
        missingInformation:
          marginPct === null ? ['Net profit margin undefined due to zero recorded revenue.'] : [],
      },
      sourceRecordIds: [businessId, ...marginDrops.flatMap((m) => m.sourceRecordIds)].slice(0, 20),
      suggestedMitigation: [
        'Reprice low-margin contracts, control raw material waste, and review fixed overhead.',
      ],
      confidenceLevel: 'HIGH',
      analyzedAt,
    });
  }

  // 4. Cash Flow Risk
  if (!hasFinancialRecords) {
    risks.push({
      category: 'cash_flow_risk',
      title: 'Cash Flow & Liquidity Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Insufficient cash-flow records.',
        whyDetected: 'No cash or bank ledger transactions recorded.',
        calculationsPerformed: 'Checked netCashFlow from executive dashboard.',
        missingInformation: ['Cash and bank ledger transactions'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Record bank and cash settlements against invoices and bills.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    let score = 15;
    const ev: string[] = [`Net Cash Flow: INR ${overview.kpis.netCashFlow}.`];
    if (netCashFlowMinor < 0) {
      score += 50;
      ev.push('Negative net cash flow indicates cash outflows exceed inflows in this period.');
    }
    if (paymentDelays.length > 0) {
      score += 20;
      ev.push(`${paymentDelays.length} overdue payable signal(s) increase near-term liquidity pressure.`);
    }
    score = clampScore(score);
    risks.push({
      category: 'cash_flow_risk',
      title: 'Cash Flow & Liquidity Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev,
      explanation: {
        whatDetected: `Cash flow risk scored ${score}/100.`,
        whyDetected: 'Evaluates net cash flow direction and overdue payment obligations.',
        calculationsPerformed: `NetCashFlow=${overview.kpis.netCashFlow}; overdueSignals=${paymentDelays.length}.`,
        missingInformation: [],
      },
      sourceRecordIds: [businessId, ...paymentDelays.flatMap((p) => p.sourceRecordIds)].slice(0, 20),
      suggestedMitigation: [
        'Accelerate accounts receivable collection and align supplier payment terms with receipts.',
      ],
      confidenceLevel: 'HIGH',
      analyzedAt,
    });
  }

  // 5. Operational Risk (Work Orders, Production Yield, Machinery Downtime)
  const hasOps =
    performance.scorecard.workOrders.totalWorkOrders > 0 ||
    performance.scorecard.production.totalBatches > 0 ||
    performance.scorecard.machinery.totalEquipment > 0;
  if (!hasOps) {
    globalMissing.add('No work orders, production batches, or machinery records found.');
    risks.push({
      category: 'operational_risk',
      title: 'Shop-Floor Operational Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Insufficient operational data to score shop-floor risk.',
        whyDetected: 'No work orders, production batches, or machinery records exist.',
        calculationsPerformed: 'Checked workOrders, production, and machinery scorecards.',
        missingInformation: ['Work orders', 'Production batches', 'Machinery maintenance logs'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Log work orders, machinery maintenance, and production batch yields.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    let score = 15;
    const ev: string[] = [];
    const wo = performance.scorecard.workOrders;
    const prod = performance.scorecard.production;
    const mach = performance.scorecard.machinery;
    if (wo.overdueWorkOrders > 0) {
      score += Math.min(35, wo.overdueWorkOrders * 15);
      ev.push(`${wo.overdueWorkOrders} overdue work order(s) out of ${wo.totalWorkOrders}.`);
    }
    if (prod.scrapRatePercent !== null && Number(prod.scrapRatePercent) > 5) {
      score += 25;
      ev.push(`Production scrap rate is ${prod.scrapRatePercent}% (> 5% threshold).`);
    }
    if (mach.totalDowntimeMinutes > 240) {
      score += 20;
      ev.push(`Recorded machinery downtime: ${mach.totalDowntimeMinutes} minutes.`);
    }
    score = clampScore(score);
    risks.push({
      category: 'operational_risk',
      title: 'Shop-Floor Operational Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev.length > 0 ? ev : ['Work orders and production metrics are within normal operating bands.'],
      explanation: {
        whatDetected: `Operational risk scored ${score}/100.`,
        whyDetected: 'Combines overdue work orders, scrap rate, and machinery downtime.',
        calculationsPerformed: `overdueWO=${wo.overdueWorkOrders}, scrapRate=${prod.scrapRatePercent ?? 'N/A'}%, downtime=${mach.totalDowntimeMinutes}min.`,
        missingInformation: performance.dataAvailability.unavailableMetrics,
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Schedule preventive machinery maintenance and resolve overdue work-order bottlenecks.'],
      confidenceLevel: 'MEDIUM',
      analyzedAt,
    });
  }

  // 6. Project Delay & Budget Overrun Risk
  const projectAnomalies = byAnomaly('project_cost_overrun', 'project_delay');
  if (projects.summary.totalProjects === 0) {
    risks.push({
      category: 'project_delay_risk',
      title: 'Project Delay & Cost Overrun Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'No projects registered for evaluation.',
        whyDetected: 'Zero project records exist for this business.',
        calculationsPerformed: 'Checked getProjectsAnalytics totalProjects.',
        missingInformation: ['Project schedules, milestones, and budgets'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Track active client/industrial projects with budgets and milestones.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    const overBudgetCount = projects.projects.items.filter((p) => p.isOverBudget).length;
    const overdueCount = projects.summary.overdueProjectsCount;
    const score = clampScore(10 + overBudgetCount * 35 + overdueCount * 25);
    const ev = [
      `${projects.summary.totalProjects} project(s): ${overBudgetCount} over budget, ${overdueCount} overdue.`,
      ...projectAnomalies.map((a) => `${a.title}: ${a.observedValue} vs ${a.comparisonBaseline}.`),
    ];
    risks.push({
      category: 'project_delay_risk',
      title: 'Project Delay & Cost Overrun Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: ev,
      explanation: {
        whatDetected: `Project delay & budget risk scored ${score}/100.`,
        whyDetected: 'Counts projects exceeding approved budgets or past target end dates.',
        calculationsPerformed: `Base 10 + 35*overBudget(${overBudgetCount}) + 25*overdue(${overdueCount}).`,
        missingInformation: [],
      },
      sourceRecordIds: projects.projects.items.map((p) => p.projectId).slice(0, 20),
      suggestedMitigation: [
        'Audit work-order labour/material overruns and update milestone recovery schedules.',
      ],
      confidenceLevel: 'HIGH',
      analyzedAt,
    });
  }

  // 7. Material Shortage Risk
  const shortages = byAnomaly('inventory_shortage');
  if (inventory.summary.totalItems === 0) {
    risks.push({
      category: 'material_shortage_risk',
      title: 'Material & Inventory Shortage Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'No inventory items registered.',
        whyDetected: 'Zero active inventory_items found.',
        calculationsPerformed: 'Checked getInventoryAnalytics totalItems.',
        missingInformation: ['Inventory items and minimum stock thresholds'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Add raw materials and minimum stock thresholds to enable shortage monitoring.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    const lowRatio = inventory.summary.lowStockAlertCount / Math.max(1, inventory.summary.totalItems);
    const score = clampScore(10 + lowRatio * 75 + (shortages.length > 0 ? 15 : 0));
    risks.push({
      category: 'material_shortage_risk',
      title: 'Material & Inventory Shortage Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: [
        `${inventory.summary.lowStockAlertCount} of ${inventory.summary.totalItems} item(s) at or below minimum stock.`,
        ...shortages.slice(0, 3).map((s) => `${s.title}: ${s.observedValue} vs ${s.comparisonBaseline}.`),
      ],
      explanation: {
        whatDetected: `Material shortage risk scored ${score}/100.`,
        whyDetected: 'Measures share of active items breaching minimum stock thresholds.',
        calculationsPerformed: `lowStockCount(${inventory.summary.lowStockAlertCount}) / totalItems(${inventory.summary.totalItems}) = ${(lowRatio * 100).toFixed(1)}%.`,
        missingInformation: [],
      },
      sourceRecordIds: [businessId, ...shortages.flatMap((s) => s.sourceRecordIds)].slice(0, 20),
      suggestedMitigation: ['Issue replenishment purchase orders for critical deficit raw materials.'],
      confidenceLevel: 'HIGH',
      analyzedAt,
    });
  }

  // 8. Cost Escalation Risk (Expense spikes + Material PO price escalation + Supplier concentration)
  const costAnomalies = byAnomaly(
    'expense_increase',
    'material_price_escalation',
    'supplier_concentration',
  );
  if (!hasFinancialRecords && costAnomalies.length === 0) {
    risks.push({
      category: 'cost_escalation_risk',
      title: 'Cost & Material Price Escalation Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Insufficient expense and procurement history.',
        whyDetected: 'No expense records or multi-order purchase history found.',
        calculationsPerformed: 'Checked expense_records and purchase_orders.',
        missingInformation: ['Monthly expense history', 'Purchase order unit-price history'],
      },
      sourceRecordIds: [businessId],
      suggestedMitigation: ['Record supplier purchase orders and monthly expenses to monitor cost drift.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    const score = clampScore(
      12 +
        byAnomaly('expense_increase').length * 30 +
        byAnomaly('material_price_escalation').length * 30 +
        byAnomaly('supplier_concentration').length * 20,
    );
    risks.push({
      category: 'cost_escalation_risk',
      title: 'Cost & Material Price Escalation Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence:
        costAnomalies.length > 0
          ? costAnomalies.map((c) => `${c.title}: ${c.observedValue} vs ${c.comparisonBaseline}.`)
          : ['No unusual expense spike or material unit-price escalation detected.'],
      explanation: {
        whatDetected: `Cost escalation risk scored ${score}/100.`,
        whyDetected: 'Combines monthly expense spikes, PO material unit-price escalation, and supplier concentration.',
        calculationsPerformed: `expenseSpikes=${byAnomaly('expense_increase').length}, materialEscalations=${byAnomaly('material_price_escalation').length}, supplierConcentration=${byAnomaly('supplier_concentration').length}.`,
        missingInformation: [],
      },
      sourceRecordIds: [businessId, ...costAnomalies.flatMap((c) => c.sourceRecordIds)].slice(0, 20),
      suggestedMitigation: [
        'Qualify secondary suppliers, negotiate quarterly rate contracts, and review price pass-through clauses.',
      ],
      confidenceLevel: costAnomalies.length > 0 ? 'HIGH' : 'MEDIUM',
      analyzedAt,
    });
  }

  // 9. Business Growth Risk (Uses Phase 3 explainable revenue forecast when >= 4 consecutive months exist)
  if (revForecast.status === 'INSUFFICIENT_DATA') {
    globalMissing.add(
      revForecast.insufficientDataReason ?? 'Insufficient monthly history for statistical growth trajectory.',
    );
    risks.push({
      category: 'business_growth_risk',
      title: 'Business Growth Trajectory Risk',
      status: 'INSUFFICIENT_DATA',
      severity: 'LOW',
      riskScore: null,
      evidence: [],
      explanation: {
        whatDetected: 'Insufficient consecutive monthly revenue history to project growth trajectory.',
        whyDetected: revForecast.insufficientDataReason ?? 'Fewer than 4 consecutive monthly observations.',
        calculationsPerformed: 'Evaluated generateAuthorizedBusinessForecast (3-month horizon).',
        missingInformation: ['At least 4 consecutive monthly posted revenue records without gaps'],
      },
      sourceRecordIds: revForecast.sourceRecordIds.slice(0, 20),
      suggestedMitigation: ['Maintain continuous monthly revenue records to unlock statistical trend forecasting.'],
      confidenceLevel: 'LOW',
      analyzedAt,
    });
  } else {
    const lastHist =
      revForecast.historicalSeries[revForecast.historicalSeries.length - 1]?.actualMinorUnits ?? 0;
    const avgForecast = (revForecast.totalForecastMinorUnits ?? 0) / revForecast.horizonMonths;
    const growthPct = lastHist > 0 ? ((avgForecast - lastHist) / lastHist) * 100 : 0;
    let score = 20;
    if (growthPct < -5) score = 70;
    else if (growthPct < 0) score = 48;
    else if (growthPct < 3) score = 28;
    else score = 12;

    risks.push({
      category: 'business_growth_risk',
      title: 'Business Growth Trajectory Risk',
      status: 'EVALUATED',
      severity: classifyRiskSeverity(score, config),
      riskScore: score,
      evidence: [
        `3-month statistical revenue forecast (${revForecast.method} v${revForecast.version}): avg INR ${formatMinorUnits(avgForecast)}/month vs latest actual INR ${formatMinorUnits(lastHist)} (${growthPct >= 0 ? '+' : ''}${growthPct.toFixed(1)}%).`,
        `Walk-forward RMSE INR ${revForecast.evaluation.selectedModel?.rmseFormatted} vs naive RMSE INR ${revForecast.evaluation.baseline?.rmseFormatted}.`,
      ],
      explanation: {
        whatDetected: `Growth trajectory risk scored ${score}/100 based on ${revForecast.historyDateRange.observedMonthsCount} consecutive months.`,
        whyDetected: 'Compares explainable 3-month statistical forecast average against latest observed revenue.',
        calculationsPerformed: `(${formatMinorUnits(avgForecast)} - ${formatMinorUnits(lastHist)}) / ${formatMinorUnits(lastHist)} = ${growthPct.toFixed(1)}%.`,
        missingInformation: revForecast.limitations,
      },
      sourceRecordIds: revForecast.sourceRecordIds.slice(0, 20),
      suggestedMitigation: [
        'Diversify customer channels and expand verified public business website & investor visibility.',
      ],
      confidenceLevel: revForecast.evaluation.beatsNaiveBaseline ? 'HIGH' : 'MEDIUM',
      analyzedAt,
    });
  }

  // 10. Document Completeness Risk (Metadata check + honest Sahithi unavailability)
  const docScore = clampScore(
    (missingCoreDocs.length / config.requiredCoreDocuments.length) * 65 +
      (documents.length > 0 && verifiedDocs.length === 0 ? 20 : 0) +
      (owned.verificationStatus !== 'approved' ? 15 : 0),
  );
  risks.push({
    category: 'document_completeness_risk',
    title: 'Document Completeness & Verification Risk',
    status: 'EVALUATED',
    severity: classifyRiskSeverity(docScore, config),
    riskScore: docScore,
    evidence: [
      `Uploaded documents: ${documents.length} (${verifiedDocs.length} verified). Business verification status: ${owned.verificationStatus}.`,
      missingCoreDocs.length > 0
        ? `Missing core registration document types: ${missingCoreDocs.join(', ')}.`
        : 'All core registration document types (PAN, GST, Incorporation) are uploaded.',
    ],
    explanation: {
      whatDetected: `Document completeness risk scored ${docScore}/100 from verified document metadata.`,
      whyDetected: 'Checks presence and admin verification status of core Indian business registration documents.',
      calculationsPerformed: `missingCoreDocs(${missingCoreDocs.length}/${config.requiredCoreDocuments.length}) + verificationStatus(${owned.verificationStatus}).`,
      missingInformation: [
        'Automated document content/OCR extraction is unavailable because Sahithi Document Intelligence Agent is not yet integrated.',
      ],
    },
    sourceRecordIds: [businessId, ...documents.map((d) => d._id.toString())].slice(0, 20),
    suggestedMitigation: [
      missingCoreDocs.length > 0
        ? `Upload missing registration documents: ${missingCoreDocs.join(', ')}.`
        : 'Maintain up-to-date GST and annual compliance filings.',
    ],
    confidenceLevel: 'MEDIUM',
    analyzedAt,
  });

  const evaluatedRisks = risks.filter((r) => r.status === 'EVALUATED' && r.riskScore !== null);
  const insufficientRisks = risks.filter((r) => r.status === 'INSUFFICIENT_DATA');

  const overallRiskScore =
    evaluatedRisks.length >= 2
      ? Math.round(
          evaluatedRisks.reduce((sum, r) => sum + (r.riskScore ?? 0), 0) / evaluatedRisks.length,
        )
      : null;
  const overallSeverity: RiskSeverity | 'UNKNOWN' =
    overallRiskScore !== null ? classifyRiskSeverity(overallRiskScore, config) : 'UNKNOWN';

  const status: MasterRiskAnalysisResult['status'] =
    evaluatedRisks.length < 2
      ? 'INSUFFICIENT_DATA'
      : insufficientRisks.length > 0
        ? 'PARTIAL_SUCCESS'
        : 'SUCCESS';

  const agentCoordination: AgentCoordinationStatus[] = [
    {
      agentId: 'business_intelligence_agent',
      agentName: 'Business Intelligence Agent (Lasya)',
      status: hasFinancialRecords || hasOps ? 'EXECUTED' : 'PARTIAL',
      note: 'Reused executive dashboard, financial, project, inventory, and performance analytics.',
    },
    {
      agentId: 'forecasting_engine',
      agentName: 'Explainable Statistical Forecasting Engine (Phase 3)',
      status: revForecast.status === 'SUCCESS' ? 'EXECUTED' : 'PARTIAL',
      note:
        revForecast.status === 'SUCCESS'
          ? `Executed ${revForecast.method} (${revForecast.version}).`
          : 'Returned INSUFFICIENT_DATA due to limited monthly history.',
    },
    {
      agentId: 'anomaly_detection_engine',
      agentName: 'Explainable Anomaly Detection Engine (Phase 3)',
      status: 'EXECUTED',
      note: `Scanned financial, material price, project, inventory, and supplier signals (${anomalies.findings.length} detected).`,
    },
    {
      agentId: 'document_intelligence_agent',
      agentName: 'Document Intelligence Agent (Sahithi)',
      status: 'UNAVAILABLE',
      note: 'Document OCR/content extraction unavailable pending Sahithi module delivery; metadata-only completeness check performed.',
    },
  ];

  // Deterministic summary (never mutated by AI provider!)
  const topRisks = [...evaluatedRisks]
    .sort((a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0))
    .slice(0, 3);
  const deterministicSummary =
    overallRiskScore !== null
      ? `${owned.businessName} (${financialYear}): Overall Risk ${overallRiskScore}/100 (${overallSeverity}) across ${evaluatedRisks.length}/10 evaluated categories. Top risks: ${topRisks
          .map((r) => `${r.title} (${r.riskScore}/100 ${r.severity})`)
          .join('; ')}.`
      : `Insufficient business records to compute a reliable overall risk profile for ${owned.businessName}.`;

  let aiAvailable = false;
  let aiProvider = 'deterministic_fallback';
  let aiModel: string | null = null;
  let aiSummary = deterministicSummary;
  let aiNarrative =
    topRisks.length > 0
      ? `Deterministic risk synthesis: ${topRisks
          .map((r) => `[${r.severity}] ${r.title}: ${r.evidence[0] ?? r.explanation.whatDetected}`)
          .join(' | ')}`
      : deterministicSummary;
  let aiNote =
    'Deterministic rule-based risk calculation. External AI explanation unavailable or unconfigured; underlying scores are strictly computed from database records.';

  if (providerService?.isConfigured() && overallRiskScore !== null) {
    const llm = await providerService.completeStructured(
      {
        temperature: 0.1,
        maxTokens: 450,
        messages: [
          {
            role: 'system',
            content:
              'You are LBI Master Risk Analyst. Explain ONLY the provided calculated risk scores and evidence. Never alter any number or invent data. Return strict JSON: {"summary":"...","answer":"..."}.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              businessName: owned.businessName,
              financialYear,
              overallRiskScore,
              overallSeverity,
              topRisks: topRisks.map((r) => ({
                category: r.category,
                severity: r.severity,
                riskScore: r.riskScore,
                evidence: r.evidence.slice(0, 2),
                mitigation: r.suggestedMitigation[0],
              })),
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
        'AI-generated narrative grounded strictly on deterministic database risk calculations. Underlying numeric scores were not altered by the AI model.';
    } else if (llm.fallbackReason) {
      aiNote = `${llm.fallbackReason} Deterministic risk calculations returned intact.`;
    }
  }

  const evidence: AgentEvidence[] = [
    ...anomalies.evidence,
    ...revForecast.evidence,
    {
      sourceCollection: 'businesses,business_documents,business_liabilities',
      serviceName: 'runMasterRiskAnalysis',
      recordIds: Array.from(allRecordIds).slice(0, 35),
      reportingPeriod: financialYear,
      computedAt: analyzedAt,
      syntheticData,
    },
  ];

  return {
    status,
    businessId,
    businessName: owned.businessName,
    financialYear,
    currency,
    analyzedAt,
    syntheticData,
    overallRiskScore,
    overallSeverity,
    scoringMethodology: {
      version: config.version,
      description:
        'Transparent, configurable 0-100 rule-based risk scoring across 10 domains. Missing domains are marked INSUFFICIENT_DATA rather than scored zero.',
      severityThresholds: config.severityThresholds,
    },
    factualRecords: {
      revenueMinorUnits: revenueMinor,
      expensesMinorUnits: expensesMinor,
      netProfitMinorUnits: netProfitMinor,
      netCashFlowMinorUnits: netCashFlowMinor,
      outstandingLiabilitiesMinorUnits: liabilitiesMinor,
      totalProjects: projects.summary.totalProjects,
      lowStockItemsCount: inventory.summary.lowStockAlertCount,
      uploadedDocumentsCount: documents.length,
      verifiedDocumentsCount: verifiedDocs.length,
    },
    calculatedMetrics: {
      evaluatedCategoriesCount: evaluatedRisks.length,
      insufficientDataCategoriesCount: insufficientRisks.length,
      anomaliesDetectedCount: anomalies.findings.length,
      forecastStatus: revForecast.status,
      forecastMethod: revForecast.method,
    },
    risks,
    agentCoordination,
    evidence,
    sourceRecordIds: Array.from(allRecordIds),
    missingInformation: Array.from(globalMissing),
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
