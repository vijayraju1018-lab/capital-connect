import { ApiRequestError, type ApiErrorBody } from '../types/auth';
import { buildApiUrl } from './client';
const url = buildApiUrl;

async function req<T>(
  path: string,
  token: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    language?: 'en' | 'te' | 'hi';
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (options.language) headers['Accept-Language'] = options.language;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url(path), {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
  } & Partial<ApiErrorBody>;
  if (!res.ok) throw new ApiRequestError(res.status, payload);
  return payload.data as T;
}

export type RiskSeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface MasterRiskItemDto {
  category: string;
  title: string;
  status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  severity: RiskSeverity;
  riskScore: number | null;
  evidence: string[];
  explanation: {
    whatDetected: string;
    whyDetected: string;
    calculationsPerformed: string;
    missingInformation: string[];
  };
  sourceRecordIds: string[];
  suggestedMitigation: string[];
  confidenceLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  analyzedAt: string;
}

export interface MasterRiskAnalysisDto {
  status: 'SUCCESS' | 'PARTIAL_SUCCESS' | 'INSUFFICIENT_DATA';
  businessId: string;
  businessName: string;
  financialYear: string;
  currency: string;
  analyzedAt: string;
  syntheticData: boolean;
  overallRiskScore: number | null;
  overallSeverity: RiskSeverity | 'UNKNOWN';
  scoringMethodology: {
    version: string;
    description: string;
  };
  risks: MasterRiskItemDto[];
  agentCoordination: Array<{
    agentId: string;
    agentName: string;
    status: 'EXECUTED' | 'PARTIAL' | 'UNAVAILABLE';
    note: string;
  }>;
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

export interface HealthComponentDto {
  key: string;
  label: string;
  available: boolean;
  score: number | null;
  baseWeight: number;
  effectiveWeight: number;
  observedMetric: string;
  explanation: string;
  missingReason?: string;
}

export interface BusinessHealthDto {
  status: 'SUCCESS' | 'INSUFFICIENT_DATA';
  businessId: string;
  businessName: string;
  financialYear: string;
  currency: string;
  computedAt: string;
  syntheticData: boolean;
  overallScore: number | null;
  band: 'STRONG' | 'MODERATE' | 'WATCH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
  dataCoveragePercent: number;
  componentScores: HealthComponentDto[];
  methodology: {
    version: string;
    missingDataPolicy: string;
    formula: string;
  };
  missingDataWarnings: string[];
  historicalComparison: {
    hasPreviousSnapshot: boolean;
    previousScore: number | null;
    previousComputedAt: string | null;
    scoreDelta: number | null;
    trend: 'IMPROVED' | 'DECLINED' | 'UNCHANGED' | 'NO_HISTORY';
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

export interface InvestorResearchDossierDto {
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
      observedRevenueGrowthPercent: number | null;
    };
    growthPotential: {
      classification: string;
      rationale: string;
    };
    dueDiligenceReadiness: {
      score: number;
      status: string;
      completedChecks: string[];
      missingChecks: string[];
    };
    watchlistChangeExplanation: {
      inWatchlist: boolean;
      explanation: string;
    };
  };
  explainability: {
    whatDetected: string;
    missingInformation: string[];
    recommendedDiligenceActions: string[];
  };
  agentCoordination: Array<{
    agentId: string;
    agentName: string;
    status: 'EXECUTED' | 'PARTIAL' | 'UNAVAILABLE';
    note: string;
  }>;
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

export interface InvestorComparisonDto {
  status: 'SUCCESS';
  financialYear: string;
  analyzedAt: string;
  comparedCount: number;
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

export type PortalTypeDto = 'BUSINESS_OWNER' | 'INVESTOR' | 'ADMIN' | 'CUSTOMER';

export interface ConversationMessageDto {
  messageId: string;
  sender: 'user' | 'assistant';
  content: string;
  summary?: string;
  intent?: string;
  status?: string;
  agentNames: string[];
  provider?: string;
  model?: string | null;
  confidence?: {
    intentScore: number;
    calibrated: boolean;
    method: string;
  };
  metrics?: Array<{ key: string; label: string; value: string | number | null; unit?: string }>;
  findings?: Array<{ category: string; title: string; severity: string; explanation: string }>;
  risks?: Array<{ category: string; title: string; level: string; description: string }>;
  recommendations?: Array<{ priority: string; action: string; rationale: string }>;
  sourceRecordIds: string[];
  limitations: string[];
  executionId?: string;
  createdAt: string;
}

export interface ConversationSummaryDto {
  conversationId: string;
  title: string;
  portalType: PortalTypeDto;
  status: 'active' | 'archived';
  businessContext: {
    businessId?: string;
    businessName?: string;
    compareBusinessIds: string[];
    financialYear?: string;
    lastIntent?: string;
  };
  messageCount: number;
  lastMessagePreview: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetailDto {
  conversationId: string;
  userId: string;
  userRole: string;
  portalType: PortalTypeDto;
  title: string;
  status: 'active' | 'archived';
  businessContext: {
    businessId?: string;
    businessName?: string;
    compareBusinessIds?: string[];
    financialYear?: string;
    language?: 'en' | 'te' | 'hi';
    lastIntent?: string;
  };
  messages: ConversationMessageDto[];
  createdAt: string;
  updatedAt: string;
}

export interface SendConversationMessageResultDto {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  contextWindowTurnsUsed: number;
  response: {
    intent: string;
    status: string;
    agentNames: string[];
    summary: string;
    answer: string;
    provider: string;
    model: string | null;
    confidence: { intentScore: number; calibrated: false; method: string; note: string };
    metrics: Array<{ key: string; label: string; value: string | number | null; unit?: string }>;
    findings: Array<{ category: string; title: string; severity: string; explanation: string }>;
    risks: Array<{ category: string; title: string; level: string; description: string }>;
    recommendations: Array<{ priority: string; action: string; rationale: string }>;
    sourceRecordIds: string[];
    limitations: string[];
    executionId?: string;
  };
}

export type MasterAiExportReportTypeDto =
  | 'business_health'
  | 'financial_performance'
  | 'risk_intelligence'
  | 'investor_research'
  | 'business_comparison'
  | 'monthly_business_analysis'
  | 'ai_forecast';

export const masterAiApi = {
  runRiskAnalysis(token: string, businessId: string, financialYear?: string) {
    return req<MasterRiskAnalysisDto>('/api/v1/ai/master/risk-analysis', token, {
      method: 'POST',
      body: { businessId, financialYear },
    });
  },
  computeBusinessHealth(token: string, businessId: string, financialYear?: string) {
    return req<BusinessHealthDto>('/api/v1/ai/master/business-health', token, {
      method: 'POST',
      body: { businessId, financialYear },
    });
  },
  runInvestorResearch(token: string, businessId: string, financialYear?: string) {
    return req<InvestorResearchDossierDto>('/api/v1/ai/master/investor-research', token, {
      method: 'POST',
      body: { businessId, financialYear },
    });
  },
  compareBusinesses(token: string, businessIds: string[], financialYear?: string) {
    return req<InvestorComparisonDto>('/api/v1/ai/master/compare-businesses', token, {
      method: 'POST',
      body: { businessIds, financialYear },
    });
  },
  createConversation(
    token: string,
    body: {
      title?: string;
      businessId?: string;
      compareBusinessIds?: string[];
      financialYear?: string;
    } = {},
  ) {
    return req<{ conversation: ConversationDetailDto }>('/api/v1/ai/master/conversations', token, {
      method: 'POST',
      body,
    });
  },
  listConversations(token: string, query = '') {
    return req<{
      conversations: ConversationSummaryDto[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/v1/ai/master/conversations${query}`, token);
  },
  getConversation(token: string, conversationId: string) {
    return req<{ conversation: ConversationDetailDto }>(
      `/api/v1/ai/master/conversations/${encodeURIComponent(conversationId)}`,
      token,
    );
  },
  sendConversationMessage(
    token: string,
    conversationId: string,
    body: {
      query: string;
      businessId?: string;
      compareBusinessIds?: string[];
      financialYear?: string;
      language?: 'en' | 'te' | 'hi';
    },
  ) {
    return req<SendConversationMessageResultDto>(
      `/api/v1/ai/master/conversations/${encodeURIComponent(conversationId)}/messages`,
      token,
      { method: 'POST', body, language: body.language },
    );
  },
  updateConversation(
    token: string,
    conversationId: string,
    body: { title?: string; status?: 'active' | 'archived' },
  ) {
    return req<{ conversation: ConversationDetailDto }>(
      `/api/v1/ai/master/conversations/${encodeURIComponent(conversationId)}`,
      token,
      { method: 'PATCH', body },
    );
  },
  deleteConversation(token: string, conversationId: string) {
    return req<{ deleted: boolean; conversationId: string }>(
      `/api/v1/ai/master/conversations/${encodeURIComponent(conversationId)}`,
      token,
      { method: 'DELETE' },
    );
  },
  submitFeedback(
    token: string,
    body: {
      conversationId: string;
      messageId: string;
      agentType: string;
      rating: 'helpful' | 'not_helpful';
      comment?: string;
    },
  ) {
    return req<{ feedback: { id: string; rating: string } }>('/api/v1/ai/master/feedback', token, {
      method: 'POST',
      body,
    });
  },
  async exportReportPdf(
    token: string,
    body: {
      reportType: MasterAiExportReportTypeDto;
      businessId?: string;
      compareBusinessIds?: string[];
      financialYear?: string;
      horizonMonths?: number;
      language?: 'en' | 'te' | 'hi';
    },
  ): Promise<{ blob: Blob; fileName: string }> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/pdf',
    };
    if (body.language) headers['Accept-Language'] = body.language;
    const res = await fetch(url('/api/v1/ai/master/reports/export'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
      throw new ApiRequestError(res.status, payload);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    return {
      blob,
      fileName: match?.[1] ?? `lbi-${body.reportType}.pdf`,
    };
  },
  getR2RiskScore(token: string, body: { businessId: string; financialYear?: string }) {
    return req<R2RiskScoreDto>('/api/v1/ai/master/risk-score', token, {
      method: 'POST',
      body,
    });
  },
  getR2RiskValidation(token: string, threshold = 50) {
    return req<R2RiskValidationDto>(
      `/api/v1/ai/master/risk-validation?threshold=${threshold}`,
      token,
    );
  },
};

export interface R2RiskScoreDto {
  businessId: string;
  businessName: string;
  verificationStatus: string;
  financialYear: string;
  analyzedAt: string;
  score: number;
  riskCategory: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  topThreeReasons: Array<{
    factorKey: string;
    label: string;
    weight: number;
    factorRiskScore: number | null;
    weightedContribution: number;
    observedValue: string;
    explanation: string;
  }>;
  detectedRedFlags: Array<{
    code: string;
    severity: string;
    title: string;
    detail: string;
  }>;
  mitigationRecommendations: string[];
  missingDataSignals: string[];
  methodology: {
    modelVersion: string;
    approach: string;
  };
}

export interface R2RiskValidationDto {
  datasetName: string;
  syntheticOnly: true;
  databaseModified: false;
  sampleSize: number;
  decisionThreshold: number;
  modelVersion: string;
  rocAuc: number;
  rocAucTarget: number;
  meetsRocAucTarget: boolean;
  precision: number;
  recall: number;
  f1Score: number;
  accuracy: number;
  confusionMatrix: { tp: number; fp: number; tn: number; fn: number };
  mlStatus: string;
}
