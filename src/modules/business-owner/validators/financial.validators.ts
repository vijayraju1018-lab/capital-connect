import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  ACCOUNT_SIDES,
  ACCOUNT_SUB_TYPES,
  ACCOUNT_TYPES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  REVENUE_CATEGORIES,
  TRANSACTION_CATEGORIES,
  TRANSACTION_STATUSES,
  LEDGER_ENTRY_TYPES,
} from '../constants/financial.constants';
import {
  POSITIVE_DECIMAL_REGEX,
  computeBalancedTotals,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import { objectIdSchema } from './business-owner.validators';

export const ACCOUNT_CODE_REGEX = /^[A-Z0-9_-]{2,20}$/;

const moneyAmountSchema = z
  .string({
    required_error: 'Monetary amount is required as a decimal string (e.g. "1250.50")',
    invalid_type_error: 'Monetary amount must be passed as a decimal string (e.g. "1250.50"), not a float',
  })
  .trim()
  .superRefine((val, ctx) => {
    if (!POSITIVE_DECIMAL_REGEX.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Amount must be a non-negative decimal string with up to 2 decimal places',
      });
      return;
    }

    if (parseMoneyToMinorUnits(val, { allowZero: true }) === 0n) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Amount must be greater than 0.00',
      });
    }
  });

const transactionDateSchema = z.coerce
  .date({
    required_error: 'transactionDate is required',
    invalid_type_error: 'transactionDate must be a valid ISO date',
  })
  .refine((date) => !Number.isNaN(date.getTime()), {
    message: 'transactionDate is invalid',
  })
  .refine((date) => date.getTime() <= Date.now() + 24 * 60 * 60 * 1000, {
    message: 'transactionDate cannot be more than 1 day in the future',
  });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');

export const createFinancialAccountSchema = z
  .object({
    accountCode: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => ACCOUNT_CODE_REGEX.test(val), {
        message: 'accountCode must be 2-20 characters of A-Z, 0-9, underscore, or hyphen',
      }),
    name: z.string().trim().min(2).max(120),
    accountType: z.enum(ACCOUNT_TYPES),
    subType: z.enum(ACCOUNT_SUB_TYPES),
    currency: currencySchema,
    isCashEquivalent: z.boolean().optional(),
    description: z.string().trim().max(400).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isCashEquivalent === true && data.accountType !== 'asset') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isCashEquivalent'],
        message: 'Only asset accounts can be marked as cash-equivalent',
      });
    }
  });

export type CreateFinancialAccountInput = z.infer<typeof createFinancialAccountSchema>;

export const updateFinancialAccountSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    accountType: z.enum(ACCOUNT_TYPES).optional(),
    subType: z.enum(ACCOUNT_SUB_TYPES).optional(),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    isCashEquivalent: z.boolean().optional(),
    description: z.string().trim().max(400).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one account field must be provided for update',
  });

export type UpdateFinancialAccountInput = z.infer<typeof updateFinancialAccountSchema>;

export const listAccountsQuerySchema = z.object({
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
});

export const ledgerLineInputSchema = z.object({
  accountId: objectIdSchema,
  side: z.enum(ACCOUNT_SIDES),
  amount: moneyAmountSchema,
  memo: z.string().trim().max(250).optional(),
});

export type LedgerLineInput = z.infer<typeof ledgerLineInputSchema>;

function validateBalancedLines(lines: LedgerLineInput[], ctx: z.RefinementCtx): void {
  const hasDebit = lines.some((line) => line.side === 'debit');
  const hasCredit = lines.some((line) => line.side === 'credit');

  if (!hasDebit || !hasCredit) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['lines'],
      message: 'A double-entry transaction must contain at least one debit line and one credit line',
    });
    return;
  }

  if (lines.some((line) => !POSITIVE_DECIMAL_REGEX.test(line.amount))) {
    return;
  }

  const totals = computeBalancedTotals(
    lines.map((line) => ({
      side: line.side,
      amountMinor: parseMoneyToMinorUnits(line.amount, { allowZero: true }),
    }))
  );

  if (!totals.isBalanced) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['lines'],
      message: 'Total debits must strictly equal total credits',
    });
  }
}

export const createLedgerTransactionSchema = z
  .object({
    entryType: z.enum(['journal', 'adjustment']).default('journal'),
    transactionDate: transactionDateSchema,
    description: z.string().trim().min(3).max(500),
    category: z.enum(TRANSACTION_CATEGORIES).default('general_journal'),
    currency: currencySchema,
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    counterpartyName: z.string().trim().min(2).max(160).optional(),
    status: z.enum(['draft', 'posted']).default('draft'),
    lines: z.array(ledgerLineInputSchema).min(2, 'At least two ledger lines are required'),
  })
  .superRefine((data, ctx) => {
    validateBalancedLines(data.lines, ctx);
  });

export type CreateLedgerTransactionInput = z.infer<typeof createLedgerTransactionSchema>;

export const updateDraftTransactionSchema = z
  .object({
    transactionDate: transactionDateSchema.optional(),
    description: z.string().trim().min(3).max(500).optional(),
    category: z.enum(TRANSACTION_CATEGORIES).optional(),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    counterpartyName: z.string().trim().min(2).max(160).optional(),
    lines: z.array(ledgerLineInputSchema).min(2).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for draft update',
  })
  .superRefine((data, ctx) => {
    if (data.lines) {
      validateBalancedLines(data.lines, ctx);
    }
  });

export type UpdateDraftTransactionInput = z.infer<typeof updateDraftTransactionSchema>;

export const recordRevenueSchema = z
  .object({
    transactionDate: transactionDateSchema,
    description: z.string().trim().min(3).max(500),
    category: z.enum(REVENUE_CATEGORIES),
    amount: moneyAmountSchema,
    currency: currencySchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    debitAccountId: objectIdSchema,
    revenueAccountId: objectIdSchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    counterpartyName: z.string().trim().min(2).max(160).optional(),
    status: z.enum(['draft', 'posted']).default('posted'),
  })
  .refine((data) => data.debitAccountId !== data.revenueAccountId, {
    message: 'debitAccountId and revenueAccountId must be distinct accounts',
    path: ['revenueAccountId'],
  });

export type RecordRevenueInput = z.infer<typeof recordRevenueSchema>;

export const recordExpenseSchema = z
  .object({
    transactionDate: transactionDateSchema,
    description: z.string().trim().min(3).max(500),
    category: z.enum(EXPENSE_CATEGORIES),
    amount: moneyAmountSchema,
    currency: currencySchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    expenseAccountId: objectIdSchema,
    creditAccountId: objectIdSchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    counterpartyName: z.string().trim().min(2).max(160).optional(),
    status: z.enum(['draft', 'posted']).default('posted'),
  })
  .refine((data) => data.expenseAccountId !== data.creditAccountId, {
    message: 'expenseAccountId and creditAccountId must be distinct accounts',
    path: ['creditAccountId'],
  });

export type RecordExpenseInput = z.infer<typeof recordExpenseSchema>;

export const voidTransactionSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export type VoidTransactionInput = z.infer<typeof voidTransactionSchema>;

export const reverseTransactionSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  reversalDate: transactionDateSchema.optional(),
});

export type ReverseTransactionInput = z.infer<typeof reverseTransactionSchema>;

export const adjustTransactionSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
    transactionDate: transactionDateSchema,
    description: z.string().trim().min(3).max(500),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    lines: z.array(ledgerLineInputSchema).min(2),
  })
  .superRefine((data, ctx) => {
    validateBalancedLines(data.lines, ctx);
  });

export type AdjustTransactionInput = z.infer<typeof adjustTransactionSchema>;

export const listTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(TRANSACTION_STATUSES).optional(),
  entryType: z.enum(LEDGER_ENTRY_TYPES).optional(),
  category: z.enum(TRANSACTION_CATEGORIES).optional(),
  accountId: objectIdSchema.optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
});

export const financialReportQuerySchema = z.object({
  currency: currencySchema,
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
});
