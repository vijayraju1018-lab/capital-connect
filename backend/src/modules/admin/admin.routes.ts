import { Router } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { AdminActionLogModel, AuditLogModel, recordAdminActionLog } from '../audit/audit.models';
import { recordSecurityEvent, SecurityEventModel } from '../audit/securityEvent.model';
import { toSafeUserView } from '../auth/auth.service';
import { RevokedTokenModel } from '../auth/revokedToken.model';
import { SessionModel } from '../auth/session.model';
import { BusinessModel, BusinessVerificationModel } from '../business/business.models';
import type { AiProvider } from '../ai/aiProvider';
import { isAdminRole, PERMISSIONS, ROLES, type Role } from '../rbac/permissions';
import { UserModel } from '../users/user.model';
import { attachAdminGovernanceRoutes } from './adminGovernance.routes';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const userIdParamSchema = z.object({
  userId: z.string().regex(objectIdRegex, 'Invalid user identifier'),
});

const businessIdParamSchema = z.object({
  businessId: z.string().regex(objectIdRegex, 'Invalid business identifier'),
});

const suspendBodySchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

const roleAssignSchema = z.object({
  role: z.enum(ROLES),
});

const verificationReviewSchema = z.object({
  decision: z.enum(['UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED']),
  reason: z.string().trim().min(5).max(500),
  visibilityTier: z.enum(['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC']).optional(),
});

export function createAdminRouter(config: AppEnv, aiProvider: AiProvider | null = null): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  router.get('/users', requirePermission(PERMISSIONS.ADMIN_USERS_READ), async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
      const [users, total] = await Promise.all([
        UserModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),
        UserModel.countDocuments({}),
      ]);
      res.status(200).json({
        status: 'ok',
        data: {
          users: users.map(toSafeUserView),
          pagination: buildPaginationMeta(total, page, limit),
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/users/:userId/suspend',
    requirePermission(PERMISSIONS.ADMIN_USERS_SUSPEND),
    validateParams(userIdParamSchema),
    validateBody(suspendBodySchema),
    async (req, res, next) => {
      try {
        const targetId = req.params.userId as string;
        if (targetId === req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_SELF_ACTION',
            'Administrators cannot suspend themselves',
          );
        }

        const target = await UserModel.findById(targetId);
        if (!target) {
          throw new NotFoundError('User not found', 'USER_NOT_FOUND');
        }

        if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
          throw new ForbiddenError(
            'FORBIDDEN_ADMIN_BOUNDARY',
            'Only SUPER_ADMIN may suspend administrative accounts',
          );
        }

        const prevStatus = target.status;
        const now = new Date();
        target.status = 'SUSPENDED';
        target.suspendedAt = now;
        target.suspendedReason = req.body.reason;
        target.suspendedBy = req.auth!.userId as unknown as typeof target.suspendedBy;
        target.tokenVersion += 1;
        await target.save();

        const sessions = await SessionModel.find({ userId: target._id, status: 'ACTIVE' });
        for (const s of sessions) {
          s.status = 'REVOKED';
          s.revokedAt = now;
          s.revokedReason = 'ACCOUNT_SUSPENDED';
          await s.save();
          await RevokedTokenModel.updateOne(
            { tokenHash: s.currentRefreshTokenHash },
            {
              $setOnInsert: {
                tokenHash: s.currentRefreshTokenHash,
                tokenType: 'refresh',
                userId: target._id,
                sessionId: s._id,
                tokenFamilyId: s.tokenFamilyId,
                reason: 'ACCOUNT_SUSPENDED',
                revokedAt: now,
                expiresAt: s.expiresAt,
              },
            },
            { upsert: true },
          );
        }

        await Promise.all([
          recordSecurityEvent({
            eventType: 'ACCOUNT_SUSPENDED',
            outcome: 'SUCCESS',
            userId: target._id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            targetUserId: target._id,
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
            metadata: { reason: req.body.reason, revokedSessions: sessions.length },
          }),
          recordAdminActionLog({
            adminUserId: req.auth!.userId,
            adminRole: req.auth!.role,
            action: 'USER_SUSPENDED',
            targetType: 'User',
            targetId: target._id.toString(),
            reason: req.body.reason,
            beforeState: { status: prevStatus },
            afterState: { status: 'SUSPENDED' },
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            user: toSafeUserView(target),
            revokedSessions: sessions.length,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/users/:userId/reactivate',
    requirePermission(PERMISSIONS.ADMIN_USERS_REACTIVATE),
    validateParams(userIdParamSchema),
    async (req, res, next) => {
      try {
        const targetId = req.params.userId as string;
        const target = await UserModel.findById(targetId);
        if (!target) {
          throw new NotFoundError('User not found', 'USER_NOT_FOUND');
        }

        if (isAdminRole(target.role) && req.auth!.role !== 'SUPER_ADMIN') {
          throw new ForbiddenError(
            'FORBIDDEN_ADMIN_BOUNDARY',
            'Only SUPER_ADMIN may reactivate administrative accounts',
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

        await Promise.all([
          recordSecurityEvent({
            eventType: 'ACCOUNT_REACTIVATED',
            outcome: 'SUCCESS',
            userId: target._id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            targetUserId: target._id,
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
          }),
          recordAdminActionLog({
            adminUserId: req.auth!.userId,
            adminRole: req.auth!.role,
            action: 'USER_REACTIVATED',
            targetType: 'User',
            targetId: target._id.toString(),
            reason: 'Account reactivated by administrator',
            beforeState: { status: prevStatus },
            afterState: { status: target.status },
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: { user: toSafeUserView(target) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/users/:userId/role',
    requirePermission(PERMISSIONS.SUPER_ADMIN_ROLE_ASSIGN),
    validateParams(userIdParamSchema),
    validateBody(roleAssignSchema),
    async (req, res, next) => {
      try {
        const targetId = req.params.userId as string;
        if (targetId === req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_SELF_ROLE_CHANGE',
            'Users cannot modify their own role or permissions',
          );
        }

        const target = await UserModel.findById(targetId);
        if (!target) {
          throw new NotFoundError('User not found', 'USER_NOT_FOUND');
        }

        const previousRole = target.role;
        target.role = req.body.role as Role;
        target.tokenVersion += 1;
        await target.save();

        await Promise.all([
          recordSecurityEvent({
            eventType: 'ROLE_CHANGED',
            outcome: 'SUCCESS',
            userId: target._id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            targetUserId: target._id,
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
            metadata: { previousRole, nextRole: target.role },
          }),
          recordAdminActionLog({
            adminUserId: req.auth!.userId,
            adminRole: req.auth!.role,
            action: 'USER_ROLE_CHANGED',
            targetType: 'User',
            targetId: target._id.toString(),
            reason: `Role updated from ${previousRole} to ${target.role}`,
            beforeState: { role: previousRole },
            afterState: { role: target.role },
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: { user: toSafeUserView(target) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Phase 2 Business Verification Governance ---
  router.post(
    '/businesses/:businessId/verification/review',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_VERIFY),
    validateParams(businessIdParamSchema),
    validateBody(verificationReviewSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        const verification = await BusinessVerificationModel.findOne({ businessId: business._id });
        if (!verification) {
          throw new NotFoundError('Verification record not found', 'VERIFICATION_NOT_FOUND');
        }

        const prevStatus = verification.status;
        const now = new Date();
        verification.status = req.body.decision;
        verification.reviewerUserId = req.auth!
          .userId as unknown as typeof verification.ownerUserId;
        verification.decisionReason = req.body.reason;
        verification.reviewedAt = now;
        verification.history.push({
          status: req.body.decision,
          actorUserId: req.auth!.userId as unknown as typeof verification.ownerUserId,
          reason: req.body.reason,
          timestamp: now,
        });
        await verification.save();

        if (req.body.decision === 'VERIFIED') {
          business.status = 'ACTIVE';
          business.visibilityTier = req.body.visibilityTier ?? 'INVESTOR_DISCLOSED';
          await business.save();
        } else if (req.body.decision === 'REJECTED') {
          business.status = 'DRAFT';
          business.visibilityTier = 'OWNER_PRIVATE';
          await business.save();
        }

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_VERIFICATION_REVIEWED',
          targetType: 'Business',
          targetId: business._id.toString(),
          reason: req.body.reason,
          beforeState: { verificationStatus: prevStatus },
          afterState: {
            verificationStatus: verification.status,
            businessStatus: business.status,
            visibilityTier: business.visibilityTier,
          },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: {
            businessId: business._id.toString(),
            verificationStatus: verification.status,
            businessStatus: business.status,
            visibilityTier: business.visibilityTier,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/audit-events',
    requirePermission(PERMISSIONS.ADMIN_AUDIT_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const [events, total] = await Promise.all([
          SecurityEventModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          SecurityEventModel.countDocuments({}),
        ]);
        res.status(200).json({
          status: 'ok',
          data: {
            events: events.map((e) => ({
              id: e._id.toString(),
              eventType: e.eventType,
              outcome: e.outcome,
              userId: e.userId?.toString(),
              actorUserId: e.actorUserId?.toString(),
              actorRole: e.actorRole,
              targetUserId: e.targetUserId?.toString(),
              resourceType: e.resourceType,
              resourceId: e.resourceId,
              requestId: e.requestId,
              metadata: e.metadata,
              createdAt: e.createdAt,
            })),
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/audit-logs',
    requirePermission(PERMISSIONS.ADMIN_AUDIT_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const [logs, total] = await Promise.all([
          AuditLogModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          AuditLogModel.countDocuments({}),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { logs, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/action-logs',
    requirePermission(PERMISSIONS.ADMIN_AUDIT_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const [actions, total] = await Promise.all([
          AdminActionLogModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          AdminActionLogModel.countDocuments({}),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { actions, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  attachAdminGovernanceRoutes(router, aiProvider);

  return router;
}
