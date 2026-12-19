import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import { FY_QUARTERS, parseFinancialYear } from '../utils/financial-year.util';
import { computeBalancedTotals, parseMoneyToMinorUnits } from '../utils/money.util';
import { ledgerLineInputSchema } from './financial.validators';

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((date) => !Number.isNaN(date.getTime()), { message: 'Invalid date' });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');

export const financialYearStringSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine(
    (val) => {
      try {
        parseFinancialYear(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'financialYear must be a valid Indian FY in format FY2026-27' }
  );

export const statementPeriodQuerySchema = z.object({
  financialYear: financialYearStringSchema.optional(),
  quarter: z.enum(FY_QUARTERS).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
  currency: currencySchema,
});

export const balanceSheetQuerySchema = z.object({
  financialYear: financialYearStringSchema.optional(),
  asOfDate: anyValidDateSchema.optional(),
  currency: currencySchema,
});

export const dashboardQuerySchema = z.object({
  financialYear: financialYearStringSchema.optional(),
  currency: currencySchema,
});

export const closeFinancialPeriodSchema = z.object({
  confirmClose: z.literal(true, {
    errorMap: () => ({
      message: 'confirmClose must be explicitly set to true to close a financial period',
    }),
  }),
  currency: currencySchema,
  notes: z.string().trim().max(500).optional(),
});

export const reopenFinancialPeriodSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const closedPeriodAdjustmentSchema = z
  .object({
    transactionDate: anyValidDateSchema,
    description: z.string().trim().min(3).max(500),
    reason: z.string().trim().min(5).max(500),
    currency: currencySchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    lines: z.array(ledgerLineInputSchema).min(2, 'At least two ledger lines are required'),
  })
  .superRefine((data, ctx) => {
    const hasDebit = data.lines.some((l) => l.side === 'debit');
    const hasCredit = data.lines.some((l) => l.side === 'credit');
    if (!hasDebit || !hasCredit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines'],
        message: 'Adjustment must include at least one debit line and one credit line',
      });
      return;
    }
    const totals = computeBalancedTotals(
      data.lines.map((l) => ({ side: l.side, amountMinor: parseMoneyToMinorUnits(l.amount) }))
    );
    if (!totals.isBalanced) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines'],
        message: 'Adjustment total debits must strictly equal total credits',
      });
    }
  });
