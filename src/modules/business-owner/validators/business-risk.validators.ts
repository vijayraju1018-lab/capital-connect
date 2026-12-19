import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import { MONTH_KEY_REGEX } from '../utils/chart-response.util';
import { FY_QUARTERS } from '../utils/financial-year.util';
import { financialYearStringSchema } from './phase5-financial.validators';

const validDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((date) => !Number.isNaN(date.getTime()), { message: 'Invalid date' });

export const businessRiskAssessmentRequestSchema = z
  .object({
    financialYear: financialYearStringSchema.optional(),
    quarter: z.enum(FY_QUARTERS).optional(),
    month: z.string().regex(MONTH_KEY_REGEX).optional(),
    fromDate: validDateSchema.optional(),
    toDate: validDateSchema.optional(),
    currency: z.enum(SUPPORTED_CURRENCIES).default('INR'),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.quarter && !input.financialYear) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['financialYear'],
        message: 'financialYear is required when filtering by quarter',
      });
    }
    if (input.month && input.quarter) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quarter'],
        message: 'Cannot specify both month and quarter',
      });
    }
    if (input.fromDate && input.toDate && input.fromDate > input.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toDate'],
        message: 'toDate must be greater than or equal to fromDate',
      });
    }
  });

export type BusinessRiskAssessmentRequestInput = z.infer<
  typeof businessRiskAssessmentRequestSchema
>;
