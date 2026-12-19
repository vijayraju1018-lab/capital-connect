import { Types } from 'mongoose';
import { BadRequestError, ForbiddenError } from '../../../core/errors';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  RevenueRecordModel,
} from '../../business-owner/models';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import { decimal128ToMinorUnits } from '../../business-owner/utils/money.util';
import {
  buildDiscoverableBusinessSnapshot,
  InvestorDueDiligenceNoteModel,
  InvestorResearchReportModel,
  InvestorWatchlistModel,
} from '../../investor/investor-foundation.module';
import { AgentEvidence } from '../contracts/master-ai.types';
import { llmSynthesisResponseSchema } from '../contracts/master-ai.validators';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { formatMinorUnits } from './forecasting.service';
import { AgentCoordinationStatus } from './risk-intelligence.service';

const INVESTOR_NON_ADVISORY_DISCLAIMER =
  'Evidence-based informational research derived strictly from verified LBI disclosures. LBI does not execute investments, guarantee returns, or issue regulated SEBI buy/sell recommendations.';

export interface InvestorResearchDossier {
  status: 'SUCCESS' | 'PARTIAL_SUCCESS';
  businessId: string;
  businessName: string;
  industry: string;
  city: string;
  state: string;
  financialYear: string;
  analyzedAt: string;
  syntheticData: boolean;
  factualRecords: {
    verificationStatus: string;
    financialSummaryDisclosed: boolean;
    disclosedRevenuePaise: number | null;
    disclosedExpensesPaise: number | null;
    disclosedNetProfitPaise: number | null;
    disclosedProfitMarginBps: number | null;
    publishedOpportunity: {
      id: string;
      title: string;
      targetAmountPaise: number;
      fundingPurpose: string;
      businessStage: string;
    } | null;
    operationalIndicators: {
      inventoryItemsCount: number;
      lowStockAlerts: number;
      totalProjects: number;
      productionPlansCount: number;
    };
    investorVisibleDocumentsCount: number;
    isWatchlisted: boolean;
    personalDueDiligenceNotesCount: number;
  };
  calculatedMetrics: {
    riskScore: number;
    riskBand: 'LOW' | 'MODERATE' | 'HIGH';
    riskFactors: string[];
    dataGaps: string[];
    historicalPerformance: {
      disclosedMonthsCount: number;
      monthlyRevenueTrend: Array<{ month: string; revenuePaise: number; formatted: string }>;
      observedRevenueGrowthPercent: number | null;
    };
    growthPotential: {
      classification: 'OBSERVED_GROWTH' | 'STABLE' | 'CONTRACTING' | 'INSUFFICIENT_DATA';
      rationale: string;
    };
    dueDiligenceReadiness: {
      score: number; // 0-100 checklist completion
      status: 'READY_FOR_REVIEW' | 'PARTIAL_DISCLOSURE' | 'EARLY_STAGE_DISCLOSURE';
      completedChecks: string[];
      missingChecks: string[];
    };
    watchlistChangeExplanation: {
      inWatchlist: boolean;
      hasPriorResearchBaseline: boolean;
      revenueDeltaPaise: number | null;
      riskScoreDelta: number | null;
      explanation: string;
    };
  };
  explainability: {
    whatDetected: string;
    whyDetected: string;
    calculationsPerformed: string;
    missingInformation: string[];
    recommendedDiligenceActions: string[];
  };
  agentCoordination: AgentCoordinationStatus[];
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
  disclaimer: string;
}

export interface InvestorBusinessComparisonResult {
  status: 'SUCCESS';
  financialYear: string;
  analyzedAt: string;
  comparedCount: number;
  businesses: InvestorResearchDossier[];
  comparisonMatrix: Array<{
    businessId: string;
    businessName: string;
    industry: string;
    city: string;
    disclosedRevenuePaise: number | null;
    disclosedNetProfitPaise: number | null;
    disclosedProfitMarginPercent: string | null;
    riskScore: number;
    riskBand: 'LOW' | 'MODERATE' | 'HIGH';
    growthClassification: string;
    observedRevenueGrowthPercent: number | null;
    dueDiligenceReadinessScore: number;
    targetFundingPaise: number | null;
  }>;
  factualHighlights: string[];
  agentCoordination: AgentCoordinationStatus[];
  aiInterpretation: {
    available: boolean;
    provider: string;
    model: string | null;
    summary: string;
    narrative: string;
    note: string;
  };
  disclaimer: string;
}

function isSyntheticBusiness(biz: { businessName?: string; description?: string }): boolean {
  const txt = `${biz.businessName ?? ''} ${biz.description ?? ''}`.toLowerCase();
  return txt.includes('[demo]') || txt.includes('synthetic demo');
}

/**
 * Generates an evidence-based Investor Decision Intelligence research dossier.
 * Strictly enforces approved + investor-discoverable gates; never exposes undisclosed private financials.
 */
export async function generateInvestorDecisionResearch(params: {
  businessId: string;
  investorUserId: string;
  financialYear?: string;
  providerService?: MasterAiProviderService;
  skipAiNarrative?: boolean;
}): Promise<InvestorResearchDossier> {
  const { businessId, investorUserId, providerService, skipAiNarrative = false } = params;
  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const analyzedAt = new Date().toISOString();

  const biz = await BusinessModel.findOne({
    _id: businessId,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  })
    .select('_id businessName description verificationStatus investorDisclosure')
    .lean();

  if (!biz) {
    throw new ForbiddenError(
      'Business is not approved or not discoverable for investor research',
      'FORBIDDEN_INVESTOR_BUSINESS_ACCESS',
    );
  }

  const syntheticData = isSyntheticBusiness(biz);
  const bizOid = new Types.ObjectId(businessId);
  const invOid = new Types.ObjectId(investorUserId);

  const [snapshot, visibleDocs, watchlistEntry, ddNotes, priorReport, disclosedRevs] =
    await Promise.all([
      buildDiscoverableBusinessSnapshot(businessId),
      BusinessDocumentRecordModel.find({
        businessId: bizOid,
        isActive: { $ne: false },
        'investorDisclosure.approved': true,
      })
        .select('_id documentType verificationStatus')
        .lean(),
      InvestorWatchlistModel.findOne({ investorUserId: invOid, businessId: bizOid }).lean(),
      InvestorDueDiligenceNoteModel.find({ investorUserId: invOid, businessId: bizOid })
        .select('_id riskRating status')
        .lean(),
      InvestorResearchReportModel.findOne({ investorUserId: invOid, businessId: bizOid })
        .sort({ createdAt: -1 })
        .lean(),
      biz.investorDisclosure.financialSummaryEnabled
        ? RevenueRecordModel.find({ businessId: bizOid, status: 'posted', currency: 'INR' })
            .select('_id amount revenueDate')
            .sort({ revenueDate: 1 })
            .lean()
        : Promise.resolve([]),
    ]);

  const sourceRecordIds = new Set<string>([businessId]);
  if (snapshot.publishedOpportunity) sourceRecordIds.add(snapshot.publishedOpportunity.id);
  for (const d of visibleDocs) sourceRecordIds.add(d._id.toString());
  for (const n of ddNotes) sourceRecordIds.add(n._id.toString());
  if (watchlistEntry) sourceRecordIds.add(watchlistEntry._id.toString());
  if (priorReport) sourceRecordIds.add(priorReport._id.toString());

  // Monthly disclosed revenue trend (ONLY when owner enabled financialSummaryEnabled)
  const monthlyMap = new Map<string, number>();
  for (const rev of disclosedRevs) {
    const m = rev.revenueDate.toISOString().slice(0, 7);
    monthlyMap.set(m, (monthlyMap.get(m) ?? 0) + Number(decimal128ToMinorUnits(rev.amount)));
    sourceRecordIds.add(rev._id.toString());
  }
  const monthlyRevenueTrend = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, revenuePaise]) => ({
      month,
      revenuePaise,
      formatted: formatMinorUnits(revenuePaise),
    }));

  let observedRevenueGrowthPercent: number | null = null;
  let growthClassification: InvestorResearchDossier['calculatedMetrics']['growthPotential']['classification'] =
    'INSUFFICIENT_DATA';
  let growthRationale =
    'Fewer than 2 disclosed monthly revenue periods available; growth potential cannot be extrapolated.';

  if (monthlyRevenueTrend.length >= 2) {
    const first = monthlyRevenueTrend[0].revenuePaise;
    const last = monthlyRevenueTrend[monthlyRevenueTrend.length - 1].revenuePaise;
    if (first > 0) {
      observedRevenueGrowthPercent = Number((((last - first) / first) * 100).toFixed(2));
      if (observedRevenueGrowthPercent >= 10) {
        growthClassification = 'OBSERVED_GROWTH';
        growthRationale = `Disclosed monthly revenue expanded by +${observedRevenueGrowthPercent}% from ${monthlyRevenueTrend[0].month} to ${monthlyRevenueTrend[monthlyRevenueTrend.length - 1].month}. Historical growth does not guarantee future performance.`;
      } else if (observedRevenueGrowthPercent <= -10) {
        growthClassification = 'CONTRACTING';
        growthRationale = `Disclosed monthly revenue contracted by ${observedRevenueGrowthPercent}% across the observed window.`;
      } else {
        growthClassification = 'STABLE';
        growthRationale = `Disclosed monthly revenue changed by ${observedRevenueGrowthPercent >= 0 ? '+' : ''}${observedRevenueGrowthPercent}% (within ±10% stable band).`;
      }
    }
  }

  // Due Diligence Readiness Checklist (0-100 transparent points)
  const completedChecks: string[] = [];
  const missingChecks: string[] = [];
  let ddScore = 0;

  if (biz.verificationStatus === 'approved') {
    ddScore += 25;
    completedChecks.push('Platform admin business verification approved.');
  } else {
    missingChecks.push('Pending admin business verification.');
  }
  if (snapshot.financialSummaryEnabled) {
    ddScore += 25;
    completedChecks.push('Owner enabled disclosed financial summary.');
  } else {
    missingChecks.push('Owner has not enabled investor financial summary disclosure.');
  }
  if (snapshot.publishedOpportunity) {
    ddScore += 20;
    completedChecks.push('Admin-approved investment opportunity published with funding purpose.');
  } else {
    missingChecks.push('No published investment opportunity terms available.');
  }
  if (visibleDocs.length > 0) {
    ddScore += 15;
    completedChecks.push(`${visibleDocs.length} investor-disclosed document(s) available for review.`);
  } else {
    missingChecks.push('No investor-visible documents disclosed yet.');
  }
  const openHighRiskNotes = ddNotes.filter((n) => n.riskRating === 'HIGH' && n.status !== 'CLOSED');
  if (openHighRiskNotes.length === 0) {
    ddScore += 15;
    completedChecks.push('No unresolved HIGH-risk personal due diligence flags.');
  } else {
    missingChecks.push(`${openHighRiskNotes.length} unresolved HIGH-risk personal due diligence note(s).`);
  }

  const ddStatus =
    ddScore >= 75
      ? 'READY_FOR_REVIEW'
      : ddScore >= 45
        ? 'PARTIAL_DISCLOSURE'
        : 'EARLY_STAGE_DISCLOSURE';

  // Watchlist change explanation comparing against prior saved research snapshot
  const revenueDeltaPaise =
    priorReport && snapshot.financialSummaryEnabled
      ? snapshot.financialsPaise.revenuePaise - priorReport.revenuePaise
      : null;
  const riskScoreDelta = priorReport
    ? snapshot.riskAssessment.riskScore - priorReport.riskScore
    : null;

  let watchlistExplanation = watchlistEntry
    ? 'Business is on your watchlist; no prior saved research snapshot exists to compute deltas.'
    : 'Business is not currently in your watchlist.';
  if (priorReport) {
    const revPart =
      revenueDeltaPaise !== null
        ? `disclosed revenue changed by INR ${formatMinorUnits(revenueDeltaPaise)}`
        : 'financial disclosure delta unavailable';
    const riskPart =
      riskScoreDelta !== null
        ? `risk score changed by ${riskScoreDelta >= 0 ? '+' : ''}${riskScoreDelta} pts (now ${snapshot.riskAssessment.riskScore}/100)`
        : '';
    watchlistExplanation = `${watchlistEntry ? 'Watchlisted business update' : 'Comparison vs prior saved research report'} (${priorReport.createdAt.toISOString().slice(0, 10)}): ${revPart}; ${riskPart}.`;
  }

  const missingInformation = [
    ...snapshot.riskAssessment.dataGaps,
    ...missingChecks,
    'Automated document/agreement OCR extraction unavailable (Sahithi Document Intelligence Agent pending).',
  ];

  const recommendedDiligenceActions: string[] = [
    'Independently verify GST returns, audited financial statements, and bank reconciliations with the business owner.',
  ];
  if (snapshot.operationalIndicators.lowStockAlerts > 0) {
    recommendedDiligenceActions.push(
      `Ask owner how ${snapshot.operationalIndicators.lowStockAlerts} low-stock inventory alert(s) impact fulfillment capacity.`,
    );
  }
  if (!snapshot.financialSummaryEnabled) {
    recommendedDiligenceActions.push(
      'Request formal financial summary disclosure before advancing an Expression of Interest.',
    );
  }

  const agentCoordination: AgentCoordinationStatus[] = [
    {
      agentId: 'investor_intelligence_agent',
      agentName: 'Investor Intelligence Agent (Vijay + Foundation)',
      status: 'EXECUTED',
      note: 'Compiled verified discoverable snapshot, watchlist/DD context, and deterministic risk indicators.',
    },
    {
      agentId: 'business_intelligence_agent',
      agentName: 'Business Intelligence Agent (Disclosed Scope)',
      status: snapshot.financialSummaryEnabled ? 'EXECUTED' : 'PARTIAL',
      note: snapshot.financialSummaryEnabled
        ? 'Provided disclosed monthly revenue series for historical growth context.'
        : 'Owner financial summary disclosure disabled; private financials withheld.',
    },
    {
      agentId: 'document_intelligence_agent',
      agentName: 'Document Intelligence Agent (Sahithi)',
      status: 'UNAVAILABLE',
      note: 'Automated document extraction unavailable pending Sahithi module delivery; metadata counts only.',
    },
  ];

  const deterministicSummary = `${snapshot.businessName} (${snapshot.industry}, ${snapshot.city}): Risk ${snapshot.riskAssessment.riskBand} (${snapshot.riskAssessment.riskScore}/100), Due Diligence Readiness ${ddScore}/100 (${ddStatus}), Growth Indicator: ${growthClassification}.`;

  let aiAvailable = false;
  let aiProvider = 'deterministic_fallback';
  let aiModel: string | null = null;
  let aiSummary = deterministicSummary;
  let aiNarrative = `${deterministicSummary} ${growthRationale} ${watchlistExplanation}`;
  let aiNote =
    'Deterministic disclosure-based research summary. External AI provider unconfigured or unavailable.';

  if (!skipAiNarrative && providerService?.isConfigured()) {
    const llm = await providerService.completeStructured(
      {
        temperature: 0.1,
        maxTokens: 450,
        messages: [
          {
            role: 'system',
            content:
              'You are LBI Investor Research Analyst. Summarize ONLY the provided verified disclosures and calculated metrics. Never guarantee returns, never give buy/sell advice, and never alter figures. Return strict JSON: {"summary":"...","answer":"..."}.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              businessName: snapshot.businessName,
              industry: snapshot.industry,
              riskBand: snapshot.riskAssessment.riskBand,
              riskScore: snapshot.riskAssessment.riskScore,
              dueDiligenceReadinessScore: ddScore,
              growthClassification,
              observedRevenueGrowthPercent,
              dataGaps: snapshot.riskAssessment.dataGaps,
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
        'AI commentary grounded strictly on verified LBI disclosures; underlying factual and calculated metrics were not modified.';
    } else if (llm.fallbackReason) {
      aiNote = `${llm.fallbackReason} Deterministic research dossier returned intact.`;
    }
  }

  return {
    status: snapshot.financialSummaryEnabled ? 'SUCCESS' : 'PARTIAL_SUCCESS',
    businessId: snapshot.businessId,
    businessName: snapshot.businessName,
    industry: snapshot.industry,
    city: snapshot.city,
    state: snapshot.state,
    financialYear,
    analyzedAt,
    syntheticData,
    factualRecords: {
      verificationStatus: biz.verificationStatus,
      financialSummaryDisclosed: snapshot.financialSummaryEnabled,
      disclosedRevenuePaise: snapshot.financialSummaryEnabled
        ? snapshot.financialsPaise.revenuePaise
        : null,
      disclosedExpensesPaise: snapshot.financialSummaryEnabled
        ? snapshot.financialsPaise.expensesPaise
        : null,
      disclosedNetProfitPaise: snapshot.financialSummaryEnabled
        ? snapshot.financialsPaise.netProfitPaise
        : null,
      disclosedProfitMarginBps: snapshot.financialSummaryEnabled
        ? snapshot.financialsPaise.profitMarginBps
        : null,
      publishedOpportunity: snapshot.publishedOpportunity
        ? {
            id: snapshot.publishedOpportunity.id,
            title: snapshot.publishedOpportunity.title,
            targetAmountPaise: snapshot.publishedOpportunity.targetAmountPaise,
            fundingPurpose: snapshot.publishedOpportunity.fundingPurpose,
            businessStage: snapshot.publishedOpportunity.businessStage,
          }
        : null,
      operationalIndicators: snapshot.operationalIndicators,
      investorVisibleDocumentsCount: visibleDocs.length,
      isWatchlisted: Boolean(watchlistEntry),
      personalDueDiligenceNotesCount: ddNotes.length,
    },
    calculatedMetrics: {
      riskScore: snapshot.riskAssessment.riskScore,
      riskBand: snapshot.riskAssessment.riskBand,
      riskFactors: snapshot.riskAssessment.factors,
      dataGaps: snapshot.riskAssessment.dataGaps,
      historicalPerformance: {
        disclosedMonthsCount: monthlyRevenueTrend.length,
        monthlyRevenueTrend,
        observedRevenueGrowthPercent,
      },
      growthPotential: {
        classification: growthClassification,
        rationale: growthRationale,
      },
      dueDiligenceReadiness: {
        score: ddScore,
        status: ddStatus,
        completedChecks,
        missingChecks,
      },
      watchlistChangeExplanation: {
        inWatchlist: Boolean(watchlistEntry),
        hasPriorResearchBaseline: Boolean(priorReport),
        revenueDeltaPaise,
        riskScoreDelta,
        explanation: watchlistExplanation,
      },
    },
    explainability: {
      whatDetected: deterministicSummary,
      whyDetected:
        'Aggregated verified investor disclosures, deterministic risk indicators, disclosed monthly revenue trend, and due-diligence checklist completeness.',
      calculationsPerformed:
        'Risk score via buildDiscoverableBusinessSnapshot; growth % across disclosed monthly revenues; 100-point transparent DD readiness checklist.',
      missingInformation,
      recommendedDiligenceActions,
    },
    agentCoordination,
    evidence: [
      {
        sourceCollection:
          'businesses,investment_opportunities,revenue_records,expense_records,business_documents,investor_watchlists,investor_due_diligence_notes',
        serviceName: 'generateInvestorDecisionResearch',
        recordIds: Array.from(sourceRecordIds).slice(0, 35),
        reportingPeriod: financialYear,
        computedAt: analyzedAt,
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
    disclaimer: INVESTOR_NON_ADVISORY_DISCLAIMER,
  };
}

/**
 * Side-by-side Investor Decision Comparison over 2-5 approved, discoverable businesses.
 */
export async function compareBusinessesForInvestor(params: {
  businessIds: readonly string[];
  investorUserId: string;
  financialYear?: string;
  providerService?: MasterAiProviderService;
}): Promise<InvestorBusinessComparisonResult> {
  const uniqueIds = Array.from(new Set(params.businessIds));
  if (uniqueIds.length < 2 || uniqueIds.length > 5) {
    throw new BadRequestError(
      'Provide between 2 and 5 unique approved businessIds for comparison',
      'INVALID_COMPARISON_COUNT',
    );
  }

  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const analyzedAt = new Date().toISOString();

  // Verify every single business is approved & investor-discoverable before reading any metric
  const discoverables = await BusinessModel.find({
    _id: { $in: uniqueIds },
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  })
    .select('_id')
    .lean();

  if (discoverables.length !== uniqueIds.length) {
    throw new ForbiddenError(
      'One or more businesses requested for comparison are not approved or not investor-discoverable',
      'FORBIDDEN_INVESTOR_COMPARISON',
    );
  }

  const businesses = await Promise.all(
    uniqueIds.map((id) =>
      generateInvestorDecisionResearch({
        businessId: id,
        investorUserId: params.investorUserId,
        financialYear,
        skipAiNarrative: true,
      }),
    ),
  );

  const comparisonMatrix = businesses.map((b) => ({
    businessId: b.businessId,
    businessName: b.businessName,
    industry: b.industry,
    city: b.city,
    disclosedRevenuePaise: b.factualRecords.disclosedRevenuePaise,
    disclosedNetProfitPaise: b.factualRecords.disclosedNetProfitPaise,
    disclosedProfitMarginPercent:
      b.factualRecords.disclosedProfitMarginBps !== null
        ? (b.factualRecords.disclosedProfitMarginBps / 100).toFixed(2)
        : null,
    riskScore: b.calculatedMetrics.riskScore,
    riskBand: b.calculatedMetrics.riskBand,
    growthClassification: b.calculatedMetrics.growthPotential.classification,
    observedRevenueGrowthPercent:
      b.calculatedMetrics.historicalPerformance.observedRevenueGrowthPercent,
    dueDiligenceReadinessScore: b.calculatedMetrics.dueDiligenceReadiness.score,
    targetFundingPaise: b.factualRecords.publishedOpportunity?.targetAmountPaise ?? null,
  }));

  const sortedByRisk = [...comparisonMatrix].sort((a, b) => a.riskScore - b.riskScore);
  const sortedByDd = [...comparisonMatrix].sort(
    (a, b) => b.dueDiligenceReadinessScore - a.dueDiligenceReadinessScore,
  );
  const disclosedRevRows = comparisonMatrix.filter((r) => r.disclosedRevenuePaise !== null);
  const sortedByRev = [...disclosedRevRows].sort(
    (a, b) => (b.disclosedRevenuePaise ?? 0) - (a.disclosedRevenuePaise ?? 0),
  );

  const factualHighlights: string[] = [
    `Lowest deterministic risk score: ${sortedByRisk[0].businessName} (${sortedByRisk[0].riskScore}/100 ${sortedByRisk[0].riskBand}).`,
    `Highest due diligence readiness: ${sortedByDd[0].businessName} (${sortedByDd[0].dueDiligenceReadinessScore}/100).`,
  ];
  if (sortedByRev.length > 0) {
    factualHighlights.push(
      `Highest disclosed revenue: ${sortedByRev[0].businessName} (INR ${formatMinorUnits(sortedByRev[0].disclosedRevenuePaise!)}).`,
    );
  }

  const deterministicSummary = `Side-by-side comparison across ${businesses.length} verified businesses (${comparisonMatrix.map((c) => c.businessName).join(' vs ')}). ${factualHighlights.join(' ')}`;

  let aiAvailable = false;
  let aiProvider = 'deterministic_fallback';
  let aiModel: string | null = null;
  let aiSummary = deterministicSummary;
  let aiNarrative = deterministicSummary;
  let aiNote =
    'Deterministic side-by-side comparison over verified disclosures. External AI provider unconfigured or unavailable.';

  if (params.providerService?.isConfigured()) {
    const llm = await params.providerService.completeStructured(
      {
        temperature: 0.1,
        maxTokens: 450,
        messages: [
          {
            role: 'system',
            content:
              'You are LBI Investor Comparison Analyst. Compare ONLY the provided verified metrics objectively. Never give buy/sell advice or guarantee returns. Return strict JSON: {"summary":"...","answer":"..."}.',
          },
          {
            role: 'user',
            content: JSON.stringify({ financialYear, comparisonMatrix }),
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
        'AI-generated comparative summary grounded strictly on verified disclosure metrics; no buy/sell advice issued.';
    } else if (llm.fallbackReason) {
      aiNote = `${llm.fallbackReason} Deterministic comparison matrix returned intact.`;
    }
  }

  return {
    status: 'SUCCESS',
    financialYear,
    analyzedAt,
    comparedCount: businesses.length,
    businesses,
    comparisonMatrix,
    factualHighlights,
    agentCoordination: [
      {
        agentId: 'investor_intelligence_agent',
        agentName: 'Investor Intelligence Agent (Vijay + Foundation)',
        status: 'EXECUTED',
        note: `Compared ${businesses.length} approved, discoverable businesses side by side.`,
      },
      {
        agentId: 'document_intelligence_agent',
        agentName: 'Document Intelligence Agent (Sahithi)',
        status: 'UNAVAILABLE',
        note: 'Document content comparison unavailable pending Sahithi Document Intelligence integration.',
      },
    ],
    aiInterpretation: {
      available: aiAvailable,
      provider: aiProvider,
      model: aiModel,
      summary: aiSummary,
      narrative: aiNarrative,
      note: aiNote,
    },
    disclaimer: INVESTOR_NON_ADVISORY_DISCLAIMER,
  };
}
