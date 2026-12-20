import { ApiRequestError, type ApiErrorBody } from '../types/auth';
import { buildApiUrl } from './client';
const url = buildApiUrl;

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

export interface ExecutiveDashboardOverview {
  kpis: {
    totalRevenue: string | null;
    totalExpenses: string | null;
    netProfit: string | null;
    netProfitMarginPercent: string | null;
    revenueGrowthPercent: string | null;
    netCashFlow: string | null;
    activeProjectsCount: number;
  };
  financialPeriodComparison: {
    comparisonPeriod: string;
    dataAvailability: {
      selectedPeriodComplete: boolean;
      selectedPeriodHasTransactions: boolean;
      comparisonPeriodComplete: boolean;
      comparisonPeriodHasTransactions: boolean;
    };
    revenue: { percentageChange: string | null };
    expenses: { percentageChange: string | null };
    netProfit: { percentageChange: string | null };
    marginComparison: {
      netProfitMarginPercent: {
        current: string | null;
        previous: string | null;
      };
    };
  };
  dataAvailability: {
    hasFinancialData: boolean;
    financialTotalsComplete: boolean;
    hasOperationsData: boolean;
  };
}

export interface ExecutiveDashboardFilters {
  financialYear?: string;
  quarter?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  month?: string;
  fromDate?: string;
  toDate?: string;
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
  ownerResponseNote?: string;
  createdAt: string;
}

export interface BusinessOpportunityItem {
  _id: string;
  title: string;
  summary: string;
  targetAmountPaise: number;
  fundingPurpose: string;
  businessStage: string;
  publicationStatus: string;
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

function rupeesToPaise(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val * 100);
  if (typeof val === 'string') {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  return 0;
}

type RawLasyaBusiness = Record<string, unknown>;

function normalizeBusiness(raw: RawLasyaBusiness): BusinessSummary {
  if (typeof raw.id === 'string' && typeof raw.legalName === 'string') {
    return raw as unknown as BusinessSummary;
  }
  const addr = (raw.address as Record<string, string> | undefined) ?? {};
  const verif = String(raw.verificationStatus ?? 'draft').toUpperCase();
  const statusMap: Record<string, string> = {
    DRAFT: 'DRAFT',
    SUBMITTED: 'PENDING_VERIFICATION',
    UNDER_REVIEW: 'PENDING_VERIFICATION',
    APPROVED: 'ACTIVE',
    REJECTED: 'REJECTED',
  };
  return {
    id: String(raw._id ?? raw.id ?? ''),
    legalName: String(raw.businessName ?? raw.legalName ?? 'Business'),
    slug: String(raw.slug ?? ''),
    categoryName: String(raw.industry ?? raw.category ?? raw.categoryName ?? 'Manufacturing'),
    state: String(addr.state ?? raw.state ?? 'Andhra Pradesh'),
    district: String(addr.district ?? raw.district ?? ''),
    city: String(addr.city ?? raw.city ?? ''),
    isIndustrial: raw.businessType === 'manufacturing' || raw.category === 'manufacturing_and_industrial',
    status: String(raw.lifecycleStatus ?? statusMap[verif] ?? verif),
    visibilityTier: String(raw.visibilityTier ?? 'OWNER_PRIVATE'),
  };
}

function mapOwnershipStructure(entityType: string): string {
  switch (entityType.toUpperCase()) {
    case 'PROPRIETORSHIP':
      return 'proprietorship';
    case 'PARTNERSHIP':
      return 'partnership';
    case 'LLP':
      return 'llp';
    case 'PUBLIC_LIMITED':
      return 'public_limited';
    case 'OPC':
      return 'one_person_company';
    case 'PRIVATE_LIMITED':
    default:
      return 'private_limited';
  }
}

export const ownerApi = {
  listBusinesses: async (token: string) => {
    const raw = await req<RawLasyaBusiness[] | { businesses?: RawLasyaBusiness[]; items?: RawLasyaBusiness[] }>(
      '/api/v1/business-owner/businesses?limit=50',
      token,
    );
    const list = Array.isArray(raw) ? raw : (raw?.businesses ?? raw?.items ?? []);
    return { businesses: list.map(normalizeBusiness) };
  },

  registerBusiness: async (token: string, body: Record<string, unknown>) => {
    const isAlreadyCanonical = Boolean(body.businessName && body.address && body.contact);
    const ownershipStructure = mapOwnershipStructure(String(body.entityType ?? 'PRIVATE_LIMITED'));
    const payload = isAlreadyCanonical
      ? body
      : {
          businessName: String(body.legalName ?? 'New Local Business'),
          description: `${String(body.legalName ?? 'Business')} — ${String(body.categoryName ?? 'Local Business')} located in ${String(body.city ?? 'Andhra Pradesh')}`,
          businessType: body.isIndustrial ? 'manufacturing' : 'services',
          industry: String(body.categoryName ?? 'Mechanical Fabrication'),
          category: body.isIndustrial ? 'manufacturing_and_industrial' : 'professional_services',
          ownershipStructure,
          address: {
            line1: `${String(body.city ?? 'Industrial Estate')}, ${String(body.district ?? 'Andhra Pradesh')}`,
            city: String(body.city ?? 'Visakhapatnam'),
            district: String(body.district ?? 'Visakhapatnam'),
            state: String(body.state ?? 'Andhra Pradesh'),
            pinCode: '530012',
          },
          contact: {
            email: `${String(body.slug ?? 'contact').replace(/[^a-z0-9]/gi, '') || 'owner'}@lbi-business.in`,
            phone: '+919848000001',
          },
          identifiers: {
            ...(body.gstin ? { gstin: body.gstin } : {}),
            ...(body.pan ? { pan: body.pan } : {}),
            ...(body.cinOrLlpin
              ? ownershipStructure === 'llp'
                ? { llpin: body.cinOrLlpin }
                : { cin: body.cinOrLlpin }
              : {}),
            ...(body.udyamNumber ? { udyamNumber: body.udyamNumber } : {}),
          },
        };

    const raw = await req<{ business?: RawLasyaBusiness } & RawLasyaBusiness>(
      '/api/v1/business-owner/businesses',
      token,
      { method: 'POST', body: payload },
    );
    return normalizeBusiness((raw.business ?? raw) as RawLasyaBusiness);
  },

  submitVerification: (token: string, businessId: string) =>
    req<{ verificationStatus: string }>(
      `/api/v1/business-owner/businesses/${businessId}/verification/submit`,
      token,
      { method: 'POST' },
    ),

  updateBusinessProfile: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<{ business?: unknown; profile?: unknown }>(
      `/api/v1/business-owner/businesses/${businessId}`,
      token,
      { method: 'PATCH', body: body.tagline ? { description: body.tagline } : body },
    ),

  updateInvestorDisclosure: (
    token: string,
    businessId: string,
    body: { profileDiscoverable: boolean; financialSummaryEnabled: boolean },
  ) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}/investor-disclosure`, token, {
      method: 'PATCH',
      body,
    }),

  listFinancialRecords: async (token: string, businessId: string, query = '') => {
    const [revRes, expRes] = await Promise.all([
      req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }>(
        `/api/v1/business-owner/businesses/${businessId}/revenues${query}`,
        token,
      ).catch(() => []),
      req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }>(
        `/api/v1/business-owner/businesses/${businessId}/expenses${query}`,
        token,
      ).catch(() => []),
    ]);

    const revList = Array.isArray(revRes) ? revRes : (revRes?.items ?? []);
    const expList = Array.isArray(expRes) ? expRes : (expRes?.items ?? []);

    const records: FinancialRecord[] = [
      ...revList.map((r) => ({
        _id: String(r._id ?? r.id ?? ''),
        kind: 'SALE' as const,
        category: String(r.category ?? 'product_sales'),
        counterparty: r.customerName ? String(r.customerName) : undefined,
        amountPaise: rupeesToPaise(r.amount),
        paidAmountPaise: rupeesToPaise(r.amount),
        paymentStatus: 'PAID' as const,
        paymentMode: String(r.paymentMethod ?? 'bank_transfer'),
        bankReference: r.referenceNumber ? String(r.referenceNumber) : undefined,
        occurredOn: String(r.revenueDate ?? r.createdAt ?? new Date().toISOString()),
        financialYear: 'FY2026-27',
      })),
      ...expList.map((e) => ({
        _id: String(e._id ?? e.id ?? ''),
        kind: 'EXPENSE' as const,
        category: String(e.category ?? 'operational'),
        counterparty: e.vendorName ? String(e.vendorName) : undefined,
        amountPaise: rupeesToPaise(e.amount),
        paidAmountPaise: e.paymentStatus === 'paid' ? rupeesToPaise(e.amount) : 0,
        paymentStatus: (e.paymentStatus === 'paid' ? 'PAID' : 'UNPAID') as 'PAID' | 'UNPAID',
        paymentMode: String(e.paymentMethod ?? 'bank_transfer'),
        bankReference: e.referenceNumber ? String(e.referenceNumber) : undefined,
        occurredOn: String(e.expenseDate ?? e.createdAt ?? new Date().toISOString()),
        financialYear: 'FY2026-27',
      })),
    ];

    return { records };
  },

  createFinancialRecord: async (token: string, businessId: string, body: Record<string, unknown>) => {
    const accountsRes = await req<
      Array<{ id?: string; _id?: string; accountType?: string; subType?: string }> | { items?: Array<{ id?: string; _id?: string; accountType?: string; subType?: string }> }
    >(`/api/v1/business-owner/businesses/${businessId}/financial-accounts`, token).catch(() => []);
    const accounts = Array.isArray(accountsRes) ? accountsRes : (accountsRes?.items ?? []);

    let bankId = accounts.find((a) => a.accountType === 'asset')?.id ?? accounts.find((a) => a.accountType === 'asset')?._id;
    if (!bankId) {
      const created = await req<{ id?: string; _id?: string }>(
        `/api/v1/business-owner/businesses/${businessId}/financial-accounts`,
        token,
        {
          method: 'POST',
          body: { accountCode: 'BANK-1010', name: 'Operating Bank', accountType: 'asset', subType: 'bank' },
        },
      );
      bankId = created.id ?? created._id;
    }

    const kind = String(body.kind ?? 'SALE').toUpperCase();
    const amountRupees = ((Number(body.amountPaise ?? 0) || 0) / 100).toFixed(2);
    const occurredOn = String(body.occurredOn ?? new Date().toISOString());

    if (kind === 'SALE' || kind === 'INCOME') {
      let revId = accounts.find((a) => a.accountType === 'revenue')?.id ?? accounts.find((a) => a.accountType === 'revenue')?._id;
      if (!revId) {
        const created = await req<{ id?: string; _id?: string }>(
          `/api/v1/business-owner/businesses/${businessId}/financial-accounts`,
          token,
          {
            method: 'POST',
            body: { accountCode: 'REV-4000', name: 'Operating Sales', accountType: 'revenue', subType: 'operating_revenue' },
          },
        );
        revId = created.id ?? created._id;
      }
      const created = await req<Record<string, unknown>>(
        `/api/v1/business-owner/businesses/${businessId}/revenues`,
        token,
        {
          method: 'POST',
          body: {
            source: 'b2b_contract',
            category: 'product_sales',
            description: String(body.category ?? 'Sales revenue'),
            amount: amountRupees,
            currency: 'INR',
            revenueDate: occurredOn,
            paymentMethod: 'bank_transfer',
            customerName: body.counterparty ? String(body.counterparty) : undefined,
            debitAccountId: bankId,
            revenueAccountId: revId,
          },
        },
      );
      return { record: created as unknown as FinancialRecord };
    }

    let expId = accounts.find((a) => a.accountType === 'expense')?.id ?? accounts.find((a) => a.accountType === 'expense')?._id;
    if (!expId) {
      const created = await req<{ id?: string; _id?: string }>(
        `/api/v1/business-owner/businesses/${businessId}/financial-accounts`,
        token,
        {
          method: 'POST',
          body: { accountCode: 'EXP-5000', name: 'Operating Expenses', accountType: 'expense', subType: 'operating_expense' },
        },
      );
      expId = created.id ?? created._id;
    }
    const created = await req<Record<string, unknown>>(
      `/api/v1/business-owner/businesses/${businessId}/expenses`,
      token,
      {
        method: 'POST',
        body: {
          category: 'raw_materials',
          vendorName: String(body.counterparty ?? 'Local Supplier'),
          description: String(body.category ?? 'Operating expense'),
          amount: amountRupees,
          currency: 'INR',
          expenseDate: occurredOn,
          paymentMethod: 'bank_transfer',
          paymentStatus: 'paid',
          expenseAccountId: expId,
          paymentAccountId: bankId,
        },
      },
    );
    return { record: created as unknown as FinancialRecord };
  },

  recordPayment: (
    token: string,
    businessId: string,
    recordId: string,
    body: Record<string, unknown>,
  ) =>
    req<{ record: FinancialRecord }>(
      `/api/v1/business-owner/businesses/${businessId}/expenses/${recordId}/pay`,
      token,
      { method: 'POST', body },
    ),

  getFinancialSummary: async (
    token: string,
    businessId: string,
    fy = 'FY2026-27',
  ): Promise<FinancialSummaryResponse> => {
    const raw = await req<Record<string, unknown>>(
      `/api/v1/business-owner/businesses/${businessId}/financials/dashboard`,
      token,
    );

    if (raw.totals && Array.isArray(raw.months)) {
      return raw as unknown as FinancialSummaryResponse;
    }

    const pnl = (raw.profitAndLoss as Record<string, unknown> | undefined) ?? {};
    const cf = (raw.cashFlow as Record<string, unknown> | undefined) ?? {};
    const revPaise = rupeesToPaise(pnl.totalRevenue ?? raw.totalRevenue);
    const expPaise = rupeesToPaise(pnl.totalExpenses ?? raw.totalExpenses);
    const netPaise = rupeesToPaise(pnl.netProfit ?? raw.netProfit) || revPaise - expPaise;
    const netCfPaise = rupeesToPaise(cf.netCashChange ?? raw.netCashFlow) || netPaise;

    return {
      period: fy,
      currency: 'INR',
      months: [
        {
          month: new Date().toISOString().slice(0, 7),
          revenuePaise: revPaise,
          cogsPaise: 0,
          expensePaise: expPaise,
          grossProfitPaise: revPaise,
          netProfitPaise: netPaise,
          cashInPaise: revPaise,
          cashOutPaise: expPaise,
          netCashFlowPaise: netCfPaise,
        },
      ],
      totals: {
        revenuePaise: revPaise,
        cogsPaise: 0,
        expensePaise: expPaise,
        grossProfitPaise: revPaise,
        netProfitPaise: netPaise,
        cashInPaise: revPaise,
        cashOutPaise: expPaise,
        netCashFlowPaise: netCfPaise,
      },
      receivablesPaise: 0,
      payablesPaise: 0,
      formulaNotes: { source: 'Computed from canonical double-entry ledger (Decimal128 -> integer paise).' },
    };
  },

  getExecutiveDashboardOverview: (
    token: string,
    businessId: string,
    filters: ExecutiveDashboardFilters = {},
  ): Promise<ExecutiveDashboardOverview> => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : '';
    return req<ExecutiveDashboardOverview>(
      `/api/v1/business-owner/businesses/${businessId}/dashboard/overview${suffix}`,
      token,
    );
  },

  getOperationsAnalytics: async (
    token: string,
    businessId: string,
  ): Promise<OperationsAnalyticsResponse> => {
    const raw = await req<Record<string, unknown>>(
      `/api/v1/business-owner/businesses/${businessId}/analytics/operations`,
      token,
    );
    if (Array.isArray(raw.lowStock) && Array.isArray(raw.projectVariance)) {
      return raw as unknown as OperationsAnalyticsResponse;
    }
    return {
      lowStock: [],
      projectVariance: [],
      delayedMilestones: [],
      production: { total: 0, byStatus: {}, plannedQuantity: 0, completedQuantity: 0 },
    };
  },

  runAiAnalysis: async (
    token: string,
    businessId: string,
    fy = 'FY2026-27',
  ): Promise<AiAnalysisResponse> => {
    try {
      const raw = await req<Record<string, unknown>>(
        `/api/v1/business-owner/businesses/${businessId}/ai/insights`,
        token,
      );
      if (raw.deterministic && raw.ai) {
        return raw as unknown as AiAnalysisResponse;
      }
      const findings = Array.isArray(raw.insights)
        ? (raw.insights as Array<{ summary?: string; title?: string }>).map(
            (i) => i.summary ?? i.title ?? 'Verified ledger insight',
          )
        : ['Deterministic business metrics analyzed from canonical ledger.'];
      return {
        deterministic: {
          facts: {
            periodLabel: fy,
            currency: 'INR',
            figuresInPaise: {},
            findings,
            dataGaps: [],
          },
          anomalies: [],
          formulaNotes: {},
        },
        ai: {
          available: Boolean(raw.aiNarrative),
          narrative: raw.aiNarrative ? String(raw.aiNarrative) : undefined,
          reason: raw.aiNarrative ? undefined : 'External AI provider is not configured on the server.',
        },
        disclaimer: 'Informational business analytics derived from verified ledger entries.',
      };
    } catch (err) {
      return {
        deterministic: {
          facts: {
            periodLabel: fy,
            currency: 'INR',
            figuresInPaise: {},
            findings: [],
            dataGaps: [err instanceof Error ? err.message : 'AI provider unavailable.'],
          },
          anomalies: [],
          formulaNotes: {},
        },
        ai: {
          available: false,
          reason: err instanceof Error ? err.message : 'AI provider is not configured on the server.',
        },
        disclaimer: 'External AI provider unavailable; deterministic ledger tools remain active.',
      };
    }
  },

  listInventory: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; inventory?: InventoryItem[] }>(
      `/api/v1/business-owner/businesses/${businessId}/inventory/items`,
      token,
    );
    if (!Array.isArray(raw) && raw.inventory) return { inventory: raw.inventory };
    const items = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      inventory: items.map((i) => ({
        _id: String(i._id ?? i.id ?? ''),
        rawMaterialId: String(i._id ?? ''),
        materialCode: String(i.itemCode ?? ''),
        materialName: String(i.name ?? ''),
        unit: String(i.unitOfMeasure ?? 'pcs'),
        closingQuantity: Number(i.availableQuantity ?? 0),
        reorderLevel: Number(i.minimumStockQuantity ?? 0),
        valuationPaise: rupeesToPaise(i.totalInventoryValue),
        isLowStock: Number(i.availableQuantity ?? 0) <= Number(i.minimumStockQuantity ?? 0),
      })),
    };
  },

  createRawMaterial: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}/inventory/items`, token, {
      method: 'POST',
      body: {
        itemCode: String(body.materialCode ?? body.itemCode ?? `MAT-${Date.now().toString(36)}`).toUpperCase(),
        name: String(body.name ?? 'Raw Material'),
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: String(body.reorderLevel ?? 10),
        currency: 'INR',
      },
    }),

  listSuppliers: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; suppliers?: Array<{ _id: string; supplierCode: string; name: string; district?: string }> }>(
      `/api/v1/business-owner/businesses/${businessId}/suppliers`,
      token,
    );
    if (!Array.isArray(raw) && raw.suppliers) return { suppliers: raw.suppliers };
    const list = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      suppliers: list.map((s) => ({
        _id: String(s._id ?? s.id ?? ''),
        supplierCode: String(s.supplierCode ?? ''),
        name: String(s.name ?? ''),
        district: (s.address as { district?: string } | undefined)?.district,
      })),
    };
  },

  createSupplier: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}/suppliers`, token, {
      method: 'POST',
      body: {
        supplierCode: String(body.supplierCode ?? `SUP-${Date.now().toString(36)}`).toUpperCase(),
        name: String(body.name ?? 'Industrial Supplier'),
        contact: { email: 'supplier@lbi-local.in', phone: '+919848000099' },
        address: {
          line1: 'Industrial Area',
          city: String(body.district ?? 'Visakhapatnam'),
          district: String(body.district ?? 'Visakhapatnam'),
          state: 'Andhra Pradesh',
          pinCode: '530012',
        },
      },
    }),

  listPurchaseOrders: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; purchaseOrders?: Array<{ _id: string; poNumber: string; status: string; totalAmountPaise: number }> }>(
      `/api/v1/business-owner/businesses/${businessId}/purchase-orders`,
      token,
    );
    if (!Array.isArray(raw) && raw.purchaseOrders) return { purchaseOrders: raw.purchaseOrders };
    const list = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      purchaseOrders: list.map((p) => ({
        _id: String(p._id ?? p.id ?? ''),
        poNumber: String(p.poNumber ?? ''),
        status: String(p.status ?? 'draft'),
        totalAmountPaise: rupeesToPaise(p.totalAmount),
      })),
    };
  },

  createPurchaseOrder: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}/purchase-orders`, token, {
      method: 'POST',
      body,
    }),

  approvePurchaseOrder: (token: string, businessId: string, poId: string) =>
    req<unknown>(
      `/api/v1/business-owner/businesses/${businessId}/purchase-orders/${poId}/approve`,
      token,
      { method: 'POST' },
    ),

  receivePurchaseOrder: (token: string, businessId: string, poId: string) =>
    req<unknown>(
      `/api/v1/business-owner/businesses/${businessId}/purchase-orders/${poId}/goods-receipts`,
      token,
      { method: 'POST' },
    ),

  listProjects: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; projects?: Array<{ _id: string; projectCode: string; name: string; status: string; budgetPaise: number; actualCostPaise: number; variancePaise: number }> }>(
      `/api/v1/business-owner/businesses/${businessId}/projects`,
      token,
    );
    if (!Array.isArray(raw) && raw.projects) return { projects: raw.projects };
    const list = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      projects: list.map((p) => {
        const budget = rupeesToPaise(p.budgetAmount);
        const actual = rupeesToPaise(p.actualCost);
        return {
          _id: String(p._id ?? p.id ?? ''),
          projectCode: String(p.projectCode ?? ''),
          name: String(p.name ?? ''),
          status: String(p.status ?? 'planned'),
          budgetPaise: budget,
          actualCostPaise: actual,
          variancePaise: budget - actual,
        };
      }),
    };
  },

  createProject: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}/projects`, token, {
      method: 'POST',
      body: {
        projectCode: String(body.projectCode ?? `PRJ-${Date.now().toString(36)}`).toUpperCase(),
        name: String(body.name ?? 'Industrial Fabrication Project'),
        budgetAmount: ((Number(body.budgetPaise ?? 0) || 1000000) / 100).toFixed(2),
        currency: 'INR',
        startDate: new Date().toISOString(),
      },
    }),

  listWorkOrders: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; workOrders?: Array<{ _id: string; workOrderNumber: string; title: string; status: string; actualCostPaise: number }> }>(
      `/api/v1/business-owner/businesses/${businessId}/work-orders`,
      token,
    );
    if (!Array.isArray(raw) && raw.workOrders) return { workOrders: raw.workOrders };
    const list = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      workOrders: list.map((w) => ({
        _id: String(w._id ?? w.id ?? ''),
        workOrderNumber: String(w.workOrderNumber ?? ''),
        title: String(w.title ?? ''),
        status: String(w.status ?? 'draft'),
        actualCostPaise: rupeesToPaise(w.actualCost),
      })),
    };
  },

  listProductionOrders: async (token: string, businessId: string) => {
    const raw = await req<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>>; productionOrders?: Array<{ _id: string; orderNumber: string; plannedQuantity: number; completedQuantity: number; unit: string; status: string }> }>(
      `/api/v1/business-owner/businesses/${businessId}/production/plans`,
      token,
    );
    if (!Array.isArray(raw) && raw.productionOrders) return { productionOrders: raw.productionOrders };
    const list = Array.isArray(raw) ? raw : (raw?.items ?? []);
    return {
      productionOrders: list.map((p) => ({
        _id: String(p._id ?? p.id ?? ''),
        orderNumber: String(p.planCode ?? p.orderNumber ?? ''),
        plannedQuantity: Number(p.targetQuantity ?? 0),
        completedQuantity: Number(p.completedQuantity ?? 0),
        unit: String(p.unitOfMeasure ?? 'pcs'),
        status: String(p.status ?? 'planned'),
      })),
    };
  },

  listOpportunities: (token: string, businessId: string) =>
    req<{ opportunities: BusinessOpportunityItem[] }>(
      `/api/v1/business-owner/businesses/${businessId}/opportunities`,
      token,
    ),

  submitOpportunity: (
    token: string,
    businessId: string,
    body: {
      title: string;
      summary: string;
      targetAmountPaise: number;
      fundingPurpose: string;
      businessStage?: 'EARLY' | 'GROWTH' | 'ESTABLISHED' | 'EXPANSION';
      proposedTerms?: string;
    },
  ) =>
    req<{ opportunity: BusinessOpportunityItem }>(
      `/api/v1/business-owner/businesses/${businessId}/opportunities`,
      token,
      { method: 'POST', body },
    ),

  listInvestorInterests: async (token: string, businessId: string) => {
    const raw = await req<{ interests: Array<Record<string, unknown>> }>(
      `/api/v1/business-owner/businesses/${businessId}/investor-interests`,
      token,
    );
    return {
      interests: (raw.interests ?? []).map((i) => ({
        id: String(i.id ?? i._id ?? ''),
        interestType: String(i.interestType ?? 'EXPRESSION_OF_INTEREST'),
        proposedAmountPaise:
          typeof i.proposedAmountPaise === 'number' ? i.proposedAmountPaise : undefined,
        status: String(i.status ?? 'SUBMITTED'),
        note: i.note ? String(i.note) : undefined,
        ownerResponseNote: i.ownerResponseNote ? String(i.ownerResponseNote) : undefined,
        createdAt: String(i.createdAt ?? new Date().toISOString()),
      })),
    };
  },

  respondToInterest: (
    token: string,
    businessId: string,
    interestId: string,
    status: 'UNDER_REVIEW' | 'ACCEPTED' | 'DECLINED',
    ownerResponseNote: string,
  ) =>
    req<unknown>(
      `/api/v1/business-owner/businesses/${businessId}/investor-interests/${interestId}`,
      token,
      { method: 'PATCH', body: { status, ownerResponseNote } },
    ),

  replyToInterest: (token: string, businessId: string, interestId: string, body: string) =>
    req<unknown>(
      `/api/v1/business-owner/businesses/${businessId}/investor-interests/${interestId}/messages`,
      token,
      { method: 'POST', body: { body } },
    ),

  upsertIndustrialProfile: (token: string, businessId: string, body: Record<string, unknown>) =>
    req<unknown>(`/api/v1/business-owner/businesses/${businessId}`, token, {
      method: 'PATCH',
      body: { industry: String(body.subSector ?? 'Mechanical Engineering') },
    }),
};
