import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  FinancialAccountModel,
  LedgerTransactionModel,
} from '../models';
import {
  FY_QUARTERS,
  FinancialYearQuarter,
  getFinancialYearForDate,
  getFinancialYearMonths,
  getFinancialYearQuarterForDate,
  parseFinancialYear,
} from '../utils/financial-year.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { classifyProfitLossLine } from '../utils/financial-classification.util';
import { getFinancialPeriodStatus } from './financial-period.service';
import { runFinancialReconciliation } from './financial-reconciliation.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from './financial-statements.service';

export interface DashboardPeriodSeriesPoint {
  period: string;
  revenue: string;
  expenses: string;
  netProfit: string;
  cashInflows: string;
  cashOutflows: string;
  netCashFlow: string;
  hasActivity: boolean;
}

export interface FinancialDashboardDto {
  businessId: string;
  currency: CurrencyCode;
  calculatedAt: string;
  selectedPeriod: {
    financialYear: string;
    startDate: string;
    endDate: string;
    periodStatus: 'open' | 'closed';
  };
  kpis: {
    totalRevenue: string;
    grossProfit: string | null;
    operatingProfit: string;
    netProfit: string;
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    netWorth: string;
    workingCapital: string;
    openingCashBalance: string;
    closingCashBalance: string;
    netCashChange: string;
  };
  monthlySeries: DashboardPeriodSeriesPoint[];
  quarterlySeries: DashboardPeriodSeriesPoint[];
  annualSummary: {
    profitAndLoss: Awaited<ReturnType<typeof getProfitAndLossStatement>>;
    balanceSheet: Awaited<ReturnType<typeof getBalanceSheetStatement>>;
    cashFlow: Awaited<ReturnType<typeof getCashFlowStatement>>;
  };
  reconciliationHealth: {
    status: 'reconciled' | 'discrepancies_found';
    discrepancyCount: number;
  };
  dataAvailability: {
    hasTransactions: boolean;
    financialTotalsComplete: boolean;
    grossProfitAvailable: boolean;
    unavailableFields: string[];
  };
}

/**
 * Generates structured monthly (Apr-Mar), quarterly (Q1-Q4), and annual financial dashboard data.
 */
export async function getFinancialDashboard(
  businessId: string,
  options: {
    financialYear?: string;
    currency: CurrencyCode;
  }
): Promise<FinancialDashboardDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const targetFy = options.financialYear
    ? parseFinancialYear(options.financialYear)
    : parseFinancialYear(getFinancialYearForDate(new Date()));

  const [pnl, balanceSheet, cashFlow, reconciliation, periodStatus, accounts, fyTransactions] =
    await Promise.all([
      getProfitAndLossStatement(businessId, {
        financialYear: targetFy.financialYear,
        currency: options.currency,
      }),
      getBalanceSheetStatement(businessId, {
        financialYear: targetFy.financialYear,
        currency: options.currency,
      }),
      getCashFlowStatement(businessId, {
        financialYear: targetFy.financialYear,
        currency: options.currency,
      }),
      runFinancialReconciliation(businessId, {
        financialYear: targetFy.financialYear,
        currency: options.currency,
      }),
      getFinancialPeriodStatus(businessId, targetFy.financialYear),
      FinancialAccountModel.find({ businessId, currency: options.currency }).select(
        '_id accountType isCashEquivalent'
      ),
      LedgerTransactionModel.find({
        businessId,
        currency: options.currency,
        status: { $in: ['posted', 'reversed'] },
        transactionDate: { $gte: targetFy.startDate, $lte: targetFy.endDate },
      }).select('transactionDate lines'),
    ]);

  const cashAccountIds = new Set<string>(
    accounts.filter((account) => account.isCashEquivalent).map((account) => account._id.toString())
  );
  const accountMap = new Map(
    accounts.map((account) => [account._id.toString(), account] as const)
  );

  const monthKeys = getFinancialYearMonths(targetFy.financialYear);
  const monthBuckets = new Map<
    string,
    { rev: bigint; exp: bigint; cashIn: bigint; cashOut: bigint; hasActivity: boolean }
  >();
  for (const key of monthKeys) {
    monthBuckets.set(key, { rev: 0n, exp: 0n, cashIn: 0n, cashOut: 0n, hasActivity: false });
  }

  const quarterBuckets = new Map<
    FinancialYearQuarter,
    { rev: bigint; exp: bigint; cashIn: bigint; cashOut: bigint; hasActivity: boolean }
  >();
  for (const q of FY_QUARTERS) {
    quarterBuckets.set(q, { rev: 0n, exp: 0n, cashIn: 0n, cashOut: 0n, hasActivity: false });
  }

  for (const tx of fyTransactions) {
    const d = tx.transactionDate;
    const monthKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const quarterKey = getFinancialYearQuarterForDate(d);

    const mBucket = monthBuckets.get(monthKey);
    const qBucket = quarterBuckets.get(quarterKey);

    if (mBucket) mBucket.hasActivity = true;
    if (qBucket) qBucket.hasActivity = true;

    let txCashDelta = 0n;
    for (const line of tx.lines) {
      const amt = decimal128ToMinorUnits(line.amount);
      const classification = classifyProfitLossLine(line, accountMap);
      if (classification === 'revenue') {
        const delta = line.side === 'credit' ? amt : -amt;
        if (mBucket) mBucket.rev += delta;
        if (qBucket) qBucket.rev += delta;
      } else if (classification === 'expense') {
        const delta = line.side === 'debit' ? amt : -amt;
        if (mBucket) mBucket.exp += delta;
        if (qBucket) qBucket.exp += delta;
      }

      if (cashAccountIds.has(line.accountId.toString())) {
        txCashDelta += line.side === 'debit' ? amt : -amt;
      }
    }

    if (txCashDelta > 0n) {
      if (mBucket) mBucket.cashIn += txCashDelta;
      if (qBucket) qBucket.cashIn += txCashDelta;
    } else if (txCashDelta < 0n) {
      if (mBucket) mBucket.cashOut += -txCashDelta;
      if (qBucket) qBucket.cashOut += -txCashDelta;
    }
  }

  const toSeriesPoint = (
    period: string,
    b: { rev: bigint; exp: bigint; cashIn: bigint; cashOut: bigint; hasActivity: boolean }
  ): DashboardPeriodSeriesPoint => ({
    period,
    revenue: minorUnitsToDecimalString(b.rev),
    expenses: minorUnitsToDecimalString(b.exp),
    netProfit: minorUnitsToDecimalString(b.rev - b.exp),
    cashInflows: minorUnitsToDecimalString(b.cashIn),
    cashOutflows: minorUnitsToDecimalString(b.cashOut),
    netCashFlow: minorUnitsToDecimalString(b.cashIn - b.cashOut),
    hasActivity: b.hasActivity,
  });

  return {
    businessId,
    currency: options.currency,
    calculatedAt: new Date().toISOString(),
    selectedPeriod: {
      financialYear: targetFy.financialYear,
      startDate: targetFy.startDate.toISOString(),
      endDate: targetFy.endDate.toISOString(),
      periodStatus: periodStatus.status,
    },
    kpis: {
      totalRevenue: pnl.totals.totalRevenue,
      grossProfit: pnl.totals.grossProfit,
      operatingProfit: pnl.totals.operatingProfit,
      netProfit: pnl.totals.netProfit,
      totalAssets: balanceSheet.assets.totalAssets,
      totalLiabilities: balanceSheet.liabilities.totalLiabilities,
      totalEquity: balanceSheet.equity.totalEquity,
      netWorth: balanceSheet.equity.totalEquity,
      workingCapital: minorUnitsToDecimalString(
        parseSignedMoneyToMinorUnits(balanceSheet.assets.currentAssets) -
          parseSignedMoneyToMinorUnits(balanceSheet.liabilities.currentLiabilities)
      ),
      openingCashBalance: cashFlow.openingCashBalance,
      closingCashBalance: cashFlow.closingCashBalance,
      netCashChange: cashFlow.netChangeInCash,
    },
    monthlySeries: monthKeys.map((k) => toSeriesPoint(k, monthBuckets.get(k)!)),
    quarterlySeries: FY_QUARTERS.map((q) =>
      toSeriesPoint(`${targetFy.financialYear}-${q}`, quarterBuckets.get(q)!)
    ),
    annualSummary: {
      profitAndLoss: pnl,
      balanceSheet,
      cashFlow,
    },
    reconciliationHealth: {
      status: reconciliation.status,
      discrepancyCount: reconciliation.discrepancies.length,
    },
    dataAvailability: pnl.dataAvailability,
  };
}
