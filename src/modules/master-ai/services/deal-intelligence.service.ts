import { Types } from 'mongoose';
import { z } from 'zod/v3';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../core/errors';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { SecurityEventModel } from '../../auth/auth.models';
import { isAdminRole } from '../../auth/permissions';
import {
  BusinessDocumentRecordModel,
  BusinessLiabilityModel,
  BusinessModel,
  ExpenseRecordModel,
  FundingRequirementModel,
  ProjectModel,
  RevenueRecordModel,
  WorkOrderModel,
} from '../../business-owner/models';
import { ChartPayloadDto } from '../../business-owner/utils/chart-response.util';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import { DealDoc, DealModel, DealTermSheetVersion } from '../../deals/deals.module';
import { InvestmentOpportunityModel } from '../../investor/investment-opportunity.model';
import { InvestorDueDiligenceNoteModel } from '../../investor/investor-foundation.module';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { computeDetailedRiskBreakdown } from '../agents/specialist-agents';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const NON_GUARANTEE_DISCLAIMER =
  'Informational Deal Intelligence derived strictly from verified LBI database records. Scenarios are illustrative only and never guarantee investment returns, profits, or deal execution. All term sheets remain non-binding drafts until executed with independent Indian legal counsel.';

const dealAiNarrativeSchema = z.object({
  summary: z.string().trim().min(10).max(800),
  narrative: z.string().trim().min(10).max(2000),
});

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

export interface AiInterpretationBlock {
  available: boolean;
  provider: string;
  model: string | null;
  fallbackUsed: boolean;
  summary: string;
  narrative: string;
  note: string;
}

async function synthesizeOptionalNarrative(params: {
  providerService?: MasterAiProviderService;
  systemPrompt: string;
  payload: Record<string, unknown>;
  fallbackSummary: string;
  fallbackNarrative: string;
}): Promise<AiInterpretationBlock> {
  const providerService = params.providerService ?? new MasterAiProviderService();
  const res = await providerService.completeStructured(
    {
      maxTokens: 450,
      temperature: 0.15,
      messages: [
        {
          role: 'system',
          content: `${params.systemPrompt} Return strict JSON {"summary":"...","narrative":"..."} citing ONLY the supplied verified metrics. Never invent numbers, never guarantee returns, and never claim a draft term sheet is legally executed.`,
        },
        {
          role: 'user',
          content: JSON.stringify(params.payload),
        },
      ],
    },
    dealAiNarrativeSchema,
  );

  if (res.usedExternalProvider && res.data) {
    return {
      available: true,
      provider: res.provider,
      model: res.model,
      fallbackUsed: res.fallbackUsed,
      summary: res.data.summary,
      narrative: res.data.narrative,
      note: `AI narrative synthesized via ${res.provider}${res.model ? ` (${res.model})` : ''} strictly from verified LBI records.`,
    };
  }

  return {
    available: false,
    provider: 'deterministic_fallback',
    model: null,
    fallbackUsed: true,
    summary: params.fallbackSummary,
    narrative: params.fallbackNarrative,
    note:
      res.fallbackReason ??
      'External AI provider not configured; deterministic analytical synthesis returned.',
  };
}

async function recordIntelligenceAudit(params: {
  auth: SrinuAuthContext;
  eventType: string;
  requestId?: string;
  ipAddress?: string;
  metadata: Record<string, unknown>;
}): Promise<void> {
  const actorObjId = OBJECT_ID_REGEX.test(params.auth.userId)
    ? new Types.ObjectId(params.auth.userId)
    : undefined;
  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: params.eventType,
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: params.metadata,
  }).catch(() => undefined);
}

async function loadAuthorizedDeal(auth: SrinuAuthContext, dealId: string): Promise<DealDoc> {
  if (!OBJECT_ID_REGEX.test(dealId)) {
    throw new BadRequestError('Invalid dealId format', 'INVALID_DEAL_ID');
  }
  const deal = await DealModel.findById(dealId);
  if (!deal) {
    throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
  }
  if (isAdminRole(auth.role)) return deal;
  if (auth.role === 'BUSINESS_OWNER' && deal.ownerId === auth.userId) return deal;
  if (auth.role === 'INVESTOR' && deal.investorUserId === auth.userId) return deal;

  throw new ForbiddenError(
    'You are not authorized to access this deal’s intelligence',
    'DEAL_ACCESS_DENIED',
  );
}

async function loadBusinessFinancialAndOpsSnapshot(params: {
  businessId: string;
  financialYear: string;
  actorUserId: string;
  actorRole: SrinuAuthContext['role'];
  includePrivateDocs: boolean;
}) {
  const bId = new Types.ObjectId(params.businessId);
  const docQuery: Record<string, unknown> = { businessId: bId, isActive: { $ne: false } };
  if (!params.includePrivateDocs) {
    docQuery.accessClassification = {
      $in: ['INVESTOR_DISCLOSED', 'PUBLIC_APPROVED', 'DEAL_PARTICIPANTS'],
    };
  }

  const [biz, revs, exps, liabilities, fundingReqs, projects, workOrders, docs, opp, risk] =
    await Promise.all([
      BusinessModel.findById(bId).lean(),
      RevenueRecordModel.find({ businessId: bId, status: 'posted' })
        .sort({ revenueDate: 1 })
        .lean(),
      ExpenseRecordModel.find({ businessId: bId }).sort({ expenseDate: 1 }).lean(),
      BusinessLiabilityModel.find({ businessId: bId, status: { $ne: 'paid_off' } }).lean(),
      FundingRequirementModel.find({ businessId: bId }).sort({ updatedAt: -1 }).lean(),
      ProjectModel.find({ businessId: bId }).lean(),
      WorkOrderModel.find({ businessId: bId }).lean(),
      BusinessDocumentRecordModel.find(docQuery).lean(),
      InvestmentOpportunityModel.findOne({ businessId: bId, publicationStatus: 'PUBLISHED' }).lean(),
      computeDetailedRiskBreakdown({
        businessId: params.businessId,
        financialYear: params.financialYear,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
      }),
    ]);

  if (!biz) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  // Monthly aggregation strictly from persisted records
  const monthMap = new Map<string, { revPaise: number; expPaise: number }>();
  for (const r of revs) {
    const k = new Date(r.revenueDate).toISOString().slice(0, 7);
    const cur = monthMap.get(k) ?? { revPaise: 0, expPaise: 0 };
    cur.revPaise += decToPaise(r.amount);
    monthMap.set(k, cur);
  }
  for (const e of exps) {
    const k = new Date(e.expenseDate).toISOString().slice(0, 7);
    const cur = monthMap.get(k) ?? { revPaise: 0, expPaise: 0 };
    cur.expPaise += decToPaise(e.amount);
    monthMap.set(k, cur);
  }
  const sortedMonths = Array.from(monthMap.keys()).sort();
  const totalRevenuePaise = revs.reduce((s, r) => s + decToPaise(r.amount), 0);
  const totalExpensesPaise = exps.reduce((s, e) => s + decToPaise(e.amount), 0);
  const netProfitPaise = totalRevenuePaise - totalExpensesPaise;
  const profitMarginPct =
    totalRevenuePaise > 0 ? round2((netProfitPaise / totalRevenuePaise) * 100) : null;

  // Chronological revenue growth: second half vs first half of available months
  let revenueGrowthPct: number | null = null;
  if (sortedMonths.length >= 4) {
    const mid = Math.floor(sortedMonths.length / 2);
    const firstHalf = sortedMonths
      .slice(0, mid)
      .reduce((s, m) => s + monthMap.get(m)!.revPaise, 0);
    const secondHalf = sortedMonths
      .slice(mid)
      .reduce((s, m) => s + monthMap.get(m)!.revPaise, 0);
    if (firstHalf > 0) {
      revenueGrowthPct = round2(((secondHalf - firstHalf) / firstHalf) * 100);
    }
  }

  const annualizedRevenuePaise =
    sortedMonths.length > 0
      ? Math.round((totalRevenuePaise / sortedMonths.length) * 12)
      : 0;

  const paidExpCount = exps.filter((e) => e.paymentStatus === 'paid').length;
  const overdueExpCount = exps.filter((e) => e.paymentStatus === 'overdue').length;
  const paidExpenseRatioPct =
    exps.length > 0 ? round2((paidExpCount / exps.length) * 100) : null;
  const liquidityRatioPct =
    totalExpensesPaise > 0 ? round2((totalRevenuePaise / totalExpensesPaise) * 100) : null;

  const activeLiabilitiesCount = liabilities.length;
  const totalOutstandingDebtPaise = liabilities.reduce(
    (s, l) => s + decToPaise(l.outstandingPrincipal),
    0,
  );
  const weightedAvgInterestRateBps =
    totalOutstandingDebtPaise > 0
      ? Math.round(
          liabilities.reduce(
            (s, l) => s + decToPaise(l.outstandingPrincipal) * Number(l.interestRateBps ?? 0),
            0,
          ) / totalOutstandingDebtPaise,
        )
      : null;
  const debtToAnnualizedRevenuePct =
    annualizedRevenuePaise > 0
      ? round2((totalOutstandingDebtPaise / annualizedRevenuePaise) * 100)
      : null;

  const costByProj = new Map<string, number>();
  for (const wo of workOrders) {
    if (wo.projectId) {
      const k = wo.projectId.toString();
      costByProj.set(k, (costByProj.get(k) ?? 0) + decToPaise(wo.totalActualCost));
    }
  }
  const nowMs = Date.now();
  let delayedProjects = 0;
  let overBudgetProjects = 0;
  const variances: number[] = [];
  for (const p of projects) {
    if (p.status !== 'completed' && p.targetEndDate && new Date(p.targetEndDate).getTime() < nowMs) {
      delayedProjects += 1;
    }
    const budgetPaise = decToPaise(p.budgetAmount);
    const actualPaise = costByProj.get(p._id.toString()) ?? 0;
    if (budgetPaise > 0) {
      variances.push(round2(((actualPaise - budgetPaise) / budgetPaise) * 100));
      if (actualPaise > budgetPaise) overBudgetProjects += 1;
    }
  }
  const averageBudgetVariancePct =
    variances.length > 0
      ? round2(variances.reduce((s, v) => s + v, 0) / variances.length)
      : null;
  const projectPerformanceScore =
    projects.length === 0
      ? 60
      : Math.max(
          15,
          Math.min(100, Math.round(95 - delayedProjects * 18 - overBudgetProjects * 16)),
        );

  const approvedDocsCount = docs.filter((d) => d.verificationStatus === 'approved').length;
  const primaryFundingReq = fundingReqs[0] ?? null;
  const targetFundingPaise =
    opp?.targetAmountPaise ??
    (primaryFundingReq ? decToPaise(primaryFundingReq.fundingAmount) : null);

  const recentMonths = sortedMonths.slice(-12);
  const trendChart: ChartPayloadDto | null =
    recentMonths.length > 0
      ? {
          metricName: 'deal_business_monthly_financials',
          chartType: 'line',
          reportingPeriod: {
            financialYear: params.financialYear,
            quarter: null,
            month: null,
            fromDate: `${recentMonths[0]}-01T00:00:00.000Z`,
            toDate: `${recentMonths[recentMonths.length - 1]}-28T23:59:59.999Z`,
          },
          labels: recentMonths,
          values: recentMonths.map((m) => (monthMap.get(m)!.revPaise / 100).toFixed(2)),
          series: [
            {
              name: 'Revenue',
              values: recentMonths.map((m) => (monthMap.get(m)!.revPaise / 100).toFixed(2)),
              unit: 'INR',
            },
            {
              name: 'Expenses',
              values: recentMonths.map((m) => (monthMap.get(m)!.expPaise / 100).toFixed(2)),
              unit: 'INR',
            },
            {
              name: 'Net Profit',
              values: recentMonths.map((m) =>
                ((monthMap.get(m)!.revPaise - monthMap.get(m)!.expPaise) / 100).toFixed(2),
              ),
              unit: 'INR',
            },
          ],
          unit: 'INR',
          currency: 'INR',
          metadata: {
            source: 'revenue_records,expense_records',
            calculationMethod: 'authorized_monthly_ledger_aggregation',
            hasData: true,
          },
        }
      : null;

  return {
    biz,
    opp,
    risk,
    revsCount: revs.length,
    expsCount: exps.length,
    monthsCount: sortedMonths.length,
    totalRevenuePaise,
    totalExpensesPaise,
    netProfitPaise,
    profitMarginPct,
    revenueGrowthPct,
    annualizedRevenuePaise,
    paidExpenseRatioPct,
    overdueExpCount,
    liquidityRatioPct,
    activeLiabilitiesCount,
    totalOutstandingDebtPaise,
    weightedAvgInterestRateBps,
    debtToAnnualizedRevenuePct,
    projectsCount: projects.length,
    activeProjectsCount: projects.filter((p) => p.status !== 'completed' && p.status !== 'cancelled').length,
    delayedProjects,
    overBudgetProjects,
    averageBudgetVariancePct,
    projectPerformanceScore,
    docsCount: docs.length,
    approvedDocsCount,
    fundingReqs,
    targetFundingPaise,
    trendChart,
  };
}

/* ============================================================================
 * TASK 6 — DEAL MILESTONE INTELLIGENCE (Pure + Authorized)
 * ========================================================================== */

export function evaluateMilestonesDeterministic(deal: DealDoc) {
  const nowMs = Date.now();
  const sorted = [...(deal.milestones ?? [])].sort((a, b) => a.sequence - b.sequence);

  const completedMilestones: Array<{
    milestoneId: string;
    sequence: number;
    title: string;
    status: string;
    dueDate: string;
    trancheAmountPaise: number;
    evidenceNote: string | null;
  }> = [];
  const pendingMilestones: Array<{
    milestoneId: string;
    sequence: number;
    title: string;
    status: string;
    dueDate: string;
    daysUntilDue: number;
    trancheAmountPaise: number;
  }> = [];
  const overdueMilestones: Array<{
    milestoneId: string;
    sequence: number;
    title: string;
    status: string;
    dueDate: string;
    daysOverdue: number;
    trancheAmountPaise: number;
  }> = [];

  let totalTranchePaise = 0;
  let completedTranchePaise = 0;
  let verifiedCount = 0;

  for (const m of sorted) {
    const dueMs = m.dueDate ? new Date(m.dueDate).getTime() : nowMs;
    const tranche = Number(m.trancheAmountPaise ?? 0);
    totalTranchePaise += tranche;

    if (m.status === 'COMPLETED' || m.status === 'VERIFIED') {
      if (m.status === 'VERIFIED') verifiedCount += 1;
      completedTranchePaise += tranche;
      completedMilestones.push({
        milestoneId: m.milestoneId,
        sequence: m.sequence,
        title: m.title,
        status: m.status,
        dueDate: new Date(m.dueDate).toISOString(),
        trancheAmountPaise: tranche,
        evidenceNote: m.evidenceNote ?? null,
      });
    } else if (m.status === 'DELAYED' || dueMs < nowMs) {
      const daysOverdue = Math.max(0, Math.ceil((nowMs - dueMs) / (1000 * 60 * 60 * 24)));
      overdueMilestones.push({
        milestoneId: m.milestoneId,
        sequence: m.sequence,
        title: m.title,
        status: m.status,
        dueDate: new Date(m.dueDate).toISOString(),
        daysOverdue,
        trancheAmountPaise: tranche,
      });
    } else {
      const daysUntilDue = Math.max(0, Math.ceil((dueMs - nowMs) / (1000 * 60 * 60 * 24)));
      pendingMilestones.push({
        milestoneId: m.milestoneId,
        sequence: m.sequence,
        title: m.title,
        status: m.status,
        dueDate: new Date(m.dueDate).toISOString(),
        daysUntilDue,
        trancheAmountPaise: tranche,
      });
    }
  }

  // Sequential dependency analysis: downstream tranches blocked by earlier overdue/incomplete milestones
  const delayedDependencies: Array<{
    blockedMilestoneId: string;
    blockedSequence: number;
    blockedTitle: string;
    blockedByMilestoneId: string;
    blockedBySequence: number;
    blockedByTitle: string;
    reason: string;
  }> = [];

  for (const overdue of overdueMilestones) {
    for (const downstream of sorted) {
      if (
        downstream.sequence > overdue.sequence &&
        downstream.status !== 'COMPLETED' &&
        downstream.status !== 'VERIFIED'
      ) {
        delayedDependencies.push({
          blockedMilestoneId: downstream.milestoneId,
          blockedSequence: downstream.sequence,
          blockedTitle: downstream.title,
          blockedByMilestoneId: overdue.milestoneId,
          blockedBySequence: overdue.sequence,
          blockedByTitle: overdue.title,
          reason: `Tranche #${downstream.sequence} depends on prerequisite milestone #${overdue.sequence} ("${overdue.title}"), currently ${overdue.status}${overdue.daysOverdue > 0 ? ` (${overdue.daysOverdue}d overdue)` : ''}.`,
        });
      }
    }
  }

  const fundingReleaseConditions = sorted.map((m) => {
    const blockingReasons: string[] = [];
    if (m.status !== 'VERIFIED') {
      blockingReasons.push(`Milestone status is ${m.status}; requires VERIFIED sign-off.`);
    }
    if (!m.evidenceNote || m.evidenceNote.trim().length < 5) {
      blockingReasons.push('Missing documented completion evidence note.');
    }
    const priorUnverified = sorted.filter(
      (p) => p.sequence < m.sequence && p.status !== 'COMPLETED' && p.status !== 'VERIFIED',
    );
    if (priorUnverified.length > 0) {
      blockingReasons.push(
        `${priorUnverified.length} prerequisite milestone(s) remain incomplete (#${priorUnverified.map((p) => p.sequence).join(', #')}).`,
      );
    }
    return {
      milestoneId: m.milestoneId,
      sequence: m.sequence,
      title: m.title,
      trancheAmountPaise: Number(m.trancheAmountPaise ?? 0),
      status: m.status,
      eligibleForRelease: blockingReasons.length === 0,
      blockingReasons,
    };
  });

  const progressPercent =
    sorted.length > 0 ? Math.round((completedMilestones.length / sorted.length) * 100) : 0;
  const trancheDiffPaise = totalTranchePaise - Number(deal.investmentAmountPaise ?? 0);
  const trancheAllocationMatchesDealAmount = Math.abs(trancheDiffPaise) <= 100;

  const recommendedFollowUpActions: string[] = [];
  if (overdueMilestones.length > 0) {
    recommendedFollowUpActions.push(
      `Escalate ${overdueMilestones.length} overdue/delayed milestone(s) starting with #${overdueMilestones[0].sequence} ("${overdueMilestones[0].title}") and collect verifiable completion evidence.`,
    );
  }
  if (!trancheAllocationMatchesDealAmount) {
    recommendedFollowUpActions.push(
      `Reconcile milestone tranches (${formatInr(totalTranchePaise)}) with total deal investment (${formatInr(deal.investmentAmountPaise)}).`,
    );
  }
  if (sorted.length < 3) {
    recommendedFollowUpActions.push(
      'Add at least 3 dated milestones to align with LBI staged capital governance standards.',
    );
  }
  const missingEvidence = fundingReleaseConditions.filter(
    (c) => c.status === 'COMPLETED' && c.blockingReasons.some((r) => r.includes('evidence')),
  );
  if (missingEvidence.length > 0) {
    recommendedFollowUpActions.push(
      `Upload supporting evidence notes for ${missingEvidence.length} completed milestone(s) before investor verification.`,
    );
  }
  if (recommendedFollowUpActions.length === 0) {
    recommendedFollowUpActions.push(
      'Continue tracking upcoming milestone due dates and maintain documentary evidence before tranche sign-off.',
    );
  }

  const nowIso = new Date().toISOString();
  const statusChart: ChartPayloadDto = {
    metricName: 'deal_milestone_status_distribution',
    chartType: 'bar',
    reportingPeriod: {
      financialYear: getFinancialYearForDate(new Date()),
      quarter: null,
      month: null,
      fromDate: deal.createdAt ? new Date(deal.createdAt).toISOString() : nowIso,
      toDate: nowIso,
    },
    labels: ['Completed/Verified', 'Pending/On-Track', 'Overdue/Delayed'],
    values: [
      String(completedMilestones.length),
      String(pendingMilestones.length),
      String(overdueMilestones.length),
    ],
    series: [
      {
        name: 'Milestones',
        values: [
          String(completedMilestones.length),
          String(pendingMilestones.length),
          String(overdueMilestones.length),
        ],
        unit: 'count',
      },
    ],
    unit: 'count',
    metadata: {
      source: 'deals.milestones',
      calculationMethod: 'milestone_status_and_due_date_evaluation',
      hasData: sorted.length > 0,
    },
  };

  return {
    completedMilestones,
    pendingMilestones,
    overdueMilestones,
    delayedDependencies,
    fundingReleaseConditions,
    dealProgress: {
      totalMilestones: sorted.length,
      completedCount: completedMilestones.length,
      verifiedCount,
      pendingCount: pendingMilestones.length,
      overdueCount: overdueMilestones.length,
      progressPercent,
      totalTranchePaise,
      completedTranchePaise,
      dealInvestmentAmountPaise: deal.investmentAmountPaise,
      trancheAllocationMatchesDealAmount,
    },
    recommendedFollowUpActions,
    chartData: [statusChart],
  };
}

export async function analyzeDealMilestones(params: {
  auth: SrinuAuthContext;
  dealId: string;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}) {
  const deal = await loadAuthorizedDeal(params.auth, params.dealId);
  const evalResult = evaluateMilestonesDeterministic(deal);

  const aiInterpretation = await synthesizeOptionalNarrative({
    providerService: params.providerService,
    systemPrompt: 'You are the LBI Deal Milestone Intelligence analyst.',
    payload: {
      dealCode: deal.dealCode,
      dealStatus: deal.status,
      dealProgress: evalResult.dealProgress,
      overdueCount: evalResult.overdueMilestones.length,
      delayedDependenciesCount: evalResult.delayedDependencies.length,
    },
    fallbackSummary: `${deal.dealCode} (${deal.status}) is ${evalResult.dealProgress.progressPercent}% complete (${evalResult.dealProgress.completedCount}/${evalResult.dealProgress.totalMilestones} milestones), with ${evalResult.overdueMilestones.length} overdue/delayed milestone(s).`,
    fallbackNarrative: `Tracked ${evalResult.dealProgress.totalMilestones} dated milestone(s) totaling ${formatInr(evalResult.dealProgress.totalTranchePaise)} against ${formatInr(deal.investmentAmountPaise)} deal size. ${evalResult.delayedDependencies.length} downstream tranche dependency blockage(s) identified.`,
  });

  await recordIntelligenceAudit({
    auth: params.auth,
    eventType: 'DEAL_MILESTONE_INTELLIGENCE_VIEWED',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      dealId: deal._id.toString(),
      dealCode: deal.dealCode,
      overdueCount: evalResult.overdueMilestones.length,
    },
  });

  return {
    dealId: deal._id.toString(),
    dealCode: deal.dealCode,
    businessId: deal.businessId.toString(),
    businessName: deal.businessName,
    dealStatus: deal.status,
    ...evalResult,
    aiInterpretation,
    safeguards: {
      lifecyclePreserved: true,
      autoApproved: false,
      autoDisbursed: false,
      disclaimer: NON_GUARANTEE_DISCLAIMER,
    },
    analyzedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * TASK 5 — TERM-SHEET INTELLIGENCE (Pure Version Diff + Authorized)
 * ========================================================================== */

export interface TermSheetFieldChange {
  field: string;
  label: string;
  previousValue: string | number | null;
  currentValue: string | number | null;
  financialImplication: string;
}

export function diffTermSheetVersions(
  older: DealTermSheetVersion,
  newer: DealTermSheetVersion,
): TermSheetFieldChange[] {
  const changes: TermSheetFieldChange[] = [];

  if (older.instrumentType !== newer.instrumentType) {
    changes.push({
      field: 'instrumentType',
      label: 'Instrument Type',
      previousValue: older.instrumentType,
      currentValue: newer.instrumentType,
      financialImplication:
        'Changing instrument structure alters dilution, repayment seniority, and regulatory documentation.',
    });
  }
  if (older.investmentAmountPaise !== newer.investmentAmountPaise) {
    const delta = newer.investmentAmountPaise - older.investmentAmountPaise;
    changes.push({
      field: 'investmentAmountPaise',
      label: 'Investment Amount',
      previousValue: formatInr(older.investmentAmountPaise),
      currentValue: formatInr(newer.investmentAmountPaise),
      financialImplication: `Proposed capital ${delta > 0 ? 'increased' : 'decreased'} by ${formatInr(Math.abs(delta))}; verify milestone tranche reconciliation.`,
    });
  }
  if ((older.preMoneyValuationPaise ?? null) !== (newer.preMoneyValuationPaise ?? null)) {
    changes.push({
      field: 'preMoneyValuationPaise',
      label: 'Pre-Money Valuation',
      previousValue:
        older.preMoneyValuationPaise !== undefined ? formatInr(older.preMoneyValuationPaise) : null,
      currentValue:
        newer.preMoneyValuationPaise !== undefined ? formatInr(newer.preMoneyValuationPaise) : null,
      financialImplication:
        'Valuation adjustment directly shifts implied ownership percentage and investor entry multiple.',
    });
  }
  if ((older.equityPercentage ?? null) !== (newer.equityPercentage ?? null)) {
    changes.push({
      field: 'equityPercentage',
      label: 'Equity Percentage',
      previousValue: older.equityPercentage ?? null,
      currentValue: newer.equityPercentage ?? null,
      financialImplication:
        'Equity percentage change modifies founder dilution and governance voting thresholds.',
    });
  }
  if ((older.expectedReturnTerms ?? '') !== (newer.expectedReturnTerms ?? '')) {
    changes.push({
      field: 'expectedReturnTerms',
      label: 'Expected Return / Coupon Terms',
      previousValue: older.expectedReturnTerms ?? null,
      currentValue: newer.expectedReturnTerms ?? null,
      financialImplication:
        'Modified return/payout terms alter cash-flow servicing obligations (subject to legal drafting).',
    });
  }
  if ((older.governingLaw ?? '') !== (newer.governingLaw ?? '')) {
    changes.push({
      field: 'governingLaw',
      label: 'Governing Law / Jurisdiction',
      previousValue: older.governingLaw,
      currentValue: newer.governingLaw,
      financialImplication: 'Jurisdiction update impacts dispute-resolution venue.',
    });
  }
  if (older.status !== newer.status) {
    changes.push({
      field: 'status',
      label: 'Term Sheet Status',
      previousValue: older.status,
      currentValue: newer.status,
      financialImplication: `Draft lifecycle moved from ${older.status} to ${newer.status} (remains non-binding until definitive agreement execution).`,
    });
  }
  if (
    JSON.stringify(older.conditionsPrecedent ?? []) !==
    JSON.stringify(newer.conditionsPrecedent ?? [])
  ) {
    changes.push({
      field: 'conditionsPrecedent',
      label: 'Conditions Precedent',
      previousValue: `${(older.conditionsPrecedent ?? []).length} clause(s)`,
      currentValue: `${(newer.conditionsPrecedent ?? []).length} clause(s)`,
      financialImplication:
        'Updated conditions precedent change pre-closing statutory and diligence prerequisites.',
    });
  }
  if (
    JSON.stringify(older.investorRightsAndObligations ?? []) !==
    JSON.stringify(newer.investorRightsAndObligations ?? [])
  ) {
    changes.push({
      field: 'investorRightsAndObligations',
      label: 'Investor Rights & Obligations',
      previousValue: `${(older.investorRightsAndObligations ?? []).length} clause(s)`,
      currentValue: `${(newer.investorRightsAndObligations ?? []).length} clause(s)`,
      financialImplication: 'Updated information, board, or protective rights.',
    });
  }

  return changes;
}

export async function analyzeDealTermSheets(params: {
  auth: SrinuAuthContext;
  dealId: string;
  fromVersion?: number;
  toVersion?: number;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}) {
  const deal = await loadAuthorizedDeal(params.auth, params.dealId);
  const versions = [...(deal.termSheets ?? [])].sort((a, b) => a.version - b.version);

  const bId = deal.businessId.toString();
  const financialYear = getFinancialYearForDate(new Date());
  const snapshot = await loadBusinessFinancialAndOpsSnapshot({
    businessId: bId,
    financialYear,
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    includePrivateDocs: params.auth.role === 'BUSINESS_OWNER' || isAdminRole(params.auth.role),
  });

  if (versions.length === 0) {
    return {
      dealId: deal._id.toString(),
      dealCode: deal.dealCode,
      businessId: bId,
      businessName: deal.businessName,
      totalVersions: 0,
      versions: [],
      versionComparison: null,
      changedTerms: [] as TermSheetFieldChange[],
      financialImplications: ['No draft term sheet generated yet for this deal.'],
      missingInformation: ['Generate an initial v1 non-binding term sheet draft before formal negotiation.'],
      negotiationConsiderations: [
        'Define instrument type, pre-money valuation, tranche schedule, and conditions precedent.',
      ],
      riskWarnings: ['Negotiating without a versioned written non-binding term sheet increases alignment risk.'],
      approvalStatus: {
        dealStatus: deal.status,
        latestVersion: null,
        latestTermSheetStatus: null,
        isLegallyExecuted: false,
        requiresHumanApproval: true,
      },
      aiInterpretation: {
        available: false,
        provider: 'deterministic_fallback',
        model: null,
        fallbackUsed: true,
        summary: `No term sheet versions exist yet on ${deal.dealCode}.`,
        narrative: 'Create a v1 non-binding term sheet draft via POST /api/v1/deals/:dealId/term-sheet.',
        note: 'Advisory draft guidance only.',
      },
      safeguards: {
        draftOnly: true,
        autoAccepted: false,
        autoSigned: false,
        autoApproved: false,
        autoExecuted: false,
        disclaimer: NON_GUARANTEE_DISCLAIMER,
      },
      analyzedAt: new Date().toISOString(),
    };
  }

  const latest =
    params.toVersion !== undefined
      ? versions.find((v) => v.version === params.toVersion)
      : versions[versions.length - 1];
  if (!latest) {
    throw new BadRequestError(`Term sheet version v${params.toVersion} not found`, 'TERM_SHEET_VERSION_NOT_FOUND');
  }

  let base: DealTermSheetVersion | undefined;
  if (params.fromVersion !== undefined) {
    base = versions.find((v) => v.version === params.fromVersion);
    if (!base) {
      throw new BadRequestError(
        `Term sheet version v${params.fromVersion} not found`,
        'TERM_SHEET_VERSION_NOT_FOUND',
      );
    }
  } else if (versions.length >= 2) {
    base = versions[versions.length - 2];
  }

  const changedTerms = base && base.version !== latest.version ? diffTermSheetVersions(base, latest) : [];

  const financialImplications: string[] = [];
  const missingInformation = new Set<string>(latest.missingInformation ?? []);
  const negotiationConsiderations: string[] = [];
  const riskWarnings: string[] = [];

  const invAmt = latest.investmentAmountPaise;
  if (latest.preMoneyValuationPaise && latest.preMoneyValuationPaise > 0) {
    const postMoneyPaise = latest.preMoneyValuationPaise + invAmt;
    const impliedEquityPct = round2((invAmt / postMoneyPaise) * 100);
    financialImplications.push(
      `Implied post-money valuation is ${formatInr(postMoneyPaise)} (${impliedEquityPct}% implied stake for ${formatInr(invAmt)}).`,
    );
    if (
      latest.equityPercentage !== undefined &&
      Math.abs(impliedEquityPct - latest.equityPercentage) > 1.5
    ) {
      riskWarnings.push(
        `Stated equity (${latest.equityPercentage}%) differs from valuation-implied stake (${impliedEquityPct}%). Reconcile pre/post-money arithmetic.`,
      );
    }
    if (snapshot.annualizedRevenuePaise > 0) {
      const revMultiple = round2(latest.preMoneyValuationPaise / snapshot.annualizedRevenuePaise);
      financialImplications.push(
        `Pre-money valuation equals ${revMultiple}x annualized posted revenue (${formatInr(snapshot.annualizedRevenuePaise)}).`,
      );
      if (revMultiple > 6) {
        negotiationConsiderations.push(
          `Valuation multiple (${revMultiple}x annualized revenue) is elevated for a local operating enterprise; consider performance-linked milestones or revised valuation cap.`,
        );
      }
    }
  } else if (latest.instrumentType === 'EQUITY') {
    missingInformation.add('Pre-money valuation is not specified for an EQUITY instrument.');
    negotiationConsiderations.push('Establish an explicit pre-money valuation before issuing a revised draft.');
  }

  if (!latest.expiryDate) {
    missingInformation.add('Term sheet expiry date is not set.');
  } else if (new Date(latest.expiryDate).getTime() < Date.now()) {
    riskWarnings.push(
      `Term sheet v${latest.version} passed its expiry date (${new Date(latest.expiryDate).toISOString().slice(0, 10)}).`,
    );
  }
  if ((latest.conditionsPrecedent ?? []).length === 0) {
    missingInformation.add('Conditions precedent list is empty.');
  }
  if ((latest.referencedDocumentIds ?? []).length === 0) {
    missingInformation.add('No verified supporting documents referenced in term sheet.');
  }

  const trancheSum = (deal.milestones ?? []).reduce(
    (s, m) => s + Number(m.trancheAmountPaise ?? 0),
    0,
  );
  if (Math.abs(trancheSum - invAmt) > 100) {
    riskWarnings.push(
      `Milestone tranche total (${formatInr(trancheSum)}) does not match latest term-sheet amount (${formatInr(invAmt)}).`,
    );
  }

  if (snapshot.overdueExpCount > 0) {
    negotiationConsiderations.push(
      `Require clearing ${snapshot.overdueExpCount} overdue vendor bill(s) as a condition precedent prior to first tranche release.`,
    );
  }
  if (snapshot.approvedDocsCount < 2) {
    riskWarnings.push(
      `Only ${snapshot.approvedDocsCount} admin-verified document(s) exist for this business; verify statutory GST/PAN/CIN originals prior to closing.`,
    );
  }
  if (negotiationConsiderations.length === 0) {
    negotiationConsiderations.push(
      'Tie tranche releases strictly to verified milestone evidence and quarterly financial ledger reporting.',
    );
  }

  const aiInterpretation = await synthesizeOptionalNarrative({
    providerService: params.providerService,
    systemPrompt:
      'You are the LBI Term-Sheet Intelligence analyst. All term sheets are non-binding drafts; never advise auto-execution.',
    payload: {
      dealCode: deal.dealCode,
      comparedVersions: base ? `v${base.version} -> v${latest.version}` : `v${latest.version}`,
      changedTerms,
      financialImplications,
      missingInformation: Array.from(missingInformation),
      riskWarnings,
    },
    fallbackSummary: `Term Sheet v${latest.version} (${latest.status}, ${formatInr(invAmt)} ${latest.instrumentType}) reviewed with ${changedTerms.length} version change(s), ${missingInformation.size} missing item(s), and ${riskWarnings.length} risk warning(s).`,
    fallbackNarrative: `All term sheets on ${deal.dealCode} remain non-binding commercial proposals requiring human review and qualified Indian legal counsel before execution. ${financialImplications[0] ?? ''}`.trim(),
  });

  await recordIntelligenceAudit({
    auth: params.auth,
    eventType: 'TERM_SHEET_INTELLIGENCE_VIEWED',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      dealId: deal._id.toString(),
      dealCode: deal.dealCode,
      fromVersion: base?.version ?? null,
      toVersion: latest.version,
      changedTermsCount: changedTerms.length,
    },
  });

  return {
    dealId: deal._id.toString(),
    dealCode: deal.dealCode,
    businessId: bId,
    businessName: deal.businessName,
    totalVersions: versions.length,
    versions: versions.map((v) => ({
      version: v.version,
      title: v.title,
      instrumentType: v.instrumentType,
      investmentAmountPaise: v.investmentAmountPaise,
      preMoneyValuationPaise: v.preMoneyValuationPaise ?? null,
      equityPercentage: v.equityPercentage ?? null,
      status: v.status,
      generatedAt: v.generatedAt,
      sha256Checksum: v.sha256Checksum,
      nonBindingNotice: v.nonBindingNotice,
    })),
    versionComparison: base
      ? {
          fromVersion: base.version,
          toVersion: latest.version,
          totalChanges: changedTerms.length,
        }
      : null,
    changedTerms,
    financialImplications,
    missingInformation: Array.from(missingInformation),
    negotiationConsiderations,
    riskWarnings,
    approvalStatus: {
      dealStatus: deal.status,
      latestVersion: latest.version,
      latestTermSheetStatus: latest.status,
      isLegallyExecuted: false,
      requiresHumanApproval: true,
    },
    aiInterpretation,
    safeguards: {
      draftOnly: true,
      autoAccepted: false,
      autoSigned: false,
      autoApproved: false,
      autoExecuted: false,
      disclaimer: NON_GUARANTEE_DISCLAIMER,
    },
    analyzedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * TASK 2 — COMPLETE DEAL INTELLIGENCE AI ANALYSIS (Authorized Deal)
 * ========================================================================== */

export async function analyzeAuthorizedDeal(params: {
  auth: SrinuAuthContext;
  dealId: string;
  financialYear?: string;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}) {
  const deal = await loadAuthorizedDeal(params.auth, params.dealId);
  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const includePrivateDocs = params.auth.role === 'BUSINESS_OWNER' || isAdminRole(params.auth.role);

  const [snapshot, termSheetIntel] = await Promise.all([
    loadBusinessFinancialAndOpsSnapshot({
      businessId: deal.businessId.toString(),
      financialYear,
      actorUserId: params.auth.userId,
      actorRole: params.auth.role,
      includePrivateDocs,
    }),
    analyzeDealTermSheets({
      auth: params.auth,
      dealId: deal._id.toString(),
      providerService: params.providerService,
    }),
  ]);
  const milestoneIntel = evaluateMilestonesDeterministic(deal);

  // Transparent deterministic Deal Attractiveness Score (0–100)
  const marginScore =
    snapshot.profitMarginPct === null
      ? 45
      : snapshot.profitMarginPct >= 22
        ? 92
        : snapshot.profitMarginPct >= 14
          ? 78
          : snapshot.profitMarginPct >= 5
            ? 58
            : 25;
  const stabilityScore = snapshot.risk.businessStabilityScore;
  const milestoneHealthScore = Math.max(
    20,
    Math.min(100, 90 - milestoneIntel.overdueMilestones.length * 15),
  );
  const docsScore = Math.max(20, 100 - snapshot.risk.documentationRiskScore);
  const dealAttractivenessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        marginScore * 0.3 +
          stabilityScore * 0.3 +
          milestoneHealthScore * 0.2 +
          docsScore * 0.2,
      ),
    ),
  );

  // Investment Readiness checklist
  const completedChecks: string[] = [];
  const missingChecks: string[] = [];
  if (snapshot.biz.verificationStatus === 'approved') completedChecks.push('Business verification approved');
  else missingChecks.push(`Business verification is "${snapshot.biz.verificationStatus}" (requires approved).`);
  if (snapshot.monthsCount >= 12) completedChecks.push(`${snapshot.monthsCount} months of financial ledger available`);
  else missingChecks.push(`Only ${snapshot.monthsCount} month(s) of financial history recorded (12+ recommended).`);
  if (deal.termSheets.length > 0) completedChecks.push(`${deal.termSheets.length} versioned term sheet draft(s)`);
  else missingChecks.push('No draft term sheet generated yet.');
  if (deal.milestones.length >= 3) completedChecks.push(`${deal.milestones.length} dated capital milestones defined`);
  else missingChecks.push(`Only ${deal.milestones.length} milestone(s) defined (minimum 3 recommended).`);
  if (snapshot.approvedDocsCount >= 2) completedChecks.push(`${snapshot.approvedDocsCount} admin-verified statutory document(s)`);
  else missingChecks.push('Fewer than 2 admin-verified statutory documents.');

  const readinessScore = Math.round(
    (completedChecks.length / (completedChecks.length + missingChecks.length)) * 100,
  );
  const readinessBand: 'READY' | 'CONDITIONAL' | 'EARLY_STAGE' | 'NEEDS_REMEDIATION' =
    readinessScore >= 80 && snapshot.risk.overallRiskScore <= 45
      ? 'READY'
      : readinessScore >= 60
        ? 'CONDITIONAL'
        : readinessScore >= 40
          ? 'EARLY_STAGE'
          : 'NEEDS_REMEDIATION';

  // Illustrative non-guaranteed return scenarios derived strictly from observed historical margin
  const expectedReturnScenarios =
    snapshot.annualizedRevenuePaise > 0 && snapshot.profitMarginPct !== null
      ? {
          available: true,
          illustrativeOnly: true,
          guaranteed: false,
          basis: `Derived from observed ${snapshot.monthsCount}-month net margin (${snapshot.profitMarginPct}%) and proposed capital (${formatInr(deal.investmentAmountPaise)}).`,
          scenarios: [
            {
              scenario: 'CONSERVATIVE',
              assumedAnnualGrowthPct: 0,
              assumedMarginPct: round2(Math.max(2, snapshot.profitMarginPct * 0.7)),
              illustrativeAnnualizedYieldRangePct: `${round2(Math.max(4, snapshot.profitMarginPct * 0.35))}% – ${round2(Math.max(7, snapshot.profitMarginPct * 0.55))}%`,
              assumptions: 'Flat revenue and 30% margin compression under cost inflation.',
            },
            {
              scenario: 'BASE',
              assumedAnnualGrowthPct: round2(Math.max(0, Math.min(20, snapshot.revenueGrowthPct ?? 8))),
              assumedMarginPct: snapshot.profitMarginPct,
              illustrativeAnnualizedYieldRangePct: `${round2(Math.max(8, snapshot.profitMarginPct * 0.55))}% – ${round2(Math.max(12, snapshot.profitMarginPct * 0.85))}%`,
              assumptions: 'Maintained observed operating margin with historical growth pace.',
            },
            {
              scenario: 'UPSIDE',
              assumedAnnualGrowthPct: round2(Math.max(10, Math.min(30, (snapshot.revenueGrowthPct ?? 8) + 8))),
              assumedMarginPct: round2(Math.min(45, snapshot.profitMarginPct * 1.15)),
              illustrativeAnnualizedYieldRangePct: `${round2(Math.max(12, snapshot.profitMarginPct * 0.85))}% – ${round2(Math.max(18, snapshot.profitMarginPct * 1.15))}%`,
              assumptions: 'Successful capital deployment on schedule with operating leverage.',
            },
          ],
          disclaimer:
            'ILLUSTRATIVE SCENARIOS ONLY — NOT A FORECAST OR GUARANTEE. Actual investment returns may be lower, zero, or result in capital loss.',
        }
      : {
          available: false,
          illustrativeOnly: true,
          guaranteed: false,
          basis: 'Insufficient verified revenue/expense history to compute illustrative scenarios.',
          scenarios: [],
          disclaimer: NON_GUARANTEE_DISCLAIMER,
        };

  const unavailableInformation: string[] = [...snapshot.risk.missingInformation];
  if (snapshot.monthsCount === 0) unavailableInformation.push('Posted revenue & expense history unavailable.');
  if (snapshot.activeLiabilitiesCount === 0) {
    unavailableInformation.push('No active debt liabilities recorded in business_liabilities (confirm off-ledger credit lines during diligence).');
  }
  if (!deal.preMoneyValuationPaise) {
    unavailableInformation.push('Pre-money valuation not set on deal record.');
  }

  const redFlags = Array.from(
    new Set([
      ...snapshot.risk.warningIndicators,
      ...termSheetIntel.riskWarnings,
      ...(milestoneIntel.overdueMilestones.length > 0
        ? [`${milestoneIntel.overdueMilestones.length} deal milestone(s) are overdue or delayed.`]
        : []),
    ]),
  );

  const dueDiligenceGaps = Array.from(
    new Set([...missingChecks, ...termSheetIntel.missingInformation]),
  );

  const dealNegotiationInsights = Array.from(
    new Set([
      ...termSheetIntel.negotiationConsiderations,
      ...(snapshot.annualizedRevenuePaise > 0 &&
      deal.investmentAmountPaise > snapshot.annualizedRevenuePaise * 1.5
        ? [
            `Proposed deal size (${formatInr(deal.investmentAmountPaise)}) exceeds 1.5x annualized revenue (${formatInr(snapshot.annualizedRevenuePaise)}); enforce staged tranche milestones.`,
          ]
        : []),
    ]),
  );

  const recommendedNextActions = Array.from(
    new Set([
      ...milestoneIntel.recommendedFollowUpActions,
      ...snapshot.risk.suggestedDueDiligenceActions,
    ]),
  ).slice(0, 6);

  const aiInterpretation = await synthesizeOptionalNarrative({
    providerService: params.providerService,
    systemPrompt:
      'You are the LBI Master Deal Intelligence AI analyst. Distinguish verified metrics from advisory interpretations and never guarantee returns.',
    payload: {
      dealCode: deal.dealCode,
      businessName: deal.businessName,
      dealAttractivenessScore,
      readinessBand,
      riskCategory: snapshot.risk.riskCategory,
      redFlagsCount: redFlags.length,
      dueDiligenceGapsCount: dueDiligenceGaps.length,
    },
    fallbackSummary: `${deal.dealCode} (${deal.businessName}): Deal Attractiveness ${dealAttractivenessScore}/100, Investment Readiness ${readinessBand} (${readinessScore}%), Risk ${snapshot.risk.overallRiskScore}/100 (${snapshot.risk.riskCategory}).`,
    fallbackNarrative: `Verified across ${snapshot.monthsCount} financial month(s), ${deal.termSheets.length} term-sheet version(s), and ${deal.milestones.length} milestone(s). Identified ${redFlags.length} red flag(s) and ${dueDiligenceGaps.length} due-diligence gap(s).`,
  });

  await recordIntelligenceAudit({
    auth: params.auth,
    eventType: 'DEAL_AI_ANALYZED',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      dealId: deal._id.toString(),
      dealCode: deal.dealCode,
      dealAttractivenessScore,
      readinessBand,
    },
  });

  return {
    dealId: deal._id.toString(),
    dealCode: deal.dealCode,
    businessId: deal.businessId.toString(),
    businessName: deal.businessName,
    dealStatus: deal.status,
    instrumentType: deal.instrumentType,
    reportingPeriod: financialYear,
    calculatedMetrics: {
      dealAttractivenessScore,
      investmentReadiness: {
        score: readinessScore,
        band: readinessBand,
        completedChecks,
        missingChecks,
      },
      financialHealthAssessment: {
        monthsAnalyzed: snapshot.monthsCount,
        totalRevenuePaise: snapshot.totalRevenuePaise,
        totalExpensesPaise: snapshot.totalExpensesPaise,
        netProfitPaise: snapshot.netProfitPaise,
        profitMarginPct: snapshot.profitMarginPct,
        revenueGrowthPct: snapshot.revenueGrowthPct,
        annualizedRevenuePaise: snapshot.annualizedRevenuePaise,
        overdueExpenseBills: snapshot.overdueExpCount,
        liquidityRatioPct: snapshot.liquidityRatioPct,
        totalOutstandingDebtPaise: snapshot.totalOutstandingDebtPaise,
        debtToAnnualizedRevenuePct: snapshot.debtToAnnualizedRevenuePct,
      },
      fundingRequirementAnalysis: {
        dealInvestmentAmountPaise: deal.investmentAmountPaise,
        preMoneyValuationPaise: deal.preMoneyValuationPaise ?? null,
        equityPercentage: deal.equityPercentage ?? null,
        businessTargetFundingPaise: snapshot.targetFundingPaise,
        capitalToAnnualizedRevenueRatio:
          snapshot.annualizedRevenuePaise > 0
            ? round2(deal.investmentAmountPaise / snapshot.annualizedRevenuePaise)
            : null,
        trancheAllocationMatchesDealAmount:
          milestoneIntel.dealProgress.trancheAllocationMatchesDealAmount,
      },
      riskClassification: {
        overallRiskScore: snapshot.risk.overallRiskScore,
        riskCategory: snapshot.risk.riskCategory,
        financialRiskScore: snapshot.risk.financialRiskScore,
        operationalRiskScore: snapshot.risk.operationalRiskScore,
        documentationRiskScore: snapshot.risk.documentationRiskScore,
        businessStabilityScore: snapshot.risk.businessStabilityScore,
      },
      expectedReturnScenarios,
    },
    dealNegotiationInsights,
    dueDiligenceGaps,
    redFlags,
    milestoneDelays: milestoneIntel.overdueMilestones,
    milestoneProgress: milestoneIntel.dealProgress,
    recommendedNextActions,
    unavailableInformation: Array.from(new Set(unavailableInformation)),
    aiInterpretation,
    chartData: [
      ...(snapshot.trendChart ? [snapshot.trendChart] : []),
      ...milestoneIntel.chartData,
    ],
    safeguards: {
      draftOnly: true,
      autoAccepted: false,
      autoApproved: false,
      guaranteedReturns: false,
      disclaimer: NON_GUARANTEE_DISCLAIMER,
    },
    analyzedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * TASK 3 — INVESTOR OPPORTUNITY DEAL ANALYSIS (Approved & Discoverable Only)
 * ========================================================================== */

export async function analyzeInvestorOpportunity(params: {
  auth: SrinuAuthContext;
  businessId: string;
  financialYear?: string;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}) {
  if (params.auth.role !== 'INVESTOR' && !isAdminRole(params.auth.role)) {
    throw new ForbiddenError(
      'Investor opportunity deal analysis is restricted to Investor and authorized Admin accounts',
      'INVESTOR_ROLE_REQUIRED',
    );
  }
  if (!OBJECT_ID_REGEX.test(params.businessId)) {
    throw new BadRequestError('Invalid businessId format', 'INVALID_BUSINESS_ID');
  }

  const bizCheck = await BusinessModel.findOne({
    _id: params.businessId,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  })
    .select('_id businessName investorDisclosure')
    .lean();

  if (!bizCheck) {
    throw new ForbiddenError(
      'Business is not approved or not open for investor disclosure',
      'FORBIDDEN_INVESTOR_BUSINESS_ACCESS',
    );
  }

  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const snapshot = await loadBusinessFinancialAndOpsSnapshot({
    businessId: params.businessId,
    financialYear,
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    includePrivateDocs: false,
  });

  const ddNotesCount = OBJECT_ID_REGEX.test(params.auth.userId)
    ? await InvestorDueDiligenceNoteModel.countDocuments({
        investorUserId: new Types.ObjectId(params.auth.userId),
        businessId: new Types.ObjectId(params.businessId),
      })
    : 0;

  const cashFlowStabilityBand: 'STABLE' | 'MODERATE' | 'STRESSED' | 'INSUFFICIENT_DATA' =
    snapshot.monthsCount === 0
      ? 'INSUFFICIENT_DATA'
      : snapshot.netProfitPaise > 0 && snapshot.overdueExpCount === 0
        ? 'STABLE'
        : snapshot.netProfitPaise >= 0 && snapshot.overdueExpCount <= 3
          ? 'MODERATE'
          : 'STRESSED';

  const dueDiligenceChecklist = [
    {
      item: 'Admin Business Verification Approved',
      status: snapshot.biz.verificationStatus === 'approved' ? ('VERIFIED' as const) : ('PENDING' as const),
      evidence: `verificationStatus = ${snapshot.biz.verificationStatus}`,
    },
    {
      item: 'Investor Financial Summary Disclosure Enabled',
      status: snapshot.biz.investorDisclosure?.financialSummaryEnabled
        ? ('VERIFIED' as const)
        : ('MISSING' as const),
      evidence: `${snapshot.monthsCount} month(s) of financial history`,
    },
    {
      item: 'Disclosed Statutory & Supporting Documents',
      status: snapshot.approvedDocsCount >= 2 ? ('VERIFIED' as const) : snapshot.docsCount > 0 ? ('PENDING' as const) : ('MISSING' as const),
      evidence: `${snapshot.approvedDocsCount} approved / ${snapshot.docsCount} disclosed document(s)`,
    },
    {
      item: 'Published Funding Requirement & Purpose',
      status: snapshot.targetFundingPaise ? ('VERIFIED' as const) : ('MISSING' as const),
      evidence: snapshot.targetFundingPaise ? formatInr(snapshot.targetFundingPaise) : 'Not published',
    },
    {
      item: 'Investor Personal Due Diligence Notes Logged',
      status: ddNotesCount > 0 ? ('VERIFIED' as const) : ('PENDING' as const),
      evidence: `${ddNotesCount} personal note(s)`,
    },
  ];

  const verifiedCheckCount = dueDiligenceChecklist.filter((c) => c.status === 'VERIFIED').length;
  const readinessScore = Math.round((verifiedCheckCount / dueDiligenceChecklist.length) * 100);
  const attractivenessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        snapshot.risk.businessStabilityScore * 0.4 +
          snapshot.projectPerformanceScore * 0.25 +
          readinessScore * 0.2 +
          (snapshot.profitMarginPct !== null ? Math.min(100, Math.max(10, snapshot.profitMarginPct * 3.5)) : 40) *
            0.15,
      ),
    ),
  );

  const stance: 'PROCEED_TO_TERM_SHEET' | 'CONDITIONAL_DILIGENCE' | 'HOLD_FOR_REMEDIATION' =
    snapshot.risk.overallRiskScore <= 38 && readinessScore >= 60
      ? 'PROCEED_TO_TERM_SHEET'
      : snapshot.risk.overallRiskScore <= 60
        ? 'CONDITIONAL_DILIGENCE'
        : 'HOLD_FOR_REMEDIATION';

  const reasoning = [
    `Overall Risk Score is ${snapshot.risk.overallRiskScore}/100 (${snapshot.risk.riskCategory}) with Business Stability ${snapshot.risk.businessStabilityScore}/100.`,
    snapshot.profitMarginPct !== null
      ? `Observed net operating margin is ${snapshot.profitMarginPct}% across ${snapshot.monthsCount} month(s) (${formatInr(snapshot.totalRevenuePaise)} revenue).`
      : 'Disclosed historical profit margin is not yet available.',
    `Project execution score is ${snapshot.projectPerformanceScore}/100 (${snapshot.delayedProjects} delayed, ${snapshot.overBudgetProjects} over-budget).`,
    `Cash-flow stability classified as ${cashFlowStabilityBand} (${snapshot.overdueExpCount} overdue expense bill(s)).`,
  ];

  const supportingFinancialEvidence = [
    { collection: 'revenue_records', metric: 'Posted Revenue', value: formatInr(snapshot.totalRevenuePaise), recordCount: snapshot.revsCount },
    { collection: 'expense_records', metric: 'Posted Expenses', value: formatInr(snapshot.totalExpensesPaise), recordCount: snapshot.expsCount },
    { collection: 'business_liabilities', metric: 'Active Debt Outstanding', value: formatInr(snapshot.totalOutstandingDebtPaise), recordCount: snapshot.activeLiabilitiesCount },
    { collection: 'projects', metric: 'Tracked Projects', value: `${snapshot.projectsCount} (${snapshot.delayedProjects} delayed)`, recordCount: snapshot.projectsCount },
    { collection: 'business_documents', metric: 'Disclosed Documents', value: `${snapshot.docsCount} (${snapshot.approvedDocsCount} approved)`, recordCount: snapshot.docsCount },
  ];

  const unavailableInformation = [
    ...snapshot.risk.missingInformation,
    ...(snapshot.activeLiabilitiesCount === 0
      ? ['No debt liabilities recorded in ledger; verify off-balance-sheet credit facilities during due diligence.']
      : []),
    ...(snapshot.monthsCount < 12
      ? ['Fewer than 12 months of disclosed revenue/expense records available.']
      : []),
  ];

  const aiInterpretation = await synthesizeOptionalNarrative({
    providerService: params.providerService,
    systemPrompt:
      'You are the LBI Investor Deal Analyst. Provide objective, non-advisory due-diligence synthesis strictly from verified disclosures.',
    payload: {
      businessName: snapshot.biz.businessName,
      stance,
      attractivenessScore,
      riskCategory: snapshot.risk.riskCategory,
      cashFlowStabilityBand,
      reasoning,
    },
    fallbackSummary: `${snapshot.biz.businessName}: Recommendation stance ${stance.replace(/_/g, ' ')} (Attractiveness ${attractivenessScore}/100, Risk ${snapshot.risk.overallRiskScore}/100 ${snapshot.risk.riskCategory}).`,
    fallbackNarrative: reasoning.join(' '),
  });

  await recordIntelligenceAudit({
    auth: params.auth,
    eventType: 'INVESTOR_OPPORTUNITY_AI_ANALYZED',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      businessId: params.businessId,
      stance,
      attractivenessScore,
    },
  });

  return {
    reportingPeriod: financialYear,
    businessOverview: {
      businessId: params.businessId,
      businessName: snapshot.biz.businessName,
      industry: snapshot.biz.industry,
      category: snapshot.biz.category,
      city: snapshot.biz.address?.city ?? 'Andhra Pradesh',
      district: snapshot.biz.address?.district ?? '',
      state: snapshot.biz.address?.state ?? 'Andhra Pradesh',
      verificationStatus: snapshot.biz.verificationStatus,
      publishedOpportunity: snapshot.opp
        ? {
            id: snapshot.opp._id.toString(),
            title: snapshot.opp.title,
            targetAmountPaise: snapshot.opp.targetAmountPaise,
            fundingPurpose: snapshot.opp.fundingPurpose,
            businessStage: snapshot.opp.businessStage,
          }
        : null,
    },
    revenueAndProfitTrends: {
      financialSummaryDisclosed: Boolean(snapshot.biz.investorDisclosure?.financialSummaryEnabled),
      monthsAnalyzed: snapshot.monthsCount,
      totalRevenuePaise: snapshot.totalRevenuePaise,
      totalExpensesPaise: snapshot.totalExpensesPaise,
      netProfitPaise: snapshot.netProfitPaise,
      profitMarginPct: snapshot.profitMarginPct,
      revenueGrowthPct: snapshot.revenueGrowthPct,
    },
    debtExposure: {
      available: snapshot.activeLiabilitiesCount > 0 || snapshot.annualizedRevenuePaise > 0,
      activeLiabilitiesCount: snapshot.activeLiabilitiesCount,
      totalOutstandingDebtPaise: snapshot.totalOutstandingDebtPaise,
      weightedAvgInterestRateBps: snapshot.weightedAvgInterestRateBps,
      debtToAnnualizedRevenuePct: snapshot.debtToAnnualizedRevenuePct,
    },
    cashFlowStability: {
      netCashFlowPaise: snapshot.netProfitPaise,
      liquidityRatioPct: snapshot.liquidityRatioPct,
      paidExpenseRatioPct: snapshot.paidExpenseRatioPct,
      overdueExpenseBills: snapshot.overdueExpCount,
      stabilityBand: cashFlowStabilityBand,
    },
    projectPerformance: {
      totalProjects: snapshot.projectsCount,
      activeProjects: snapshot.activeProjectsCount,
      delayedProjects: snapshot.delayedProjects,
      overBudgetProjects: snapshot.overBudgetProjects,
      averageBudgetVariancePct: snapshot.averageBudgetVariancePct,
      performanceScore: snapshot.projectPerformanceScore,
    },
    fundingRequirements: {
      targetFundingPaise: snapshot.targetFundingPaise,
      fundingPurpose: snapshot.opp?.fundingPurpose ?? snapshot.fundingReqs[0]?.purpose ?? null,
      declaredRequirementsCount: snapshot.fundingReqs.length,
    },
    investmentRisks: {
      overallRiskScore: snapshot.risk.overallRiskScore,
      riskCategory: snapshot.risk.riskCategory,
      financialRiskScore: snapshot.risk.financialRiskScore,
      operationalRiskScore: snapshot.risk.operationalRiskScore,
      documentationRiskScore: snapshot.risk.documentationRiskScore,
      businessStabilityScore: snapshot.risk.businessStabilityScore,
      warningIndicators: snapshot.risk.warningIndicators,
    },
    supportingFinancialEvidence,
    dueDiligenceChecklist,
    dealRecommendation: {
      stance,
      attractivenessScore,
      investmentReadinessScore: readinessScore,
      reasoning,
      guaranteed: false,
      disclaimer: NON_GUARANTEE_DISCLAIMER,
    },
    unavailableInformation: Array.from(new Set(unavailableInformation)),
    aiInterpretation,
    chartData: snapshot.trendChart ? [snapshot.trendChart] : [],
    analyzedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * TASK 4 — MULTI-OPPORTUNITY DEAL COMPARISON (2–5 Authorized Opportunities)
 * ========================================================================== */

export async function compareAuthorizedOpportunities(params: {
  auth: SrinuAuthContext;
  businessIds: readonly string[];
  financialYear?: string;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}) {
  if (params.auth.role !== 'INVESTOR' && !isAdminRole(params.auth.role)) {
    throw new ForbiddenError(
      'Opportunity deal comparison is restricted to Investor and authorized Admin accounts',
      'INVESTOR_ROLE_REQUIRED',
    );
  }

  const uniqueIds = Array.from(new Set(params.businessIds));
  if (uniqueIds.length < 2 || uniqueIds.length > 5) {
    throw new BadRequestError(
      'Provide between 2 and 5 unique businessIds to compare opportunities',
      'INVALID_COMPARISON_COUNT',
    );
  }
  for (const id of uniqueIds) {
    if (!OBJECT_ID_REGEX.test(id)) {
      throw new BadRequestError(`Invalid businessId: ${id}`, 'INVALID_BUSINESS_ID');
    }
  }

  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const analyses = await Promise.all(
    uniqueIds.map((businessId) =>
      analyzeInvestorOpportunity({
        auth: params.auth,
        businessId,
        financialYear,
        providerService: params.providerService,
      }),
    ),
  );

  const scored = analyses.map((a) => {
    const revGrowth = a.revenueAndProfitTrends.revenueGrowthPct ?? 0;
    const margin = a.revenueAndProfitTrends.profitMarginPct ?? 0;
    const liquidity = a.cashFlowStability.liquidityRatioPct ?? 100;
    const debtPct = a.debtExposure.debtToAnnualizedRevenuePct ?? 0;
    const riskScore = a.investmentRisks.overallRiskScore;
    const projScore = a.projectPerformance.performanceScore;
    const readiness = a.dealRecommendation.investmentReadinessScore;

    // Transparent weighted ranking score (0–100)
    const growthComponent = Math.max(0, Math.min(100, 50 + revGrowth * 1.5));
    const marginComponent = Math.max(0, Math.min(100, margin * 3.2));
    const liquidityComponent = Math.max(0, Math.min(100, liquidity * 0.75));
    const debtSafetyComponent = Math.max(0, Math.min(100, 100 - debtPct));
    const riskSafetyComponent = Math.max(0, Math.min(100, 100 - riskScore));

    const rankingScore = round2(
      riskSafetyComponent * 0.28 +
        marginComponent * 0.22 +
        readiness * 0.18 +
        projScore * 0.14 +
        growthComponent * 0.1 +
        liquidityComponent * 0.04 +
        debtSafetyComponent * 0.04,
    );

    const rankingReasons: string[] = [];
    if (riskScore <= 35) rankingReasons.push(`Low overall risk (${riskScore}/100)`);
    else if (riskScore >= 60) rankingReasons.push(`Elevated overall risk (${riskScore}/100) reduces rank`);
    if (margin >= 18) rankingReasons.push(`Strong net profit margin (${margin}%)`);
    if (revGrowth > 5) rankingReasons.push(`Positive revenue growth (+${revGrowth}%)`);
    if (projScore >= 85) rankingReasons.push(`Reliable project execution (${projScore}/100)`);
    if (readiness >= 80) rankingReasons.push(`High investment readiness (${readiness}%)`);
    if (debtPct > 50) rankingReasons.push(`Higher debt exposure (${debtPct}% of annualized revenue)`);
    if (rankingReasons.length === 0) {
      rankingReasons.push(`Balanced composite profile (Stability ${a.investmentRisks.businessStabilityScore}/100, Readiness ${readiness}%).`);
    }

    return {
      businessId: a.businessOverview.businessId,
      businessName: a.businessOverview.businessName,
      industry: a.businessOverview.industry,
      city: a.businessOverview.city,
      revenueGrowthPct: a.revenueAndProfitTrends.revenueGrowthPct,
      profitMarginPct: a.revenueAndProfitTrends.profitMarginPct,
      totalRevenuePaise: a.revenueAndProfitTrends.totalRevenuePaise,
      netProfitPaise: a.revenueAndProfitTrends.netProfitPaise,
      liquidityRatioPct: a.cashFlowStability.liquidityRatioPct,
      debtExposurePaise: a.debtExposure.totalOutstandingDebtPaise,
      debtToAnnualizedRevenuePct: a.debtExposure.debtToAnnualizedRevenuePct,
      fundingRequirementPaise: a.fundingRequirements.targetFundingPaise,
      riskScore,
      riskCategory: a.investmentRisks.riskCategory,
      projectPerformanceScore: projScore,
      investmentReadinessScore: readiness,
      recommendationStance: a.dealRecommendation.stance,
      rankingScore,
      rankingReasons,
    };
  });

  const comparisonRows = scored
    .sort((a, b) => b.rankingScore - a.rankingScore)
    .map((row, idx) => ({ rank: idx + 1, ...row }));

  const labels = comparisonRows.map((r) => r.businessName);
  const nowIso = new Date().toISOString();
  const chartData: ChartPayloadDto[] = [
    {
      metricName: 'deal_comparison_scores',
      chartType: 'bar',
      reportingPeriod: {
        financialYear,
        quarter: null,
        month: null,
        fromDate: nowIso,
        toDate: nowIso,
      },
      labels,
      values: comparisonRows.map((r) => String(r.rankingScore)),
      series: [
        { name: 'Composite Rank Score', values: comparisonRows.map((r) => String(r.rankingScore)), unit: '/100' },
        { name: 'Risk Score (Lower=Safer)', values: comparisonRows.map((r) => String(r.riskScore)), unit: '/100' },
        { name: 'Investment Readiness', values: comparisonRows.map((r) => String(r.investmentReadinessScore)), unit: '/100' },
        { name: 'Project Performance', values: comparisonRows.map((r) => String(r.projectPerformanceScore)), unit: '/100' },
      ],
      unit: '/100',
      metadata: {
        source: 'businesses,revenue_records,expense_records,projects,business_liabilities',
        calculationMethod: 'weighted_opportunity_comparison_v1',
        hasData: true,
      },
    },
    {
      metricName: 'deal_comparison_margins_and_growth',
      chartType: 'bar',
      reportingPeriod: {
        financialYear,
        quarter: null,
        month: null,
        fromDate: nowIso,
        toDate: nowIso,
      },
      labels,
      values: comparisonRows.map((r) => String(r.profitMarginPct ?? 0)),
      series: [
        { name: 'Profit Margin %', values: comparisonRows.map((r) => String(r.profitMarginPct ?? 0)), unit: '%' },
        { name: 'Revenue Growth %', values: comparisonRows.map((r) => String(r.revenueGrowthPct ?? 0)), unit: '%' },
      ],
      unit: '%',
      metadata: {
        source: 'revenue_records,expense_records',
        calculationMethod: 'authorized_financial_comparison',
        hasData: true,
      },
    },
  ];

  const leader = comparisonRows[0]!;
  const aiInterpretation = await synthesizeOptionalNarrative({
    providerService: params.providerService,
    systemPrompt:
      'You are the LBI Investment Comparison Analyst. Explain ranking differences strictly from the verified comparison table without guaranteeing returns.',
    payload: {
      financialYear,
      comparedCount: comparisonRows.length,
      topRanked: {
        name: leader.businessName,
        rankingScore: leader.rankingScore,
        reasons: leader.rankingReasons,
      },
      comparisonRows,
    },
    fallbackSummary: `Compared ${comparisonRows.length} authorized opportunities. #1 Ranked: ${leader.businessName} (Composite ${leader.rankingScore}/100, Risk ${leader.riskScore}/100 ${leader.riskCategory}).`,
    fallbackNarrative: comparisonRows
      .map((r) => `#${r.rank} ${r.businessName} (${r.rankingScore}/100): ${r.rankingReasons.join('; ')}.`)
      .join(' '),
  });

  await recordIntelligenceAudit({
    auth: params.auth,
    eventType: 'DEAL_OPPORTUNITIES_COMPARED',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      comparedCount: comparisonRows.length,
      businessIds: uniqueIds,
      topBusinessId: leader.businessId,
    },
  });

  return {
    reportingPeriod: financialYear,
    comparedCount: comparisonRows.length,
    rankingMethodology: {
      version: 'deal-compare-v1',
      weights: {
        riskSafety: '28%',
        profitMargin: '22%',
        investmentReadiness: '18%',
        projectPerformance: '14%',
        revenueGrowth: '10%',
        liquidity: '4%',
        debtSafety: '4%',
      },
    },
    comparisonRows,
    chartData,
    aiInterpretation,
    safeguards: {
      informationalOnly: true,
      guaranteedReturns: false,
      disclaimer: NON_GUARANTEE_DISCLAIMER,
    },
    analyzedAt: new Date().toISOString(),
  };
}
