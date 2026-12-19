import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  DEPRECIATION_METHODS,
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_STATUSES,
  LIABILITY_STATUSES,
  LIABILITY_TYPES,
  PAYMENT_METHODS,
  RECURRENCE_FREQUENCIES,
  REVENUE_CATEGORIES,
  REVENUE_SOURCES,
  SUMMARY_GROUP_BY,
} from '../constants/financial.constants';
import {
  PERCENTAGE_REGEX,
  POSITIVE_DECIMAL_REGEX,
  parseMoneyToMinorUnits,
  parsePercentageToBps,
} from '../utils/money.util';
import { objectIdSchema } from './business-owner.validators';

const positiveMoneySchema = z
  .string({
    required_error: 'Monetary amount is required as a decimal string (e.g. "1250.50")',
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a decimal string with up to 2 decimal places',
  })
  .refine((val) => parseMoneyToMinorUnits(val) > 0n, {
    message: 'Amount must be greater than 0.00',
  });

const nonNegativeMoneySchema = z
  .string({
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a non-negative decimal string with up to 2 decimal places',
  });

const percentageStringSchema = z
  .string({
    invalid_type_error: 'Percentage must be passed as a decimal string (e.g. "12.50")',
  })
  .trim()
  .refine((val) => PERCENTAGE_REGEX.test(val), {
    message: 'Percentage must be between "0.00" and "100.00" with up to 2 decimal places',
  });

const pastOrPresentDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((date) => !Number.isNaN(date.getTime()), { message: 'Invalid date' })
  .refine((date) => date.getTime() <= Date.now() + 24 * 60 * 60 * 1000, {
    message: 'Date cannot be more than 1 day in the future',
  });

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((date) => !Number.isNaN(date.getTime()), { message: 'Invalid date' });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');
const codeRegex = /^[A-Z0-9_-]{2,24}$/;

// --- Revenue ---
export const createRevenueRecordSchema = z
  .object({
    source: z.enum(REVENUE_SOURCES),
    category: z.enum(REVENUE_CATEGORIES),
    description: z.string().trim().min(3).max(500),
    amount: positiveMoneySchema,
    currency: currencySchema,
    revenueDate: pastOrPresentDateSchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    debitAccountId: objectIdSchema,
    revenueAccountId: objectIdSchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    customerName: z.string().trim().min(2).max(160).optional(),
  })
  .refine((data) => data.debitAccountId !== data.revenueAccountId, {
    message: 'debitAccountId and revenueAccountId must be distinct',
    path: ['revenueAccountId'],
  });

export type CreateRevenueRecordInput = z.infer<typeof createRevenueRecordSchema>;

export const listRevenueRecordsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  source: z.enum(REVENUE_SOURCES).optional(),
  category: z.enum(REVENUE_CATEGORIES).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

export const periodSummaryQuerySchema = z.object({
  currency: currencySchema,
  groupBy: z.enum(SUMMARY_GROUP_BY).default('month'),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

// --- Expenses ---
export const createExpenseRecordSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES),
    vendorName: z.string().trim().min(2).max(160),
    description: z.string().trim().min(3).max(500),
    amount: positiveMoneySchema,
    currency: currencySchema,
    expenseDate: pastOrPresentDateSchema,
    dueDate: anyValidDateSchema.optional(),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentStatus: z.enum(['pending', 'paid']).default('paid'),
    isRecurring: z.boolean().default(false),
    recurrenceFrequency: z.enum(RECURRENCE_FREQUENCIES).optional(),
    nextDueDate: anyValidDateSchema.optional(),
    expenseAccountId: objectIdSchema,
    payableAccountId: objectIdSchema.optional(),
    paymentAccountId: objectIdSchema.optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.paymentStatus === 'paid' && !data.paymentAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paymentAccountId'],
        message: 'paymentAccountId is required when paymentStatus is "paid"',
      });
    }
    if (data.isRecurring && !data.recurrenceFrequency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recurrenceFrequency'],
        message: 'recurrenceFrequency is required when isRecurring is true',
      });
    }
  });

export type CreateExpenseRecordInput = z.infer<typeof createExpenseRecordSchema>;

export const payExpenseSchema = z.object({
  paymentDate: pastOrPresentDateSchema.optional(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentAccountId: objectIdSchema,
  referenceNumber: z.string().trim().min(2).max(100).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export type PayExpenseInput = z.infer<typeof payExpenseSchema>;

export const listExpenseRecordsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).optional(),
  isRecurring: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

// --- Assets ---
export const registerAssetSchema = z
  .object({
    assetCode: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => codeRegex.test(val), {
        message: 'assetCode must be 2-24 characters of A-Z, 0-9, underscore, or hyphen',
      }),
    name: z.string().trim().min(2).max(160),
    category: z.enum(ASSET_CATEGORIES),
    description: z.string().trim().max(500).optional(),
    purchaseDate: pastOrPresentDateSchema,
    purchaseCost: positiveMoneySchema,
    salvageValue: nonNegativeMoneySchema.default('0.00'),
    usefulLifeMonths: z.coerce.number().int().min(1).max(600),
    depreciationMethod: z.enum(DEPRECIATION_METHODS),
    annualDepreciationRatePercent: percentageStringSchema.optional(),
    currency: currencySchema,
    assetAccountId: objectIdSchema,
    fundingAccountId: objectIdSchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .superRefine((data, ctx) => {
    const costMinor = parseMoneyToMinorUnits(data.purchaseCost);
    const salvageMinor = parseMoneyToMinorUnits(data.salvageValue, { allowZero: true });
    if (salvageMinor >= costMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salvageValue'],
        message: 'salvageValue must be strictly less than purchaseCost',
      });
    }
    if (data.assetAccountId === data.fundingAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fundingAccountId'],
        message: 'assetAccountId and fundingAccountId must be distinct',
      });
    }
    if (data.depreciationMethod === 'written_down_value') {
      if (
        !data.annualDepreciationRatePercent ||
        parsePercentageToBps(data.annualDepreciationRatePercent) <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['annualDepreciationRatePercent'],
          message: 'annualDepreciationRatePercent (> 0.00) is required for written_down_value method',
        });
      }
    }
  });

export type RegisterAssetInput = z.infer<typeof registerAssetSchema>;

export const depreciateAssetSchema = z
  .object({
    periodLabel: z.string().trim().regex(/^[A-Za-z0-9_-]{4,20}$/, 'Invalid periodLabel'),
    periodMonths: z.coerce.number().int().min(1).max(120).default(1),
    depreciationDate: pastOrPresentDateSchema,
    depreciationExpenseAccountId: objectIdSchema,
    accumulatedDepreciationAccountId: objectIdSchema,
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .refine(
    (data) => data.depreciationExpenseAccountId !== data.accumulatedDepreciationAccountId,
    {
      message: 'depreciationExpenseAccountId and accumulatedDepreciationAccountId must be distinct',
      path: ['accumulatedDepreciationAccountId'],
    }
  );

export type DepreciateAssetInput = z.infer<typeof depreciateAssetSchema>;

export const disposeAssetSchema = z
  .object({
    disposalDate: pastOrPresentDateSchema,
    disposalProceeds: nonNegativeMoneySchema.default('0.00'),
    proceedsAccountId: objectIdSchema.optional(),
    accumulatedDepreciationAccountId: objectIdSchema.optional(),
    gainLossAccountId: objectIdSchema.optional(),
    reason: z.string().trim().min(3).max(500),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .superRefine((data, ctx) => {
    const proceedsMinor = parseMoneyToMinorUnits(data.disposalProceeds, { allowZero: true });
    if (proceedsMinor > 0n && !data.proceedsAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['proceedsAccountId'],
        message: 'proceedsAccountId is required when disposalProceeds > 0.00',
      });
    }
  });

export type DisposeAssetInput = z.infer<typeof disposeAssetSchema>;

export const listAssetsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.enum(ASSET_CATEGORIES).optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
});

// --- Liabilities ---
export const createLiabilitySchema = z.object({
  liabilityCode: z
    .string()
    .trim()
    .transform((val) => val.toUpperCase())
    .refine((val) => codeRegex.test(val), {
      message: 'liabilityCode must be 2-24 characters of A-Z, 0-9, underscore, or hyphen',
    }),
  name: z.string().trim().min(2).max(160),
  liabilityType: z.enum(LIABILITY_TYPES),
  lenderName: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  principalAmount: positiveMoneySchema,
  interestRatePercent: percentageStringSchema.default('0.00'),
  startDate: pastOrPresentDateSchema,
  dueDate: anyValidDateSchema.optional(),
  currency: currencySchema,
  liabilityAccountId: objectIdSchema,
  proceedsAccountId: objectIdSchema.optional(),
  referenceNumber: z.string().trim().min(2).max(100).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export type CreateLiabilityInput = z.infer<typeof createLiabilitySchema>;

export const recordLiabilityRepaymentSchema = z
  .object({
    paymentDate: pastOrPresentDateSchema,
    principalAmount: nonNegativeMoneySchema.default('0.00'),
    interestAmount: nonNegativeMoneySchema.default('0.00'),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentAccountId: objectIdSchema,
    interestExpenseAccountId: objectIdSchema.optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .superRefine((data, ctx) => {
    const principalMinor = parseMoneyToMinorUnits(data.principalAmount, { allowZero: true });
    const interestMinor = parseMoneyToMinorUnits(data.interestAmount, { allowZero: true });
    if (principalMinor + interestMinor <= 0n) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['principalAmount'],
        message: 'Total repayment (principalAmount + interestAmount) must be greater than 0.00',
      });
    }
    if (interestMinor > 0n && !data.interestExpenseAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['interestExpenseAccountId'],
        message: 'interestExpenseAccountId is required when interestAmount > 0.00',
      });
    }
  });

export type RecordLiabilityRepaymentInput = z.infer<typeof recordLiabilityRepaymentSchema>;

export const listLiabilitiesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  liabilityType: z.enum(LIABILITY_TYPES).optional(),
  status: z.enum(LIABILITY_STATUSES).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
});
