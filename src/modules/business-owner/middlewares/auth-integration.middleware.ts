import { RequestHandler } from 'express';
import { ServiceUnavailableError } from '../../../core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../core/types';

/**
 * Fail-closed fallback used until Srinu's `src/modules/auth` module provides the real
 * JWT authentication and RBAC middlewares via `AuthMiddlewareContract`.
 */
export function createFailClosedAuthContract(): AuthMiddlewareContract {
  const missingAuthHandler: RequestHandler = (_req, _res, next) => {
    next(
      new ServiceUnavailableError(
        'Authentication module (src/modules/auth) is not yet integrated',
        'AUTH_DEPENDENCY_MISSING'
      )
    );
  };

  return {
    authenticate: missingAuthHandler,
    authorizeRoles: (..._roles: UserRole[]) => missingAuthHandler,
  };
}
