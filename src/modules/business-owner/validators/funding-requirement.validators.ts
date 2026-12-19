import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  FUNDING_REQUIREMENT_STATUSES,
  FundingRequirementStatus,
} from '../constants/funding.constants';
import { POSITIVE_DECIMAL_REGEX, parseMoneyToMinorUnits } from '../utils/money.util';

function isPositiveMoney(value: string): boolean {
  return (
    POSITIVE_DECIMAL_REGEX.test(value) &&
    parseMoneyToMinorUnits(value, { allowZero: true }) > 0n
  );
}

const positiveMoneySchema = z.string().trim().refine(isPositiveMoney, {
  message: 'Amount must be a positive decimal string with up to 2 decimal places',
});

const fundingDetailsSchema = {
  fundingAmount: positiveMoneySchema,
  currency: z.enum(SUPPORTED_CURRENCIES),
  purpose: z.string().trim().min(3).max(1000),
  intendedUse: z.string().trim().min(5).max(2000),
  supportingBusinessInformation: z.string().trim().max(4000).optional(),
};

export const createFundingRequirementSchema = z
  .object(fundingDetailsSchema)
  .strict();

export const updateFundingRequirementSchema = z
  .object({
    fundingAmount: positiveMoneySchema.optional(),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    purpose: z.string().trim().min(3).max(1000).optional(),
    intendedUse: z.string().trim().min(5).max(2000).optional(),
    supportingBusinessInformation: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one draft field must be provided',
  });

export const listFundingRequirementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(FUNDING_REQUIREMENT_STATUSES).optional(),
});

export const changeFundingRequirementStatusSchema = z
  .object({
    status: z.enum(FUNDING_REQUIREMENT_STATUSES).refine(
      (status): status is FundingRequirementStatus => status !== 'DRAFT' && status !== 'SUBMITTED'
    ),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export type CreateFundingRequirementInput = z.infer<typeof createFundingRequirementSchema>;
export type UpdateFundingRequirementInput = z.infer<typeof updateFundingRequirementSchema>;
export type ListFundingRequirementsQuery = z.infer<typeof listFundingRequirementsQuerySchema>;
