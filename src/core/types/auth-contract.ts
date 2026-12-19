import { RequestHandler } from 'express';

export const USER_ROLES = ['business_owner', 'investor', 'admin', 'super_admin'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/**
 * Standard JWT claims contract issued by Srinu's Auth module and consumed across all modules.
 */
export interface JwtPayloadContract {
  sub: string;
  role: UserRole;
  roles?: UserRole[];
  permissions?: string[];
  sessionId?: string;
  iat?: number;
  exp?: number;
}

/**
 * Standardized authenticated identity attached to `req.user` after JWT verification.
 */
export interface AuthenticatedUser {
  userId: string;
  email?: string;
  role: UserRole;
  roles?: UserRole[];
  permissions?: string[];
  isVerified?: boolean;
  sessionId?: string;
}

/**
 * Middleware contract exported by `src/modules/auth` for route protection and RBAC.
 */
export interface AuthMiddlewareContract {
  authenticate: RequestHandler;
  authorizeRoles: (...roles: UserRole[]) => RequestHandler;
  authorizePermissions?: (...permissions: string[]) => RequestHandler;
}
