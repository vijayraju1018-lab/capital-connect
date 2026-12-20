import { ApiRequestError } from '../types/auth';
import { buildApiUrl } from './client';

async function intelFetch<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(buildApiUrl(path), {
    ...init,
    headers,
    credentials: 'include',
  });
  const text = await res.text();
  let json: { success?: boolean; data?: T; error?: { code?: string; message?: string } } = {};
  try {
    json = text ? (JSON.parse(text) as typeof json) : {};
  } catch {
    throw new ApiRequestError(res.status, {
      error: { code: 'INVALID_RESPONSE', message: 'Invalid JSON response from server' },
    });
  }
  if (!res.ok || json.success === false) {
    throw new ApiRequestError(res.status, {
      error: {
        code: json.error?.code ?? 'INTELLIGENCE_API_ERROR',
        message: json.error?.message ?? `Request failed (${res.status})`,
      },
    });
  }
  return json.data as T;
}

export interface OwnerIntelligenceSuiteData {
  provenance: {
    database: string;
    syntheticDemoData: boolean;
    periodLabel: string;
    monthsIncluded: number;
  };
  businessId: string;
  businessName: string;
  industry: string;
  category: string;
  city: string;
  district: string;
  state: string;
  verificationStatus: string;
  kpis: {
    totalRevenuePaise: number;
    totalExpensePaise: number;
    grossProfitPaise: number;
    ebitdaPaise: number;
    netProfitPaise: number;
    netMarginPct: number;
    cashInflowPaise: number;
    cashOutflowPaise: number;
    netCashFlowPaise: number;
    receivablesPaise: number;
    payablesPaise: number;
    workingCapitalPaise: number;
    totalAssetsPaise: number;
    totalLiabilitiesPaise: number;
    debtToAssetPct: number;
    inventoryValuePaise: number;
    fundingRequirementPaise: number;
    investorInterestsCount: number;
    investorProposedPaise: number;
    activeDealsCount: number;
    activeDealCommitmentPaise: number;
    activeProjectsCount: number;
    delayedProjectsCount: number;
    overBudgetProjectsCount: number;
    pendingDocumentsCount: number;
    lowStockItemsCount: number;
    revenueGrowthPct: number;
    financialHealthScore: number;
  };
  charts: {
    monthlyRevenueTrend: Array<{ month: string; valuePaise: number }>;
    monthlyExpenseTrend: Array<{ month: string; valuePaise: number }>;
    grossProfitTrend: Array<{ month: string; valuePaise: number }>;
    netProfitTrend: Array<{ month: string; valuePaise: number }>;
    ebitdaTrend: Array<{ month: string; valuePaise: number }>;
    cashInflowVsOutflow: Array<{
      month: string;
      inflowPaise: number;
      outflowPaise: number;
      netPaise: number;
    }>;
    workingCapitalTrend: Array<{ month: string; workingCapitalPaise: number }>;
    receivablesVsPayables: Array<{
      month: string;
      receivablesPaise: number;
      payablesPaise: number;
    }>;
    assetsVsLiabilities: Array<{
      month: string;
      assetsPaise: number;
      liabilitiesPaise: number;
    }>;
    revenueGrowthPct: Array<{ month: string; growthPct: number }>;
    expenseCategoryDistribution: Array<{
      category: string;
      totalPaise: number;
      sharePct: number;
    }>;
    monthlyProfitabilityComparison: Array<{
      month: string;
      revenuePaise: number;
      expensePaise: number;
      netProfitPaise: number;
      marginPct: number;
    }>;
    inventoryStockBreakdown: Array<{
      itemCode: string;
      name: string;
      availableQty: number;
      minimumQty: number;
      valuePaise: number;
      lowStock: boolean;
    }>;
    projectBudgetVsActual: Array<{
      projectCode: string;
      name: string;
      status: string;
      budgetPaise: number;
      actualPaise: number;
      variancePaise: number;
      overBudget: boolean;
      delayed: boolean;
    }>;
    purchaseOrderCostTrends: Array<{
      poNumber: string;
      orderMonth: string;
      totalPaise: number;
      paidPaise: number;
      outstandingPaise: number;
    }>;
    financialYearComparison: Array<{
      financialYear: string;
      revenuePaise: number;
      expensePaise: number;
      netProfitPaise: number;
      ebitdaPaise: number;
      marginPct: number;
    }>;
    fundingVsInvestorInterest: Array<{ label: string; amountPaise: number }>;
  };
  riskSummary: {
    score: number;
    riskCategory: string;
    topThreeReasons: Array<{ factor: string; impactScore: number; explanation: string }>;
    detectedRedFlags: string[];
    mitigationRecommendations: string[];
    missingDataSignals: string[];
  };
}

export interface OwnerAiAnswer {
  question: string;
  businessName: string;
  reportingPeriod: string;
  provider: string;
  model: string | null;
  actualDataSummary: string[];
  aiInterpretation: string;
  recommendedActions: string[];
  dataLimitations: string[];
}

export interface InvestorIntelligenceSuiteData {
  provenance: {
    database: string;
    syntheticDemoData: boolean;
    periodLabel: string;
    authorizedBusinessesCount: number;
    availableSectors: string[];
    availableStates: string[];
  };
  dashboard: {
    displayName: string;
    investorType: string;
    kycStatus: string;
    preferredSectors: string[];
    preferredStates: string[];
    indicativeBudgetPaise: number;
    indicativeBudgetNotice: string;
    watchlistCount: number;
    businessesUnderConsideration: number;
    interestsCount: number;
    dueDiligenceCount: number;
    activeDealsCount: number;
    totalDealsCount: number;
    pendingTermSheetsCount: number;
    totalMilestonesCount: number;
    completedMilestonesCount: number;
    delayedMilestonesCount: number;
    unreadNotificationsCount: number;
    averagePortfolioRiskScore: number;
  };
  businesses: Array<{
    businessId: string;
    businessName: string;
    industry: string;
    category: string;
    city: string;
    state: string;
    revenuePaise: number;
    netProfitPaise: number;
    netMarginPct: number;
    ebitdaPaise: number;
    debtToAssetPct: number;
    workingCapitalPaise: number;
    fundingRequirementPaise: number;
    revenueGrowthPct: number;
    financialHealthScore: number;
    delayedProjectsCount: number;
    riskScore: number;
    riskCategory: string;
    topThreeReasons: Array<{ factor: string; impactScore: number; explanation: string }>;
    detectedRedFlags: string[];
  }>;
  charts: {
    twoYearRevenueTrends: {
      months: string[];
      series: Array<{ businessId: string; businessName: string; valuesPaise: number[] }>;
    };
    businessRevenueComparison: Array<{
      businessId: string;
      businessName: string;
      revenuePaise: number;
    }>;
    profitabilityComparison: Array<{
      businessId: string;
      businessName: string;
      netProfitPaise: number;
      netMarginPct: number;
    }>;
    ebitdaComparison: Array<{ businessId: string; businessName: string; ebitdaPaise: number }>;
    cashFlowAnalysis: Array<{
      businessId: string;
      businessName: string;
      inflowPaise: number;
      outflowPaise: number;
      netCashFlowPaise: number;
    }>;
    debtAndLeverageComparison: Array<{
      businessId: string;
      businessName: string;
      assetsPaise: number;
      liabilitiesPaise: number;
      debtToAssetPct: number;
    }>;
    workingCapitalComparison: Array<{
      businessId: string;
      businessName: string;
      workingCapitalPaise: number;
    }>;
    riskScoreDistribution: Array<{ category: string; count: number }>;
    sectorWiseRiskAnalysis: Array<{
      sector: string;
      sectorKey: string;
      businessCount: number;
      avgRiskScore: number;
    }>;
    financialHealthComparison: Array<{
      businessId: string;
      businessName: string;
      healthScore: number;
      riskScore: number;
    }>;
    businessGrowthRanking: Array<{
      rank: number;
      businessId: string;
      businessName: string;
      sector: string;
      growthPct: number;
      netMarginPct: number;
    }>;
    fundingVsInvestorInterest: Array<{
      businessId: string;
      businessName: string;
      fundingRequirementPaise: number;
      investorInterestPaise: number;
      interestCount: number;
    }>;
    dealPipelineByStage: Array<{ stage: string; count: number; totalAmountPaise: number }>;
    dealMilestoneCompletion: Array<{
      dealCode: string;
      businessName: string;
      status: string;
      totalMilestones: number;
      completedMilestones: number;
      inProgressMilestones: number;
      delayedMilestones: number;
      completionPct: number;
    }>;
    delayedMilestoneAnalysis: Array<{
      dealCode: string;
      businessName: string;
      milestoneTitle: string;
      dueDate: string;
      status: string;
      trancheAmountPaise: number;
      isPastDue: boolean;
    }>;
    watchlistAnalytics: Array<{
      businessId: string;
      businessName: string;
      folderName: string;
      revenuePaise: number;
      riskScore: number;
      riskCategory: string;
      fundingRequirementPaise: number;
    }>;
    sectorExposure: Array<{
      sector: string;
      businessCount: number;
      fundingTargetPaise: number;
      combinedRevenuePaise: number;
    }>;
    locationDistribution: Array<{
      city: string;
      state: string;
      count: number;
      totalFundingPaise: number;
    }>;
    riskVsRevenueGrowth: Array<{
      businessId: string;
      businessName: string;
      sector: string;
      riskScore: number;
      riskCategory: string;
      growthPct: number;
      revenuePaise: number;
    }>;
    selectedBusinessComparison: Array<{
      businessId: string;
      businessName: string;
      sector: string;
      city: string;
      revenuePaise: number;
      netProfitPaise: number;
      ebitdaPaise: number;
      netCashFlowPaise: number;
      workingCapitalPaise: number;
      debtToAssetPct: number;
      riskScore: number;
      riskCategory: string;
      growthPct: number;
      delayedProjectsCount: number;
      topThreeReasons: Array<{ factor: string; impactScore: number; explanation: string }>;
    }>;
  };
  notifications: Array<{
    _id: string;
    title: string;
    message: string;
    type: string;
    read: boolean;
    createdAt: string;
  }>;
}

export interface InvestorAiAnswer {
  question: string;
  reportingPeriod: string;
  businessesAnalyzed: string[];
  provider: string;
  model: string | null;
  actualDataSummary: string[];
  aiInterpretation: string;
  dataLimitations: string[];
}

export const intelligenceApi = {
  getOwnerSuite(
    token: string,
    businessId: string,
    params: { fy?: string; from?: string; to?: string } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.fy) qs.set('fy', params.fy);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return intelFetch<OwnerIntelligenceSuiteData>(
      `/api/v1/business-owner/businesses/${businessId}/intelligence-suite${suffix}`,
      token,
    );
  },

  askOwnerAi(
    token: string,
    businessId: string,
    body: { question: string; fy?: string; from?: string; to?: string; language?: string },
  ) {
    const { language, ...requestBody } = body;
    return intelFetch<OwnerAiAnswer>(
      `/api/v1/business-owner/businesses/${businessId}/intelligence-suite/ask`,
      token,
      {
        method: 'POST',
        body: JSON.stringify(requestBody),
        headers: language ? { 'Accept-Language': language } : undefined,
      },
    );
  },

  getInvestorSuite(
    token: string,
    params: {
      sector?: string;
      state?: string;
      riskCategory?: string;
      fy?: string;
      from?: string;
      to?: string;
      minFundingPaise?: number;
      maxFundingPaise?: number;
      businessIds?: string[];
    } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.sector && params.sector !== 'ALL') qs.set('sector', params.sector);
    if (params.state && params.state !== 'ALL') qs.set('state', params.state);
    if (params.riskCategory && params.riskCategory !== 'ALL') qs.set('riskCategory', params.riskCategory);
    if (params.fy) qs.set('fy', params.fy);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.minFundingPaise) qs.set('minFundingPaise', String(params.minFundingPaise));
    if (params.maxFundingPaise) qs.set('maxFundingPaise', String(params.maxFundingPaise));
    if (params.businessIds && params.businessIds.length > 0) {
      qs.set('businessIds', params.businessIds.join(','));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return intelFetch<InvestorIntelligenceSuiteData>(`/api/v1/investor/intelligence-suite${suffix}`, token);
  },

  askInvestorAi(
    token: string,
    body: { question: string; businessIds?: string[]; sector?: string; fy?: string },
  ) {
    return intelFetch<InvestorAiAnswer>('/api/v1/investor/intelligence-suite/ask', token, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
};
