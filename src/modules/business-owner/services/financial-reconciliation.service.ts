import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessAssetModel,
  BusinessLiabilityModel,
  BusinessModel,
  ExpenseRecordModel,
  FinancialAccountDocument,
  FinancialAccountModel,
  LedgerTransactionModel,
  LiabilityRepaymentModel,
  RevenueRecordModel,
} from '../models';
import {
  FinancialYearQuarter,
  resolveReportingPeriod,
} from '../utils/financial-year.util';
import {
  computeBalancedTotals,
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
  parseSignedMoneyToMinorUnits,
} from '../utils/money.util';
import { getFinancialPeriodStatus } from './financial-period.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from './financial-statements.service';
import { getTrialBalance } from './financial-summary.service';

export interface ReconciliationDiscrepancy {
  area: 'trial_balance' | 'revenue' | 'expense' | 'asset' | 'liability';
  code: string;
  severity: 'error' | 'warning';
  difference: string;
  explanation: string;
}

export interface FinancialReconciliationDto {
  businessId: string;
  currency: CurrencyCode;
  calculatedAt: string;
  period: {
    financialYear: string | null;
    quarter: FinancialYearQuarter | null;
    fromDate: string;
    toDate: string;
  };
  status: 'reconciled' | 'discrepancies_found';
  checks: {
    trialBalance: {
      isBalanced: boolean;
      totalDebits: string;
      totalCredits: string;
      unbalancedTransactionCount: number;
    };
    revenueReconciliation: {
      revenueRegisterTotal: string;
      ledgerRevenueTotal: string;
      difference: string;
      missingLedgerLinkCount: number;
      isReconciled: boolean;
    };
    expenseReconciliation: {
      postedExpenseRegisterTotal: string;
      ledgerExpenseTotal: string;
      difference: string;
      unpostedPendingCount: number;
      missingLedgerLinkCount: number;
      isReconciled: boolean;
    };
    assetReconciliation: {
      assetRegisterBookValue: string;
      ledgerFixedAssetNetBalance: string;
      difference: string;
      missingLedgerLinkCount: number;
      isReconciled: boolean;
    };
    liabilityReconciliation: {
      liabilityRegisterOutstanding: string;
      ledgerLiabilityBalance: string;
      difference: string;
      scheduleMismatchCount: number;
      isReconciled: boolean;
    };
  };
  discrepancies: ReconciliationDiscrepancy[];
}

/**
 * Read-only diagnostic reconciliation comparing Trial Balance, Ledger entries,
 * Revenue/Expense registers, Asset register, and Liability/Repayment schedules.
 */
export async function runFinancialReconciliation(
  businessId: string,
  options: {
    financialYear?: string;
    quarter?: FinancialYearQuarter;
    fromDate?: Date;
    toDate?: Date;
    currency: CurrencyCode;
  }
): Promise<FinancialReconciliationDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const period = resolveReportingPeriod(options);
  const discrepancies: ReconciliationDiscrepancy[] = [];

  const [
    trialBalance,
    accounts,
    periodTxs,
    cumulativeTxs,
    revenueRecords,
    expenseRecords,
    assets,
    liabilities,
    repayments,
  ] = await Promise.all([
    getTrialBalance(businessId, {
      currency: options.currency,
      fromDate: period.fromDate,
      toDate: period.toDate,
    }),
    FinancialAccountModel.find({ businessId, currency: options.currency }),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $gte: period.fromDate, $lte: period.toDate },
    }),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lte: period.toDate },
    }),
    RevenueRecordModel.find({
      businessId,
      currency: options.currency,
      status: 'posted',
      revenueDate: { $gte: period.fromDate, $lte: period.toDate },
    }),
    ExpenseRecordModel.find({
      businessId,
      currency: options.currency,
      paymentStatus: { $ne: 'cancelled' },
      expenseDate: { $gte: period.fromDate, $lte: period.toDate },
    }),
    BusinessAssetModel.find({
      businessId,
      currency: options.currency,
      purchaseDate: { $lte: period.toDate },
    }),
    BusinessLiabilityModel.find({
      businessId,
      currency: options.currency,
      startDate: { $lte: period.toDate },
    }),
    LiabilityRepaymentModel.find({
      businessId,
      currency: options.currency,
      paymentDate: { $lte: period.toDate },
    }),
  ]);

  const accountMap = new Map<string, FinancialAccountDocument>();
  for (const acc of accounts) {
    accountMap.set(acc._id.toString(), acc);
  }

  const cumulativeTxIds = new Set<string>(cumulativeTxs.map((t) => t._id.toString()));
  const periodTxIds = new Set<string>(periodTxs.map((t) => t._id.toString()));

  // 1. Trial Balance & Per-Transaction Debit/Credit Consistency
  let unbalancedTransactionCount = 0;
  let transactionImbalanceMinor = 0n;
  for (const tx of periodTxs) {
    const totals = computeBalancedTotals(
      tx.lines.map((l) => ({
        side: l.side,
        amountMinor: decimal128ToMinorUnits(l.amount),
      }))
    );
    if (!totals.isBalanced) {
      unbalancedTransactionCount += 1;
      const difference = totals.totalDebitMinor - totals.totalCreditMinor;
      transactionImbalanceMinor += difference < 0n ? -difference : difference;
    }
  }

  const aggregateDifference =
    parseSignedMoneyToMinorUnits(trialBalance.totalDebits) -
    parseSignedMoneyToMinorUnits(trialBalance.totalCredits);
  const aggregateImbalanceMinor =
    aggregateDifference < 0n ? -aggregateDifference : aggregateDifference;
  const trialBalanceDifferenceMinor =
    transactionImbalanceMinor > aggregateImbalanceMinor
      ? transactionImbalanceMinor
      : aggregateImbalanceMinor;

  if (!trialBalance.isBalanced || unbalancedTransactionCount > 0) {
    discrepancies.push({
      area: 'trial_balance',
      code: 'TRIAL_BALANCE_MISMATCH',
      severity: 'error',
      difference: minorUnitsToDecimalString(trialBalanceDifferenceMinor),
      explanation: `Trial balance is unbalanced or ${unbalancedTransactionCount} transaction(s) have unequal debits/credits`,
    });
  }

  let missingAccountLineCount = 0;
  let missingAccountLineAmountMinor = 0n;
  for (const tx of cumulativeTxs) {
    for (const line of tx.lines) {
      if (!accountMap.has(line.accountId.toString())) {
        missingAccountLineCount += 1;
        missingAccountLineAmountMinor += decimal128ToMinorUnits(line.amount);
      }
    }
  }
  if (missingAccountLineCount > 0) {
    discrepancies.push({
      area: 'trial_balance',
      code: 'MISSING_LEDGER_ACCOUNT',
      severity: 'error',
      difference: minorUnitsToDecimalString(missingAccountLineAmountMinor),
      explanation: `${missingAccountLineCount} ledger line(s) reference a financial account that is missing from this business and currency`,
    });
  }

  // 2. Revenue Register vs Ledger Revenue (excluding asset disposal gain_on_disposal)
  let revRegisterMinor = 0n;
  let missingRevLinks = 0;
  for (const rec of revenueRecords) {
    revRegisterMinor += decimal128ToMinorUnits(rec.amount);
    if (!rec.ledgerTransactionId || !periodTxIds.has(rec.ledgerTransactionId.toString())) {
      missingRevLinks += 1;
    }
  }

  let ledgerRevenueMinor = 0n;
  for (const tx of periodTxs) {
    if (tx.entryType === 'asset_disposal') continue;
    for (const line of tx.lines) {
      if (line.accountType === 'revenue') {
        const amt = decimal128ToMinorUnits(line.amount);
        ledgerRevenueMinor += line.side === 'credit' ? amt : -amt;
      }
    }
  }

  const revDiffMinor = ledgerRevenueMinor - revRegisterMinor;
  if (revDiffMinor !== 0n || missingRevLinks > 0) {
    discrepancies.push({
      area: 'revenue',
      code: 'REVENUE_LEDGER_MISMATCH',
      severity: 'error',
      difference: minorUnitsToDecimalString(revDiffMinor),
      explanation:
        missingRevLinks > 0
          ? `${missingRevLinks} revenue record(s) are missing linked ledger transactions in the period`
          : 'Ledger revenue accounts differ from RevenueRecord register (e.g., direct manual journal credit to revenue)',
    });
  }

  // 3. Expense Register vs Ledger Expenses (excluding depreciation, disposal loss, and loan interest)
  let postedExpRegisterMinor = 0n;
  let unpostedPendingCount = 0;
  let missingExpLinks = 0;

  for (const exp of expenseRecords) {
    const hasLedgerLink = Boolean(
      exp.accrualLedgerTransactionId || exp.paymentLedgerTransactionId
    );
    if (!hasLedgerLink) {
      if (exp.paymentStatus === 'pending') {
        unpostedPendingCount += 1;
      } else {
        missingExpLinks += 1;
      }
      continue;
    }

    const linkId = (exp.accrualLedgerTransactionId ?? exp.paymentLedgerTransactionId)!.toString();
    if (!periodTxIds.has(linkId)) {
      missingExpLinks += 1;
    }
    postedExpRegisterMinor += decimal128ToMinorUnits(exp.amount);
  }

  let ledgerExpenseMinor = 0n;
  for (const tx of periodTxs) {
    if (
      tx.entryType === 'depreciation' ||
      tx.entryType === 'asset_disposal' ||
      tx.entryType === 'liability_repayment' ||
      tx.entryType === 'inventory_receipt' ||
      tx.entryType === 'inventory_issue' ||
      tx.entryType === 'inventory_adjustment' ||
      tx.entryType === 'work_order_cost' ||
      tx.entryType === 'maintenance_expense' ||
      tx.entryType === 'production_cost'
    ) {
      continue;
    }
    for (const line of tx.lines) {
      if (line.accountType === 'expense') {
        const amt = decimal128ToMinorUnits(line.amount);
        ledgerExpenseMinor += line.side === 'debit' ? amt : -amt;
      }
    }
  }

  const expDiffMinor = ledgerExpenseMinor - postedExpRegisterMinor;
  if (expDiffMinor !== 0n || missingExpLinks > 0) {
    discrepancies.push({
      area: 'expense',
      code: 'EXPENSE_LEDGER_MISMATCH',
      severity: 'error',
      difference: minorUnitsToDecimalString(expDiffMinor),
      explanation:
        missingExpLinks > 0
          ? `${missingExpLinks} paid/accrued expense record(s) are missing linked ledger transactions in the period`
          : 'Ledger operating expense accounts differ from posted ExpenseRecord register (e.g., direct manual journal expense entry)',
    });
  }

  // 4. Asset Register Book Value vs Ledger Fixed Assets & Accumulated Depreciation
  let assetBookMinor = 0n;
  let missingAssetLinks = 0;
  for (const asset of assets) {
    if (!asset.acquisitionLedgerTransactionId || !cumulativeTxIds.has(asset.acquisitionLedgerTransactionId.toString())) {
      missingAssetLinks += 1;
    }
    if (asset.status !== 'disposed') {
      assetBookMinor += decimal128ToMinorUnits(asset.currentBookValue);
    }
  }

  let ledgerFixedAssetNetMinor = 0n;
  for (const tx of cumulativeTxs) {
    for (const line of tx.lines) {
      const subType = accountMap.get(line.accountId.toString())?.subType;
      if (subType === 'fixed_asset' || subType === 'accumulated_depreciation') {
        const amt = decimal128ToMinorUnits(line.amount);
        ledgerFixedAssetNetMinor += line.side === 'debit' ? amt : -amt;
      }
    }
  }

  const assetDiffMinor = ledgerFixedAssetNetMinor - assetBookMinor;
  if (assetDiffMinor !== 0n || missingAssetLinks > 0) {
    discrepancies.push({
      area: 'asset',
      code: 'ASSET_LEDGER_MISMATCH',
      severity: 'error',
      difference: minorUnitsToDecimalString(assetDiffMinor),
      explanation:
        missingAssetLinks > 0
          ? `${missingAssetLinks} asset(s) are missing valid acquisition ledger transactions`
          : 'Ledger fixed asset net balance differs from BusinessAsset register book value',
    });
  }

  // 5. Liability Register Outstanding Principal vs Ledger & Repayment Schedules
  let liabilityOutstandingMinor = 0n;
  let scheduleMismatchCount = 0;
  const trackedLiabilityAccountIds = new Set<string>();

  const paidPrincipalByLiability = new Map<string, bigint>();
  for (const rep of repayments) {
    const id = rep.liabilityId.toString();
    paidPrincipalByLiability.set(
      id,
      (paidPrincipalByLiability.get(id) ?? 0n) + decimal128ToMinorUnits(rep.principalAmount)
    );
  }

  for (const liab of liabilities) {
    trackedLiabilityAccountIds.add(liab.liabilityAccountId.toString());
    const orig = decimal128ToMinorUnits(liab.principalAmount);
    const out = decimal128ToMinorUnits(liab.outstandingPrincipal);
    const repaid = paidPrincipalByLiability.get(liab._id.toString()) ?? 0n;
    liabilityOutstandingMinor += out;

    if (orig - repaid !== out) {
      scheduleMismatchCount += 1;
    }
  }

  let ledgerLiabilityMinor = 0n;
  for (const tx of cumulativeTxs) {
    for (const line of tx.lines) {
      if (trackedLiabilityAccountIds.has(line.accountId.toString())) {
        const amt = decimal128ToMinorUnits(line.amount);
        ledgerLiabilityMinor += line.side === 'credit' ? amt : -amt;
      }
    }
  }

  const liabDiffMinor = ledgerLiabilityMinor - liabilityOutstandingMinor;
  if (liabDiffMinor !== 0n || scheduleMismatchCount > 0) {
    discrepancies.push({
      area: 'liability',
      code: 'LIABILITY_LEDGER_MISMATCH',
      severity: 'error',
      difference: minorUnitsToDecimalString(liabDiffMinor),
      explanation:
        scheduleMismatchCount > 0
          ? `${scheduleMismatchCount} liability record(s) have principal/repayment schedule mismatches`
          : 'Ledger liability account balances differ from BusinessLiability outstanding principal',
    });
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
    status: discrepancies.length === 0 ? 'reconciled' : 'discrepancies_found',
    checks: {
      trialBalance: {
        isBalanced: trialBalance.isBalanced && unbalancedTransactionCount === 0,
        totalDebits: trialBalance.totalDebits,
        totalCredits: trialBalance.totalCredits,
        unbalancedTransactionCount,
      },
      revenueReconciliation: {
        revenueRegisterTotal: minorUnitsToDecimalString(revRegisterMinor),
        ledgerRevenueTotal: minorUnitsToDecimalString(ledgerRevenueMinor),
        difference: minorUnitsToDecimalString(revDiffMinor),
        missingLedgerLinkCount: missingRevLinks,
        isReconciled: revDiffMinor === 0n && missingRevLinks === 0,
      },
      expenseReconciliation: {
        postedExpenseRegisterTotal: minorUnitsToDecimalString(postedExpRegisterMinor),
        ledgerExpenseTotal: minorUnitsToDecimalString(ledgerExpenseMinor),
        difference: minorUnitsToDecimalString(expDiffMinor),
        unpostedPendingCount,
        missingLedgerLinkCount: missingExpLinks,
        isReconciled: expDiffMinor === 0n && missingExpLinks === 0,
      },
      assetReconciliation: {
        assetRegisterBookValue: minorUnitsToDecimalString(assetBookMinor),
        ledgerFixedAssetNetBalance: minorUnitsToDecimalString(ledgerFixedAssetNetMinor),
        difference: minorUnitsToDecimalString(assetDiffMinor),
        missingLedgerLinkCount: missingAssetLinks,
        isReconciled: assetDiffMinor === 0n && missingAssetLinks === 0,
      },
      liabilityReconciliation: {
        liabilityRegisterOutstanding: minorUnitsToDecimalString(liabilityOutstandingMinor),
        ledgerLiabilityBalance: minorUnitsToDecimalString(ledgerLiabilityMinor),
        difference: minorUnitsToDecimalString(liabDiffMinor),
        scheduleMismatchCount,
        isReconciled: liabDiffMinor === 0n && scheduleMismatchCount === 0,
      },
    },
    discrepancies,
  };
}

export { getBalanceSheetStatement, getCashFlowStatement, getFinancialPeriodStatus, getProfitAndLossStatement };
