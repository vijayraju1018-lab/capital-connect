import { NotFoundError, ValidationError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  AccountSide,
  AccountSubType,
  AccountType,
} from '../constants/financial.constants';
import { BusinessModel, FinancialAccountModel, LedgerTransactionModel } from '../models';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';

type WorkingCapitalSubType = 'accounts_receivable' | 'accounts_payable';

export interface WorkingCapitalAccountInput {
  accountId: string;
  accountType: AccountType;
  subType: AccountSubType;
  normalBalance: AccountSide;
}

export interface WorkingCapitalLineInput {
  accountId: string;
  side: AccountSide;
  amountMinor: bigint;
}

export interface WorkingCapitalTransactionInput {
  transactionId: string;
  lines: readonly WorkingCapitalLineInput[];
}

export interface WorkingCapitalAmountDto {
  amount: string;
  accountCount: number;
  isAvailable: boolean;
}

export interface WorkingCapitalBalancesDto {
  businessId: string;
  currency: CurrencyCode;
  asOfDate: string;
  accountsReceivable: WorkingCapitalAmountDto;
  accountsPayable: WorkingCapitalAmountDto;
  duplicateTransactionCount: number;
  unclassifiedAccountCount: number;
}

const WORKING_CAPITAL_ACCOUNT_RULES: Record<
  WorkingCapitalSubType,
  { accountType: AccountType; normalBalance: AccountSide }
> = {
  accounts_receivable: { accountType: 'asset', normalBalance: 'debit' },
  accounts_payable: { accountType: 'liability', normalBalance: 'credit' },
};

/**
 * Calculates ledger-backed receivable/payable balances without combining them with cash or profit.
 * Repeated transaction IDs are counted once and reported; misconfigured account subtypes are excluded.
 */
export function calculateWorkingCapitalBalances(
  accounts: readonly WorkingCapitalAccountInput[],
  transactions: readonly WorkingCapitalTransactionInput[],
  metadata: { businessId: string; currency: CurrencyCode; asOfDate: Date }
): WorkingCapitalBalancesDto {
  const balances = new Map<string, { subType: WorkingCapitalSubType; minor: bigint }>();
  let unclassifiedAccountCount = 0;

  for (const account of accounts) {
    if (
      account.subType !== 'accounts_receivable' &&
      account.subType !== 'accounts_payable'
    ) {
      continue;
    }

    const expected = WORKING_CAPITAL_ACCOUNT_RULES[account.subType];
    if (account.accountType !== expected.accountType || account.normalBalance !== expected.normalBalance) {
      unclassifiedAccountCount += 1;
      continue;
    }
    balances.set(account.accountId, { subType: account.subType, minor: 0n });
  }

  const seenTransactionIds = new Set<string>();
  let duplicateTransactionCount = 0;
  for (const transaction of transactions) {
    if (seenTransactionIds.has(transaction.transactionId)) {
      duplicateTransactionCount += 1;
      continue;
    }
    seenTransactionIds.add(transaction.transactionId);

    for (const line of transaction.lines) {
      const balance = balances.get(line.accountId);
      if (!balance) continue;

      const normalBalance = WORKING_CAPITAL_ACCOUNT_RULES[balance.subType].normalBalance;
      balance.minor += line.side === normalBalance ? line.amountMinor : -line.amountMinor;
    }
  }

  const summarize = (subType: WorkingCapitalSubType): WorkingCapitalAmountDto => {
    const matching = [...balances.values()].filter((balance) => balance.subType === subType);
    const total = matching.reduce((sum, balance) => sum + balance.minor, 0n);
    return {
      amount: minorUnitsToDecimalString(total),
      accountCount: matching.length,
      isAvailable: matching.length > 0,
    };
  };

  return {
    businessId: metadata.businessId,
    currency: metadata.currency,
    asOfDate: metadata.asOfDate.toISOString(),
    accountsReceivable: summarize('accounts_receivable'),
    accountsPayable: summarize('accounts_payable'),
    duplicateTransactionCount,
    unclassifiedAccountCount,
  };
}

/**
 * Reads account balances as of an instant from this business's posted/reversed ledger entries.
 * Callers serving requests must first enforce business access with requireBusinessAccess.
 */
export async function getWorkingCapitalBalances(
  businessId: string,
  options: { currency: CurrencyCode; asOfDate?: Date }
): Promise<WorkingCapitalBalancesDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const asOfDate = options.asOfDate ?? new Date();
  if (Number.isNaN(asOfDate.getTime())) {
    throw new ValidationError('asOfDate must be a valid date', 'INVALID_DATE');
  }

  const [accounts, transactions] = await Promise.all([
    FinancialAccountModel.find({
      businessId,
      currency: options.currency,
      subType: { $in: ['accounts_receivable', 'accounts_payable'] },
    }).select('_id accountType subType normalBalance'),
    LedgerTransactionModel.find({
      businessId,
      currency: options.currency,
      status: { $in: ['posted', 'reversed'] },
      transactionDate: { $lte: asOfDate },
    }).select('_id lines'),
  ]);

  return calculateWorkingCapitalBalances(
    accounts.map((account) => ({
      accountId: account._id.toString(),
      accountType: account.accountType,
      subType: account.subType,
      normalBalance: account.normalBalance,
    })),
    transactions.map((transaction) => ({
      transactionId: transaction._id.toString(),
      lines: transaction.lines.map((line) => ({
        accountId: line.accountId.toString(),
        side: line.side,
        amountMinor: decimal128ToMinorUnits(line.amount),
      })),
    })),
    { businessId, currency: options.currency, asOfDate }
  );
}
