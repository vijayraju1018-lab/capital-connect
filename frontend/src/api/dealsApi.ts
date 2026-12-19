import { ApiRequestError } from '../types/auth';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

async function dealRequest<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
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
      error: { code: 'INVALID_RESPONSE', message: 'Server returned invalid response' },
    });
  }

  if (!res.ok || json.success === false) {
    throw new ApiRequestError(res.status, {
      error: {
        code: json.error?.code ?? 'DEAL_API_ERROR',
        message: json.error?.message ?? `Request failed (${res.status})`,
      },
    });
  }
  return json.data as T;
}

export interface DealMilestoneRecord {
  milestoneId: string;
  sequence: number;
  title: string;
  description?: string;
  dueDate: string;
  trancheAmountPaise: number;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'DELAYED' | 'VERIFIED';
  evidenceNote?: string;
  updatedBy: string;
  updatedAt: string;
  history: Array<{
    status: string;
    note?: string;
    updatedBy: string;
    updatedByRole: string;
    updatedAt: string;
  }>;
}

export interface DealTermSheetRecord {
  version: number;
  title: string;
  generatedAt: string;
  instrumentType: string;
  investmentAmountPaise: number;
  preMoneyValuationPaise?: number;
  equityPercentage?: number;
  conditionsPrecedent: string[];
  governingLaw: string;
  summary: string;
  sha256Checksum: string;
  status: string;
}

export interface DealDocumentVersionRecord {
  documentId: string;
  documentKey: string;
  documentType: string;
  title: string;
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  changeSummary: string;
  uploadedBy: string;
  uploadedByRole: string;
  isLatest: boolean;
  createdAt: string;
}

export interface DealRecord {
  _id: string;
  dealCode: string;
  businessId: string;
  businessName: string;
  ownerId: string;
  investorUserId: string;
  title: string;
  instrumentType: 'EQUITY' | 'REVENUE_SHARE' | 'CONVERTIBLE_NOTE' | 'TERM_DEBT';
  investmentAmountPaise: number;
  preMoneyValuationPaise?: number;
  equityPercentage?: number;
  status: string;
  termSheets: DealTermSheetRecord[];
  milestones: DealMilestoneRecord[];
  documents: DealDocumentVersionRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface DealNotificationRecord {
  _id: string;
  dealId: string;
  dealCode: string;
  eventType: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export const dealsApi = {
  listDeals: (token: string, query = '') =>
    dealRequest<{ deals: DealRecord[] }>(`/api/v1/deals${query}`, token),

  createDeal: (
    token: string,
    payload: {
      businessId: string;
      investorUserId?: string;
      title: string;
      instrumentType: 'EQUITY' | 'REVENUE_SHARE' | 'CONVERTIBLE_NOTE' | 'TERM_DEBT';
      investmentAmountPaise: number;
      preMoneyValuationPaise?: number;
      equityPercentage?: number;
      milestones: Array<{
        title: string;
        description?: string;
        dueDate: string;
        trancheAmountPaise: number;
      }>;
    },
  ) =>
    dealRequest<{ deal: DealRecord }>('/api/v1/deals', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDealStatus: (token: string, dealId: string, status: string, reason?: string) =>
    dealRequest<{ deal: DealRecord }>(`/api/v1/deals/${dealId}/status`, token, {
      method: 'PATCH',
      body: JSON.stringify({ status, reason }),
    }),

  generateTermSheet: (
    token: string,
    dealId: string,
    payload?: { governingLaw?: string; summary?: string },
  ) =>
    dealRequest<{ termSheet: DealTermSheetRecord; dealStatus: string }>(
      `/api/v1/deals/${dealId}/term-sheet`,
      token,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      },
    ),

  downloadTermSheetPdf: async (token: string, dealId: string, version?: number): Promise<void> => {
    const q = version ? `?version=${version}` : '';
    const res = await fetch(`${API_BASE}/api/v1/deals/${dealId}/term-sheet/pdf${q}`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiRequestError(res.status, {
        error: { code: 'PDF_DOWNLOAD_ERROR', message: 'Unable to download term sheet PDF' },
      });
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lbi-term-sheet-${dealId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  updateMilestone: (
    token: string,
    dealId: string,
    milestoneId: string,
    payload: { status: string; evidenceNote?: string; dueDate?: string },
  ) =>
    dealRequest<{ milestone: DealMilestoneRecord; dealStatus: string }>(
      `/api/v1/deals/${dealId}/milestones/${milestoneId}`,
      token,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  uploadDealDocument: (
    token: string,
    dealId: string,
    payload: {
      documentKey: string;
      documentType: string;
      title: string;
      fileName: string;
      contentText: string;
      changeSummary: string;
    },
  ) =>
    dealRequest<{ document: DealDocumentVersionRecord }>(`/api/v1/deals/${dealId}/documents`, token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listDocumentVersions: (token: string, dealId: string) =>
    dealRequest<{
      dealId: string;
      dealCode: string;
      totalVersions: number;
      versions: DealDocumentVersionRecord[];
    }>(`/api/v1/deals/${dealId}/documents/versions`, token),

  listNotifications: (token: string) =>
    dealRequest<{ unreadCount: number; notifications: DealNotificationRecord[] }>(
      '/api/v1/deals/notifications',
      token,
    ),

  markNotificationRead: (token: string, notificationId: string) =>
    dealRequest<{ notification: DealNotificationRecord }>(
      `/api/v1/deals/notifications/${notificationId}/read`,
      token,
      { method: 'PATCH' },
    ),
};
