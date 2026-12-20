import { ApiRequestError } from '../types/auth';
import { buildApiUrl } from './client';

async function workspaceFetch<T>(
  path: string,
  token: string,
  init?: RequestInit,
  language?: 'en' | 'te' | 'hi',
): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Authorization', `Bearer ${token}`);
  if (language) headers.set('Accept-Language', language);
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
        code: json.error?.code ?? 'MASTER_WORKSPACE_API_ERROR',
        message: json.error?.message ?? `Request failed (${res.status})`,
      },
    });
  }
  return json.data as T;
}

export type WorkspaceAnalysisType =
  | 'COMPREHENSIVE'
  | 'FINANCIAL_HEALTH'
  | 'RISK_ASSESSMENT'
  | 'DOCUMENT_INTELLIGENCE'
  | 'OPPORTUNITY_MATCHING'
  | 'MONTHLY_REPORT';

export interface WorkspaceAgentTraceItem {
  agentId: string;
  agentName: string;
  status: string;
  durationMs: number;
  confidence: number;
  summary: string;
  metricsCount: number;
  findingsCount: number;
}

export interface WorkspaceDetailedRiskProfile {
  overallRiskScore: number;
  riskCategory: 'LOW' | 'MODERATE' | 'ELEVATED' | 'HIGH' | 'CRITICAL';
  financialRiskScore: number;
  operationalRiskScore: number;
  documentationRiskScore: number;
  businessStabilityScore: number;
  positiveIndicators: string[];
  warningIndicators: string[];
  supportingFinancialEvidence: string[];
  suggestedDueDiligenceActions: string[];
  dataCompletenessPercent: number;
}

export interface WorkspaceAnalyzeResponse {
  requestId: string;
  question: string;
  analysisType: WorkspaceAnalysisType;
  financialYear: string;
  businessId: string | null;
  businessName: string | null;
  provider: string;
  model: string | null;
  fallbackUsed: boolean;
  agentExecutionTrace: WorkspaceAgentTraceItem[];
  verifiedFacts: string[];
  calculatedMetrics: Array<{ label: string; value: string; source: string }>;
  conflictingFindings: string[];
  aiInterpretation: string;
  riskProfile: WorkspaceDetailedRiskProfile | null;
  recommendedNextActions: string[];
  evidenceReferences: Array<{ collection: string; recordCount: number; service: string }>;
  limitations: string[];
  generatedAt: string;
}

export interface WorkspaceHistoryReportItem {
  requestId: string;
  intent: string;
  selectedAgents: string[];
  providerUsed: string;
  modelUsed: string | null;
  durationMs: number;
  summaryPreview: string;
  createdAt: string;
}

export const masterWorkspaceApi = {
  analyze: (
    token: string,
    payload: {
      question: string;
      businessId?: string;
      analysisType: WorkspaceAnalysisType;
      financialYear?: string;
      language?: 'en' | 'te' | 'hi';
    },
  ) =>
    workspaceFetch<WorkspaceAnalyzeResponse>('/api/v1/ai/master/workspace/analyze', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, payload.language),

  getHistory: (token: string) =>
    workspaceFetch<{ reports: WorkspaceHistoryReportItem[] }>(
      '/api/v1/ai/master/workspace/history',
      token,
    ),
};
