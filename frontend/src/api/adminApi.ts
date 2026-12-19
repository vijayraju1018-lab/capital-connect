import { type ApiErrorBody, ApiRequestError, type SafeUser } from '../types/auth';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

async function adminRequest<T>(
  path: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    status?: string;
    data?: T;
    code?: string;
    message?: string;
    error?: { code?: string; message?: string; details?: Array<{ path: string; message: string }> };
  };
  if (!res.ok) {
    throw new ApiRequestError(res.status, json as Partial<ApiErrorBody>);
  }
  return json.data as T;
}

export interface AdminDashboardData {
  kpis: {
    totalUsers: number;
    businessOwners: number;
    investors: number;
    customers: number;
    adminUsers: number;
    registeredBusinesses: number;
    verifiedBusinesses: number;
    pendingBusinessVerifications: number;
    pendingInvestorVerifications: number;
    activeOpportunities: number;
    pendingOpportunityReviews: number;
    investorEnquiries: number;
    openSupportTickets: number;
    openComplianceCases: number;
  };
  verificationWorkload: {
    businessPending: number;
    businessUnderReview: number;
    businessActionRequired: number;
    investorPending: number;
    investorUnderReview: number;
    investorActionRequired: number;
    opportunitiesPending: number;
  };
  platformGrowthMonthly: Array<{ month: string; users: number; businesses: number }>;
  recentActivity: Array<{
    id: string;
    action: string;
    adminRole: string;
    targetType: string;
    targetId: string;
    reason: string;
    createdAt: string;
  }>;
}

export interface AdminBusinessRow {
  id: string;
  ownerUserId: string;
  legalName: string;
  tradeName?: string;
  categoryName: string;
  entityType: string;
  state: string;
  district: string;
  city: string;
  status: string;
  visibilityTier: string;
  verificationStatus: string;
  createdAt: string;
}

export interface AdminInvestorRow {
  user: SafeUser;
  displayName: string;
  investorType: string;
  kycStatus: string;
  panMasked: string | null;
  complianceFlagCount: number;
  reviewedAt: string | null;
}

export interface AdminOpportunityRow {
  _id: string;
  businessId: string;
  title: string;
  summary: string;
  targetAmountPaise: number;
  fundingPurpose: string;
  businessStage: string;
  publicationStatus: string;
  disclosureEligible: boolean;
  reportCount: number;
  reviewReason?: string;
  updatedAt: string;
}

export interface AdminBusinessDocumentRow {
  _id: string;
  businessId: string;
  documentType: string;
  fileName: string;
  accessLevel: string;
  status: string;
  reviewerComment?: string;
  createdAt: string;
}

export interface AdminComplianceCaseRow {
  _id: string;
  caseCode: string;
  caseType: string;
  severity: string;
  status: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface AdminSupportTicketRow {
  _id: string;
  ticketCode: string;
  submittedByRole: string;
  category: string;
  subject: string;
  description: string;
  priority: string;
  status: string;
  responses: Array<{
    authorRole: string;
    visibility: 'USER_VISIBLE' | 'INTERNAL_NOTE';
    message: string;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface AdminAnalyticsData {
  businessRegistrationsOverTime: Array<{ month: string; count: number }>;
  investorRegistrationsOverTime: Array<{ month: string; count: number }>;
  industryDistribution: Array<{ category: string; count: number }>;
  geographicDistribution: Array<{ state: string; district: string; count: number }>;
  verificationTurnaround: {
    reviewedBusinessCount: number;
    avgBusinessTurnaroundHours: number | null;
    reviewedInvestorCount: number;
    avgInvestorTurnaroundHours: number | null;
  };
  opportunityActivity: Array<{ status: string; count: number; totalTargetPaise: number }>;
  investorEngagement: Array<{ status: string; count: number }>;
  businessPerformanceDistribution: {
    businessesWithFinancials: number;
    totalRecordedRevenuePaise: number;
    totalRecordedExpensePaise: number;
  };
}

export interface AdminAiReportData {
  mode: string;
  aiStatus: 'AVAILABLE' | 'UNAVAILABLE';
  provider: string | null;
  model: string | null;
  advisoryOnly: true;
  autonomousActionsPermitted: false;
  disclaimer: string;
  deterministicFindings: string[];
  dataGaps: string[];
  narrative: string | null;
}

export interface PlatformConfigData {
  industries: string[];
  locations: Array<{ state: string; districts: Array<{ name: string; cities: string[] }> }>;
  verificationRequirements: {
    businessRequiredDocs: string[];
    investorRequiredDocs: string[];
    manualReviewMandatory: boolean;
    governmentApiClaimEnabled: false;
  };
  announcements: Array<{
    id: string;
    title: string;
    message: string;
    audience: string;
    active: boolean;
    createdAt: string;
  }>;
  featureFlags: {
    businessOnboarding: boolean;
    investorDiscovery: boolean;
    aiAnalyst: boolean;
    supportTickets: boolean;
    customerDirectory: boolean;
  };
  publicContent: {
    tagline: string;
    supportEmail: string;
    disclaimer: string;
  };
}

export const adminApi = {
  getDashboard: (token: string) =>
    adminRequest<AdminDashboardData>('/api/v1/admin/dashboard', token),

  listUsers: (token: string, query = '') =>
    adminRequest<{
      users: SafeUser[];
      pagination: { total: number; page: number; totalPages: number };
    }>(`/api/v1/admin/users/directory${query ? `?${query}` : ''}`, token),

  suspendUser: (token: string, userId: string, reason: string) =>
    adminRequest<{ user: SafeUser; revokedSessions: number }>(
      `/api/v1/admin/users/${userId}/suspend`,
      token,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),

  reactivateUser: (token: string, userId: string) =>
    adminRequest<{ user: SafeUser }>(`/api/v1/admin/users/${userId}/reactivate`, token, {
      method: 'POST',
    }),

  revokeUserSessions: (token: string, userId: string, reason: string) =>
    adminRequest<{ revokedSessions: number }>(
      `/api/v1/admin/users/${userId}/sessions/revoke`,
      token,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),

  assignUserRole: (token: string, userId: string, role: string) =>
    adminRequest<{ user: SafeUser }>(`/api/v1/admin/users/${userId}/role`, token, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  listBusinesses: (token: string, query = '') =>
    adminRequest<{
      businesses: AdminBusinessRow[];
      pagination: { total: number; page: number; totalPages: number };
    }>(`/api/v1/admin/businesses${query ? `?${query}` : ''}`, token),

  reviewBusinessVerification: (
    token: string,
    businessId: string,
    decision: 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED',
    reason: string,
    visibilityTier?: 'OWNER_PRIVATE' | 'INVESTOR_DISCLOSED' | 'PUBLIC',
  ) =>
    adminRequest<{ businessId: string; verificationStatus: string }>(
      `/api/v1/admin/businesses/${businessId}/verification/review`,
      token,
      { method: 'POST', body: JSON.stringify({ decision, reason, visibilityTier }) },
    ),

  suspendBusiness: (token: string, businessId: string, reason: string) =>
    adminRequest(`/api/v1/admin/businesses/${businessId}/suspend`, token, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  reactivateBusiness: (token: string, businessId: string, reason: string) =>
    adminRequest(`/api/v1/admin/businesses/${businessId}/reactivate`, token, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  listInvestors: (token: string, query = '') =>
    adminRequest<{
      investors: AdminInvestorRow[];
      pagination: { total: number; page: number; totalPages: number };
    }>(`/api/v1/admin/investors${query ? `?${query}` : ''}`, token),

  reviewInvestorKyc: (
    token: string,
    userId: string,
    decision: 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED',
    reason: string,
  ) =>
    adminRequest<{ investorUserId: string; kycStatus: string }>(
      `/api/v1/admin/investors/${userId}/verification/review`,
      token,
      { method: 'POST', body: JSON.stringify({ decision, reason }) },
    ),

  addInvestorComplianceFlag: (
    token: string,
    userId: string,
    flagType: string,
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
    note: string,
  ) =>
    adminRequest(`/api/v1/admin/investors/${userId}/compliance-flags`, token, {
      method: 'POST',
      body: JSON.stringify({ flagType, severity, note }),
    }),

  listOpportunities: (token: string, query = '') =>
    adminRequest<{ opportunities: AdminOpportunityRow[] }>(
      `/api/v1/admin/opportunities${query ? `?${query}` : ''}`,
      token,
    ),

  reviewOpportunity: (
    token: string,
    opportunityId: string,
    decision: 'PUBLISHED' | 'REJECTED' | 'CORRECTION_REQUIRED' | 'UNPUBLISHED',
    reason: string,
  ) =>
    adminRequest(`/api/v1/admin/opportunities/${opportunityId}/review`, token, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),

  listDocuments: (token: string) =>
    adminRequest<{
      businessDocuments: AdminBusinessDocumentRow[];
      agreements: Array<{ id: string; templateTitle: string; version: string; isActive: boolean }>;
    }>('/api/v1/admin/documents', token),

  reviewDocument: (
    token: string,
    documentId: string,
    status: 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED',
    comment: string,
  ) =>
    adminRequest(`/api/v1/admin/documents/business/${documentId}/review`, token, {
      method: 'POST',
      body: JSON.stringify({ status, comment }),
    }),

  downloadDocumentAudit: (token: string, documentId: string) =>
    adminRequest<{ fileName: string; authorizedStorageReference: string; auditLogged: boolean }>(
      `/api/v1/admin/documents/business/${documentId}/download`,
      token,
    ),

  listComplianceCases: (token: string) =>
    adminRequest<{ cases: AdminComplianceCaseRow[] }>('/api/v1/admin/compliance/cases', token),

  createComplianceCase: (
    token: string,
    payload: {
      caseType: string;
      severity: string;
      title: string;
      description: string;
    },
  ) =>
    adminRequest('/api/v1/admin/compliance/cases', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateComplianceCase: (
    token: string,
    caseId: string,
    payload: { status: string; note: string },
  ) =>
    adminRequest(`/api/v1/admin/compliance/cases/${caseId}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getAuditStream: (token: string, query = '') =>
    adminRequest<{
      adminActions: Array<{
        _id: string;
        action: string;
        adminRole: string;
        targetType: string;
        targetId: string;
        reason: string;
        createdAt: string;
      }>;
      documentAccesses: Array<{
        _id: string;
        documentScope: string;
        documentId: string;
        action: string;
        reviewerRole: string;
        createdAt: string;
      }>;
      immutableNotice: string;
    }>(`/api/v1/admin/compliance/audit-stream${query ? `?${query}` : ''}`, token),

  listSupportTickets: (token: string, query = '') =>
    adminRequest<{ tickets: AdminSupportTicketRow[] }>(
      `/api/v1/admin/support/tickets${query ? `?${query}` : ''}`,
      token,
    ),

  updateSupportTicket: (
    token: string,
    ticketId: string,
    payload: { status?: string; priority?: string; note: string },
  ) =>
    adminRequest(`/api/v1/admin/support/tickets/${ticketId}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  respondSupportTicket: (
    token: string,
    ticketId: string,
    visibility: 'USER_VISIBLE' | 'INTERNAL_NOTE',
    message: string,
  ) =>
    adminRequest(`/api/v1/admin/support/tickets/${ticketId}/responses`, token, {
      method: 'POST',
      body: JSON.stringify({ visibility, message }),
    }),

  getAnalytics: (token: string) =>
    adminRequest<AdminAnalyticsData>('/api/v1/admin/analytics', token),

  runAiAnalyst: (token: string, mode: string) =>
    adminRequest<AdminAiReportData>('/api/v1/admin/ai-analyst', token, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  getConfig: (token: string) =>
    adminRequest<{ config: PlatformConfigData }>('/api/v1/admin/config', token),

  updateConfig: (token: string, payload: Record<string, unknown>) =>
    adminRequest<{ config: PlatformConfigData }>('/api/v1/admin/config', token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
