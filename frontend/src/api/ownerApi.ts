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
  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
  } & Partial<ApiErrorBody>;
  if (!res.ok) throw new ApiRequestError(res.status, payload);
  return payload.data as T;
}

export interface BusinessSummary {
  id: string;
  legalName: string;
  slug: string;
  categoryName: string;
  state: string;
  district: string;
  city: string;
  isIndustrial: boolean;
  status: string;
  visibilityTier: string;
}

export interface FinancialRecord {
  _id: string;
  kind: 'SALE' | 'INCOME' | 'PURCHASE' | 'EXPENSE';
  category: string;
  counterparty?: string;
  amountPaise: number;
  paidAmountPaise: number;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  paymentMode: string;
  bankReference?: string;
  occurredOn: string;
  financialYear: string;
}

export interface FinancialSummaryResponse {
  period: string;
  currency: 'INR';
  months: Array<{
    month: string;
    revenuePaise: number;
    cogsPaise: number;
    expensePaise: number;
    grossProfitPaise: number;
    netProfitPaise: number;
    cashInPaise: number;
    cashOutPaise: number;
    netCashFlowPaise: number;
  }>;
  totals: {
    revenuePaise: number;
    cogsPaise: number;
    expensePaise: number;
    grossProfitPaise: number;
    netProfitPaise: number;
    cashInPaise: number;
    cashOutPaise: number;
    netCashFlowPaise: number;
  };
  receivablesPaise: number;
  payablesPaise: number;
  formulaNotes: Record<string, string>;
}

export interface OperationsAnalyticsResponse {
  lowStock: Array<{
    materialCode: string;
    name: string;
    unit: string;
    closingQuantity: number;
    reorderLevel: number;
  }>;
  projectVariance: Array<{
    projectCode: string;
    name: string;
    status: string;
    budgetPaise: number;
    actualCostPaise: number;
    variancePaise: number;
    overBudget: boolean;
  }>;
  delayedMilestones: Array<{ title: string; dueDate: string; status: string }>;
  production: {
    total: number;
    byStatus: Record<string, number>;
    plannedQuantity: number;
    completedQuantity: number;
  };
}

export interface AiAnalysisResponse {
  deterministic: {
    facts: {
      periodLabel: string;
      currency: string;
      figuresInPaise: Record<string, number | string | null>;
      findings: string[];
      dataGaps: string[];
    };
    anomalies: Array<{ month: string; valuePaise: number; baselinePaise: number; ratio: number }>;
    formulaNotes: Record<string, string>;
  };
  ai: {
    available: boolean;
    narrative?: string;
    provider?: string;
    model?: string;
    reason?: string;
  };
  disclaimer: string;
}

export interface InventoryItem {
  _id: string;
  rawMaterialId: string;
  materialCode?: string;
  materialName?: string;
  unit: string;
  closingQuantity: number;
  reorderLevel: number;
  valuationPaise: number;
  isLowStock: boolean;
}

export interface InvestorInterestItem {
  id: string;
  interestType: string;
  proposedAmountPaise?: number;
  status: string;
  note?: string;
  createdAt: string;
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(rupees);
}

export const ownerApi = {
  listBusinesses: (token: string) =>
    req<{ businesses: BusinessSummary[] }>('/api/v1/businesses?limit=50', token),

  registerBusiness: (token: string, body: Record<string, unknown>) =>
    req<BusinessSummary>('/api/v1/businesses', token, { method: 'POST', body }),

  submitVerification: (token: string, businessId: string) =>
    req<{ verificationStatus: string }>(
      `/api/v1/businesses/${businessId}/verification/submit`,
      token,
      {
        method: 'POST',
      },
    ),

  updateBusinessProfile: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<{ profile: unknown }>(`/api/v1/businesses/${businessId}/profile`, token, {
      method: 'PATCH',
      body,
    }),

  listFinancialRecords: (token: string, businessId: string, query = '') =>
    req<{ records: FinancialRecord[] }>(
      `/api/v1/owner/${businessId}/finance/records${query}`,
      token,
    ),

  createFinancialRecord: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<{ record: FinancialRecord }>(`/api/v1/owner/${businessId}/finance/records`, token, {
      method: 'POST',
      body,
    }),

  recordPayment: (
    token: string,
    businessId: string,
    recordId: string,
    body: Record<string, unknown>,
  ) =>
    req<{ record: FinancialRecord }>(
      `/api/v1/owner/${businessId}/finance/records/${recordId}/payments`,
      token,
      { method: 'POST', body },
    ),

  getFinancialSummary: (token: string, businessId: string, fy?: string) =>
    req<FinancialSummaryResponse>(
      `/api/v1/owner/${businessId}/analytics/financial-summary${fy ? `?fy=${encodeURIComponent(fy)}` : ''}`,
      token,
    ),

  getOperationsAnalytics: (token: string, businessId: string) =>
    req<OperationsAnalyticsResponse>(`/api/v1/owner/${businessId}/analytics/operations`, token),

  runAiAnalysis: (token: string, businessId: string, fy?: string) =>
    req<AiAnalysisResponse>(`/api/v1/owner/${businessId}/ai/analysis`, token, {
      method: 'POST',
      body: fy ? { fy } : {},
    }),

  listInventory: (token: string, businessId: string) =>
    req<{ inventory: InventoryItem[] }>(`/api/v1/industrial/${businessId}/inventory`, token),

  createRawMaterial: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/industrial/${businessId}/raw-materials`, token, { method: 'POST', body }),

  listSuppliers: (token: string, businessId: string) =>
    req<{
      suppliers: Array<{ _id: string; supplierCode: string; name: string; district?: string }>;
    }>(`/api/v1/industrial/${businessId}/suppliers`, token),

  createSupplier: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/industrial/${businessId}/suppliers`, token, { method: 'POST', body }),

  listPurchaseOrders: (token: string, businessId: string) =>
    req<{
      purchaseOrders: Array<{
        _id: string;
        poNumber: string;
        status: string;
        totalAmountPaise: number;
      }>;
    }>(`/api/v1/industrial/${businessId}/purchase-orders`, token),

  createPurchaseOrder: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/industrial/${businessId}/purchase-orders`, token, {
      method: 'POST',
      body,
    }),

  approvePurchaseOrder: (token: string, businessId: string, poId: string) =>
    req<unknown>(`/api/v1/industrial/${businessId}/purchase-orders/${poId}/approve`, token, {
      method: 'POST',
    }),

  receivePurchaseOrder: (token: string, businessId: string, poId: string) =>
    req<unknown>(`/api/v1/industrial/${businessId}/purchase-orders/${poId}/receive`, token, {
      method: 'POST',
    }),

  listProjects: (token: string, businessId: string) =>
    req<{
      projects: Array<{
        _id: string;
        projectCode: string;
        name: string;
        status: string;
        budgetPaise: number;
        actualCostPaise: number;
        variancePaise: number;
      }>;
    }>(`/api/v1/industrial/${businessId}/projects`, token),

  createProject: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/industrial/${businessId}/projects`, token, { method: 'POST', body }),

  listWorkOrders: (token: string, businessId: string) =>
    req<{
      workOrders: Array<{
        _id: string;
        workOrderNumber: string;
        title: string;
        status: string;
        actualCostPaise: number;
      }>;
    }>(`/api/v1/industrial/${businessId}/work-orders`, token),

  listProductionOrders: (token: string, businessId: string) =>
    req<{
      productionOrders: Array<{
        _id: string;
        orderNumber: string;
        plannedQuantity: number;
        completedQuantity: number;
        unit: string;
        status: string;
      }>;
    }>(`/api/v1/industrial/${businessId}/production-orders`, token),

  listInvestorInterests: (token: string, businessId: string) =>
    req<{ interests: InvestorInterestItem[] }>(
      `/api/v1/owner/${businessId}/investor-interests`,
      token,
    ),

  replyToInterest: (token: string, businessId: string, interestId: string, body: string) =>
    req<unknown>(`/api/v1/owner/${businessId}/investor-interests/${interestId}/messages`, token, {
      method: 'POST',
      body: { body },
    }),

  upsertIndustrialProfile: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/industrial/${businessId}/profile`, token, { method: 'PUT', body }),
};
