import type { NextFunction, Request, Response } from 'express';
import { recordSecurityEvent } from '../modules/audit/securityEvent.model';
import { type Permission } from '../modules/rbac/permissions';
import { ForbiddenError, UnauthorizedError } from '../shared/errors';

export function requirePermission(...requiredPermissions: Permission[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('AUTH_REQUIRED', 'Authentication is required');
      }

      const hasAll = requiredPermissions.every((perm) => req.auth!.permissions.includes(perm));
      if (!hasAll) {
        await recordSecurityEvent({
          eventType: 'ACCESS_DENIED',
          outcome: 'BLOCKED',
          userId: req.auth.userId,
          actorUserId: req.auth.userId,
          actorRole: req.auth.role,
          ipAddress: req.ip,
          userAgent: req.header('user-agent'),
          requestId: req.requestId,
          metadata: {
            method: req.method,
            path: req.originalUrl,
            requiredPermissions,
          },
        });
        throw new ForbiddenError(
          'FORBIDDEN_PERMISSION',
          'Insufficient permissions for this operation',
        );
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function assertOwnership(
  req: Request,
  ownerUserId: string,
  resourceType: string,
  resourceId: string,
  adminOverridePermission?: Permission,
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('AUTH_REQUIRED', 'Authentication is required');
  }

  if (req.auth.userId === ownerUserId) {
    return;
  }

  if (adminOverridePermission && req.auth.permissions.includes(adminOverridePermission)) {
    return;
  }

  await recordSecurityEvent({
    eventType: 'OWNERSHIP_VIOLATION',
    outcome: 'BLOCKED',
    userId: req.auth.userId,
    actorUserId: req.auth.userId,
    actorRole: req.auth.role,
    targetUserId: ownerUserId,
    resourceType,
    resourceId,
    ipAddress: req.ip,
    userAgent: req.header('user-agent'),
    requestId: req.requestId,
    metadata: {
      method: req.method,
      path: req.originalUrl,
    },
  });

  throw new ForbiddenError('FORBIDDEN_OWNERSHIP', 'You are not authorized to access this resource');
}
