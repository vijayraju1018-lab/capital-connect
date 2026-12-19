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

export type UpdateInvestorDisclosureInput = z.infer<typeof updateInvestorDisclosureSchema>;
