import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { createRateLimiter } from '../../middleware/rateLimit';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors';
import { recordSecurityEvent } from '../audit/securityEvent.model';
import { PERMISSIONS, SELF_REGISTER_ROLES, type SelfRegisterRole } from '../rbac/permissions';
import { UserModel } from '../users/user.model';
import { AuthService, toSafeUserView, type RequestMeta } from './auth.service';
import type { EmailDeliveryAdapter } from './email.adapter';
import { SessionModel } from './session.model';

export const REFRESH_COOKIE_NAME = 'lbi_refresh_token';

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one digit')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

const registerSchema = z.object({
  email: z.string().email().max(254),
  fullName: z.string().trim().min(2).max(120),
  password: passwordSchema,
  role: z.string().trim().min(1),
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

const resendVerificationSchema = z.object({
  email: z.string().email().max(254),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().min(1).max(120).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().email().max(254),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: passwordSchema,
});

const sessionIdParamSchema = z.object({
  sessionId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid session identifier'),
});

function extractMeta(req: Request): RequestMeta {
  return {
    ipAddress: req.ip ?? 'unknown',
    userAgent: req.header('user-agent') ?? 'unknown',
    requestId: req.requestId,
  };
}

function setRefreshCookie(res: Response, token: string, expiresAt: Date, config: AppEnv): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: config.COOKIE_SAMESITE,
    path: '/api/v1/auth',
    expires: expiresAt,
  });
}

function clearRefreshCookie(res: Response, config: AppEnv): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: config.COOKIE_SAMESITE,
    path: '/api/v1/auth',
  });
}

export function createAuthRouter(config: AppEnv, emailAdapter: EmailDeliveryAdapter): Router {
  const router = Router();
  const authService = new AuthService(config, emailAdapter);
  const authenticate = createAuthenticateMiddleware(config);

  const authRateLimiter = createRateLimiter({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    max: config.RATE_LIMIT_AUTH_MAX,
    message: 'Too many authentication attempts. Please try again later.',
  });

  router.post(
    '/register',
    authRateLimiter,
    validateBody(registerSchema),
    async (req, res, next) => {
      try {
        const requestedRole = req.body.role as string;
        if (!(SELF_REGISTER_ROLES as readonly string[]).includes(requestedRole)) {
          await recordSecurityEvent({
            eventType: 'ACCESS_DENIED',
            outcome: 'BLOCKED',
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
            metadata: { action: 'self_register_privileged_role_attempt', requestedRole },
          });
          throw new ForbiddenError(
            'FORBIDDEN_PRIVILEGE_ESCALATION',
            'Self-registration is permitted only for BUSINESS_OWNER, INVESTOR, or CUSTOMER roles.',
          );
        }

        const result = await authService.register(
          {
            email: req.body.email,
            fullName: req.body.fullName,
            password: req.body.password,
            role: requestedRole as SelfRegisterRole,
          },
          extractMeta(req),
        );
        res.status(201).json({ status: 'ok', data: result, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/verify-email',
    authRateLimiter,
    validateBody(verifyEmailSchema),
    async (req, res, next) => {
      try {
        const result = await authService.verifyEmail(req.body.token, extractMeta(req));
        res.status(200).json({ status: 'ok', data: result, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/resend-verification',
    authRateLimiter,
    validateBody(resendVerificationSchema),
    async (req, res, next) => {
      try {
        const result = await authService.resendVerification(req.body.email, extractMeta(req));
        res.status(200).json({ status: 'ok', data: result, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const result = await authService.login(req.body, extractMeta(req));
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt, config);
      res.status(200).json({
        status: 'ok',
        data: {
          user: result.user,
          permissions: result.permissions,
          accessToken: result.accessToken,
          expiresInMs: result.expiresInMs,
          sessionId: result.sessionId,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', authRateLimiter, async (req, res, next) => {
    try {
      const rawRefresh =
        (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) ??
        (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined);

      if (!rawRefresh) {
        clearRefreshCookie(res, config);
        throw new UnauthorizedError('AUTH_MISSING_REFRESH_TOKEN', 'Refresh token is required');
      }

      try {
        const result = await authService.refresh(rawRefresh, extractMeta(req));
        setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt, config);
        res.status(200).json({
          status: 'ok',
          data: {
            user: result.user,
            permissions: result.permissions,
            accessToken: result.accessToken,
            expiresInMs: result.expiresInMs,
            sessionId: result.sessionId,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        clearRefreshCookie(res, config);
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', authenticate, async (req, res, next) => {
    try {
      await authService.logoutSession(req.auth!.userId, req.auth!.sessionId, extractMeta(req));
      clearRefreshCookie(res, config);
      res.status(200).json({
        status: 'ok',
        data: { message: 'Signed out successfully' },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout-all', authenticate, async (req, res, next) => {
    try {
      const revokedCount = await authService.logoutAllSessions(req.auth!.userId, extractMeta(req));
      clearRefreshCookie(res, config);
      res.status(200).json({
        status: 'ok',
        data: { message: 'All active sessions revoked', revokedCount },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/forgot-password',
    authRateLimiter,
    validateBody(forgotPasswordSchema),
    async (req, res, next) => {
      try {
        const result = await authService.forgotPassword(req.body.email, extractMeta(req));
        res.status(200).json({ status: 'ok', data: result, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/reset-password',
    authRateLimiter,
    validateBody(resetPasswordSchema),
    async (req, res, next) => {
      try {
        const result = await authService.resetPassword(req.body, extractMeta(req));
        clearRefreshCookie(res, config);
        res.status(200).json({ status: 'ok', data: result, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/me',
    authenticate,
    requirePermission(PERMISSIONS.AUTH_PROFILE_READ_OWN),
    async (req, res, next) => {
      try {
        const user = await UserModel.findById(req.auth!.userId);
        if (!user) {
          throw new UnauthorizedError('AUTH_USER_NOT_FOUND', 'User not found');
        }
        res.status(200).json({
          status: 'ok',
          data: {
            user: toSafeUserView(user),
            permissions: req.auth!.permissions,
            sessionId: req.auth!.sessionId,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/sessions',
    authenticate,
    requirePermission(PERMISSIONS.AUTH_SESSION_READ_OWN),
    async (req, res, next) => {
      try {
        const sessions = await authService.listUserSessions(req.auth!.userId);
        res.status(200).json({
          status: 'ok',
          data: {
            currentSessionId: req.auth!.sessionId,
            sessions,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/sessions/:sessionId',
    authenticate,
    requirePermission(PERMISSIONS.AUTH_SESSION_REVOKE_OWN),
    validateParams(sessionIdParamSchema),
    async (req, res, next) => {
      try {
        const sessionId = req.params.sessionId as string;
        const target = await SessionModel.findById(sessionId);
        if (!target) {
          res.status(404).json({
            status: 'error',
            code: 'SESSION_NOT_FOUND',
            message: 'Session not found',
            requestId: req.requestId,
          });
          return;
        }

        await assertOwnership(req, target.userId.toString(), 'Session', sessionId);
        await authService.logoutSession(
          req.auth!.userId,
          sessionId,
          extractMeta(req),
          'SESSION_REVOKED',
        );

        if (sessionId === req.auth!.sessionId) {
          clearRefreshCookie(res, config);
        }

        res.status(200).json({
          status: 'ok',
          data: { message: 'Session revoked successfully', sessionId },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
