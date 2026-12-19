import { ApiRequestError, type ApiErrorBody } from '../types/auth';

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const url = (path: string) => (apiBase ? `${apiBase}${path}` : path);

async function req<T>(
  path: string,
  token: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url(path), {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const payload = (await res.json().catch(() => ({}))) as { data?: T } & Partial<ApiErrorBody>;
  if (!res.ok) throw new ApiRequestError(res.status, payload);
  return payload.data as T;
}

export interface OpportunitySummary {
  id: string;
  legalName: string;
  tradeName?: string;
  slug: string;
  categoryName: string;
  entityType: string;
  state: string;
  district: string;
  city: string;
  isIndustrial: boolean;
  visibilityTier: string;
  publishedOpportunity?: {
    id: string;
    title: string;
    summary: string;
    targetAmountPaise: number;
    fundingPurpose: string;
    businessStage: string;
  } | null;
}

export interface OpportunityDossier {
  business: OpportunitySummary & { verificationStatus: string };
  profile: {
    tagline?: string;
    description?: string;
    establishedYear?: number;
    employeeCount?: number;
    services: string[];
  } | null;
  financialPerformance: {
    financialYear: string;
    currency: 'INR';
    months: Array<{
      month: string;
      revenuePaise: number;
      netProfitPaise: number;
      netCashFlowPaise: number;
    }>;
    totals: {
      revenuePaise: number;
      grossProfitPaise: number;
      netProfitPaise: number;
      netCashFlowPaise: number;
    };
    receivablesPaise: number;
    payablesPaise: number;
  };
  operationalIndicators: {
    lowStockAlerts: number;
    totalProjects: number;
    overBudgetProjects: number;
    totalProductionOrders: number;
  };
  riskAssessment?: {
    riskScore: number;
    riskBand: 'LOW' | 'MODERATE' | 'HIGH';
    factors: string[];
    dataGaps: string[];
  };
  authorizedDocuments: Array<{
    id: string;
    documentType: string;
    fileName: string;
    accessLevel: string;
    status: string;
  }>;
  myDueDiligenceNotes: Array<{
    _id: string;
    title: string;
    category: string;
    content: string;
    riskRating: string;
    status: string;
  }>;
}

export interface InvestorPortfolioResponse {
  summary: {
    totalInterests: number;
    totalIndicativeCommitmentPaise: number;
    acceptedIndicativeCommitmentPaise: number;
    watchlistCount: number;
    openDueDiligenceTasks: number;
    savedComparisonsCount: number;
    researchReportsCount?: number;
    mode: string;
  };
  interests: Array<{
    id: string;
    businessId: string;
    interestType: string;
    proposedAmountPaise?: number;
    status: string;
    isNonBindingExpressionOnly: boolean;
    ownerResponseNote?: string;
    updatedAt: string;
  }>;
  legalNotice: string;
}

export interface InvestorAiResearchResponse {
  reportId?: string;
  businessId: string;
  legalName: string;
  reportingPeriod: string;
  deterministicFacts: {
    findings: string[];
    dataGaps: string[];
  };
  dueDiligenceQuestions: string[];
  ai: {
    available: boolean;
    narrative?: string | null;
    provider?: string | null;
    model?: string | null;
    reason?: string;
  };
  disclaimer: string;
}

type RawOpportunity = Partial<OpportunitySummary> & {
  businessId?: string;
  businessName?: string;
  industry?: string;
  businessType?: string;
  location?: { city?: string; district?: string; state?: string };
};

function normalizeOpportunity(raw: RawOpportunity): OpportunitySummary {
  return {
    id: raw.id ?? raw.businessId ?? '',
    legalName: raw.legalName ?? raw.businessName ?? 'Verified Local Business',
    tradeName: raw.tradeName ?? raw.businessName,
    slug: raw.slug ?? '',
    categoryName: raw.categoryName ?? raw.industry ?? 'General',
    entityType: raw.entityType ?? raw.businessType ?? 'manufacturing',
    state: raw.state ?? raw.location?.state ?? 'Andhra Pradesh',
    district: raw.district ?? raw.location?.district ?? '',
    city: raw.city ?? raw.location?.city ?? '',
    isIndustrial: raw.isIndustrial ?? true,
    visibilityTier: raw.visibilityTier ?? 'INVESTOR_DISCLOSED',
    publishedOpportunity: raw.publishedOpportunity ?? null,
  };
}

export const investorApi = {
  getOnboardingStatus: (token: string) =>
    req<{
      steps: {
        profileCompleted: boolean;
        preferencesCompleted: boolean;
        financialSuitabilityDeclared: boolean;
        kycSubmitted: boolean;
        kycStatus: string;
        agreementsAcceptedCount: number;
      };
      verificationNotice: string;
    }>('/api/v1/investor/onboarding-status', token),

  getPortfolio: (token: string) =>
    req<InvestorPortfolioResponse>('/api/v1/investor/portfolio', token),

  getAnalytics: (token: string) =>
    req<{
      interestsByStatus: Array<{ status: string; count: number; totalIndicativePaise: number }>;
      researchRiskDistribution: Array<{ riskBand: string; count: number; avgRiskScore: number }>;
      watchlistSectorDistribution: Array<{ industry: string; count: number }>;
    }>('/api/v1/investor/analytics', token),

  listNotifications: (token: string) =>
    req<{
      notifications: Array<{
        _id: string;
        type: string;
        title: string;
        message: string;
        read: boolean;
        createdAt: string;
      }>;
      unreadCount: number;
    }>('/api/v1/investor/notifications', token),

  markNotificationRead: (token: string, notificationId: string) =>
    req<unknown>(`/api/v1/investor/notifications/${notificationId}/read`, token, {
      method: 'PATCH',
    }),

  discoverOpportunities: async (token: string, query = '') => {
    const normalizedQuery = query.replace('search=', 'q=');
    const raw = await req<{ opportunities: RawOpportunity[] }>(
      `/api/v1/investor/opportunities${normalizedQuery}`,
      token,
    );
    return { opportunities: (raw.opportunities ?? []).map(normalizeOpportunity) };
  },

  getOpportunityDossier: async (
    token: string,
    businessId: string,
    fy = 'FY2026-27',
  ): Promise<OpportunityDossier> => {
    const raw = await req<Record<string, unknown>>(
      `/api/v1/investor/opportunities/${businessId}/dossier?fy=${encodeURIComponent(fy)}`,
      token,
    );

    if (raw.business && raw.financialPerformance) {
      return raw as unknown as OpportunityDossier;
    }

    const fin = (raw.financialsPaise as
      | { revenuePaise?: number; expensesPaise?: number; netProfitPaise?: number }
      | undefined) ?? { revenuePaise: 0, expensesPaise: 0, netProfitPaise: 0 };
    const ops = (raw.operationalIndicators as
      | { lowStockAlerts?: number; totalProjects?: number; productionPlansCount?: number }
      | undefined) ?? { lowStockAlerts: 0, totalProjects: 0, productionPlansCount: 0 };

    return {
      business: {
        ...normalizeOpportunity(raw as unknown as RawOpportunity),
        verificationStatus: 'VERIFIED',
      },
      profile: null,
      financialPerformance: {
        financialYear: (raw.reportingPeriod as string | undefined) ?? fy,
        currency: 'INR',
        months: [],
        totals: {
          revenuePaise: fin.revenuePaise ?? 0,
          grossProfitPaise: fin.netProfitPaise ?? 0,
          netProfitPaise: fin.netProfitPaise ?? 0,
          netCashFlowPaise: fin.netProfitPaise ?? 0,
        },
        receivablesPaise: 0,
        payablesPaise: 0,
      },
      operationalIndicators: {
        lowStockAlerts: ops.lowStockAlerts ?? 0,
        totalProjects: ops.totalProjects ?? 0,
        overBudgetProjects: 0,
        totalProductionOrders: ops.productionPlansCount ?? 0,
      },
      riskAssessment: raw.riskAssessment as OpportunityDossier['riskAssessment'],
      authorizedDocuments:
        (raw.authorizedDocuments as OpportunityDossier['authorizedDocuments'] | undefined) ?? [],
      myDueDiligenceNotes:
        (raw.myDueDiligenceNotes as OpportunityDossier['myDueDiligenceNotes'] | undefined) ?? [],
    };
  },

  getRiskAssessment: (token: string, businessId: string) =>
    req<{
      businessId: string;
      businessName: string;
      riskAssessment: {
        riskScore: number;
        riskBand: 'LOW' | 'MODERATE' | 'HIGH';
        factors: string[];
        dataGaps: string[];
      };
      disclaimer: string;
    }>(`/api/v1/investor/opportunities/${businessId}/risk-assessment`, token),

  runAiResearch: async (token: string, businessId: string, fy = 'FY2026-27') => {
    const raw = await req<InvestorAiResearchResponse & { businessName?: string }>(
      `/api/v1/investor/opportunities/${businessId}/ai-research`,
      token,
      { method: 'POST', body: { fy } },
    );
    return {
      ...raw,
      legalName: raw.legalName ?? raw.businessName ?? 'Verified Local Business',
    };
  },

  listReports: (token: string) =>
    req<{ reports: Array<{ _id: string; businessName: string; financialYear: string; riskBand: string; createdAt: string }> }>(
      '/api/v1/investor/reports',
      token,
    ),

  addDueDiligenceNote: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/due-diligence', token, { method: 'POST', body }),

  listWatchlist: (token: string) =>
    req<{
      watchlist: Array<{
        id: string;
        businessId: string;
        businessName?: string;
        folderName: string;
        privateNotes?: string;
      }>;
    }>('/api/v1/investor/watchlist', token),

  addWatchlist: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/watchlist', token, { method: 'POST', body }),

  removeWatchlist: (token: string, businessId: string) =>
    req<unknown>(`/api/v1/investor/watchlist/${businessId}`, token, { method: 'DELETE' }),

  listComparisons: async (token: string) => {
    const raw = await req<{
      comparisons: Array<{
        _id: string;
        name: string;
        financialYear: string;
        snapshot: Array<{
          businessId: string;
          legalName?: string;
          businessName?: string;
          categoryName?: string;
          industry?: string;
          district: string;
          revenuePaise: number;
          netProfitPaise: number;
          lowStockAlerts: number;
        }>;
      }>;
    }>('/api/v1/investor/comparisons', token);

    return {
      comparisons: (raw.comparisons ?? []).map((c) => ({
        ...c,
        snapshot: (c.snapshot ?? []).map((s) => ({
          businessId: s.businessId,
          legalName: s.legalName ?? s.businessName ?? 'Business',
          categoryName: s.categoryName ?? s.industry ?? 'General',
          district: s.district,
          revenuePaise: s.revenuePaise,
          netProfitPaise: s.netProfitPaise,
          lowStockAlerts: s.lowStockAlerts,
        })),
      })),
    };
  },

  createComparison: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/comparisons', token, { method: 'POST', body }),

  submitInterest: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/interests', token, { method: 'POST', body }),

  listMessages: (token: string, interestId: string) =>
    req<{ messages: Array<{ _id: string; senderRole: string; body: string; createdAt: string }> }>(
      `/api/v1/investor/interests/${interestId}/messages`,
      token,
    ),

  sendMessage: (token: string, interestId: string, body: string) =>
    req<unknown>(`/api/v1/investor/interests/${interestId}/messages`, token, {
      method: 'POST',
      body: { body },
    }),

  upsertProfile: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/profile', token, { method: 'PUT', body }),

  upsertPreferences: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/preferences', token, { method: 'PUT', body }),

  upsertFinancialProfile: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/financial-profile', token, { method: 'PUT', body }),

  submitKyc: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investor/kyc', token, { method: 'POST', body }),
};
