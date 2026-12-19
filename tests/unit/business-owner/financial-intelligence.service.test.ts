import { describe, expect, it } from 'vitest';
import { calculateWorkingCapitalBalances } from '../../../src/modules/business-owner/services/financial-intelligence.service';
import {
  WorkingCapitalAccountInput,
  WorkingCapitalTransactionInput,
} from '../../../src/modules/business-owner/services/financial-intelligence.service';

const accounts: WorkingCapitalAccountInput[] = [
  {
    accountId: 'receivable',
    accountType: 'asset',
    subType: 'accounts_receivable',
    normalBalance: 'debit',
  },
  {
    accountId: 'payable',
    accountType: 'liability',
    subType: 'accounts_payable',
    normalBalance: 'credit',
  },
];

const metadata = {
  businessId: 'business-a',
  currency: 'INR' as const,
  asOfDate: new Date('2026-04-01T00:00:00.000Z'),
};

describe('Working capital financial intelligence calculations', () => {
  it('marks balances unavailable when no receivable or payable accounts exist', () => {
    const result = calculateWorkingCapitalBalances([], [], metadata);

    expect(result.accountsReceivable).toEqual({
      amount: '0.00',
      accountCount: 0,
      isAvailable: false,
    });
    expect(result.accountsPayable.isAvailable).toBe(false);
  });

  it('returns available zero balances when configured accounts have no posted activity', () => {
    const result = calculateWorkingCapitalBalances(accounts, [], metadata);

    expect(result.accountsReceivable).toEqual({
      amount: '0.00',
      accountCount: 1,
      isAvailable: true,
    });
    expect(result.accountsPayable.amount).toBe('0.00');
  });

  it('nets refunds and expense reversals using exact paise and handles large balances', () => {
    const transactions: WorkingCapitalTransactionInput[] = [
      {
        transactionId: 'sale',
        lines: [
          { accountId: 'receivable', side: 'debit', amountMinor: 999_999_999_999_99n },
          { accountId: 'payable', side: 'credit', amountMinor: 50_005n },
        ],
      },
      {
        transactionId: 'refund-and-reversal',
        lines: [
          { accountId: 'receivable', side: 'credit', amountMinor: 25n },
          { accountId: 'payable', side: 'debit', amountMinor: 1n },
        ],
      },
    ];

    const result = calculateWorkingCapitalBalances(accounts, transactions, metadata);

    expect(result.accountsReceivable.amount).toBe('999999999999.74');
    expect(result.accountsPayable.amount).toBe('500.04');
  });

  it('does not count a repeated transaction ID twice and reports the duplicate', () => {
    const transaction: WorkingCapitalTransactionInput = {
      transactionId: 'same-entry',
      lines: [{ accountId: 'receivable', side: 'debit', amountMinor: 1n }],
    };

    const result = calculateWorkingCapitalBalances(
      accounts,
      [transaction, transaction],
      metadata
    );

    expect(result.accountsReceivable.amount).toBe('0.01');
    expect(result.duplicateTransactionCount).toBe(1);
  });

  it('excludes and reports accounts whose subtype conflicts with their accounting type', () => {
    const result = calculateWorkingCapitalBalances(
      [
        {
          accountId: 'incorrect-receivable',
          accountType: 'expense',
          subType: 'accounts_receivable',
          normalBalance: 'debit',
        },
      ],
      [
        {
          transactionId: 'invalid-account-entry',
          lines: [
            { accountId: 'incorrect-receivable', side: 'debit', amountMinor: 100n },
          ],
        },
      ],
      metadata
    );

    expect(result.accountsReceivable.isAvailable).toBe(false);
    expect(result.accountsReceivable.amount).toBe('0.00');
    expect(result.unclassifiedAccountCount).toBe(1);
  });
});
