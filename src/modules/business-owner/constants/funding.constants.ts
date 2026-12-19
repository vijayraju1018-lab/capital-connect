export const FUNDING_REQUIREMENT_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'OPEN',
  'CLOSED',
  'CANCELLED',
] as const;

export type FundingRequirementStatus = (typeof FUNDING_REQUIREMENT_STATUSES)[number];

export const OWNER_FUNDING_TRANSITIONS: Record<
  FundingRequirementStatus,
  readonly FundingRequirementStatus[]
> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['CANCELLED'],
  UNDER_REVIEW: [],
  OPEN: [],
  CLOSED: [],
  CANCELLED: [],
};

export const ADMIN_FUNDING_TRANSITIONS: Record<
  FundingRequirementStatus,
  readonly FundingRequirementStatus[]
> = {
  DRAFT: [],
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['OPEN', 'CLOSED', 'CANCELLED'],
  OPEN: ['CLOSED', 'CANCELLED'],
  CLOSED: [],
  CANCELLED: [],
};
