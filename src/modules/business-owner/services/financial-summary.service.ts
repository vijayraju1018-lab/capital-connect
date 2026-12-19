import { NotFoundError } from '../../../core/errors';
import {
  BusinessFinancialSummaryContract,
  CurrencyCode,
} from '../../../core/types';
import { AccountType, SummaryGroupBy } from '../constants/financial.constants';
import {
  BusinessModel,
  FinancialAccountDocument,
  FinancialAccountModel,
  LedgerTransactionModel,
} from '../models';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { classifyProfitLossLine } from '../utils/financial-classification.util';
import { AssetSummaryDto, getAssetSummary } from './asset.service';
import { ExpenseSummaryDto, getExpenseSummary } from './expense.service';
import { LiabilitySummaryDto, getLiabilitySummary } from './liability.service';
import { RevenueSummaryDto, getRevenueSummary } from './revenue.service';

export interface TrialBalanceLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: 'debit' | 'credit';
  totalDebit: string;
  totalCredit: string;
  netBalance: string;
}

export interface TrialBalanceDto {
  businessId: string;
  currency: CurrencyCode;
  period: {
    fromDate: string | null;
    toDate: string | null;
  };
  accounts: TrialBalanceLineDto[];
  totalDebits: string;
  totalCredits: string;
  isBalanced: boolean;
}

function buildDateRangeFilter(fromDate?: Date, toDate?: Date): Record<string, Date> | undefined {
  if (!fromDate && !toDate) {
    return undefined;
  }

  return {
    ...(fromDate ? { $gte: fromDate } : {}),
    ...(toDate ? { $lte: toDate } : {}),
  };
}

export async function getTrialBalance(
  businessId: string,
  options: {
    currency: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<TrialBalanceDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const dateFilter = buildDateRangeFilter(options.fromDate, options.toDate);
  const txFilter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    status: { $in: ['posted', 'reversed'] },
  };
  if (dateFilter) {
    txFilter.transactionDate = dateFilter;
  }

  const [accounts, transactions] = await Promise.all([
    FinancialAccountModel.find({ businessId, currency: options.currency }).sort({ accountCode: 1 }),
    LedgerTransactionModel.find(txFilter).select('lines'),
  ]);

  const totalsByAccount = new Map<string, { debit: bigint; credit: bigint }>();
  for (const account of accounts) {
    totalsByAccount.set(account._id.toString(), { debit: 0n, credit: 0n });
  }

  let grandDebitMinor = 0n;
  let grandCreditMinor = 0n;

  for (const tx of transactions) {
    for (const line of tx.lines) {
      const amountMinor = decimal128ToMinorUnits(line.amount);
      const accountTotals = totalsByAccount.get(line.accountId.toString()) ?? {
        debit: 0n,
        credit: 0n,
      };

      if (line.side === 'debit') {
        accountTotals.debit += amountMinor;
        grandDebitMinor += amountMinor;
      } else {
        accountTotals.credit += amountMinor;
        grandCreditMinor += amountMinor;
      }

      totalsByAccount.set(line.accountId.toString(), accountTotals);
    }
  }

  const accountLines: TrialBalanceLineDto[] = accounts.map((account: FinancialAccountDocument) => {
    const totals = totalsByAccount.get(account._id.toString()) ?? { debit: 0n, credit: 0n };
    const netMinor =
      account.normalBalance === 'debit'
        ? totals.debit - totals.credit
        : totals.credit - totals.debit;

    return {
      accountId: account._id.toString(),
      accountCode: account.accountCode,
      accountName: account.name,
      accountType: account.accountType,
      normalBalance: account.normalBalance,
      totalDebit: minorUnitsToDecimalString(totals.debit),
      totalCredit: minorUnitsToDecimalString(totals.credit),
      netBalance: minorUnitsToDecimalString(netMinor),
    };
  });

  return {
    businessId,
    currency: options.currency,
    period: {
      fromDate: options.fromDate ? options.fromDate.toISOString() : null,
      toDate: options.toDate ? options.toDate.toISOString() : null,
    },
    accounts: accountLines,
    totalDebits: minorUnitsToDecimalString(grandDebitMinor),
    totalCredits: minorUnitsToDecimalString(grandCreditMinor),
    isBalanced: grandDebitMinor === grandCreditMinor,
  };
}

/**
 * Computes P&L strictly from revenue/expense accounts and Cash Flow strictly from cash/bank accounts.
 */
export async function getFinancialSummary(
  businessId: string,
  options: {
    currency: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<BusinessFinancialSummaryContract> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const periodDateFilter = buildDateRangeFilter(options.fromDate, options.toDate);
  const periodTxFilter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    status: { $in: ['posted', 'reversed'] },
  };
  if (periodDateFilter) {
    periodTxFilter.transactionDate = periodDateFilter;
  }

  const closingCashFilter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    status: { $in: ['posted', 'reversed'] },
    ...(options.toDate ? { transactionDate: { $lte: options.toDate } } : {}),
  };

  const [accounts, periodTransactions, closingTransactions] = await Promise.all([
    FinancialAccountModel.find({ businessId, currency: options.currency }).select(
      '_id accountType isCashEquivalent'
    ),
    LedgerTransactionModel.find(periodTxFilter).select('lines'),
    LedgerTransactionModel.find(closingCashFilter).select('lines'),
  ]);

  const cashAccountIds = new Set<string>(
    accounts.filter((acc) => acc.isCashEquivalent).map((acc) => acc._id.toString())
  );
  const accountMap = new Map(
    accounts.map((account) => [account._id.toString(), account] as const)
  );

  let totalRevenueMinor = 0n;
  let totalExpensesMinor = 0n;
  let cashInflowsMinor = 0n;
  let cashOutflowsMinor = 0n;
  let unclassifiedLineCount = 0;

  for (const tx of periodTransactions) {
    let transactionCashDeltaMinor = 0n;
    for (const line of tx.lines) {
      const amountMinor = decimal128ToMinorUnits(line.amount);
      const accountIdStr = line.accountId.toString();
      const classification = classifyProfitLossLine(line, accountMap);

      if (classification === 'unclassified') {
        unclassifiedLineCount += 1;
      } else if (classification === 'revenue') {
        totalRevenueMinor += line.side === 'credit' ? amountMinor : -amountMinor;
      } else if (classification === 'expense') {
        totalExpensesMinor += line.side === 'debit' ? amountMinor : -amountMinor;
      }

      if (cashAccountIds.has(accountIdStr)) {
        transactionCashDeltaMinor += line.side === 'debit' ? amountMinor : -amountMinor;
      }
    }
    if (transactionCashDeltaMinor > 0n) cashInflowsMinor += transactionCashDeltaMinor;
    else if (transactionCashDeltaMinor < 0n) cashOutflowsMinor += -transactionCashDeltaMinor;
  }

  let closingCashBalanceMinor = 0n;
  for (const tx of closingTransactions) {
    for (const line of tx.lines) {
      if (cashAccountIds.has(line.accountId.toString())) {
        const amountMinor = decimal128ToMinorUnits(line.amount);
        closingCashBalanceMinor += line.side === 'debit' ? amountMinor : -amountMinor;
      }
    }
  }

  const netProfitMinor = totalRevenueMinor - totalExpensesMinor;
  const netCashFlowMinor = cashInflowsMinor - cashOutflowsMinor;

  return {
    businessId,
    currency: options.currency,
    period: {
      fromDate: options.fromDate ? options.fromDate.toISOString() : null,
      toDate: options.toDate ? options.toDate.toISOString() : null,
    },
    profitAndLoss: {
      totalRevenue: minorUnitsToDecimalString(totalRevenueMinor),
      totalExpenses: minorUnitsToDecimalString(totalExpensesMinor),
      netProfit: minorUnitsToDecimalString(netProfitMinor),
    },
    cashFlow: {
      cashInflows: minorUnitsToDecimalString(cashInflowsMinor),
      cashOutflows: minorUnitsToDecimalString(cashOutflowsMinor),
      netCashFlow: minorUnitsToDecimalString(netCashFlowMinor),
      closingCashBalance: minorUnitsToDecimalString(closingCashBalanceMinor),
    },
    postedTransactionCount: periodTransactions.length,
    dataAvailability: {
      financialTotalsComplete: unclassifiedLineCount === 0,
      unclassifiedLineCount,
    },
  };
}

export interface FinancialOverviewDto {
  businessId: string;
  currency: CurrencyCode;
  groupBy: SummaryGroupBy;
  period: {
    fromDate: string | null;
    toDate: string | null;
  };
  profitAndLoss: BusinessFinancialSummaryContract['profitAndLoss'];
  cashFlow: BusinessFinancialSummaryContract['cashFlow'];
  dataAvailability: BusinessFinancialSummaryContract['dataAvailability'];
  balanceSheet: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    netWorth: string;
  };
  assetRegister: AssetSummaryDto & { registerNetWorth: string };
  liabilityRegister: LiabilitySummaryDto;
  revenueBreakdown: RevenueSummaryDto;
  expenseBreakdown: ExpenseSummaryDto;
}

/**
 * Computes a complete business financial overview keeping Profit, Cash Flow, Assets,
 * Liabilities, and Net Worth strictly separated and reconciled to the ledger.
 */
export async function getFinancialOverview(
  businessId: string,
  options: {
    currency: CurrencyCode;
    groupBy: SummaryGroupBy;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<FinancialOverviewDto> {
  const [summary, trialBalance, assetRegister, liabilityRegister, revenueBreakdown, expenseBreakdown] =
    await Promise.all([
      getFinancialSummary(businessId, {
        currency: options.currency,
        fromDate: options.fromDate,
        toDate: options.toDate,
      }),
      getTrialBalance(businessId, {
        currency: options.currency,
        toDate: options.toDate,
      }),
      getAssetSummary(businessId, { currency: options.currency }),
      getLiabilitySummary(businessId, { currency: options.currency }),
      getRevenueSummary(businessId, options),
      getExpenseSummary(businessId, options),
    ]);

  let totalAssetsMinor = 0n;
  let totalLiabilitiesMinor = 0n;
  let totalEquityMinor = 0n;

  for (const acc of trialBalance.accounts) {
    const netMinor = parseSignedMoneyToMinorUnits(acc.netBalance, { allowZero: true });
    if (acc.accountType === 'asset') {
      totalAssetsMinor += netMinor;
    } else if (acc.accountType === 'liability') {
      totalLiabilitiesMinor += netMinor;
    } else if (acc.accountType === 'equity') {
      totalEquityMinor += netMinor;
    }
  }

  const netWorthMinor = totalAssetsMinor - totalLiabilitiesMinor;
  const registerAssetsMinor = parseSignedMoneyToMinorUnits(assetRegister.totalBookValue, {
    allowZero: true,
  });
  const registerLiabilitiesMinor = parseSignedMoneyToMinorUnits(
    liabilityRegister.totalOutstandingPrincipal,
    { allowZero: true }
  );

  return {
    businessId,
    currency: options.currency,
    groupBy: options.groupBy,
    period: summary.period,
    profitAndLoss: summary.profitAndLoss,
    cashFlow: summary.cashFlow,
    dataAvailability: summary.dataAvailability,
    balanceSheet: {
      totalAssets: minorUnitsToDecimalString(totalAssetsMinor),
      totalLiabilities: minorUnitsToDecimalString(totalLiabilitiesMinor),
      totalEquity: minorUnitsToDecimalString(totalEquityMinor),
      netWorth: minorUnitsToDecimalString(netWorthMinor),
    },
    assetRegister: {
      ...assetRegister,
      registerNetWorth: minorUnitsToDecimalString(registerAssetsMinor - registerLiabilitiesMinor),
    },
    liabilityRegister,
    revenueBreakdown,
    expenseBreakdown,
  };
}
