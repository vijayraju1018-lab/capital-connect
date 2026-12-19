import { z } from 'zod/v3';

export const updateInvestorDisclosureSchema = z
  .object({
    profileDiscoverable: z.boolean().optional(),
    financialSummaryEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.profileDiscoverable !== undefined ||
      input.financialSummaryEnabled !== undefined,
    { message: 'At least one disclosure setting must be provided' }
  );

export const updateInvestorDocumentDisclosureSchema = z
  .object({
    approved: z.boolean(),
  })
  .strict();

export const investorDisclosureHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type UpdateInvestorDisclosureInput = z.infer<typeof updateInvestorDisclosureSchema>;
