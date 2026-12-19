import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import { MONTH_KEY_REGEX } from '../utils/chart-response.util';
import { FY_QUARTERS } from '../utils/financial-year.util';
import { objectIdSchema } from './business-owner.validators';
import { financialYearStringSchema } from './phase5-financial.validators';

export const ROOT_CAUSE_CATEGORIES = [
  'revenue_decline',
  'revenue_increase',
  'expense_increase',
  'expense_category_change',
  'profit_reduction',
  'profit_margin_change',
  'cash_flow_pressure',
  'working_capital_pressure',
  'inventory_shortage',
  'slow_moving_stock',
  'production_inefficiency',
  'high_scrap_wastage',
  'project_budget_overrun',
  'machinery_downtime',
  'outstanding_supplier_obligations',
] as const;

export type RootCauseCategory = (typeof ROOT_CAUSE_CATEGORIES)[number];

export const AI_CONTEXT_DOMAINS = [
  'financial',
  'inventory',
  'operations',
  'production',
  'projects',
] as const;

export type AiContextDomain = (typeof AI_CONTEXT_DOMAINS)[number];

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' });

const monthSchema = z
  .string()
  .trim()
  .refine((val) => MONTH_KEY_REGEX.test(val), {
    message: 'month must be in format "YYYY-MM"',
  });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');

function validatePeriodCombo(
  data: {
    financialYear?: string;
    quarter?: string;
    month?: string;
    fromDate?: Date;
    toDate?: Date;
  },
  ctx: z.RefinementCtx
): void {
  if (data.quarter && !data.financialYear) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['quarter'],
      message: 'financialYear is required when filtering by quarter',
    });
  }
  if (data.month && data.quarter) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['month'],
      message: 'Cannot specify both month and quarter',
    });
  }
  if (data.fromDate && data.toDate && data.fromDate.getTime() > data.toDate.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['toDate'],
      message: 'toDate must be greater than or equal to fromDate',
    });
  }
}

export const aiChatRequestSchema = z
  .object({
    conversationId: objectIdSchema.optional(),
    message: z
      .string({ required_error: 'message is required' })
      .trim()
      .min(2, 'message must be at least 2 characters')
      .max(2000, 'message cannot exceed 2000 characters'),
    financialYear: financialYearStringSchema.optional(),
    quarter: z.enum(FY_QUARTERS).optional(),
    month: monthSchema.optional(),
    fromDate: anyValidDateSchema.optional(),
    toDate: anyValidDateSchema.optional(),
    currency: currencySchema,
    includeDomains: z
      .array(z.enum(AI_CONTEXT_DOMAINS))
      .min(1)
      .max(5)
      .default(['financial', 'inventory', 'operations', 'production', 'projects']),
  })
  .superRefine(validatePeriodCombo);

export type AiChatRequestInput = z.infer<typeof aiChatRequestSchema>;

const optionalBooleanFlagSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => val === true || val === 'true')
  .default(false);

export const aiInsightsQuerySchema = z
  .object({
    financialYear: financialYearStringSchema.optional(),
    quarter: z.enum(FY_QUARTERS).optional(),
    month: monthSchema.optional(),
    fromDate: anyValidDateSchema.optional(),
    toDate: anyValidDateSchema.optional(),
    currency: currencySchema,
    upcomingDays: z.coerce.number().int().min(1).max(365).default(30),
    includeAiNarrative: optionalBooleanFlagSchema,
  })
  .superRefine(validatePeriodCombo);

export type AiInsightsQueryInput = z.infer<typeof aiInsightsQuerySchema>;

export const aiRootCauseRequestSchema = z
  .object({
    financialYear: financialYearStringSchema.optional(),
    quarter: z.enum(FY_QUARTERS).optional(),
    month: monthSchema.optional(),
    fromDate: anyValidDateSchema.optional(),
    toDate: anyValidDateSchema.optional(),
    currency: currencySchema,
    focusCategories: z
      .array(z.enum(ROOT_CAUSE_CATEGORIES))
      .min(1)
      .max(ROOT_CAUSE_CATEGORIES.length)
      .optional(),
    upcomingDays: z.coerce.number().int().min(1).max(365).default(30),
    includeAiNarrative: z.boolean().default(false),
  })
  .superRefine(validatePeriodCombo);

export type AiRootCauseRequestInput = z.infer<typeof aiRootCauseRequestSchema>;

export const listAiConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type ListAiConversationsQueryInput = z.infer<typeof listAiConversationsQuerySchema>;
