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
    mode: string;
  };
  interests: Array<{
    id: string;
    businessId: string;
    interestType: string;
    proposedAmountPaise?: number;
    status: string;
    isNonBindingExpressionOnly: boolean;
    updatedAt: string;
  }>;
  legalNotice: string;
}

export interface InvestorAiResearchResponse {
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
    narrative?: string;
    provider?: string;
    model?: string;
    reason?: string;
  };
  disclaimer: string;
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
    }>('/api/v1/investors/onboarding-status', token),

  getPortfolio: (token: string) =>
    req<InvestorPortfolioResponse>('/api/v1/investors/portfolio', token),

  discoverOpportunities: (token: string, query = '') =>
    req<{ opportunities: OpportunitySummary[] }>(`/api/v1/investors/opportunities${query}`, token),

  getOpportunityDossier: (token: string, businessId: string, fy = 'FY2026-27') =>
    req<OpportunityDossier>(
      `/api/v1/investors/opportunities/${businessId}?fy=${encodeURIComponent(fy)}`,
      token,
    ),

  runAiResearch: (token: string, businessId: string, fy = 'FY2026-27') =>
    req<InvestorAiResearchResponse>(
      `/api/v1/investors/opportunities/${businessId}/ai-research`,
      token,
      { method: 'POST', body: { fy } },
    ),

  addDueDiligenceNote: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/due-diligence', token, { method: 'POST', body }),

  listWatchlist: (token: string) =>
    req<{
      watchlist: Array<{
        id: string;
        businessId: string;
        folderName: string;
        privateNotes?: string;
      }>;
    }>('/api/v1/investors/watchlist', token),

  addWatchlist: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/watchlist', token, { method: 'POST', body }),

  removeWatchlist: (token: string, businessId: string) =>
    req<unknown>(`/api/v1/investors/watchlist/${businessId}`, token, { method: 'DELETE' }),

  listComparisons: (token: string) =>
    req<{
      comparisons: Array<{
        _id: string;
        name: string;
        financialYear: string;
        snapshot: Array<{
          businessId: string;
          legalName: string;
          categoryName: string;
          district: string;
          revenuePaise: number;
          netProfitPaise: number;
          lowStockAlerts: number;
        }>;
      }>;
    }>('/api/v1/investors/comparisons', token),

  createComparison: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/comparisons', token, { method: 'POST', body }),

  submitInterest: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/interests', token, { method: 'POST', body }),

  listMessages: (token: string, interestId: string) =>
    req<{ messages: Array<{ _id: string; senderRole: string; body: string; createdAt: string }> }>(
      `/api/v1/investors/interests/${interestId}/messages`,
      token,
    ),

  sendMessage: (token: string, interestId: string, body: string) =>
    req<unknown>(`/api/v1/investors/interests/${interestId}/messages`, token, {
      method: 'POST',
      body: { body },
    }),

  upsertProfile: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/profile', token, { method: 'PUT', body }),

  upsertPreferences: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/preferences', token, { method: 'PUT', body }),

  upsertFinancialProfile: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/financial-profile', token, { method: 'PUT', body }),

  submitKyc: (token: string, body: Record<string, unknown>) =>
    req<unknown>('/api/v1/investors/kyc', token, { method: 'POST', body }),
};
