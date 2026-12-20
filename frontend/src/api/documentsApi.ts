import { ApiRequestError } from '../types/auth';
import { buildApiUrl } from './client';

async function docRequest<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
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
      error: { code: 'INVALID_RESPONSE', message: 'Invalid response from document API' },
    });
  }

  if (!res.ok || json.success === false) {
    throw new ApiRequestError(res.status, {
      error: {
        code: json.error?.code ?? 'DOCUMENT_API_ERROR',
        message:
          res.status === 429
            ? json.error?.message ?? 'Too many document requests. Please wait a minute and retry.'
            : json.error?.message ?? `Request failed (${res.status})`,
      },
    });
  }
  return json.data as T;
}

export interface CentralDocumentRecord {
  id: string;
  logicalDocumentId: string;
  scope: 'BUSINESS' | 'DEAL';
  businessId: string;
  dealId?: string;
  documentType: string;
  title: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  version: number;
  isCurrentVersion: boolean;
  isArchived: boolean;
  verificationStatus: string;
  accessClassification: string;
  changeSummary?: string;
  createdAt: string;
}

export interface DocumentIntelligenceAnalysis {
  documentId: string;
  originalFileName: string;
  version: number;
  sha256Checksum: string;
  extractionMethod: string;
  processingStatus?: 'COMPLETED' | 'OCR_REQUIRED' | 'FAILED';
  processingFailureMessage?: string;
  ocrRequired: boolean;
  classifiedCategory: string;
  entities: {
    gstins: string[];
    pans: string[];
    cins: string[];
    udyams: string[];
    dates: string[];
    financialAmountsInr: Array<{ raw: string; numericInr: number }>;
  };
  missingFields?: string[];
  completenessCheck: {
    completenessPercent: number;
    missingDocumentTypes: string[];
  };
  duplicateCheck: {
    duplicateDetected: boolean;
    matchingDocumentIds: string[];
  };
  consistencyWarnings: Array<{ code: string; severity: string; message: string }>;
  confidenceScore: number;
  requiresHumanReview: boolean;
  reviewStatus?: 'PENDING_HUMAN_REVIEW' | 'CORRECTED_PENDING_REVIEW' | 'REVIEWED';
  humanReviewReasons: string[];
  summary: string;
  safeguards: {
    autoApproved: false;
    financialRecordsModified: false;
    note: string;
  };
}

export const documentsApi = {
  list: (token: string, query = '') =>
    docRequest<{
      items: CentralDocumentRecord[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/v1/documents${query}`, token),

  upload: (
    token: string,
    payload: {
      businessId: string;
      dealId?: string;
      scope: 'BUSINESS' | 'DEAL';
      documentType: string;
      title: string;
      changeSummary?: string;
      file: File;
    },
  ) => {
    const form = new FormData();
    form.append('businessId', payload.businessId);
    if (payload.dealId) form.append('dealId', payload.dealId);
    form.append('scope', payload.scope);
    form.append('documentType', payload.documentType);
    form.append('title', payload.title);
    if (payload.changeSummary) form.append('changeSummary', payload.changeSummary);
    form.append('file', payload.file);
    return docRequest<{ document: CentralDocumentRecord }>('/api/v1/documents', token, {
      method: 'POST',
      body: form,
    });
  },

  listVersions: (token: string, documentId: string) =>
    docRequest<{
      logicalDocumentId: string;
      totalVersions: number;
      versions: CentralDocumentRecord[];
    }>(`/api/v1/documents/${documentId}/versions`, token),

  analyze: (token: string, documentId: string) =>
    docRequest<{ analysis: DocumentIntelligenceAnalysis }>(
      `/api/v1/documents/${documentId}/analyze`,
      token,
      { method: 'POST' },
    ),

  submitCorrection: (
    token: string,
    documentId: string,
    payload: {
      correctedCategory?: string;
      correctedEntities?: { gstins?: string[]; pans?: string[]; cins?: string[] };
      correctionNote: string;
    },
  ) =>
    docRequest<{
      documentId: string;
      classifiedCategory: string;
      reviewStatus: string;
      requiresHumanReview: true;
      manualCorrectionsCount: number;
      safeguards: { autoApproved: false; note: string };
    }>(`/api/v1/documents/${documentId}/intelligence/correction`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  archive: (token: string, documentId: string, reason: string) =>
    docRequest<{ archivedVersionsCount: number; filesPreserved: true }>(
      `/api/v1/documents/${documentId}/archive`,
      token,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),

  downloadBlob: async (token: string, documentId: string, fileName: string, version?: number) => {
    const q = version ? `?version=${version}` : '';
    const res = await fetch(buildApiUrl(`/api/v1/documents/${documentId}/download${q}`), {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiRequestError(res.status, {
        error: { code: 'DOCUMENT_DOWNLOAD_FAILED', message: `Download failed (${res.status})` },
      });
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
