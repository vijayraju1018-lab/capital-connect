import { ApiRequestError } from '../types/auth';
import { buildApiUrl } from './client';

async function marketFetch<T>(path: string, token: string, init?: RequestInit): Promise<T> {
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
        code: json.error?.code ?? 'VIRTUAL_MARKET_API_ERROR',
        message: json.error?.message ?? `Request failed (${res.status})`,
      },
    });
  }
  return json.data as T;
}

export interface VirtualWalletSummary {
  currency: 'INR';
  initialBalancePaise: number;
  cashBalancePaise: number;
  holdingsMarketValuePaise: number;
  holdingsCostBasisPaise: number;
  totalPortfolioValuePaise: number;
  unrealizedPnlPaise: number;
  realizedPnlPaise: number;
  totalPnlPaise: number;
  totalPnlPct: number;
}

export interface PaperHoldingItem {
  holdingId: string;
  businessId: string;
  businessName: string;
  tickerCode: string;
  sector: string;
  units: number;
  avgUnitCostPaise: number;
  currentUnitPricePaise: number;
  costBasisPaise: number;
  marketValuePaise: number;
  unrealizedPnlPaise: number;
  unrealizedPnlPct: number;
  simulationTag: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
}

export interface VirtualWalletResponse {
  simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
  isRealMoney: false;
  disclaimer: string;
  wallet: VirtualWalletSummary;
  holdings: PaperHoldingItem[];
}

export interface SimulatedMarketCompanyItem {
  businessId: string;
  businessName: string;
  tickerCode: string;
  industry: string;
  category: string;
  city: string;
  state: string;
  verificationStatus: string;
  revenue24mPaise: number;
  expenses24mPaise: number;
  netProfit24mPaise: number;
  profitMarginPct: number;
  recentMomentumPct: number;
  simulatedUnitPricePaise: number;
  simulatedBaselinePricePaise: number;
  simulatedChangePct: number;
  riskTier: 'LOW' | 'MODERATE' | 'ELEVATED';
  simulationTag: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
  pricingBasis: string;
}

export interface PaperOrderItem {
  id: string;
  businessId: string;
  businessName: string;
  tickerCode: string;
  side: 'BUY' | 'SELL';
  units: number;
  unitPricePaise: number;
  totalAmountPaise: number;
  realizedPnlPaise?: number;
  status: 'EXECUTED_SIMULATED';
  simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
  note?: string;
  createdAt: string;
}

export const virtualMarketApi = {
  getWallet: (token: string) => marketFetch<VirtualWalletResponse>('/api/v1/investor/market/wallet', token),

  listCompanies: (token: string) =>
    marketFetch<{
      simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
      isRealMoney: false;
      disclaimer: string;
      total: number;
      companies: SimulatedMarketCompanyItem[];
    }>('/api/v1/investor/market/companies', token),

  listOrders: (token: string, limit = 30) =>
    marketFetch<{
      simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
      isRealMoney: false;
      disclaimer: string;
      orders: PaperOrderItem[];
    }>(`/api/v1/investor/market/orders?limit=${limit}`, token),

  placeOrder: (
    token: string,
    payload: { businessId: string; side: 'BUY' | 'SELL'; units: number; note?: string },
  ) =>
    marketFetch<{
      simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
      isRealMoney: false;
      disclaimer: string;
      order: PaperOrderItem;
      cashBalancePaise: number;
      realizedPnlPaise: number;
      holdingUnitsRemaining: number;
    }>('/api/v1/investor/market/orders', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetWallet: (token: string) =>
    marketFetch<{
      simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT';
      isRealMoney: false;
      cashBalancePaise: number;
    }>('/api/v1/investor/market/wallet/reset', token, {
      method: 'POST',
    }),
};
