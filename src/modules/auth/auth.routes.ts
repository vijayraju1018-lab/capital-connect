import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod/v3';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../core/utils';
import { loadSharedAuthConfig, SharedAuthConfig } from './auth.config';
import { createAuthenticateMiddleware, requirePermissions } from './auth.middleware';
import {
  AdminActionLogModel,
  SecurityEventModel,
  SessionModel,
  UserModel,
} from './auth.models';
import {
  AuthEmailAdapter,
  SafeNoopAuthEmailAdapter,
  SharedAuthService,
  toSafeUserView,
} from './auth.service';
import {
  ACCOUNT_STATUSES,
  ADMIN_ROLES,
  ALL_PERMISSIONS,
  isAdminRole,
  PERMISSIONS,
  Permission,
  ROLE_PERMISSIONS,
  ROLES,
  Role,
  SELF_REGISTER_ROLES,
  SUPER_ADMIN_ONLY_PERMISSIONS,
} from './permissions';

const REFRESH_COOKIE_NAME = 'lbi_refresh_token';
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  fullName: z.string().trim().min(2).max(120),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[a-z]/, 'Password must contain a lowercase letter')
    .regex(/[0-9]/, 'Password must contain a number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain a special character'),
  role: z.enum(SELF_REGISTER_ROLES),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().max(120).optional(),
});

const tokenSchema = z.object({ token: z.string().trim().min(16).max(256) });

const forgotPasswordSchema = z.object({ email: z.string().trim().email() });

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: registerSchema.shape.password,
});

const reasonSchema = z.object({ reason: z.string().trim().min(5).max(500) });

const userStatusSchema = z.object({
  status: z.enum(ACCOUNT_STATUSES),
  reason: z.string().trim().min(5).max(500),
});

const roleAssignSchema = z.object({ role: z.enum(ROLES) });

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const customPermissionsSchema = z.object({
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).max(40),
  reason: z.string().trim().min(5).max(500),
});

export interface AuthRouterOptions {
  config?: SharedAuthConfig;
  emailAdapter?: AuthEmailAdapter;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const config = options.config ?? loadSharedAuthConfig();
  const emailAdapter = options.emailAdapter ?? new SafeNoopAuthEmailAdapter();
  const service = new SharedAuthService(config, emailAdapter);
  const authenticate = createAuthenticateMiddleware(config);

  const authRateLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitAuthMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many authentication attempts. Please try again later.',
        },
        requestId: req.requestId,
      });
    },
  });

  const router = Router();

  router.post(
    '/register',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = registerSchema.parse(req.body);
      const result = await service.register(body, {
        ipAddress: req.ip ?? 'unknown',
        userAgent: req.header('user-agent') ?? 'unknown',
        requestId: req.requestId,
      });
      sendSuccess(res, {
        statusCode: 201,
        message: result.message,
        data: result,
      });
    }),
  );

  router.post(
    '/verify-email',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = tokenSchema.parse(req.body);
      const result = await service.verifyEmail(body.token, {
        ipAddress: req.ip ?? 'unknown',
        userAgent: req.header('user-agent') ?? 'unknown',
        requestId: req.requestId,
      });
      sendSuccess(res, { message: result.message, data: result });
    }),
  );

  router.post(
    '/resend-verification',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = forgotPasswordSchema.parse(req.body);
      const result = await service.resendVerification(body.email);
      sendSuccess(res, { message: result.message, data: result });
    }),
  );

  router.post(
    '/login',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = loginSchema.parse(req.body);
      const result = await service.login(body, {
        ipAddress: req.ip ?? 'unknown',
        userAgent: req.header('user-agent') ?? 'unknown',
        deviceName: body.deviceName,
        requestId: req.requestId,
      });

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: config.cookieSameSite,
        path: '/api/v1/auth',
        maxAge: result.refreshExpiresInMs,
      });

      sendSuccess(res, {
        message: 'Signed in successfully',
        data: {
          user: result.user,
          permissions: result.permissions,
          accessToken: result.accessToken,
          expiresInMs: result.expiresInMs,
          sessionId: result.sessionId,
        },
      });
    }),
  );

  router.post(
    '/refresh',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const cookieToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
        REFRESH_COOKIE_NAME
      ];
      const bodyToken =
        typeof (req.body as { refreshToken?: unknown })?.refreshToken === 'string'
          ? (req.body as { refreshToken: string }).refreshToken
          : undefined;
      const rawToken = cookieToken ?? bodyToken;
      if (!rawToken) {
        throw new UnauthorizedError('Missing refresh token', 'AUTH_MISSING_REFRESH_TOKEN');
      }

      const result = await service.refresh(rawToken, {
        ipAddress: req.ip ?? 'unknown',
        userAgent: req.header('user-agent') ?? 'unknown',
        requestId: req.requestId,
      });

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: config.cookieSameSite,
        path: '/api/v1/auth',
        maxAge: result.refreshExpiresInMs,
      });

      sendSuccess(res, {
        message: 'Session refreshed successfully',
        data: {
          user: result.user,
          permissions: result.permissions,
          accessToken: result.accessToken,
          expiresInMs: result.expiresInMs,
          sessionId: result.sessionId,
        },
      });
    }),
  );

  router.post(
    '/logout',
    authenticate,
    asyncHandler(async (req, res) => {
      await service.logoutSession(req.auth!.userId, req.auth!.sessionId, 'USER_LOGOUT');
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendSuccess(res, { message: 'Signed out successfully', data: { message: 'Signed out' } });
    }),
  );

  router.post(
    '/logout-all',
    authenticate,
    asyncHandler(async (req, res) => {
      const revokedSessions = await service.revokeAllUserSessions(
        req.auth!.userId,
        'USER_LOGOUT_ALL',
      );
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendSuccess(res, {
        message: 'All active sessions revoked',
        data: {
          message: 'All active sessions revoked',
          revokedSessions,
          revokedCount: revokedSessions,
        },
      });
    }),
  );

  router.post(
    '/forgot-password',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = forgotPasswordSchema.parse(req.body);
      const result = await service.requestPasswordReset(body.email);
      sendSuccess(res, { message: result.message, data: result });
    }),
  );

  router.post(
    '/reset-password',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = resetPasswordSchema.parse(req.body);
      const result = await service.resetPassword(body.token, body.newPassword);
      sendSuccess(res, { message: result.message, data: result });
    }),
  );

  router.get(
    '/me',
    authenticate,
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.auth!.userId);
      if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      sendSuccess(res, {
        message: 'Authenticated user profile fetched',
        data: {
          user: toSafeUserView(user),
          permissions: req.auth!.permissions,
          sessionId: req.auth!.sessionId,
        },
      });
    }),
  );

  router.get(
    '/sessions',
    authenticate,
    asyncHandler(async (req, res) => {
      const sessions = await SessionModel.find({ userId: req.auth!.userId })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
      sendSuccess(res, {
        message: 'User sessions fetched',
        data: {
          currentSessionId: req.auth!.sessionId,
          sessions: sessions.map((s) => ({
            id: s._id.toString(),
            deviceName: s.deviceName,
            userAgent: s.userAgent,
            ipAddress: s.ipAddress,
            status: s.status,
            lastUsedAt: s.lastUsedAt,
            expiresAt: s.expiresAt,
            createdAt: s.createdAt,
          })),
        },
      });
    }),
  );

  router.delete(
    '/sessions/:sessionId',
    authenticate,
    asyncHandler(async (req, res) => {
      const sessionId = String(req.params.sessionId ?? '');
      if (!OBJECT_ID_REGEX.test(sessionId)) {
        throw new BadRequestError('Invalid sessionId', 'INVALID_IDENTIFIER');
      }
      await service.logoutSession(req.auth!.userId, sessionId, 'USER_REVOKED_SESSION');
      sendSuccess(res, { message: 'Session revoked', data: { sessionId } });
    }),
  );

  return router;
}

export function createCoreAdminRouter(options: AuthRouterOptions = {}): Router {
  const config = options.config ?? loadSharedAuthConfig();
  const service = new SharedAuthService(config, options.emailAdapter ?? new SafeNoopAuthEmailAdapter());
  const authenticate = createAuthenticateMiddleware(config);

  const router = Router();
  router.use(authenticate);

  router.get(
    '/rbac/matrix',
    requirePermissions(PERMISSIONS.ADMIN_DASHBOARD_READ),
    asyncHandler(async (_req, res) => {
      sendSuccess(res, {
        message: 'RBAC permission matrix fetched',
        data: {
          roles: ROLES,
          adminRoles: ADMIN_ROLES,
          allPermissions: ALL_PERMISSIONS,
          rolePermissions: ROLE_PERMISSIONS,
        },
      });
    }),
  );

  router.get(
    '/users/directory',
    requirePermissions(PERMISSIONS.ADMIN_USERS_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const filter: Record<string, unknown> = {};
      const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      if (role && (ROLES as readonly string[]).includes(role)) {
        filter.role = role;
      }
      if (status && (ACCOUNT_STATUSES as readonly string[]).includes(status)) {
        filter.status = status;
      }
      if (q) {
        const rx = new RegExp(escapeRegex(q), 'i');
        filter.$or = [{ email: rx }, { fullName: rx }];
      }

      const [users, total] = await Promise.all([
        UserModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
        UserModel.countDocuments(filter),
      ]);

      const totalPages = Math.max(1, Math.ceil(total / limit));
      sendSuccess(res, {
        message: 'User directory fetched',
        data: {
          users: users.map(toSafeUserView),
          pagination: { total, page, limit, totalPages },
        },
      });
    }),
  );

  router.get(
    '/users',
    requirePermissions(PERMISSIONS.ADMIN_USERS_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;

      const [users, total] = await Promise.all([
        UserModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),
        UserModel.countDocuments({}),
      ]);

      sendPaginated(res, {
        message: 'Users fetched',
        data: users.map(toSafeUserView),
        page,
        limit,
        total,
      });
    }),
  );

  router.post(
    '/users/:userId/suspend',
    requirePermissions(PERMISSIONS.ADMIN_USERS_SUSPEND),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      if (targetId === req.auth!.userId) {
        throw new ForbiddenError('Administrators cannot suspend themselves', 'FORBIDDEN_SELF_ACTION');
      }
      const { reason } = reasonSchema.parse(req.body);

      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Only SUPER_ADMIN may suspend administrative accounts',
          'FORBIDDEN_ADMIN_BOUNDARY',
        );
      }

      const prevStatus = target.status;
      target.status = 'SUSPENDED';
      target.suspendedAt = new Date();
      target.suspendedReason = reason;
      target.suspendedBy = req.auth!.userId as unknown as typeof target.suspendedBy;
      await target.save();
      const revokedSessions = await service.revokeAllUserSessions(targetId, 'ACCOUNT_SUSPENDED');

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_SUSPENDED',
        targetType: 'User',
        targetId,
        reason,
        beforeState: { status: prevStatus },
        afterState: { status: 'SUSPENDED', revokedSessions },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'User suspended and active sessions revoked',
        data: { user: toSafeUserView(target), revokedSessions },
      });
    }),
  );

  router.post(
    '/users/:userId/reactivate',
    requirePermissions(PERMISSIONS.ADMIN_USERS_REACTIVATE),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Only SUPER_ADMIN may reactivate administrative accounts',
          'FORBIDDEN_ADMIN_BOUNDARY',
        );
      }

      const prevStatus = target.status;
      target.status = target.emailVerified ? 'ACTIVE' : 'PENDING_VERIFICATION';
      target.suspendedAt = undefined;
      target.suspendedReason = undefined;
      target.suspendedBy = undefined;
      target.failedLoginAttempts = 0;
      target.lockedUntil = undefined;
      await target.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_REACTIVATED',
        targetType: 'User',
        targetId,
        reason: 'Account reactivated by administrator',
        beforeState: { status: prevStatus },
        afterState: { status: target.status },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'User reactivated',
        data: { user: toSafeUserView(target) },
      });
    }),
  );

  router.patch(
    '/users/:userId/status',
    requirePermissions(PERMISSIONS.ADMIN_USERS_SUSPEND),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      if (targetId === req.auth!.userId) {
        throw new ForbiddenError('Cannot modify your own account status', 'FORBIDDEN_SELF_ACTION');
      }
      const { status, reason } = userStatusSchema.parse(req.body);
      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Only SUPER_ADMIN may change status of administrative accounts',
          'FORBIDDEN_ADMIN_BOUNDARY',
        );
      }

      const prevStatus = target.status;
      target.status = status;
      if (status !== 'ACTIVE') {
        target.tokenVersion += 1;
      }
      await target.save();
      if (status === 'SUSPENDED' || status === 'DISABLED' || status === 'LOCKED') {
        await service.revokeAllUserSessions(targetId, `STATUS_${status}`);
      }

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_STATUS_UPDATED',
        targetType: 'User',
        targetId,
        reason,
        beforeState: { status: prevStatus },
        afterState: { status: target.status },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'User account status updated',
        data: { user: toSafeUserView(target) },
      });
    }),
  );

  router.post(
    '/users/:userId/sessions/revoke',
    requirePermissions(PERMISSIONS.ADMIN_USERS_SESSIONS_REVOKE),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      const { reason } = reasonSchema.parse(req.body);
      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Only SUPER_ADMIN may revoke administrative account sessions',
          'FORBIDDEN_ADMIN_BOUNDARY',
        );
      }

      const revokedSessions = await service.revokeAllUserSessions(targetId, 'ADMIN_REVOKED_SESSIONS');

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_SESSIONS_REVOKED',
        targetType: 'User',
        targetId,
        reason,
        afterState: { revokedSessions },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'User sessions revoked',
        data: { userId: targetId, revokedSessions },
      });
    }),
  );

  router.patch(
    '/users/:userId/role',
    requirePermissions(PERMISSIONS.SUPER_ADMIN_ROLE_ASSIGN),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      if (targetId === req.auth!.userId) {
        throw new ForbiddenError('Users cannot modify their own role', 'FORBIDDEN_SELF_ROLE_CHANGE');
      }
      const { role } = roleAssignSchema.parse(req.body);
      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

      const prevRole = target.role;
      target.role = role as Role;
      target.tokenVersion += 1;
      await target.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_ROLE_CHANGED',
        targetType: 'User',
        targetId,
        reason: `Role updated from ${prevRole} to ${target.role}`,
        beforeState: { role: prevRole },
        afterState: { role: target.role },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, { message: 'User role updated', data: { user: toSafeUserView(target) } });
    }),
  );

  router.patch(
    '/users/:userId/permissions',
    requirePermissions(PERMISSIONS.SUPER_ADMIN_PERMISSION_ASSIGN),
    asyncHandler(async (req, res) => {
      const targetId = String(req.params.userId ?? '');
      if (!OBJECT_ID_REGEX.test(targetId)) {
        throw new BadRequestError('Invalid userId', 'INVALID_IDENTIFIER');
      }
      if (targetId === req.auth!.userId) {
        throw new ForbiddenError(
          'Administrators cannot modify their own permissions',
          'FORBIDDEN_SELF_PERMISSION_CHANGE',
        );
      }
      const { permissions, reason } = customPermissionsSchema.parse(req.body);
      const target = await UserModel.findById(targetId);
      if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

      const uniquePerms = Array.from(new Set(permissions));
      if (
        target.role !== 'SUPER_ADMIN' &&
        uniquePerms.some((p) => SUPER_ADMIN_ONLY_PERMISSIONS.includes(p))
      ) {
        throw new ForbiddenError(
          'SUPER_ADMIN-only permissions cannot be granted to non-SUPER_ADMIN accounts',
          'FORBIDDEN_PRIVILEGE_ESCALATION',
        );
      }

      const prev = target.customPermissions ?? [];
      target.customPermissions = uniquePerms;
      target.tokenVersion += 1;
      await target.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'USER_PERMISSIONS_UPDATED',
        targetType: 'User',
        targetId,
        reason,
        beforeState: { customPermissions: prev },
        afterState: { customPermissions: uniquePerms },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'User custom permissions updated',
        data: { user: toSafeUserView(target) },
      });
    }),
  );

  router.get(
    '/audit-events',
    requirePermissions(PERMISSIONS.ADMIN_AUDIT_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
      const skip = (page - 1) * limit;
      const [events, total] = await Promise.all([
        SecurityEventModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        SecurityEventModel.countDocuments({}),
      ]);
      sendPaginated(res, { message: 'Security audit events fetched', data: events, page, limit, total });
    }),
  );

  router.get(
    '/action-logs',
    requirePermissions(PERMISSIONS.ADMIN_AUDIT_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
      const skip = (page - 1) * limit;
      const [actions, total] = await Promise.all([
        AdminActionLogModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        AdminActionLogModel.countDocuments({}),
      ]);
      sendPaginated(res, { message: 'Admin action logs fetched', data: actions, page, limit, total });
    }),
  );

  return router;
}
