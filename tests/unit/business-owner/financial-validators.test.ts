import { describe, expect, it } from 'vitest';
import {
  createFinancialAccountSchema,
  createLedgerTransactionSchema,
  reverseTransactionSchema,
  voidTransactionSchema,
} from '../../../src/modules/business-owner/validators/financial.validators';

const ACC_A = '507f1f77bcf86cd799439011';
const ACC_B = '507f1f77bcf86cd799439012';

describe('Financial Validators', () => {
  it('accepts balanced journal entries with canonical decimal strings', () => {
    const res = createLedgerTransactionSchema.safeParse({
      transactionDate: '2026-12-01T00:00:00.000Z',
      description: 'Cash deposit to bank account',
      category: 'general_journal',
      currency: 'INR',
      lines: [
        { accountId: ACC_A, side: 'debit', amount: '12500.75' },
        { accountId: ACC_B, side: 'credit', amount: '12500.75' },
      ],
    });

    expect(res.success).toBe(true);
  });

  it('rejects unbalanced journal entries and numeric floats', () => {
    const unbalanced = createLedgerTransactionSchema.safeParse({
      transactionDate: '2026-12-01T00:00:00.000Z',
      description: 'Unbalanced entry',
      lines: [
        { accountId: ACC_A, side: 'debit', amount: '100.00' },
        { accountId: ACC_B, side: 'credit', amount: '99.99' },
      ],
    });
    expect(unbalanced.success).toBe(false);

    const floatAmount = createLedgerTransactionSchema.safeParse({
      transactionDate: '2026-12-01T00:00:00.000Z',
      description: 'Float amount rejected',
      lines: [
        { accountId: ACC_A, side: 'debit', amount: 100.5 },
        { accountId: ACC_B, side: 'credit', amount: 100.5 },
      ],
    });
    expect(floatAmount.success).toBe(false);
  });

  it('rejects dates more than 1 day in the future', () => {
    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const res = createLedgerTransactionSchema.safeParse({
      transactionDate: futureDate,
      description: 'Future dated entry',
      lines: [
        { accountId: ACC_A, side: 'debit', amount: '500.00' },
        { accountId: ACC_B, side: 'credit', amount: '500.00' },
      ],
    });
    expect(res.success).toBe(false);
  });

  it('rejects marking a non-asset account as cash-equivalent', () => {
    const res = createFinancialAccountSchema.safeParse({
      accountCode: 'REV-001',
      name: 'Sales Revenue',
      accountType: 'revenue',
      subType: 'operating_revenue',
      isCashEquivalent: true,
    });
    expect(res.success).toBe(false);
  });

  it('requires reason on void and reversal inputs', () => {
    expect(voidTransactionSchema.safeParse({ reason: 'ok' }).success).toBe(false);
    expect(reverseTransactionSchema.safeParse({}).success).toBe(false);
    expect(reverseTransactionSchema.safeParse({ reason: 'Duplicate customer invoice' }).success).toBe(
      true
    );
  });
});
