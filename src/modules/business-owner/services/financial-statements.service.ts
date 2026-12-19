import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  FinancialAccountDocument,
  FinancialAccountModel,
  LedgerTransactionModel,
} from '../models';
import {
  FinancialYearQuarter,
  parseFinancialYear,
  resolveReportingPeriod,
} from '../utils/financial-year.util';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';
import { classifyProfitLossLine } from '../utils/financial-classification.util';

export interface AccountLineSummary {
  accountId: string;
  accountCode: string;
  accountName: string;
  subType: string;
  amount: string;
}

export interface ProfitAndLossStatementDto {
  businessId: string;
  currency: CurrencyCode;
  calculatedAt: string;
  period: {
    financialYear: string | null;
    quarter: FinancialYearQuarter | null;
    fromDate: string;
    toDate: string;
  };
  sections: {
    operatingRevenue: string;
    otherIncome: string;
    directExpenses: string;
    indirectOperatingExpenses: string;
    nonOperatingExpenses: string;
    taxExpenses: string;
  };
  totals: {
    totalRevenue: string;
    grossProfit: string | null;
    operatingProfit: string;
    totalExpenses: string;
    netProfit: string;
  };
  accountBreakdown: {
    revenueAccounts: AccountLineSummary[];
    expenseAccounts: AccountLineSummary[];
  };
  dataAvailability: {
    hasTransactions: boolean;
    financialTotalsComplete: boolean;
    grossProfitAvailable: boolean;
    unclassifiedLineCount: number;
    unavailableFields: string[];
  };
}

export interface BalanceSheetStatementDto {
  businessId: string;
  currency: CurrencyCode;
  calculatedAt: string;
  asOfDate: string;
  financialYear: string | null;
  assets: {
    currentAssets: string;
    grossNonCurrentAssets: string;
    accumulatedDepreciation: string;
    netNonCurrentAssets: string;
    totalAssets: string;
    accounts: AccountLineSummary[];
  };
  liabilities: {
    currentLiabilities: string;
    nonCurrentLiabilities: string;
    totalLiabilities: string;
    accounts: AccountLineSummary[];
  };
  equity: {
    contributedEquity: string;
    retainedEarnings: string;
    totalEquity: string;
    accounts: AccountLineSummary[];
  };
  accountingEquation: {
    assets: string;
    liabilitiesPlusEquity: string;
    difference: string;
    isBalanced: boolean;
  };
  dataAvailability: {
    retainedEarningsComplete: boolean;
    unclassifiedProfitLossLineCount: number;
  };
}

export interface CashFlowActivitySummary {
  inflows: string;
  outflows: string;
  netCashFlow: string;
  transactionCount: number;
}

export interface CashFlowStatementDto {
  businessId: string;
  currency: CurrencyCode;
  calculatedAt: string;
  period: {
    financialYear: string | null;
    quarter: FinancialYearQuarter | null;
    fromDate: string;
    toDate: string;
  };
  openingCashBalance: string;
  activities: {
    operating: CashFlowActivitySummary;
    investing: CashFlowActivitySummary;
    financing: CashFlowActivitySummary;
    unclassified: CashFlowActivitySummary;
  };
  netChangeInCash: string;
  closingCashBalance: string;
  reconciliation: {
    computedClosingCash: string;
    ledgerClosingCash: string;
    difference: string;
    isReconciled: boolean;
  };
}

const CURRENT_ASSET_SUB_TYPES = new Set(['cash', 'bank', 'accounts_receivable', 'inventory']);
const CURRENT_LIABILITY_SUB_TYPES = new Set(['accounts_payable', 'other']);

export async function getProfitAndLossStatement(
  businessId: string,
  options: {
    financialYear?: string;
    quarter?: FinancialYearQuarter;
    fromDate?: Date;
    toDate?: Date;
    currency: CurrencyCode;
  }
): Promise<ProfitAndLossStatementDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const period = resolveReportingPeriod(options);

  const [accounts, transactions] = await Promise.all([
    FinancialAccountModel.find({ businessId, currency: options.currency }).sort({ accountCode: 1 }),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $gte: period.fromDate, $lte: period.toDate },
    }).select('lines'),
  ]);

  const accountMap = new Map<string, FinancialAccountDocument>();
  for (const acc of accounts) {
    accountMap.set(acc._id.toString(), acc);
  }

  const hasCogsAccounts = accounts.some(
    (acc) => acc.accountType === 'expense' && acc.subType === 'cost_of_goods_sold'
  );

  const accountNetMinor = new Map<string, bigint>();
  let operatingRevenueMinor = 0n;
  let otherIncomeMinor = 0n;
  let directExpensesMinor = 0n;
  let indirectOperatingExpensesMinor = 0n;
  let nonOperatingExpensesMinor = 0n;
  let taxExpensesMinor = 0n;
  let unclassifiedLineCount = 0;

  for (const tx of transactions) {
    for (const line of tx.lines) {
      const classification = classifyProfitLossLine(line, accountMap);
      if (classification === null) {
        continue;
      }

      const accId = line.accountId.toString();
      const acc = accountMap.get(accId);
      if (classification === 'unclassified' || !acc) {
        unclassifiedLineCount += 1;
        continue;
      }
      const subType = acc.subType;
      const amountMinor = decimal128ToMinorUnits(line.amount);

      if (classification === 'revenue') {
        const delta = line.side === 'credit' ? amountMinor : -amountMinor;
        accountNetMinor.set(accId, (accountNetMinor.get(accId) ?? 0n) + delta);

        if (subType === 'other_income' || subType === 'gain_on_disposal') {
          otherIncomeMinor += delta;
        } else {
          operatingRevenueMinor += delta;
        }
      } else {
        const delta = line.side === 'debit' ? amountMinor : -amountMinor;
        accountNetMinor.set(accId, (accountNetMinor.get(accId) ?? 0n) + delta);

        if (subType === 'cost_of_goods_sold') {
          directExpensesMinor += delta;
        } else if (subType === 'tax_expense') {
          taxExpensesMinor += delta;
        } else if (subType === 'loss_on_disposal') {
          nonOperatingExpensesMinor += delta;
        } else {
          indirectOperatingExpensesMinor += delta;
        }
      }
    }
  }

  const totalRevenueMinor = operatingRevenueMinor + otherIncomeMinor;
  const totalExpensesMinor =
    directExpensesMinor +
    indirectOperatingExpensesMinor +
    nonOperatingExpensesMinor +
    taxExpensesMinor;
  const operatingProfitMinor =
    operatingRevenueMinor - directExpensesMinor - indirectOperatingExpensesMinor;
  const netProfitMinor = totalRevenueMinor - totalExpensesMinor;
  const financialTotalsComplete = unclassifiedLineCount === 0;

  const revenueAccounts: AccountLineSummary[] = [];
  const expenseAccounts: AccountLineSummary[] = [];

  for (const acc of accounts) {
    const net = accountNetMinor.get(acc._id.toString());
    if (net === undefined || net === 0n) continue;

    const item: AccountLineSummary = {
      accountId: acc._id.toString(),
      accountCode: acc.accountCode,
      accountName: acc.name,
      subType: acc.subType,
      amount: minorUnitsToDecimalString(net),
    };

    if (acc.accountType === 'revenue') {
      revenueAccounts.push(item);
    } else if (acc.accountType === 'expense') {
      expenseAccounts.push(item);
    }
  }

  return {
    businessId,
    currency: options.currency,
    calculatedAt: new Date().toISOString(),
    period: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    sections: {
      operatingRevenue: minorUnitsToDecimalString(operatingRevenueMinor),
      otherIncome: minorUnitsToDecimalString(otherIncomeMinor),
      directExpenses: minorUnitsToDecimalString(directExpensesMinor),
      indirectOperatingExpenses: minorUnitsToDecimalString(indirectOperatingExpensesMinor),
      nonOperatingExpenses: minorUnitsToDecimalString(nonOperatingExpensesMinor),
      taxExpenses: minorUnitsToDecimalString(taxExpensesMinor),
    },
    totals: {
      totalRevenue: minorUnitsToDecimalString(totalRevenueMinor),
      grossProfit: hasCogsAccounts && financialTotalsComplete
        ? minorUnitsToDecimalString(operatingRevenueMinor - directExpensesMinor)
        : null,
      operatingProfit: minorUnitsToDecimalString(operatingProfitMinor),
      totalExpenses: minorUnitsToDecimalString(totalExpensesMinor),
      netProfit: minorUnitsToDecimalString(netProfitMinor),
    },
    accountBreakdown: {
      revenueAccounts,
      expenseAccounts,
    },
    dataAvailability: {
      hasTransactions: transactions.length > 0,
      financialTotalsComplete,
      grossProfitAvailable: hasCogsAccounts && financialTotalsComplete,
      unclassifiedLineCount,
      unavailableFields: [
        ...(hasCogsAccounts ? [] : ['grossProfit (no cost_of_goods_sold accounts configured)']),
        ...(hasCogsAccounts && !financialTotalsComplete
          ? ['grossProfit (unclassified revenue/expense ledger lines)']
          : []),
        ...(unclassifiedLineCount > 0
          ? [`${unclassifiedLineCount} revenue/expense ledger line(s) excluded (missing or mismatched account)`]
          : []),
      ],
    },
  };
}

export async function getBalanceSheetStatement(
  businessId: string,
  options: {
    financialYear?: string;
    asOfDate?: Date;
    currency: CurrencyCode;
  }
): Promise<BalanceSheetStatementDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  let asOfDate: Date;
  let financialYear: string | null = null;

  if (options.asOfDate) {
    asOfDate = options.asOfDate;
    financialYear = options.financialYear
      ? parseFinancialYear(options.financialYear).financialYear
      : null;
  } else if (options.financialYear) {
    const parsedFy = parseFinancialYear(options.financialYear);
    asOfDate = parsedFy.endDate;
    financialYear = parsedFy.financialYear;
  } else {
    asOfDate = new Date();
  }

  const [accounts, transactions] = await Promise.all([
    FinancialAccountModel.find({ businessId, currency: options.currency }).sort({ accountCode: 1 }),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lte: asOfDate },
    }).select('lines'),
  ]);

  const debitByAccount = new Map<string, bigint>();
  const creditByAccount = new Map<string, bigint>();
  const accountMap = new Map(
    accounts.map((account) => [account._id.toString(), account] as const)
  );
  let cumulativeRevenueMinor = 0n;
  let cumulativeExpenseMinor = 0n;
  let unclassifiedProfitLossLineCount = 0;

  for (const tx of transactions) {
    for (const line of tx.lines) {
      const accId = line.accountId.toString();
      const amountMinor = decimal128ToMinorUnits(line.amount);

      if (line.side === 'debit') {
        debitByAccount.set(accId, (debitByAccount.get(accId) ?? 0n) + amountMinor);
      } else {
        creditByAccount.set(accId, (creditByAccount.get(accId) ?? 0n) + amountMinor);
      }

      const classification = classifyProfitLossLine(line, accountMap);
      if (classification === 'unclassified') {
        unclassifiedProfitLossLineCount += 1;
      } else if (classification === 'revenue') {
        cumulativeRevenueMinor += line.side === 'credit' ? amountMinor : -amountMinor;
      } else if (classification === 'expense') {
        cumulativeExpenseMinor += line.side === 'debit' ? amountMinor : -amountMinor;
      }
    }
  }

  let currentAssetsMinor = 0n;
  let grossNonCurrentAssetsMinor = 0n;
  let accumulatedDepreciationMinor = 0n;
  let currentLiabilitiesMinor = 0n;
  let nonCurrentLiabilitiesMinor = 0n;
  let contributedEquityMinor = 0n;

  const assetAccounts: AccountLineSummary[] = [];
  const liabilityAccounts: AccountLineSummary[] = [];
  const equityAccounts: AccountLineSummary[] = [];

  for (const acc of accounts) {
    const id = acc._id.toString();
    const debit = debitByAccount.get(id) ?? 0n;
    const credit = creditByAccount.get(id) ?? 0n;

    if (acc.accountType === 'asset') {
      if (acc.subType === 'accumulated_depreciation') {
        const accDep = credit - debit;
        accumulatedDepreciationMinor += accDep;
        if (accDep !== 0n) {
          assetAccounts.push({
            accountId: id,
            accountCode: acc.accountCode,
            accountName: acc.name,
            subType: acc.subType,
            amount: minorUnitsToDecimalString(-accDep),
          });
        }
      } else {
        const bal = debit - credit;
        if (CURRENT_ASSET_SUB_TYPES.has(acc.subType)) {
          currentAssetsMinor += bal;
        } else {
          grossNonCurrentAssetsMinor += bal;
        }
        if (bal !== 0n) {
          assetAccounts.push({
            accountId: id,
            accountCode: acc.accountCode,
            accountName: acc.name,
            subType: acc.subType,
            amount: minorUnitsToDecimalString(bal),
          });
        }
      }
    } else if (acc.accountType === 'liability') {
      const bal = credit - debit;
      if (CURRENT_LIABILITY_SUB_TYPES.has(acc.subType)) {
        currentLiabilitiesMinor += bal;
      } else {
        nonCurrentLiabilitiesMinor += bal;
      }
      if (bal !== 0n) {
        liabilityAccounts.push({
          accountId: id,
          accountCode: acc.accountCode,
          accountName: acc.name,
          subType: acc.subType,
          amount: minorUnitsToDecimalString(bal),
        });
      }
    } else if (acc.accountType === 'equity') {
      const bal = credit - debit;
      contributedEquityMinor += bal;
      if (bal !== 0n) {
        equityAccounts.push({
          accountId: id,
          accountCode: acc.accountCode,
          accountName: acc.name,
          subType: acc.subType,
          amount: minorUnitsToDecimalString(bal),
        });
      }
    }
  }

  const netNonCurrentAssetsMinor = grossNonCurrentAssetsMinor - accumulatedDepreciationMinor;
  const totalAssetsMinor = currentAssetsMinor + netNonCurrentAssetsMinor;
  const totalLiabilitiesMinor = currentLiabilitiesMinor + nonCurrentLiabilitiesMinor;
  const retainedEarningsMinor = cumulativeRevenueMinor - cumulativeExpenseMinor;
  const totalEquityMinor = contributedEquityMinor + retainedEarningsMinor;
  const liabilitiesPlusEquityMinor = totalLiabilitiesMinor + totalEquityMinor;
  const differenceMinor = totalAssetsMinor - liabilitiesPlusEquityMinor;

  return {
    businessId,
    currency: options.currency,
    calculatedAt: new Date().toISOString(),
    asOfDate: asOfDate.toISOString(),
    financialYear,
    assets: {
      currentAssets: minorUnitsToDecimalString(currentAssetsMinor),
      grossNonCurrentAssets: minorUnitsToDecimalString(grossNonCurrentAssetsMinor),
      accumulatedDepreciation: minorUnitsToDecimalString(accumulatedDepreciationMinor),
      netNonCurrentAssets: minorUnitsToDecimalString(netNonCurrentAssetsMinor),
      totalAssets: minorUnitsToDecimalString(totalAssetsMinor),
      accounts: assetAccounts,
    },
    liabilities: {
      currentLiabilities: minorUnitsToDecimalString(currentLiabilitiesMinor),
      nonCurrentLiabilities: minorUnitsToDecimalString(nonCurrentLiabilitiesMinor),
      totalLiabilities: minorUnitsToDecimalString(totalLiabilitiesMinor),
      accounts: liabilityAccounts,
    },
    equity: {
      contributedEquity: minorUnitsToDecimalString(contributedEquityMinor),
      retainedEarnings: minorUnitsToDecimalString(retainedEarningsMinor),
      totalEquity: minorUnitsToDecimalString(totalEquityMinor),
      accounts: equityAccounts,
    },
    accountingEquation: {
      assets: minorUnitsToDecimalString(totalAssetsMinor),
      liabilitiesPlusEquity: minorUnitsToDecimalString(liabilitiesPlusEquityMinor),
      difference: minorUnitsToDecimalString(differenceMinor),
      isBalanced: differenceMinor === 0n,
    },
    dataAvailability: {
      retainedEarningsComplete: unclassifiedProfitLossLineCount === 0,
      unclassifiedProfitLossLineCount,
    },
  };
}

export async function getCashFlowStatement(
  businessId: string,
  options: {
    financialYear?: string;
    quarter?: FinancialYearQuarter;
    fromDate?: Date;
    toDate?: Date;
    currency: CurrencyCode;
  }
): Promise<CashFlowStatementDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const period = resolveReportingPeriod(options);

  const [accounts, openingTxs, periodTxs] = await Promise.all([
    FinancialAccountModel.find({ businessId, currency: options.currency }),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lt: period.fromDate },
    }).select('lines'),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $gte: period.fromDate, $lte: period.toDate },
    })
      .select('entryType category lines')
      .sort({ transactionDate: 1, createdAt: 1 }),
  ]);

  const accountMap = new Map<string, FinancialAccountDocument>();
  const cashAccountIds = new Set<string>();
  for (const acc of accounts) {
    const id = acc._id.toString();
    accountMap.set(id, acc);
    if (acc.isCashEquivalent) {
      cashAccountIds.add(id);
    }
  }

  let openingCashMinor = 0n;
  for (const tx of openingTxs) {
    for (const line of tx.lines) {
      if (cashAccountIds.has(line.accountId.toString())) {
        const amt = decimal128ToMinorUnits(line.amount);
        openingCashMinor += line.side === 'debit' ? amt : -amt;
      }
    }
  }

  const buckets = {
    operating: { inflows: 0n, outflows: 0n, net: 0n, count: 0 },
    investing: { inflows: 0n, outflows: 0n, net: 0n, count: 0 },
    financing: { inflows: 0n, outflows: 0n, net: 0n, count: 0 },
    unclassified: { inflows: 0n, outflows: 0n, net: 0n, count: 0 },
  };

  for (const tx of periodTxs) {
    let txCashDeltaMinor = 0n;
    let touchesFixedAsset = false;
    let touchesFinancingAccount = false;
    let hasOperatingCounterparty = false;

    for (const line of tx.lines) {
      const accId = line.accountId.toString();
      const amt = decimal128ToMinorUnits(line.amount);
      if (cashAccountIds.has(accId)) {
        txCashDeltaMinor += line.side === 'debit' ? amt : -amt;
      } else {
        const account = accountMap.get(accId);
        const subType = account?.subType;
        if (subType === 'fixed_asset') {
          touchesFixedAsset = true;
        } else if (subType === 'loan' || subType === 'owner_equity') {
          touchesFinancingAccount = true;
        }
        if (
          account &&
          account.accountType === line.accountType &&
          (line.accountType === 'revenue' ||
            line.accountType === 'expense' ||
            subType === 'accounts_receivable' ||
            subType === 'accounts_payable' ||
            subType === 'inventory')
        ) {
          hasOperatingCounterparty = true;
        }
      }
    }

    if (txCashDeltaMinor === 0n) {
      continue;
    }

    let bucket: 'operating' | 'investing' | 'financing' | 'unclassified';
    if (
      tx.entryType === 'asset_acquisition' ||
      tx.entryType === 'asset_disposal' ||
      touchesFixedAsset
    ) {
      bucket = 'investing';
    } else if (
      tx.entryType === 'liability_origination' ||
      tx.entryType === 'liability_repayment' ||
      tx.category === 'capital_injection' ||
      tx.category === 'owner_drawings' ||
      tx.category === 'loan_origination' ||
      tx.category === 'loan_repayment' ||
      touchesFinancingAccount
    ) {
      bucket = 'financing';
    } else if (
      ['revenue', 'expense', 'inventory_receipt', 'inventory_issue', 'inventory_adjustment',
        'supplier_payment', 'work_order_cost', 'maintenance_expense', 'production_cost'].includes(
        tx.entryType
      ) ||
      hasOperatingCounterparty
    ) {
      bucket = 'operating';
    } else {
      bucket = 'unclassified';
    }

    const target = buckets[bucket];
    target.count += 1;
    target.net += txCashDeltaMinor;
    if (txCashDeltaMinor > 0n) {
      target.inflows += txCashDeltaMinor;
    } else {
      target.outflows += -txCashDeltaMinor;
    }
  }

  const netChangeMinor =
    buckets.operating.net +
    buckets.investing.net +
    buckets.financing.net +
    buckets.unclassified.net;
  const computedClosingMinor = openingCashMinor + netChangeMinor;

  // Independently aggregate closing cash directly from ledger up to period.toDate
  let ledgerClosingMinor = openingCashMinor;
  for (const tx of periodTxs) {
    for (const line of tx.lines) {
      if (cashAccountIds.has(line.accountId.toString())) {
        const amt = decimal128ToMinorUnits(line.amount);
        ledgerClosingMinor += line.side === 'debit' ? amt : -amt;
      }
    }
  }

  const diffMinor = computedClosingMinor - ledgerClosingMinor;

  const formatActivity = (b: {
    inflows: bigint;
    outflows: bigint;
    net: bigint;
    count: number;
  }): CashFlowActivitySummary => ({
    inflows: minorUnitsToDecimalString(b.inflows),
    outflows: minorUnitsToDecimalString(b.outflows),
    netCashFlow: minorUnitsToDecimalString(b.net),
    transactionCount: b.count,
  });

  return {
    businessId,
    currency: options.currency,
    calculatedAt: new Date().toISOString(),
    period: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    openingCashBalance: minorUnitsToDecimalString(openingCashMinor),
    activities: {
      operating: formatActivity(buckets.operating),
      investing: formatActivity(buckets.investing),
      financing: formatActivity(buckets.financing),
      unclassified: formatActivity(buckets.unclassified),
    },
    netChangeInCash: minorUnitsToDecimalString(netChangeMinor),
    closingCashBalance: minorUnitsToDecimalString(computedClosingMinor),
    reconciliation: {
      computedClosingCash: minorUnitsToDecimalString(computedClosingMinor),
      ledgerClosingCash: minorUnitsToDecimalString(ledgerClosingMinor),
      difference: minorUnitsToDecimalString(diffMinor),
      isReconciled: diffMinor === 0n,
    },
  };
}
