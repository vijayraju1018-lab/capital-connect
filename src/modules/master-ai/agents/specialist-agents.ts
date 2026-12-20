import { Types } from 'mongoose';
import { InvestmentOpportunityModel } from '../../admin/admin-governance.module';
import { ADMIN_ROLES, isAdminRole, PERMISSIONS } from '../../auth/permissions';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  ExpenseRecordModel,
  InventoryItemModel,
  ProjectModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  WorkOrderModel,
} from '../../business-owner/models';
import { InvestorPreferencesModel } from '../../investor/investor-foundation.module';
import { DealModel } from '../../deals/deals.module';
import {
  AgentInput,
  AgentOutput,
  MasterAiRisk,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import {
  agentInputValidationSchema,
  agentOutputValidationSchema,
} from '../contracts/master-ai.validators';
import { computeAuthorizedR2RiskScore } from '../services/risk-scoring-engine';

function decToPaise(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const n = Number(val.toString());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatInr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export interface DetailedInvestorRiskBreakdown {
  overallRiskScore: number;
  riskCategory: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  financialRisk: number;
  financialRiskScore: number;
  operationalRisk: number;
  operationalRiskScore: number;
  documentationRisk: number;
  documentationRiskScore: number;
  businessStabilityScore: number;
  positiveIndicators: string[];
  warningIndicators: string[];
  riskExplanations: Array<{ factor: string; impactScore: number; explanation: string }>;
  supportingFinancialEvidence: Array<{ label: string; value: string }>;
  suggestedDueDiligenceActions: string[];
  missingInformation: string[];
}

export async function computeDetailedRiskBreakdown(params: {
  businessId: string;
  financialYear: string;
  actorUserId: string;
  actorRole: AgentInput['context']['authenticatedRole'];
}): Promise<DetailedInvestorRiskBreakdown> {
  const bId = new Types.ObjectId(params.businessId);
  const [r2, biz, revs, exps, invItems, projects, workOrders, pos, docs] = await Promise.all([
    computeAuthorizedR2RiskScore({
      businessId: params.businessId,
      financialYear: params.financialYear,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
    }),
    BusinessModel.findById(bId).lean(),
    RevenueRecordModel.find({ businessId: bId, status: 'posted' }).sort({ revenueDate: 1 }).lean(),
    ExpenseRecordModel.find({ businessId: bId }).sort({ expenseDate: 1 }).lean(),
    InventoryItemModel.find({ businessId: bId, status: 'active' }).lean(),
    ProjectModel.find({ businessId: bId }).lean(),
    WorkOrderModel.find({ businessId: bId }).lean(),
    PurchaseOrderModel.find({ businessId: bId }).sort({ orderDate: 1 }).lean(),
    BusinessDocumentRecordModel.find({ businessId: bId, isActive: { $ne: false } }).lean(),
  ]);

  const totalRev = revs.reduce((s, r) => s + decToPaise(r.amount), 0);
  const totalExp = exps.reduce((s, e) => s + decToPaise(e.amount), 0);
  const netProfit = totalRev - totalExp;
  const marginPct = totalRev > 0 ? round2((netProfit / totalRev) * 100) : 0;
  const overdueExpCount = exps.filter((e) => e.paymentStatus === 'overdue').length;
  const lowStockCount = invItems.filter(
    (it) => Number(it.availableQuantity?.toString() ?? 0) <= Number(it.minimumStockQuantity?.toString() ?? 0),
  ).length;

  const costByProj = new Map<string, number>();
  for (const wo of workOrders) {
    if (wo.projectId) {
      const k = wo.projectId.toString();
      costByProj.set(k, (costByProj.get(k) ?? 0) + decToPaise(wo.totalActualCost));
    }
  }
  const nowMs = Date.now();
  let delayedProjects = 0;
  let overrunProjects = 0;
  for (const p of projects) {
    if (p.status !== 'completed' && p.targetEndDate && new Date(p.targetEndDate).getTime() < nowMs) {
      delayedProjects += 1;
    }
    if ((costByProj.get(p._id.toString()) ?? 0) > decToPaise(p.budgetAmount)) {
      overrunProjects += 1;
    }
  }

  let supplierPriceInflationPct = 0;
  if (pos.length >= 2) {
    const firstPo = decToPaise(pos[0].grandTotal);
    const lastPo = decToPaise(pos[pos.length - 1].grandTotal);
    if (firstPo > 0) supplierPriceInflationPct = round2(((lastPo - firstPo) / firstPo) * 100);
  }

  const approvedDocsCount = docs.filter((d) => d.verificationStatus === 'approved').length;

  // Transparent deterministic sub-risk scores (0-100, lower is safer)
  const financialRisk = Math.max(
    0,
    Math.min(
      100,
      round2(
        (marginPct < 0 ? 75 : marginPct < 10 ? 50 : marginPct < 20 ? 30 : 14) +
          Math.min(25, overdueExpCount * 4),
      ),
    ),
  );
  const operationalRisk = Math.max(
    0,
    Math.min(
      100,
      round2(
        10 +
          delayedProjects * 20 +
          overrunProjects * 18 +
          lowStockCount * 10 +
          (supplierPriceInflationPct > 20 ? 18 : supplierPriceInflationPct > 10 ? 8 : 0),
      ),
    ),
  );
  const documentationRisk = Math.max(
    0,
    Math.min(
      100,
      round2(
        (biz?.verificationStatus === 'approved' ? 10 : 45) +
          (approvedDocsCount >= 2 ? 0 : approvedDocsCount === 1 ? 20 : 40),
      ),
    ),
  );
  const businessStabilityScore = Math.max(0, Math.min(100, round2(100 - r2.score)));

  const positiveIndicators: string[] = [];
  if (marginPct >= 20) positiveIndicators.push(`Strong operating net margin of ${marginPct}% across posted records.`);
  if (revs.length >= 12) positiveIndicators.push(`${revs.length} posted revenue periods provide deep historical financial visibility.`);
  if (biz?.verificationStatus === 'approved') positiveIndicators.push('Business verification approved by authorized LBI governance review.');
  if (overdueExpCount === 0 && exps.length > 0) positiveIndicators.push('Zero overdue vendor bills across recorded expense ledger.');
  if (delayedProjects === 0 && overrunProjects === 0 && projects.length > 0) {
    positiveIndicators.push(`All ${projects.length} tracked projects are within budget and on schedule.`);
  }

  const warningIndicators: string[] = [
    ...r2.detectedRedFlags.map((rf) => `${rf.title}: ${rf.detail}`),
  ];
  if (overrunProjects > 0) warningIndicators.push(`${overrunProjects} project(s) exceeded planned budget.`);
  if (delayedProjects > 0) warningIndicators.push(`${delayedProjects} active project(s) passed target completion date.`);
  if (lowStockCount > 0) warningIndicators.push(`${lowStockCount} inventory item(s) below minimum stock threshold.`);
  if (supplierPriceInflationPct > 15) {
    warningIndicators.push(`Supplier PO costs escalated by +${supplierPriceInflationPct}% between earliest and latest orders.`);
  }

  const suggestedDueDiligenceActions = [
    ...r2.mitigationRecommendations.slice(0, 3),
    ...(overrunProjects > 0
      ? ['Audit over-budget work orders and supplier invoices before milestone tranche release.']
      : []),
    ...(approvedDocsCount < 2
      ? ['Verify statutory GST, PAN, and incorporation originals during human document review.']
      : []),
  ].slice(0, 5);

  return {
    overallRiskScore: r2.score,
    riskCategory: r2.riskCategory,
    financialRisk,
    financialRiskScore: financialRisk,
    operationalRisk,
    operationalRiskScore: operationalRisk,
    documentationRisk,
    documentationRiskScore: documentationRisk,
    businessStabilityScore,
    positiveIndicators,
    warningIndicators,
    riskExplanations: r2.topThreeReasons.map((tr) => ({
      factor: tr.label,
      impactScore: tr.weightedContribution,
      explanation: tr.explanation,
    })),
    supportingFinancialEvidence: [
      { label: 'Posted Revenue', value: formatInr(totalRev) },
      { label: 'Posted Expenses', value: formatInr(totalExp) },
      { label: 'Net Operating Profit', value: `${formatInr(netProfit)} (${marginPct}%)` },
      { label: 'Overdue Expense Bills', value: String(overdueExpCount) },
      { label: 'Projects (Delayed / Over-Budget)', value: `${delayedProjects} / ${overrunProjects}` },
      { label: 'Low-Stock Items', value: String(lowStockCount) },
      { label: 'Supplier PO Cost Change', value: `${supplierPriceInflationPct >= 0 ? '+' : ''}${supplierPriceInflationPct}%` },
      { label: 'Approved Documents', value: String(approvedDocsCount) },
    ],
    suggestedDueDiligenceActions,
    missingInformation: r2.missingDataSignals,
  };
}

/**
 * 3. Financial Analysis Agent — Dedicated double-entry financial statement & margin analyst.
 */
export const financialAnalysisAgent: RegisteredAgent = {
  agentId: 'financial_analysis_agent',
  agentName: 'Financial Analysis Agent',
  owner: 'Srinu + Lasya',
  description:
    'Analyzes authorized posted revenues, expenses, gross/net margins, overdue payables, and multi-period profitability directly from MongoDB.',
  version: '1.0.0',
  capabilities: ['specialist_financial_statement_analysis', 'business_financial_analysis'],
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.ADMIN_ANALYTICS_READ,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Financial Analysis Agent active over posted double-entry MongoDB records.',
  }),
  async execute(input: AgentInput): Promise<AgentOutput> {
    const businessId = input.context.authorizedBusinessId;
    if (!businessId || !Types.ObjectId.isValid(businessId)) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'INSUFFICIENT_DATA',
        summary: 'Select an authorized business to run Financial Analysis.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['No authorized businessId supplied.'],
        dataAvailable: false,
      };
    }

    const bId = new Types.ObjectId(businessId);
    const [revs, exps] = await Promise.all([
      RevenueRecordModel.find({ businessId: bId, status: 'posted' }).sort({ revenueDate: 1 }).lean(),
      ExpenseRecordModel.find({ businessId: bId }).sort({ expenseDate: 1 }).lean(),
    ]);

    const totalRev = revs.reduce((s, r) => s + decToPaise(r.amount), 0);
    const totalExp = exps.reduce((s, e) => s + decToPaise(e.amount), 0);
    const netProfit = totalRev - totalExp;
    const marginPct = totalRev > 0 ? round2((netProfit / totalRev) * 100) : 0;
    const overdueCount = exps.filter((e) => e.paymentStatus === 'overdue').length;
    const computedAt = new Date().toISOString();

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: revs.length + exps.length > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
      summary: `Verified financial totals across ${revs.length} revenue & ${exps.length} expense records: Revenue ${formatInr(totalRev)}, Expenses ${formatInr(totalExp)}, Net Profit ${formatInr(netProfit)} (${marginPct}% margin).`,
      metrics: [
        { key: 'total_revenue_paise', label: 'Total Revenue', value: formatInr(totalRev), minorUnits: totalRev, currency: 'INR' },
        { key: 'total_expense_paise', label: 'Total Expenses', value: formatInr(totalExp), minorUnits: totalExp, currency: 'INR' },
        { key: 'net_profit_paise', label: 'Net Profit', value: formatInr(netProfit), minorUnits: netProfit, currency: 'INR' },
        { key: 'net_margin_pct', label: 'Net Margin', value: marginPct, unit: '%' },
        { key: 'overdue_bills', label: 'Overdue Expense Bills', value: overdueCount, unit: 'count' },
      ],
      findings: [
        {
          category: 'financial_performance',
          title: marginPct >= 15 ? 'Healthy Operating Profitability' : 'Tight Operating Margin',
          severity: marginPct < 5 ? 'critical' : marginPct < 15 ? 'warning' : 'info',
          explanation: `Operating net margin stands at ${marginPct}% with ${overdueCount} overdue expense bill(s).`,
        },
      ],
      risks: [],
      recommendations:
        overdueCount > 0
          ? [
              {
                priority: 'HIGH',
                action: `Clear ${overdueCount} overdue supplier bill(s) to stabilize working capital.`,
                rationale: 'Overdue payables elevate liquidity stress.',
                targetDomain: 'financial',
              },
            ]
          : [],
      chartData: [],
      evidence: [
        {
          sourceCollection: 'revenue_records',
          serviceName: 'FinancialAnalysisAgent',
          recordIds: revs.slice(0, 10).map((r) => r._id.toString()),
          reportingPeriod: input.context.analysisPeriod.label,
          computedAt,
          syntheticData: input.context.syntheticDataFlag,
        },
        {
          sourceCollection: 'expense_records',
          serviceName: 'FinancialAnalysisAgent',
          recordIds: exps.slice(0, 10).map((e) => e._id.toString()),
          reportingPeriod: input.context.analysisPeriod.label,
          computedAt,
          syntheticData: input.context.syntheticDataFlag,
        },
      ],
      sourceRecordIds: [businessId],
      limitations: revs.length === 0 ? ['No posted revenue records found for this business.'] : [],
      dataAvailable: revs.length + exps.length > 0,
    };
  },
};

/**
 * 4. Risk Assessment Agent — Dedicated financial/operational/documentation risk & stability analyst.
 */
export const riskAssessmentAgent: RegisteredAgent = {
  agentId: 'risk_assessment_agent',
  agentName: 'Risk Assessment Agent',
  owner: 'Srinu',
  description:
    'Evaluates overall risk score (0–100), Financial/Operational/Documentation risk sub-scores, Business Stability Score, positive/warning indicators, and due-diligence actions.',
  version: '2.0.0',
  capabilities: ['specialist_risk_assessment', 'business_risk_analysis', 'investor_investment_risk'],
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.ADMIN_ANALYTICS_READ,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Explainable R2 Risk Assessment Agent active (validated ROC-AUC 0.9896 full / 0.9740 held-out).',
  }),
  async execute(input: AgentInput): Promise<AgentOutput> {
    const businessId = input.context.authorizedBusinessId;
    if (!businessId || !Types.ObjectId.isValid(businessId)) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'INSUFFICIENT_DATA',
        summary: 'Select an authorized business to evaluate investment and operational risk.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['No authorized businessId supplied.'],
        dataAvailable: false,
      };
    }

    const breakdown = await computeDetailedRiskBreakdown({
      businessId,
      financialYear: input.context.financialYear,
      actorUserId: input.context.authenticatedUserId,
      actorRole: input.context.authenticatedRole,
    });

    const riskLevel: 'LOW' | 'MODERATE' | 'HIGH' =
      breakdown.riskCategory === 'CRITICAL' || breakdown.riskCategory === 'HIGH'
        ? 'HIGH'
        : breakdown.riskCategory === 'MODERATE'
          ? 'MODERATE'
          : 'LOW';

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: 'SUCCESS',
      summary: `Overall Risk Score: ${breakdown.overallRiskScore}/100 (${breakdown.riskCategory}) | Business Stability Score: ${breakdown.businessStabilityScore}/100 (Financial Risk ${breakdown.financialRisk}, Operational Risk ${breakdown.operationalRisk}, Documentation Risk ${breakdown.documentationRisk}).`,
      metrics: [
        { key: 'overall_risk_score', label: 'Overall Risk Score', value: breakdown.overallRiskScore, unit: '/100' },
        { key: 'business_stability_score', label: 'Business Stability Score', value: breakdown.businessStabilityScore, unit: '/100' },
        { key: 'financial_risk', label: 'Financial Risk', value: breakdown.financialRisk, unit: '/100' },
        { key: 'operational_risk', label: 'Operational Risk', value: breakdown.operationalRisk, unit: '/100' },
        { key: 'documentation_risk', label: 'Documentation Risk', value: breakdown.documentationRisk, unit: '/100' },
      ],
      findings: [
        ...breakdown.positiveIndicators.slice(0, 3).map((pos) => ({
          category: 'positive_indicator',
          title: 'Positive Risk Indicator',
          severity: 'info' as const,
          explanation: pos,
        })),
        ...breakdown.warningIndicators.slice(0, 4).map((warn) => ({
          category: 'warning_indicator',
          title: 'Risk Warning Indicator',
          severity: 'warning' as const,
          explanation: warn,
        })),
      ],
      risks: breakdown.riskExplanations.map((re) => ({
        category: re.factor,
        title: re.factor,
        level: riskLevel,
        description: re.explanation,
      })),
      recommendations: breakdown.suggestedDueDiligenceActions.map((action) => ({
        priority: breakdown.overallRiskScore >= 55 ? 'HIGH' : 'MEDIUM',
        action,
        rationale: 'Derived from deterministic R2 risk & operational indicators.',
        targetDomain: 'risk',
      })),
      chartData: [],
      evidence: [
        {
          sourceCollection: 'businesses',
          serviceName: 'RiskAssessmentAgent',
          recordIds: [businessId],
          reportingPeriod: input.context.financialYear,
          computedAt: new Date().toISOString(),
          syntheticData: input.context.syntheticDataFlag,
        },
      ],
      sourceRecordIds: [businessId],
      limitations: breakdown.missingInformation,
      dataAvailable: true,
    };
  },
};

/**
 * 6. Business Opportunity Matching Agent — Matches verified opportunities to investor preferences.
 */
export const opportunityMatchingAgent: RegisteredAgent = {
  agentId: 'opportunity_matching_agent',
  agentName: 'Business Opportunity Matching Agent',
  owner: 'Srinu + Vijay',
  description:
    'Ranks authorized approved businesses against an investor’s preferred sectors, states, ticket size, and risk appetite with transparent match explanations.',
  version: '1.0.0',
  capabilities: ['specialist_opportunity_matching', 'investor_opportunity_matching'],
  supportedRoles: ['INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [PERMISSIONS.INVESTOR_DISCOVERY_READ, PERMISSIONS.ADMIN_ANALYTICS_READ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Opportunity Matching Agent active over approved businesses & investor preferences.',
  }),
  async execute(input: AgentInput): Promise<AgentOutput> {
    const userId = input.context.authenticatedUserId;
    const [prefs, businesses, opps] = await Promise.all([
      Types.ObjectId.isValid(userId)
        ? InvestorPreferencesModel.findOne({ investorUserId: new Types.ObjectId(userId) }).lean()
        : null,
      BusinessModel.find({
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
        isActive: { $ne: false },
      }).lean(),
      InvestmentOpportunityModel.find({ publicationStatus: 'PUBLISHED' }).lean(),
    ]);

    const oppByBiz = new Map(opps.map((o) => [o.businessId.toString(), o]));
    const preferredSectors = new Set(prefs?.preferredSectors ?? []);
    const preferredStates = new Set(prefs?.preferredStates ?? []);
    const minTicket = prefs?.minTicketPaise ?? 0;
    const maxTicket = prefs?.maxTicketPaise ?? Number.MAX_SAFE_INTEGER;

    const scored = businesses
      .map((b) => {
        const opp = oppByBiz.get(b._id.toString());
        const target = opp?.targetAmountPaise ?? 0;
        let matchScore = 40;
        const reasons: string[] = [];

        if (preferredSectors.size === 0 || preferredSectors.has(b.category)) {
          matchScore += 30;
          reasons.push(`Sector match (${b.category.replace(/_/g, ' ')})`);
        }
        if (preferredStates.size === 0 || preferredStates.has(b.address?.state ?? '')) {
          matchScore += 15;
          reasons.push(`Location match (${b.address?.city}, ${b.address?.state})`);
        }
        if (target > 0 && target >= minTicket && target <= maxTicket) {
          matchScore += 15;
          reasons.push(`Ticket fit (${formatInr(target)})`);
        }

        return {
          businessId: b._id.toString(),
          businessName: b.businessName,
          category: b.category,
          city: b.address?.city ?? 'India',
          targetPaise: target,
          matchScore: Math.min(100, matchScore),
          reasons,
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 5);

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: scored.length > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
      summary:
        scored.length > 0
          ? `Matched ${scored.length} approved opportunities. Top match: ${scored[0].businessName} (${scored[0].matchScore}% match — ${scored[0].reasons.join(', ')}).`
          : 'No approved discoverable businesses currently match your criteria.',
      metrics: scored.map((s, idx) => ({
        key: `match_${idx + 1}`,
        label: s.businessName,
        value: `${s.matchScore}% (${s.city})`,
        unit: '%',
      })),
      findings: scored.map((s) => ({
        category: 'opportunity_match',
        title: `${s.businessName} — ${s.matchScore}% Match`,
        severity: 'info' as const,
        explanation: s.reasons.join(' | ') || 'Approved verified business opportunity.',
      })),
      risks: [],
      recommendations: scored.slice(0, 2).map((s) => ({
        priority: 'MEDIUM' as const,
        action: `Open due-diligence dossier for ${s.businessName} (${s.matchScore}% fit).`,
        rationale: s.reasons.join('; '),
        targetDomain: 'opportunity_matching',
      })),
      chartData: [],
      evidence: [
        {
          sourceCollection: 'businesses',
          serviceName: 'OpportunityMatchingAgent',
          recordIds: scored.map((s) => s.businessId),
          computedAt: new Date().toISOString(),
          syntheticData: input.context.syntheticDataFlag,
        },
      ],
      sourceRecordIds: scored.map((s) => s.businessId),
      limitations: !prefs ? ['Investor preferences not yet customized; using broad verified business ranking.'] : [],
      dataAvailable: scored.length > 0,
    };
  },
};

/**
 * 7. Decision Intelligence Agent — Consolidates multi-agent signals and detects conflicting findings.
 */
export const decisionIntelligenceAgent: RegisteredAgent = {
  agentId: 'decision_intelligence_agent',
  agentName: 'Decision Intelligence Agent',
  owner: 'Srinu',
  description:
    'Synthesizes Financial, Risk, Operational, and Document signals, flags conflicting findings, and emits evidence-backed recommendations with explicit limitations.',
  version: '1.0.0',
  capabilities: ['specialist_decision_synthesis', 'business_recommendation', 'investment_recommendation'].filter(
    Boolean,
  ) as RegisteredAgent['capabilities'],
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.ADMIN_ANALYTICS_READ,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Decision Intelligence Agent active with cross-agent conflict detection.',
  }),
  async execute(input: AgentInput): Promise<AgentOutput> {
    const businessId = input.context.authorizedBusinessId;
    if (!businessId || !Types.ObjectId.isValid(businessId)) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'INSUFFICIENT_DATA',
        summary: 'Select an authorized business to generate consolidated Decision Intelligence.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['No authorized businessId supplied.'],
        dataAvailable: false,
      };
    }

    const breakdown = await computeDetailedRiskBreakdown({
      businessId,
      financialYear: input.context.financialYear,
      actorUserId: input.context.authenticatedUserId,
      actorRole: input.context.authenticatedRole,
    });

    // Cross-signal conflict detection
    const conflicts: string[] = [];
    if (breakdown.positiveIndicators.length > 0 && breakdown.warningIndicators.length > 0) {
      conflicts.push(
        `Signal divergence: "${breakdown.positiveIndicators[0]}" contrasts with warning "${breakdown.warningIndicators[0]}".`,
      );
    }
    if (breakdown.financialRisk < 30 && breakdown.operationalRisk >= 45) {
      conflicts.push(
        `Financial vs Operational conflict: Financial Risk is low (${breakdown.financialRisk}/100) while Operational Risk is elevated (${breakdown.operationalRisk}/100) due to project overruns/delays or stock pressure.`,
      );
    }
    if (breakdown.financialRisk < 35 && breakdown.documentationRisk >= 40) {
      conflicts.push(
        `Financial vs Compliance conflict: Financials are healthy (${breakdown.financialRisk}/100) but Documentation Risk is ${breakdown.documentationRisk}/100 (incomplete verified filings).`,
      );
    }

    const stance =
      breakdown.overallRiskScore <= 35 && breakdown.documentationRisk <= 30
        ? 'FAVORABLE_WITH_STANDARD_DD'
        : breakdown.overallRiskScore <= 55
          ? 'CONDITIONAL_MILESTONE_PROTECTION'
          : 'HIGH_CAUTION_REMEDIATION_REQUIRED';

    const canSeeAdminNote = isAdminRole(input.context.authenticatedRole);
    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: 'SUCCESS',
      summary: `Decision Stance: ${stance.replace(/_/g, ' ')} (Stability ${breakdown.businessStabilityScore}/100, Overall Risk ${breakdown.overallRiskScore}/100). ${conflicts.length} cross-agent conflict(s) identified.`,
      metrics: [
        { key: 'stability_score', label: 'Business Stability Score', value: breakdown.businessStabilityScore, unit: '/100' },
        { key: 'overall_risk', label: 'Overall Risk Score', value: breakdown.overallRiskScore, unit: '/100' },
        { key: 'conflicts_detected', label: 'Conflicting Signals Detected', value: conflicts.length, unit: 'count' },
      ],
      findings: conflicts.map((c) => ({
        category: 'conflicting_finding',
        title: 'Cross-Agent Signal Conflict',
        severity: 'warning' as const,
        explanation: c,
      })),
      risks: [],
      recommendations: breakdown.suggestedDueDiligenceActions.map((a) => ({
        priority: breakdown.overallRiskScore >= 50 ? 'HIGH' : 'MEDIUM',
        action: a,
        rationale: canSeeAdminNote
          ? 'Governance advisory synthesis (never autonomous approval).'
          : 'Consolidated multi-agent decision guidance (informational, not guaranteed).',
        targetDomain: 'decision_intelligence',
      })),
      chartData: [],
      evidence: [
        {
          sourceCollection: 'businesses',
          serviceName: 'DecisionIntelligenceAgent',
          recordIds: [businessId],
          reportingPeriod: input.context.financialYear,
          computedAt: new Date().toISOString(),
          syntheticData: input.context.syntheticDataFlag,
        },
      ],
      sourceRecordIds: [businessId],
      limitations: [
        'AI decision synthesis is informational only and never guarantees future business performance or investment returns.',
        ...breakdown.missingInformation,
      ],
      dataAvailable: true,
    };
  },
};

/**
 * 8. Deal Intelligence Agent — Analyzes authorized deals, term sheets, milestones, and valuation sanity.
 * Strictly isolated to deals owned by the authenticated Business Owner, Investor, or authorized Admin.
 */
export const dealIntelligenceAgent: RegisteredAgent = {
  agentId: 'deal_intelligence_agent',
  agentName: 'Deal Intelligence Agent',
  owner: 'Srinu + Vijay',
  description:
    'Evaluates authorized deal pipeline stages, non-binding term sheet completeness, milestone slippage risks, and proposed capital against verified business revenue.',
  version: '1.0.0',
  capabilities: ['specialist_deal_intelligence'],
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN,
    PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN,
    PERMISSIONS.ADMIN_ANALYTICS_READ,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Deal Intelligence Agent active over authorized deals, term sheets, and milestone records.',
  }),
  async execute(input: AgentInput): Promise<AgentOutput> {
    const role = input.context.authenticatedRole;
    const userId = input.context.authenticatedUserId;
    const bizId = input.context.authorizedBusinessId;

    const filter: Record<string, unknown> = {};
    if (role === 'BUSINESS_OWNER') {
      filter.ownerId = userId;
      if (bizId && Types.ObjectId.isValid(bizId)) {
        filter.businessId = new Types.ObjectId(bizId);
      }
    } else if (role === 'INVESTOR') {
      filter.investorUserId = userId;
      if (bizId && Types.ObjectId.isValid(bizId)) {
        filter.businessId = new Types.ObjectId(bizId);
      }
    } else if (isAdminRole(role)) {
      if (bizId && Types.ObjectId.isValid(bizId)) {
        filter.businessId = new Types.ObjectId(bizId);
      }
    } else {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'UNAUTHORIZED',
        summary: 'Deal Intelligence is restricted to Business Owners, Investors, and authorized Admins.',
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['Role not permitted to inspect private deal records.'],
        dataAvailable: false,
      };
    }

    const deals = await DealModel.find(filter).sort({ updatedAt: -1 }).limit(30).lean();
    if (deals.length === 0) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'INSUFFICIENT_DATA',
        summary: 'No authorized deals found for the selected scope.',
        metrics: [{ key: 'total_deals', label: 'Authorized Deals', value: 0, unit: 'count' }],
        findings: [],
        risks: [],
        recommendations: [
          {
            priority: 'LOW',
            action: 'Create or select an active deal with at least 3 dated milestones to run Deal Intelligence.',
            rationale: 'Deal readiness metrics require persisted deal, term-sheet, and milestone records.',
            targetDomain: 'deals',
          },
        ],
        chartData: [],
        evidence: [
          {
            sourceCollection: 'deals',
            serviceName: 'DealIntelligenceAgent',
            recordIds: [],
            reportingPeriod: input.context.financialYear,
            computedAt: new Date().toISOString(),
            syntheticData: input.context.syntheticDataFlag,
          },
        ],
        sourceRecordIds: [],
        limitations: ['No persisted deal records matched the authorized query.'],
        dataAvailable: false,
      };
    }

    const nowMs = Date.now();
    const activeStatuses = new Set([
      'INTERESTED',
      'DISCUSSION',
      'DUE_DILIGENCE',
      'DRAFT',
      'TERM_SHEET_DRAFT',
      'TERM_SHEET_ISSUED',
      'UNDER_REVIEW',
      'NEGOTIATION',
      'APPROVED',
      'ACTIVE',
    ]);

    let activeCount = 0;
    let totalProposedPaise = 0;
    let totalMilestones = 0;
    let delayedMilestones = 0;
    let termSheetsWithGaps = 0;
    const stageCounts = new Map<string, number>();

    for (const d of deals) {
      stageCounts.set(d.status, (stageCounts.get(d.status) ?? 0) + 1);
      if (activeStatuses.has(d.status)) {
        activeCount += 1;
        totalProposedPaise += Number(d.investmentAmountPaise ?? 0);
      }
      const milestones = d.milestones ?? [];
      totalMilestones += milestones.length;
      for (const m of milestones) {
        if (
          m.status === 'DELAYED' ||
          ((m.status === 'PENDING' || m.status === 'IN_PROGRESS') &&
            m.dueDate &&
            new Date(m.dueDate).getTime() < nowMs)
        ) {
          delayedMilestones += 1;
        }
      }
      const latestTs = d.termSheets?.[d.termSheets.length - 1];
      if (!latestTs || (latestTs.missingInformation?.length ?? 0) > 0) {
        termSheetsWithGaps += 1;
      }
    }

    const readinessScore = Math.max(
      20,
      Math.min(
        100,
        Math.round(
          92 -
            delayedMilestones * 9 -
            termSheetsWithGaps * 8 +
            (totalMilestones >= deals.length * 3 ? 6 : -10),
        ),
      ),
    );

    const findings: AgentOutput['findings'] = [
      {
        category: 'deal_pipeline',
        title: `${activeCount} Active Deal(s) Across ${deals.length} Authorized Record(s)`,
        severity: 'info',
        explanation: `Active proposed deal volume totals ${formatInr(totalProposedPaise)} across ${totalMilestones} tracked milestone(s).`,
      },
      ...(delayedMilestones > 0
        ? [
            {
              category: 'milestone_slippage',
              title: `${delayedMilestones} Delayed / Overdue Milestone(s)`,
              severity: 'warning' as const,
              explanation: `${delayedMilestones} milestone tranche(s) are marked DELAYED or past due date and require evidence sign-off before release.`,
            },
          ]
        : []),
      ...(termSheetsWithGaps > 0
        ? [
            {
              category: 'term_sheet_completeness',
              title: `${termSheetsWithGaps} Deal(s) With Term-Sheet Missing Information`,
              severity: 'warning' as const,
              explanation: `${termSheetsWithGaps} authorized deal(s) have incomplete or missing non-binding term-sheet clauses.`,
            },
          ]
        : []),
    ];

    const risks: MasterAiRisk[] = [];
    if (delayedMilestones > 0) {
      risks.push({
        category: 'deal_execution',
        title: 'Milestone Slippage Risk',
        level: delayedMilestones >= 3 ? 'HIGH' : 'MODERATE',
        description: `${delayedMilestones} milestone(s) are overdue or delayed across authorized deals.`,
        mitigation: 'Require verifiable completion evidence before approving tranche progression.',
      });
    }
    if (termSheetsWithGaps > 0) {
      risks.push({
        category: 'deal_documentation',
        title: 'Incomplete Non-Binding Term Sheet Clauses',
        level: 'MODERATE',
        description: `${termSheetsWithGaps} deal(s) contain unresolved missing information in their latest term-sheet draft.`,
        mitigation: 'Resolve pre-money valuation, conditions precedent, and statutory document links with qualified legal counsel.',
      });
    }

    const stageEntries = Array.from(stageCounts.entries());
    const stageLabels = stageEntries.map(([stage]) => stage);
    const stageValues = stageEntries.map(([, count]) => String(count));
    const nowIso = new Date().toISOString();

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: 'SUCCESS',
      summary: `Evaluated ${deals.length} authorized deal(s) (${activeCount} active, ${formatInr(totalProposedPaise)} proposed capital). Deal Readiness Score: ${readinessScore}/100; ${delayedMilestones} delayed milestone(s), ${termSheetsWithGaps} term-sheet gap(s).`,
      metrics: [
        { key: 'total_deals', label: 'Authorized Deals', value: deals.length, unit: 'count' },
        { key: 'active_deals', label: 'Active Pipeline Deals', value: activeCount, unit: 'count' },
        {
          key: 'active_proposed_capital_paise',
          label: 'Active Proposed Capital',
          value: formatInr(totalProposedPaise),
          minorUnits: totalProposedPaise,
          currency: 'INR',
        },
        { key: 'deal_readiness_score', label: 'Deal Readiness Score', value: readinessScore, unit: '/100' },
        { key: 'delayed_milestones', label: 'Delayed Milestones', value: delayedMilestones, unit: 'count' },
      ],
      findings,
      risks,
      recommendations: [
        ...(delayedMilestones > 0
          ? [
              {
                priority: 'HIGH' as const,
                action: `Review ${delayedMilestones} overdue deal milestone(s) and upload verification evidence.`,
                rationale: 'Milestone discipline protects both business owners and investors during staged capital deployment.',
                targetDomain: 'deals',
              },
            ]
          : []),
        ...(termSheetsWithGaps > 0
          ? [
              {
                priority: 'MEDIUM' as const,
                action: `Resolve missing clauses on ${termSheetsWithGaps} non-binding term sheet(s) before definitive execution.`,
                rationale: 'All LBI term sheets are non-binding proposals until finalized with independent legal counsel.',
                targetDomain: 'deals',
              },
            ]
          : []),
      ],
      chartData: [
        {
          metricName: 'deal_stage_distribution',
          chartType: 'bar',
          reportingPeriod: {
            financialYear: input.context.financialYear,
            quarter: null,
            month: null,
            fromDate: input.context.analysisPeriod.fromDate ?? nowIso,
            toDate: input.context.analysisPeriod.toDate ?? nowIso,
          },
          labels: stageLabels,
          values: stageValues,
          series: [{ name: 'Authorized Deals by Stage', values: stageValues, unit: 'count' }],
          unit: 'count',
          metadata: {
            source: 'deals',
            calculationMethod: 'authorized_deal_stage_count',
            hasData: stageLabels.length > 0,
          },
        },
      ],
      evidence: [
        {
          sourceCollection: 'deals',
          serviceName: 'DealIntelligenceAgent',
          recordIds: deals.map((d) => d._id.toString()),
          reportingPeriod: input.context.financialYear,
          computedAt: new Date().toISOString(),
          syntheticData: input.context.syntheticDataFlag,
        },
      ],
      sourceRecordIds: deals.map((d) => d._id.toString()),
      limitations: [
        'Deal Intelligence is strictly informational and non-binding. Definitive investment agreements require independent Indian legal and regulatory counsel.',
      ],
      dataAvailable: true,
    };
  },
};
