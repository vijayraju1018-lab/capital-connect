import { CurrencyCode } from '../../../core/types';
import { BiReportingPeriodDto } from '../utils/chart-response.util';

export type FinancialRiskMetricAvailability = 'actual' | 'estimated' | 'missing';
export type FinancialRiskMetricBasis =
  | 'period_flow'
  | 'period_end_balance'
  | 'current_snapshot'
  | 'comparison';

export interface FinancialRiskMetric {
  value: string | null;
  availability: FinancialRiskMetricAvailability;
  basis: FinancialRiskMetricBasis;
  sourceCollections: string[];
  sourceRecordCount: number | null;
  calculationMethod: string;
  missingReason?: string;
}

export interface FinancialRiskDataSource {
  collection: string;
  recordCount: number | null;
  period: { fromDate: string | null; toDate: string };
  observationDate: string | null;
}

export interface FinancialRiskAssessmentRequest {
  businessId: string;
  reportingPeriod: BiReportingPeriodDto;
  financialYear: string;
  currency: CurrencyCode;
  metrics: {
    revenueGrowthPercent: FinancialRiskMetric;
    totalRevenue: FinancialRiskMetric;
    totalExpenses: FinancialRiskMetric;
    grossProfit: FinancialRiskMetric;
    operatingProfit: FinancialRiskMetric;
    netProfit: FinancialRiskMetric;
    grossProfitMarginPercent: FinancialRiskMetric;
    operatingProfitMarginPercent: FinancialRiskMetric;
    netProfitMarginPercent: FinancialRiskMetric;
    netProfitGrowthPercent: FinancialRiskMetric;
    expenseGrowthPercent: FinancialRiskMetric;
    activeLoanPrincipalOutstanding: FinancialRiskMetric;
    supplierPayablesOutstanding: FinancialRiskMetric;
    paidExpenseTotal: FinancialRiskMetric;
    pendingExpenseTotal: FinancialRiskMetric;
    overdueExpenseTotal: FinancialRiskMetric;
    cashInflows: FinancialRiskMetric;
    cashOutflows: FinancialRiskMetric;
    netCashFlow: FinancialRiskMetric;
    openingCashBalance: FinancialRiskMetric;
    closingCashBalance: FinancialRiskMetric;
    workingCapital: FinancialRiskMetric;
    totalObligationsTracked: FinancialRiskMetric;
  };
  completeness: {
    hasLedgerActivity: boolean;
    hasCashActivity: boolean;
    currentPeriodTotalsComplete: boolean;
    comparisonPeriodTotalsComplete: boolean;
    missingMetrics: string[];
    unavailableMetrics: string[];
  };
  financialStatementConsistency: {
    available: boolean;
    status: 'reconciled' | 'discrepancies_found' | null;
    discrepancyCount: number | null;
    sourcePeriod: { fromDate: string; toDate: string };
    missingReason?: string;
  };
  dataSources: FinancialRiskDataSource[];
}

export interface NormalizedCentralRiskAssessment {
  score: number;
  category: string;
  topReasons: [string, string, string];
  redFlags: string[];
  modelVersion: string;
}

/**
 * Internal adapter boundary. Implementations must map the agreed central-service
 * contract to this normalized shape; this interface does not define HTTP details.
 */
export interface CentralRiskAssessmentAdapter {
  assessFinancialRisk(
    request: FinancialRiskAssessmentRequest
  ): Promise<unknown>;
}
