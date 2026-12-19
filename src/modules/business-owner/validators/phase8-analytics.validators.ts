import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import { EXPENSE_CATEGORIES, REVENUE_CATEGORIES } from '../constants/financial.constants';
import { INVENTORY_CATEGORIES } from '../constants/industrial.constants';
import { PROJECT_STATUSES } from '../constants/phase7-operations.constants';
import { MONTH_KEY_REGEX } from '../utils/chart-response.util';
import { FY_QUARTERS } from '../utils/financial-year.util';
import { objectIdSchema } from './business-owner.validators';
import { financialYearStringSchema } from './phase5-financial.validators';

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' });

const monthSchema = z
  .string()
  .trim()
  .refine((val) => MONTH_KEY_REGEX.test(val), {
    message: 'month must be in format "YYYY-MM" (e.g. "2026-04")',
  });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');

const biFilterShape = {
  financialYear: financialYearStringSchema.optional(),
  quarter: z.enum(FY_QUARTERS).optional(),
  month: monthSchema.optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
  currency: currencySchema,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  upcomingDays: z.coerce.number().int().min(1).max(365).default(30),
};

function applyBiDateSuperRefine<
  T extends {
    financialYear?: string;
    quarter?: string;
    month?: string;
    fromDate?: Date;
    toDate?: Date;
  },
>(data: T, ctx: z.RefinementCtx): void {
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
      message: 'Cannot specify both month and quarter in the same query',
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

export const dashboardOverviewQuerySchema = z
  .object({
    ...biFilterShape,
  })
  .superRefine(applyBiDateSuperRefine);

export type DashboardOverviewQueryInput = z.infer<typeof dashboardOverviewQuerySchema>;

export const financialAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
  })
  .superRefine(applyBiDateSuperRefine);

export type FinancialAnalyticsQueryInput = z.infer<typeof financialAnalyticsQuerySchema>;

export const revenueAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    revenueCategory: z.enum(REVENUE_CATEGORIES).optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type RevenueAnalyticsQueryInput = z.infer<typeof revenueAnalyticsQuerySchema>;

export const expenseAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    expenseCategory: z.enum(EXPENSE_CATEGORIES).optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type ExpenseAnalyticsQueryInput = z.infer<typeof expenseAnalyticsQuerySchema>;

export const cashFlowAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
  })
  .superRefine(applyBiDateSuperRefine);

export type CashFlowAnalyticsQueryInput = z.infer<typeof cashFlowAnalyticsQuerySchema>;

export const inventoryAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    inventoryCategory: z.enum(INVENTORY_CATEGORIES).optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type InventoryAnalyticsQueryInput = z.infer<typeof inventoryAnalyticsQuerySchema>;

export const operationsAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    projectId: objectIdSchema.optional(),
    machineryId: objectIdSchema.optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type OperationsAnalyticsQueryInput = z.infer<typeof operationsAnalyticsQuerySchema>;

export const productionAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    projectId: objectIdSchema.optional(),
    finishedGoodItemId: objectIdSchema.optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type ProductionAnalyticsQueryInput = z.infer<typeof productionAnalyticsQuerySchema>;

export const projectsAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    projectId: objectIdSchema.optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type ProjectsAnalyticsQueryInput = z.infer<typeof projectsAnalyticsQuerySchema>;

export const performanceAnalyticsQuerySchema = z
  .object({
    ...biFilterShape,
    projectId: objectIdSchema.optional(),
  })
  .superRefine(applyBiDateSuperRefine);

export type PerformanceAnalyticsQueryInput = z.infer<typeof performanceAnalyticsQuerySchema>;
