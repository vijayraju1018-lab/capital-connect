import { RequestHandler } from 'express';

export const BUSINESS_ACCESS_ROLES = [
  'primary_owner',
  'co_owner',
  'authorized_representative',
] as const;

export type BusinessAccessRole = (typeof BUSINESS_ACCESS_ROLES)[number];

/**
 * Common ownership reference linking a domain entity to a User `_id`.
 */
export interface UserOwnedReference {
  ownerId: string;
}

/**
 * Common scope reference linking business sub-resources to both Business and Owner `_id`s.
 */
export interface BusinessScopedReference {
  businessId: string;
  ownerId: string;
}

/**
 * Resolved business ownership context attached to `req.businessContext` by ownership guards.
 */
export interface BusinessOwnershipContext {
  businessId: string;
  ownerUserId: string;
  accessRole: BusinessAccessRole;
  isPrimaryOwner: boolean;
}

/**
 * Guard contract for verifying whether `req.user` may access or mutate a specific business.
 */
export interface BusinessOwnershipGuardContract {
  requireBusinessAccess: (paramName?: string) => RequestHandler;
}
