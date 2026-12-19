import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '../config/env';
import { SessionModel } from '../modules/auth/session.model';
import { verifyAccessToken } from '../modules/auth/token.service';
import { getEffectivePermissions, type Permission, type Role } from '../modules/rbac/permissions';
import { UserModel } from '../modules/users/user.model';
import { UnauthorizedError } from '../shared/errors';

export interface AuthContext {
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
    auth?: AuthContext;
  }
}

export function createAuthenticateMiddleware(config: AppEnv) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.header('authorization');
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('AUTH_MISSING_TOKEN', 'Missing bearer access token');
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('AUTH_MISSING_TOKEN', 'Missing bearer access token');
      }

      const claims = verifyAccessToken(token, config);

      const user = await UserModel.findById(claims.sub).lean();
      if (!user) {
        throw new UnauthorizedError('AUTH_USER_NOT_FOUND', 'Account is no longer available');
      }

      if (user.status !== 'ACTIVE') {
        throw new UnauthorizedError(
          `AUTH_ACCOUNT_${user.status}`,
          `Account is not active (status: ${user.status})`,
        );
      }

      if (user.tokenVersion !== claims.tv) {
        throw new UnauthorizedError('AUTH_TOKEN_REVOKED', 'Session credentials have been revoked');
      }

      const session = await SessionModel.findOne({
        _id: claims.sid,
        userId: user._id,
        status: 'ACTIVE',
      }).lean();

      if (!session || session.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedError('AUTH_SESSION_EXPIRED', 'Session is expired or revoked');
      }

      req.auth = {
        userId: user._id.toString(),
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        permissions: getEffectivePermissions(user.role, user.customPermissions),
        sessionId: session._id.toString(),
        tokenVersion: user.tokenVersion,
        jti: claims.jti,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}
