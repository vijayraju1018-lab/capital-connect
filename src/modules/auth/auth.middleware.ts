import { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../../core/errors';
import { AuthMiddlewareContract, UserRole } from '../../core/types';
import { loadSharedAuthConfig, SharedAuthConfig } from './auth.config';
import { SecurityEventModel, SessionModel, UserModel } from './auth.models';
import { verifyAccessToken } from './auth.service';
import {
  getEffectivePermissions,
  Permission,
  Role,
  toContractUserRole,
} from './permissions';

export interface SrinuAuthContext {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  permissions: readonly Permission[];
  sessionId: string;
  tokenVersion: number;
  jti: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: SrinuAuthContext;
  }
}

export function createAuthenticateMiddleware(config?: SharedAuthConfig): RequestHandler {
  const resolved = config ?? loadSharedAuthConfig();

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.header('authorization');
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing bearer access token', 'AUTH_MISSING_TOKEN');
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Missing bearer access token', 'AUTH_MISSING_TOKEN');
      }

      const claims = verifyAccessToken(token, resolved);

      const user = await UserModel.findById(claims.sub).lean();
      if (!user) {
        throw new UnauthorizedError('Account is no longer available', 'AUTH_USER_NOT_FOUND');
      }
      if (user.status !== 'ACTIVE') {
        throw new UnauthorizedError(
          `Account is not active (status: ${user.status})`,
          `AUTH_ACCOUNT_${user.status}`, 
        );
      }
      if (user.tokenVersion !== claims.tv) {
        throw new UnauthorizedError('Session credentials have been revoked', 'AUTH_TOKEN_REVOKED');
      }
      if (user.role !== claims.role) {
        throw new UnauthorizedError('Session credentials have been revoked', 'AUTH_TOKEN_REVOKED');
      }

      const session = await SessionModel.findOne({
        _id: claims.sid,
        userId: user._id,
        status: 'ACTIVE',
      }).lean();
      if (!session || session.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedError('Session is expired or revoked', 'AUTH_SESSION_EXPIRED');
      }

      const permissions = getEffectivePermissions(user.role, user.customPermissions);

      req.auth = {
        userId: user._id.toString(),
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        permissions,
        sessionId: session._id.toString(),
        tokenVersion: user.tokenVersion,
        jti: claims.jti,
      };

      const mappedRole = toContractUserRole(user.role);
      if (mappedRole) {
        req.user = {
          userId: user._id.toString(),
          email: user.email,
          role: mappedRole,
          roles: [mappedRole],
          permissions: [...permissions],
          isVerified: user.emailVerified,
          sessionId: session._id.toString(),
        };
      } else {
        req.user = undefined;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermissions(...required: Permission[]): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication is required', 'AUTH_REQUIRED');
      }
      const allowed = required.every((p) => req.auth!.permissions.includes(p));
      if (!allowed) {
        await SecurityEventModel.create({
          eventType: 'ACCESS_DENIED',
          outcome: 'BLOCKED',
          userId: req.auth.userId,
          actorUserId: req.auth.userId,
          actorRole: req.auth.role,
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { method: req.method, path: req.originalUrl, required },
        });
        throw new ForbiddenError('Insufficient permissions for this operation', 'FORBIDDEN_PERMISSION');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Shared Srinu <-> Lasya AuthMiddlewareContract implementation backed by real JWT verification,
 * Argon2id identity persistence, session revocation, and fail-closed RBAC.
 */
export function createSharedAuthContract(config?: SharedAuthConfig): AuthMiddlewareContract {
  const authenticate = createAuthenticateMiddleware(config);

  const authorizeRoles = (...allowedRoles: UserRole[]): RequestHandler => {
    return (req: Request, _res: Response, next: NextFunction): void => {
      if (!req.auth) {
        next(new UnauthorizedError('Authentication required', 'AUTH_REQUIRED'));
        return;
      }

      // Explicitly block CUSTOMER (mappedRole === null) from business-owner/admin/investor contract routes
      if (!req.user || !allowedRoles.includes(req.user.role)) {
        next(new ForbiddenError('Insufficient role permissions', 'FORBIDDEN_ROLE'));
        return;
      }

      // Prevent SUPPORT_ADMIN or INVESTOR_VERIFIER from accessing business-owner admin verification routes
      // unless they actually hold business governance permissions or are ADMIN/SUPER_ADMIN
      if (
        req.user.role === 'admin' &&
        req.auth.role !== 'ADMIN' &&
        req.auth.role !== 'SUPER_ADMIN' &&
        !req.auth.permissions.includes('admin:business:verify') &&
        !req.auth.permissions.includes('admin:business:read')
      ) {
        next(
          new ForbiddenError(
            'Admin role lacks business governance permissions',
            'FORBIDDEN_PERMISSION',
          ),
        );
        return;
      }

      next();
    };
  };

  const authorizePermissions = (...perms: string[]): RequestHandler => {
    return (req: Request, _res: Response, next: NextFunction): void => {
      if (!req.auth) {
        next(new UnauthorizedError('Authentication required', 'AUTH_REQUIRED'));
        return;
      }
      const hasAll = perms.every((p) => (req.auth!.permissions as readonly string[]).includes(p));
      if (!hasAll) {
        next(new ForbiddenError('Insufficient permissions', 'FORBIDDEN_PERMISSION'));
        return;
      }
      next();
    };
  };

  return { authenticate, authorizeRoles, authorizePermissions };
}
