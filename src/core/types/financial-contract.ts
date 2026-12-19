export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED'] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

/**
 * Read-only Profit & Loss summary contract (derived strictly from revenue & expense accounts).
 */
export interface ProfitAndLossSummaryContract {
  totalRevenue: string;
  totalExpenses: string;
  netProfit: string;
}

/**
 * Read-only Cash Flow summary contract (derived strictly from cash & bank equivalent accounts).
 */
export interface CashFlowSummaryContract {
  cashInflows: string;
  cashOutflows: string;
  netCashFlow: string;
  closingCashBalance: string;
}

/**
 * Shared read-only financial summary contract for cross-module integration (e.g., Investor Backend).
 */
export interface BusinessFinancialSummaryContract {
  businessId: string;
  currency: CurrencyCode;
  period: {
    fromDate: string | null;
    toDate: string | null;
  };
  profitAndLoss: ProfitAndLossSummaryContract;
  cashFlow: CashFlowSummaryContract;
  postedTransactionCount: number;
  dataAvailability: {
    financialTotalsComplete: boolean;
    unclassifiedLineCount: number;
  };
}
