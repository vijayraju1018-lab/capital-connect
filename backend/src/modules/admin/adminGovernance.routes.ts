import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import type { AiProvider } from '../ai/aiProvider';
import { AgreementTemplateModel, AgreementVersionModel } from '../agreements/agreements.models';
import { AdminActionLogModel, AuditLogModel, recordAdminActionLog } from '../audit/audit.models';
import { recordSecurityEvent, SecurityEventModel } from '../audit/securityEvent.model';
import { toSafeUserView } from '../auth/auth.service';
import { RevokedTokenModel } from '../auth/revokedToken.model';
import { SessionModel } from '../auth/session.model';
import {
  BusinessCategoryModel,
  BusinessDocumentModel,
  BusinessModel,
  BusinessOwnershipModel,
  BusinessProfileModel,
  BusinessRegistrationModel,
  BusinessVerificationModel,
} from '../business/business.models';
import {
  InvestorBusinessInterestModel,
  InvestorPreferencesModel,
  InvestorVerificationModel,
} from '../investor/investor.models';
import { InvestorProfileModel } from '../investor/investorProfile.model';
import {
  ACCOUNT_STATUSES,
  ADMIN_ROLES,
  ALL_PERMISSIONS,
  isAdminRole,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  SUPER_ADMIN_ONLY_PERMISSIONS,
  type Permission,
} from '../rbac/permissions';
import { UserModel } from '../users/user.model';
import {
  ADMIN_AI_MODES,
  computeAdminDashboard,
  computePlatformAnalytics,
  runAdminAiAnalyst,
} from './adminAnalyticsAi.service';
import {
  COMPLIANCE_CASE_STATUSES,
  COMPLIANCE_CASE_TYPES,
  ComplianceCaseModel,
  DocumentReviewAuditModel,
  getOrCreatePlatformConfig,
  InvestmentOpportunityModel,
  OPPORTUNITY_PUBLICATION_STATUSES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  SupportTicketModel,
} from './governance.models';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const idParam = (key: string) =>
  z.object({ [key]: z.string().regex(objectIdRegex, `Invalid ${key}`) });

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertNotAdminBoundaryViolation(
  targetRole: string,
  actorRole: string,
  actionLabel: string,
) {
  if (isAdminRole(targetRole as (typeof ROLES)[number]) && actorRole !== 'SUPER_ADMIN') {
    throw new ForbiddenError(
      'FORBIDDEN_ADMIN_BOUNDARY',
      `Only SUPER_ADMIN may ${actionLabel} administrative accounts`,
    );
  }
}

const userStatusSchema = z.object({
  status: z.enum(ACCOUNT_STATUSES),
  reason: z.string().trim().min(5).max(500),
});

const customPermissionsSchema = z.object({
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).max(40),
  reason: z.string().trim().min(5).max(500),
});

const reasonBodySchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

const disclosureSchema = z.object({
  visibilityTier: z.enum(['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC']),
  reason: z.string().trim().min(5).max(500),
});

const categoryCreateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/)
    .min(2)
    .max(80),
  name: z.string().trim().min(2).max(120),
  sector: z.enum([
    'INDUSTRIAL_MECHANICAL',
    'MANUFACTURING',
    'TRADING',
    'SERVICES',
    'AGRI',
    'RETAIL',
    'OTHER',
  ]),
  isActive: z.boolean().optional(),
});

const categoryUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  sector: z
    .enum([
      'INDUSTRIAL_MECHANICAL',
      'MANUFACTURING',
      'TRADING',
      'SERVICES',
      'AGRI',
      'RETAIL',
      'OTHER',
    ])
    .optional(),
  isActive: z.boolean().optional(),
});

const investorKycReviewSchema = z.object({
  decision: z.enum(['UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED']),
  reason: z.string().trim().min(5).max(500),
});

const complianceFlagSchema = z.object({
  flagType: z.string().trim().min(2).max(80),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  note: z.string().trim().min(5).max(500),
});

const opportunityCreateSchema = z.object({
  businessId: z.string().regex(objectIdRegex),
  title: z.string().trim().min(4).max(180),
  summary: z.string().trim().min(10).max(2000),
  targetAmountPaise: z.number().int().nonnegative(),
  fundingPurpose: z.string().trim().min(4).max(300),
  businessStage: z.enum(['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION']).default('ESTABLISHED'),
  proposedTerms: z.string().trim().max(1500).optional(),
});

const opportunityReviewSchema = z.object({
  decision: z.enum(['PUBLISHED', 'REJECTED', 'CORRECTION_REQUIRED', 'UNPUBLISHED']),
  reason: z.string().trim().min(5).max(500),
});

const opportunityReportResolveSchema = z.object({
  status: z.enum(['REVIEWED', 'DISMISSED']),
  resolutionNote: z.string().trim().min(5).max(500),
});

const documentReviewSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']),
  comment: z.string().trim().min(3).max(500),
});

const complianceCaseCreateSchema = z.object({
  caseType: z.enum(COMPLIANCE_CASE_TYPES),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  targetUserId: z.string().regex(objectIdRegex).optional(),
  businessId: z.string().regex(objectIdRegex).optional(),
  title: z.string().trim().min(4).max(180),
  description: z.string().trim().min(5).max(2500),
});

const complianceCaseUpdateSchema = z.object({
  status: z.enum(COMPLIANCE_CASE_STATUSES),
  note: z.string().trim().min(3).max(500),
  assignedAdminUserId: z.string().regex(objectIdRegex).optional(),
});

const ticketUpdateSchema = z.object({
  status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
  priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
  assignedAdminUserId: z.string().regex(objectIdRegex).nullable().optional(),
  note: z.string().trim().min(3).max(500),
});

const ticketAdminResponseSchema = z.object({
  visibility: z.enum(['USER_VISIBLE', 'INTERNAL_NOTE']),
  message: z.string().trim().min(1).max(2000),
});

const platformConfigUpdateSchema = z.object({
  industries: z.array(z.string().trim().min(2).max(100)).max(100).optional(),
  locations: z
    .array(
      z.object({
        state: z.string().trim().min(2).max(80),
        districts: z.array(
          z.object({
            name: z.string().trim().min(2).max(80),
            cities: z.array(z.string().trim().min(2).max(80)),
          }),
        ),
      }),
    )
    .max(50)
    .optional(),
  verificationRequirements: z
    .object({
      businessRequiredDocs: z.array(z.string().trim().min(2).max(80)).max(20),
      investorRequiredDocs: z.array(z.string().trim().min(2).max(80)).max(20),
      manualReviewMandatory: z.boolean(),
    })
    .optional(),
  announcement: z
    .object({
      title: z.string().trim().min(3).max(140),
      message: z.string().trim().min(5).max(1000),
      audience: z.enum(['ALL', 'OWNERS', 'INVESTORS', 'CUSTOMERS']).default('ALL'),
      active: z.boolean().default(true),
    })
    .optional(),
  notificationTemplate: z
    .object({
      key: z.string().trim().min(2).max(80),
      channel: z.enum(['EMAIL', 'IN_APP']),
      subject: z.string().trim().min(3).max(160),
      body: z.string().trim().min(5).max(2000),
    })
    .optional(),
  featureFlags: z
    .object({
      businessOnboarding: z.boolean().optional(),
      investorDiscovery: z.boolean().optional(),
      aiAnalyst: z.boolean().optional(),
      supportTickets: z.boolean().optional(),
      customerDirectory: z.boolean().optional(),
    })
    .optional(),
  publicContent: z
    .object({
      tagline: z.string().trim().min(5).max(200).optional(),
      supportEmail: z.string().trim().email().max(120).optional(),
      disclaimer: z.string().trim().min(10).max(600).optional(),
    })
    .optional(),
  reason: z.string().trim().min(5).max(500),
});

const aiAnalystBodySchema = z.object({
  mode: z.enum(ADMIN_AI_MODES).default('PLATFORM_SUMMARY'),
});

export function attachAdminGovernanceRoutes(router: Router, aiProvider: AiProvider | null): void {
  // 1. Admin Dashboard (real DB aggregations)
  router.get(
    '/dashboard',
    requirePermission(PERMISSIONS.ADMIN_DASHBOARD_READ),
    async (req, res, next) => {
      try {
        const dashboard = await computeAdminDashboard();
        res.status(200).json({ status: 'ok', data: dashboard, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 2. RBAC Matrix Metadata
  router.get('/rbac/matrix', requirePermission(PERMISSIONS.ADMIN_DASHBOARD_READ), (req, res) => {
    res.status(200).json({
      status: 'ok',
      data: {
        roles: ROLES,
        adminRoles: ADMIN_ROLES,
        allPermissions: ALL_PERMISSIONS,
        rolePermissions: ROLE_PERMISSIONS,
      },
      requestId: req.requestId,
    });
  });

  // 3. User Directory (search, role, status, pagination)
  router.get(
    '/users/directory',
    requirePermission(PERMISSIONS.ADMIN_USERS_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        const role = typeof req.query.role === 'string' ? req.query.role : undefined;
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

        if (role && (ROLES as readonly string[]).includes(role)) {
          filter.role = role;
        }
        if (status && (ACCOUNT_STATUSES as readonly string[]).includes(status)) {
          filter.status = status;
        }
        if (q) {
          const rx = new RegExp(escapeRegex(q), 'i');
          filter.$or = mongoose.trusted([{ email: rx }, { fullName: rx }]);
        }

        const [users, total] = await Promise.all([
          UserModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          UserModel.countDocuments(filter),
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
    },
  );

  // 4. User Account Status Management
  router.patch(
    '/users/:userId/status',
    requirePermission(PERMISSIONS.ADMIN_USERS_SUSPEND),
    validateParams(idParam('userId')),
    validateBody(userStatusSchema),
    async (req, res, next) => {
      try {
        const targetId = req.params.userId as string;
        if (targetId === req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_SELF_ACTION',
            'Cannot modify your own account status',
          );
        }
        const target = await UserModel.findById(targetId);
        if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

        assertNotAdminBoundaryViolation(target.role, req.auth!.role, 'change status of');

        const prevStatus = target.status;
        target.status = req.body.status;
        if (req.body.status !== 'ACTIVE') {
          target.tokenVersion += 1;
        }
        await target.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'USER_STATUS_UPDATED',
          targetType: 'User',
          targetId: target._id.toString(),
          reason: req.body.reason,
          beforeState: { status: prevStatus },
          afterState: { status: target.status },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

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

  // 5. Custom Permission Assignment (SUPER_ADMIN only; prevents privilege escalation)
  router.patch(
    '/users/:userId/permissions',
    requirePermission(PERMISSIONS.SUPER_ADMIN_PERMISSION_ASSIGN),
    validateParams(idParam('userId')),
    validateBody(customPermissionsSchema),
    async (req, res, next) => {
      try {
        const targetId = req.params.userId as string;
        if (targetId === req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_SELF_PERMISSION_CHANGE',
            'Administrators cannot modify their own permissions',
          );
        }
        const target = await UserModel.findById(targetId);
        if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

        const requested: Permission[] = Array.from(new Set(req.body.permissions as Permission[]));
        if (
          target.role !== 'SUPER_ADMIN' &&
          requested.some((p) => SUPER_ADMIN_ONLY_PERMISSIONS.includes(p))
        ) {
          throw new ForbiddenError(
            'FORBIDDEN_PRIVILEGE_ESCALATION',
            'SUPER_ADMIN-only permissions cannot be granted to non-SUPER_ADMIN accounts',
          );
        }

        const beforePerms = target.customPermissions ?? [];
        target.customPermissions = requested;
        target.tokenVersion += 1;
        await target.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'USER_PERMISSIONS_UPDATED',
          targetType: 'User',
          targetId: target._id.toString(),
          reason: req.body.reason,
          beforeState: { customPermissions: beforePerms },
          afterState: { customPermissions: requested },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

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

  // 6. Admin Session Revocation for Target User
  router.post(
    '/users/:userId/sessions/revoke',
    requirePermission(PERMISSIONS.ADMIN_USERS_SESSIONS_REVOKE),
    validateParams(idParam('userId')),
    validateBody(reasonBodySchema),
    async (req, res, next) => {
      try {
        const target = await UserModel.findById(req.params.userId);
        if (!target) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

        assertNotAdminBoundaryViolation(target.role, req.auth!.role, 'revoke sessions for');

        const now = new Date();
        target.tokenVersion += 1;
        await target.save();

        const sessions = await SessionModel.find({ userId: target._id, status: 'ACTIVE' });
        for (const s of sessions) {
          s.status = 'REVOKED';
          s.revokedAt = now;
          s.revokedReason = 'ADMIN_REVOKED';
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
                reason: 'ADMIN_REVOKED',
                revokedAt: now,
                expiresAt: s.expiresAt,
              },
            },
            { upsert: true },
          );
        }

        await Promise.all([
          recordSecurityEvent({
            eventType: 'SESSION_REVOKED',
            outcome: 'SUCCESS',
            userId: target._id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            targetUserId: target._id,
            ipAddress: req.ip,
            requestId: req.requestId,
            metadata: { revokedSessions: sessions.length },
          }),
          recordAdminActionLog({
            adminUserId: req.auth!.userId,
            adminRole: req.auth!.role,
            action: 'USER_SESSIONS_REVOKED',
            targetType: 'User',
            targetId: target._id.toString(),
            reason: req.body.reason,
            afterState: { revokedSessions: sessions.length },
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: { userId: target._id.toString(), revokedSessions: sessions.length },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 7. User Activity History
  router.get(
    '/users/:userId/activity',
    requirePermission(PERMISSIONS.ADMIN_USERS_READ),
    validateParams(idParam('userId')),
    async (req, res, next) => {
      try {
        const userId = req.params.userId as string;
        const [securityEvents, auditLogs, activeSessions] = await Promise.all([
          SecurityEventModel.find({
            $or: mongoose.trusted([{ userId }, { actorUserId: userId }, { targetUserId: userId }]),
          })
            .sort({ createdAt: -1 })
            .limit(30)
            .lean(),
          AuditLogModel.find({ actorUserId: userId }).sort({ createdAt: -1 }).limit(30).lean(),
          SessionModel.find({ userId })
            .select('deviceName ipAddress status lastUsedAt expiresAt createdAt')
            .sort({ createdAt: -1 })
            .limit(15)
            .lean(),
        ]);

        res.status(200).json({
          status: 'ok',
          data: { securityEvents, auditLogs, sessions: activeSessions },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 8. Business Directory & Inspection
  router.get(
    '/businesses',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        if (typeof req.query.status === 'string' && req.query.status) {
          filter.status = req.query.status;
        }
        if (typeof req.query.state === 'string' && req.query.state) {
          filter.state = req.query.state;
        }
        if (typeof req.query.visibilityTier === 'string' && req.query.visibilityTier) {
          filter.visibilityTier = req.query.visibilityTier;
        }
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        if (q) {
          const rx = new RegExp(escapeRegex(q), 'i');
          filter.$or = mongoose.trusted([
            { legalName: rx },
            { tradeName: rx },
            { categoryName: rx },
          ]);
        }

        const verificationStatus =
          typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : '';
        const allowedBizVerifStatuses = [
          'DRAFT',
          'PENDING',
          'UNDER_REVIEW',
          'ACTION_REQUIRED',
          'VERIFIED',
          'REJECTED',
        ] as const;
        if (
          verificationStatus &&
          (allowedBizVerifStatuses as readonly string[]).includes(verificationStatus)
        ) {
          const matchedVerifs = await BusinessVerificationModel.find({
            status: verificationStatus as (typeof allowedBizVerifStatuses)[number],
          })
            .select('businessId')
            .lean();
          filter._id = mongoose.trusted({ $in: matchedVerifs.map((v) => v.businessId) });
        }

        const [businesses, total] = await Promise.all([
          BusinessModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
          BusinessModel.countDocuments(filter),
        ]);

        const bizIds = businesses.map((b) => b._id);
        const verifs = await BusinessVerificationModel.find({
          businessId: mongoose.trusted({ $in: bizIds }),
        }).lean();
        const verifMap = new Map(verifs.map((v) => [v.businessId.toString(), v]));

        res.status(200).json({
          status: 'ok',
          data: {
            businesses: businesses.map((b) => {
              const v = verifMap.get(b._id.toString());
              return {
                id: b._id.toString(),
                ownerUserId: b.ownerUserId.toString(),
                legalName: b.legalName,
                tradeName: b.tradeName,
                categoryName: b.categoryName,
                entityType: b.entityType,
                state: b.state,
                district: b.district,
                city: b.city,
                status: b.status,
                visibilityTier: b.visibilityTier,
                verificationStatus: v?.status ?? 'DRAFT',
                verificationSubmittedAt: v?.submittedAt,
                verificationReviewedAt: v?.reviewedAt,
                createdAt: b.createdAt,
              };
            }),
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
    '/businesses/:businessId',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_READ),
    validateParams(idParam('businessId')),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId).lean();
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

        const [profile, registration, verification, ownerships, documents, opportunity, owner] =
          await Promise.all([
            BusinessProfileModel.findOne({ businessId: business._id }).lean(),
            BusinessRegistrationModel.findOne({ businessId: business._id }).lean(),
            BusinessVerificationModel.findOne({ businessId: business._id }).lean(),
            BusinessOwnershipModel.find({ businessId: business._id }).lean(),
            BusinessDocumentModel.find({ businessId: business._id }).sort({ createdAt: -1 }).lean(),
            InvestmentOpportunityModel.findOne({ businessId: business._id }).lean(),
            UserModel.findById(business.ownerUserId),
          ]);

        res.status(200).json({
          status: 'ok',
          data: {
            business,
            owner: owner ? toSafeUserView(owner) : null,
            profile,
            registration,
            verification,
            ownerships,
            documents,
            opportunity,
            verificationNotice:
              'Verification is manual administrative review only. No government registry API integration is claimed.',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 9. Business Suspend / Reactivate / Disclosure Tier
  router.post(
    '/businesses/:businessId/suspend',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    validateParams(idParam('businessId')),
    validateBody(reasonBodySchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

        const prev = { status: business.status, visibilityTier: business.visibilityTier };
        business.status = 'SUSPENDED';
        business.visibilityTier = 'OWNER_PRIVATE';
        await business.save();

        await InvestmentOpportunityModel.updateMany(
          { businessId: business._id, publicationStatus: 'PUBLISHED' },
          {
            $set: { publicationStatus: 'UNPUBLISHED', reviewReason: 'Business suspended by admin' },
          },
        );

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_SUSPENDED',
          targetType: 'Business',
          targetId: business._id.toString(),
          reason: req.body.reason,
          beforeState: prev,
          afterState: { status: business.status, visibilityTier: business.visibilityTier },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { business }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/businesses/:businessId/reactivate',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    validateParams(idParam('businessId')),
    validateBody(reasonBodySchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

        const prevStatus = business.status;
        business.status = 'ACTIVE';
        await business.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_REACTIVATED',
          targetType: 'Business',
          targetId: business._id.toString(),
          reason: req.body.reason,
          beforeState: { status: prevStatus },
          afterState: { status: business.status },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { business }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/businesses/:businessId/disclosure',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    validateParams(idParam('businessId')),
    validateBody(disclosureSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

        const prevTier = business.visibilityTier;
        business.visibilityTier = req.body.visibilityTier;
        await business.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_DISCLOSURE_UPDATED',
          targetType: 'Business',
          targetId: business._id.toString(),
          reason: req.body.reason,
          beforeState: { visibilityTier: prevTier },
          afterState: { visibilityTier: business.visibilityTier },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { business }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 10. Business Category Management
  router.get(
    '/categories',
    requirePermission(PERMISSIONS.ADMIN_BUSINESS_READ),
    async (req, res, next) => {
      try {
        const categories = await BusinessCategoryModel.find({}).sort({ name: 1 }).lean();
        res.status(200).json({ status: 'ok', data: { categories }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/categories',
    requirePermission(PERMISSIONS.ADMIN_CONFIG_MANAGE),
    validateBody(categoryCreateSchema),
    async (req, res, next) => {
      try {
        const existing = await BusinessCategoryModel.findOne({ slug: req.body.slug }).lean();
        if (existing) {
          throw new ConflictError('CATEGORY_EXISTS', 'Business category slug already exists');
        }
        const category = await BusinessCategoryModel.create(req.body);
        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_CATEGORY_CREATED',
          targetType: 'BusinessCategory',
          targetId: category._id.toString(),
          reason: `Created category ${category.name}`,
          afterState: { slug: category.slug, sector: category.sector },
          ipAddress: req.ip,
          requestId: req.requestId,
        });
        res.status(201).json({ status: 'ok', data: { category }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/categories/:categoryId',
    requirePermission(PERMISSIONS.ADMIN_CONFIG_MANAGE),
    validateParams(idParam('categoryId')),
    validateBody(categoryUpdateSchema),
    async (req, res, next) => {
      try {
        const category = await BusinessCategoryModel.findByIdAndUpdate(
          req.params.categoryId,
          { $set: req.body },
          { returnDocument: 'after' },
        );
        if (!category) throw new NotFoundError('Category not found', 'CATEGORY_NOT_FOUND');
        res.status(200).json({ status: 'ok', data: { category }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 11. Investor Directory, Verification Queue, Compliance Flags & Enquiry Monitoring
  router.get(
    '/investors',
    requirePermission(PERMISSIONS.ADMIN_INVESTOR_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const userFilter: Record<string, unknown> = { role: 'INVESTOR' };
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        if (q) {
          const rx = new RegExp(escapeRegex(q), 'i');
          userFilter.$or = mongoose.trusted([{ email: rx }, { fullName: rx }]);
        }

        const kycStatus = typeof req.query.kycStatus === 'string' ? req.query.kycStatus : '';
        const allowedKycStatuses = [
          'NOT_STARTED',
          'PENDING',
          'UNDER_REVIEW',
          'ACTION_REQUIRED',
          'VERIFIED',
          'REJECTED',
        ] as const;
        if (kycStatus && (allowedKycStatuses as readonly string[]).includes(kycStatus)) {
          const matchedKyc = await InvestorVerificationModel.find({
            kycStatus: kycStatus as (typeof allowedKycStatuses)[number],
          })
            .select('investorUserId')
            .lean();
          userFilter._id = mongoose.trusted({ $in: matchedKyc.map((k) => k.investorUserId) });
        }

        const [users, total] = await Promise.all([
          UserModel.find(userFilter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          UserModel.countDocuments(userFilter),
        ]);

        const ids = users.map((u) => u._id);
        const [profiles, verifs] = await Promise.all([
          InvestorProfileModel.find({ investorUserId: mongoose.trusted({ $in: ids }) }).lean(),
          InvestorVerificationModel.find({ investorUserId: mongoose.trusted({ $in: ids }) }).lean(),
        ]);

        const profileMap = new Map(profiles.map((p) => [p.investorUserId.toString(), p]));
        const verifMap = new Map(verifs.map((v) => [v.investorUserId.toString(), v]));

        res.status(200).json({
          status: 'ok',
          data: {
            investors: users.map((u) => {
              const p = profileMap.get(u._id.toString());
              const v = verifMap.get(u._id.toString());
              return {
                user: toSafeUserView(u),
                displayName: p?.displayName ?? u.fullName,
                investorType: p?.investorType ?? 'INDIVIDUAL',
                kycStatus: v?.kycStatus ?? p?.kycStatus ?? 'NOT_STARTED',
                panMasked: v?.panMasked ?? null,
                complianceFlagCount: (v?.complianceFlags ?? []).filter((f) => !f.resolved).length,
                reviewedAt: v?.reviewedAt ?? null,
              };
            }),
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
    '/investors/enquiries/monitor',
    requirePermission(PERMISSIONS.ADMIN_INVESTOR_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const [enquiries, total] = await Promise.all([
          InvestorBusinessInterestModel.find({})
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          InvestorBusinessInterestModel.countDocuments({}),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { enquiries, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/investors/:userId',
    requirePermission(PERMISSIONS.ADMIN_INVESTOR_READ),
    validateParams(idParam('userId')),
    async (req, res, next) => {
      try {
        const user = await UserModel.findOne({ _id: req.params.userId, role: 'INVESTOR' });
        if (!user) throw new NotFoundError('Investor not found', 'INVESTOR_NOT_FOUND');

        const [profile, preferences, verification, enquiryCount] = await Promise.all([
          InvestorProfileModel.findOne({ investorUserId: user._id }).lean(),
          InvestorPreferencesModel.findOne({ investorUserId: user._id }).lean(),
          InvestorVerificationModel.findOne({ investorUserId: user._id }).lean(),
          InvestorBusinessInterestModel.countDocuments({ investorUserId: user._id }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            user: toSafeUserView(user),
            profile: profile
              ? {
                  displayName: profile.displayName,
                  investorType: profile.investorType,
                  kycStatus: profile.kycStatus,
                  preferredStates: profile.preferredStates,
                }
              : null,
            preferences,
            verification,
            enquiryCount,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/investors/:userId/verification/review',
    requirePermission(PERMISSIONS.ADMIN_INVESTOR_KYC_REVIEW),
    validateParams(idParam('userId')),
    validateBody(investorKycReviewSchema),
    async (req, res, next) => {
      try {
        const user = await UserModel.findOne({ _id: req.params.userId, role: 'INVESTOR' });
        if (!user) throw new NotFoundError('Investor not found', 'INVESTOR_NOT_FOUND');

        let verification = await InvestorVerificationModel.findOne({ investorUserId: user._id });
        if (!verification) {
          verification = await InvestorVerificationModel.create({
            investorUserId: user._id,
            kycStatus: 'PENDING',
          });
        }

        const prevStatus = verification.kycStatus;
        const now = new Date();
        verification.kycStatus = req.body.decision;
        verification.reviewerUserId = req.auth!
          .userId as unknown as typeof verification.investorUserId;
        verification.decisionReason = req.body.reason;
        verification.reviewedAt = now;
        verification.history.push({
          status: req.body.decision,
          actorUserId: req.auth!.userId as unknown as typeof verification.investorUserId,
          reason: req.body.reason,
          timestamp: now,
        });
        await verification.save();

        const profileStatus =
          req.body.decision === 'VERIFIED'
            ? 'VERIFIED'
            : req.body.decision === 'REJECTED'
              ? 'REJECTED'
              : 'PENDING';
        await InvestorProfileModel.updateOne(
          { investorUserId: user._id },
          { $set: { kycStatus: profileStatus } },
        );

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'INVESTOR_KYC_REVIEWED',
          targetType: 'InvestorVerification',
          targetId: user._id.toString(),
          reason: req.body.reason,
          beforeState: { kycStatus: prevStatus },
          afterState: { kycStatus: verification.kycStatus },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: {
            investorUserId: user._id.toString(),
            kycStatus: verification.kycStatus,
            reviewedAt: verification.reviewedAt,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/investors/:userId/compliance-flags',
    requirePermission(PERMISSIONS.ADMIN_INVESTOR_COMPLIANCE),
    validateParams(idParam('userId')),
    validateBody(complianceFlagSchema),
    async (req, res, next) => {
      try {
        const user = await UserModel.findOne({ _id: req.params.userId, role: 'INVESTOR' });
        if (!user) throw new NotFoundError('Investor not found', 'INVESTOR_NOT_FOUND');

        let verification = await InvestorVerificationModel.findOne({ investorUserId: user._id });
        if (!verification) {
          verification = await InvestorVerificationModel.create({
            investorUserId: user._id,
            kycStatus: 'NOT_STARTED',
          });
        }

        verification.complianceFlags.push({
          flagType: req.body.flagType,
          severity: req.body.severity,
          note: req.body.note,
          flaggedByUserId: req.auth!.userId as unknown as typeof verification.investorUserId,
          resolved: false,
          createdAt: new Date(),
        });
        await verification.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'INVESTOR_COMPLIANCE_FLAG_ADDED',
          targetType: 'InvestorVerification',
          targetId: user._id.toString(),
          reason: req.body.note,
          afterState: { flagType: req.body.flagType, severity: req.body.severity },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({
          status: 'ok',
          data: { complianceFlags: verification.complianceFlags },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 12. Investment Opportunity Governance (Non-binding disclosures only; no real-money execution)
  router.get(
    '/opportunities',
    requirePermission(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        if (
          typeof req.query.status === 'string' &&
          (OPPORTUNITY_PUBLICATION_STATUSES as readonly string[]).includes(req.query.status)
        ) {
          filter.publicationStatus = req.query.status;
        }
        if (req.query.reportedOnly === 'true') {
          filter.reportCount = mongoose.trusted({ $gt: 0 });
        }

        const [opportunities, total] = await Promise.all([
          InvestmentOpportunityModel.find(filter)
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          InvestmentOpportunityModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: { opportunities, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/opportunities',
    requirePermission(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    validateBody(opportunityCreateSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.body.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

        const verif = await BusinessVerificationModel.findOne({ businessId: business._id }).lean();
        const disclosureEligible =
          business.status === 'ACTIVE' &&
          verif?.status === 'VERIFIED' &&
          business.visibilityTier !== 'OWNER_PRIVATE';

        const opportunity = await InvestmentOpportunityModel.findOneAndUpdate(
          { businessId: business._id },
          {
            $set: {
              ownerUserId: business.ownerUserId,
              title: req.body.title,
              summary: req.body.summary,
              targetAmountPaise: req.body.targetAmountPaise,
              fundingPurpose: req.body.fundingPurpose,
              businessStage: req.body.businessStage,
              proposedTerms: req.body.proposedTerms,
              disclosureEligible,
              publicationStatus: 'PENDING_REVIEW',
              isNonBindingDisclosureOnly: true,
            },
          },
          { upsert: true, returnDocument: 'after' },
        );

        res.status(201).json({ status: 'ok', data: { opportunity }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/opportunities/:opportunityId/review',
    requirePermission(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    validateParams(idParam('opportunityId')),
    validateBody(opportunityReviewSchema),
    async (req, res, next) => {
      try {
        const opportunity = await InvestmentOpportunityModel.findById(req.params.opportunityId);
        if (!opportunity) {
          throw new NotFoundError('Investment opportunity not found', 'OPPORTUNITY_NOT_FOUND');
        }

        const [business, verif] = await Promise.all([
          BusinessModel.findById(opportunity.businessId).lean(),
          BusinessVerificationModel.findOne({ businessId: opportunity.businessId }).lean(),
        ]);

        const disclosureEligible = Boolean(
          business &&
          business.status === 'ACTIVE' &&
          verif?.status === 'VERIFIED' &&
          business.visibilityTier !== 'OWNER_PRIVATE',
        );

        if (req.body.decision === 'PUBLISHED' && !disclosureEligible) {
          throw new ForbiddenError(
            'DISCLOSURE_INELIGIBLE',
            'Opportunity cannot be published until the business is ACTIVE, VERIFIED, and disclosed',
          );
        }

        const prevStatus = opportunity.publicationStatus;
        const now = new Date();
        opportunity.disclosureEligible = disclosureEligible;
        opportunity.publicationStatus = req.body.decision;
        opportunity.reviewedByUserId = req.auth!
          .userId as unknown as typeof opportunity.ownerUserId;
        opportunity.reviewReason = req.body.reason;
        opportunity.reviewedAt = now;
        opportunity.approvalHistory.push({
          status: req.body.decision,
          actorUserId: req.auth!.userId as unknown as typeof opportunity.ownerUserId,
          actorRole: req.auth!.role,
          reason: req.body.reason,
          timestamp: now,
        });
        await opportunity.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'OPPORTUNITY_GOVERNANCE_REVIEWED',
          targetType: 'InvestmentOpportunity',
          targetId: opportunity._id.toString(),
          reason: req.body.reason,
          beforeState: { publicationStatus: prevStatus },
          afterState: {
            publicationStatus: opportunity.publicationStatus,
            disclosureEligible,
          },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { opportunity }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/opportunities/:opportunityId/reports/:reportId/resolve',
    requirePermission(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    validateParams(
      z.object({
        opportunityId: z.string().regex(objectIdRegex),
        reportId: z.string().regex(objectIdRegex),
      }),
    ),
    validateBody(opportunityReportResolveSchema),
    async (req, res, next) => {
      try {
        const opportunity = await InvestmentOpportunityModel.findById(req.params.opportunityId);
        if (!opportunity) {
          throw new NotFoundError('Investment opportunity not found', 'OPPORTUNITY_NOT_FOUND');
        }
        const report = opportunity.reports.find((r) => r._id?.toString() === req.params.reportId);
        if (!report) throw new NotFoundError('Report not found', 'REPORT_NOT_FOUND');

        report.status = req.body.status;
        report.reviewedByUserId = req.auth!.userId as unknown as typeof opportunity.ownerUserId;
        report.resolutionNote = req.body.resolutionNote;
        await opportunity.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'OPPORTUNITY_REPORT_RESOLVED',
          targetType: 'InvestmentOpportunity',
          targetId: opportunity._id.toString(),
          reason: req.body.resolutionNote,
          afterState: { reportId: req.params.reportId, status: req.body.status },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { opportunity }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 13. Document Management & Audited Authorized Access
  router.get(
    '/documents',
    requirePermission(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        if (typeof req.query.status === 'string' && req.query.status) {
          filter.status = req.query.status;
        }
        if (typeof req.query.documentType === 'string' && req.query.documentType) {
          filter.documentType = req.query.documentType;
        }

        const [businessDocuments, total, investorKycDocs, agreements] = await Promise.all([
          BusinessDocumentModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          BusinessDocumentModel.countDocuments(filter),
          InvestorVerificationModel.find({
            'documentStorageKeys.0': mongoose.trusted({ $exists: true }),
          })
            .select('investorUserId kycStatus panMasked documentStorageKeys updatedAt')
            .limit(25)
            .lean(),
          AgreementVersionModel.find({ isActive: true }).sort({ createdAt: -1 }).limit(25).lean(),
        ]);

        const templateIds = agreements.map((a) => a.templateId);
        const templates = await AgreementTemplateModel.find({
          _id: mongoose.trusted({ $in: templateIds }),
        }).lean();
        const templateMap = new Map(templates.map((t) => [t._id.toString(), t]));

        res.status(200).json({
          status: 'ok',
          data: {
            businessDocuments,
            investorKycDocuments: investorKycDocs,
            agreements: agreements.map((a) => ({
              id: a._id.toString(),
              templateTitle: templateMap.get(a.templateId.toString())?.title ?? 'Agreement',
              version: a.versionNumber,
              effectiveDate: a.effectiveDate,
              isActive: a.isActive,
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

  router.post(
    '/documents/business/:documentId/review',
    requirePermission(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    validateParams(idParam('documentId')),
    validateBody(documentReviewSchema),
    async (req, res, next) => {
      try {
        const doc = await BusinessDocumentModel.findById(req.params.documentId);
        if (!doc) throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');

        const prevStatus = doc.status;
        doc.status = req.body.status;
        doc.reviewerUserId = req.auth!.userId as unknown as typeof doc.ownerUserId;
        doc.reviewerComment = req.body.comment;
        doc.reviewedAt = new Date();
        await doc.save();

        await Promise.all([
          DocumentReviewAuditModel.create({
            documentScope: 'BUSINESS_DOCUMENT',
            documentId: doc._id.toString(),
            businessId: doc.businessId,
            action: 'REVIEWED',
            previousStatus: prevStatus,
            newStatus: doc.status,
            reviewerUserId: req.auth!.userId,
            reviewerRole: req.auth!.role,
            comment: req.body.comment,
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
          recordAdminActionLog({
            adminUserId: req.auth!.userId,
            adminRole: req.auth!.role,
            action: 'BUSINESS_DOCUMENT_REVIEWED',
            targetType: 'BusinessDocument',
            targetId: doc._id.toString(),
            reason: req.body.comment,
            beforeState: { status: prevStatus },
            afterState: { status: doc.status },
            ipAddress: req.ip,
            requestId: req.requestId,
          }),
        ]);

        res.status(200).json({ status: 'ok', data: { document: doc }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/documents/business/:documentId/download',
    requirePermission(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    validateParams(idParam('documentId')),
    async (req, res, next) => {
      try {
        const doc = await BusinessDocumentModel.findById(req.params.documentId).lean();
        if (!doc) throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');

        await DocumentReviewAuditModel.create({
          documentScope: 'BUSINESS_DOCUMENT',
          documentId: doc._id.toString(),
          businessId: doc.businessId,
          action: 'DOWNLOADED',
          reviewerUserId: req.auth!.userId,
          reviewerRole: req.auth!.role,
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: {
            documentId: doc._id.toString(),
            fileName: doc.fileName,
            documentType: doc.documentType,
            mimeType: doc.mimeType,
            sizeBytes: doc.sizeBytes,
            sha256Checksum: doc.sha256Checksum,
            accessLevel: doc.accessLevel,
            authorizedStorageReference: doc.storageKey,
            auditLogged: true,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 14. Compliance Workspace & Immutable Filtered Audit Stream
  router.get(
    '/compliance/cases',
    requirePermission(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        if (typeof req.query.status === 'string' && req.query.status) {
          filter.status = req.query.status;
        }
        if (typeof req.query.severity === 'string' && req.query.severity) {
          filter.severity = req.query.severity;
        }
        const [cases, total] = await Promise.all([
          ComplianceCaseModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          ComplianceCaseModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { cases, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/compliance/cases',
    requirePermission(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    validateBody(complianceCaseCreateSchema),
    async (req, res, next) => {
      try {
        const caseCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const c = await ComplianceCaseModel.create({
          caseCode,
          caseType: req.body.caseType,
          severity: req.body.severity,
          status: 'OPEN',
          targetUserId: req.body.targetUserId,
          businessId: req.body.businessId,
          title: req.body.title,
          description: req.body.description,
          createdByUserId: req.auth!.userId,
          history: [
            {
              status: 'OPEN',
              actorUserId: req.auth!.userId,
              actorRole: req.auth!.role,
              note: 'Compliance case opened',
              timestamp: new Date(),
            },
          ],
        });

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'COMPLIANCE_CASE_OPENED',
          targetType: 'ComplianceCase',
          targetId: c._id.toString(),
          reason: c.title,
          afterState: { caseCode, caseType: c.caseType, severity: c.severity },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res
          .status(201)
          .json({ status: 'ok', data: { complianceCase: c }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/compliance/cases/:caseId',
    requirePermission(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    validateParams(idParam('caseId')),
    validateBody(complianceCaseUpdateSchema),
    async (req, res, next) => {
      try {
        const c = await ComplianceCaseModel.findById(req.params.caseId);
        if (!c) throw new NotFoundError('Compliance case not found', 'COMPLIANCE_CASE_NOT_FOUND');

        const prevStatus = c.status;
        c.status = req.body.status;
        if (req.body.assignedAdminUserId) {
          c.assignedAdminUserId = req.body
            .assignedAdminUserId as unknown as typeof c.createdByUserId;
        }
        if (req.body.status === 'RESOLVED' || req.body.status === 'DISMISSED') {
          c.resolutionNote = req.body.note;
          c.resolvedAt = new Date();
        }
        c.history.push({
          status: req.body.status,
          actorUserId: req.auth!.userId as unknown as typeof c.createdByUserId,
          actorRole: req.auth!.role,
          note: req.body.note,
          timestamp: new Date(),
        });
        await c.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'COMPLIANCE_CASE_UPDATED',
          targetType: 'ComplianceCase',
          targetId: c._id.toString(),
          reason: req.body.note,
          beforeState: { status: prevStatus },
          afterState: { status: c.status },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res
          .status(200)
          .json({ status: 'ok', data: { complianceCase: c }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // Immutable read-only filtered audit stream (no edit/delete endpoints exist)
  router.get(
    '/compliance/audit-stream',
    requirePermission(PERMISSIONS.ADMIN_AUDIT_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const actionFilter: Record<string, unknown> = {};
        if (
          typeof req.query.adminUserId === 'string' &&
          objectIdRegex.test(req.query.adminUserId)
        ) {
          actionFilter.adminUserId = req.query.adminUserId;
        }
        if (typeof req.query.targetId === 'string' && req.query.targetId.trim()) {
          actionFilter.targetId = req.query.targetId.trim();
        }
        if (typeof req.query.action === 'string' && req.query.action.trim()) {
          actionFilter.action = req.query.action.trim();
        }
        const dateFilter: Record<string, Date> = {};
        if (
          typeof req.query.dateFrom === 'string' &&
          !Number.isNaN(Date.parse(req.query.dateFrom))
        ) {
          dateFilter.$gte = new Date(req.query.dateFrom);
        }
        if (typeof req.query.dateTo === 'string' && !Number.isNaN(Date.parse(req.query.dateTo))) {
          dateFilter.$lte = new Date(req.query.dateTo);
        }
        if (Object.keys(dateFilter).length > 0) {
          actionFilter.createdAt = mongoose.trusted(dateFilter);
        }

        const [adminActions, total, documentAccesses] = await Promise.all([
          AdminActionLogModel.find(actionFilter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          AdminActionLogModel.countDocuments(actionFilter),
          DocumentReviewAuditModel.find({}).sort({ createdAt: -1 }).limit(25).lean(),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            adminActions,
            documentAccesses,
            immutableNotice:
              'Audit logs are append-only and cannot be edited or deleted via admin APIs.',
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 15. Support Ticket Management (Admin Queue)
  router.get(
    '/support/tickets',
    requirePermission(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = {};
        if (typeof req.query.status === 'string' && req.query.status) {
          filter.status = req.query.status;
        }
        if (typeof req.query.priority === 'string' && req.query.priority) {
          filter.priority = req.query.priority;
        }
        const [tickets, total] = await Promise.all([
          SupportTicketModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
          SupportTicketModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { tickets, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/support/tickets/:ticketId',
    requirePermission(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    validateParams(idParam('ticketId')),
    validateBody(ticketUpdateSchema),
    async (req, res, next) => {
      try {
        const ticket = await SupportTicketModel.findById(req.params.ticketId);
        if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');

        const prevStatus = ticket.status;
        if (req.body.status) {
          ticket.status = req.body.status;
          if (req.body.status === 'RESOLVED') ticket.resolvedAt = new Date();
          if (req.body.status === 'CLOSED') ticket.closedAt = new Date();
        }
        if (req.body.priority) ticket.priority = req.body.priority;
        if (req.body.assignedAdminUserId !== undefined) {
          ticket.assignedAdminUserId = req.body.assignedAdminUserId
            ? (req.body.assignedAdminUserId as unknown as typeof ticket.submittedByUserId)
            : undefined;
        }
        ticket.resolutionHistory.push({
          status: ticket.status,
          actorUserId: req.auth!.userId as unknown as typeof ticket.submittedByUserId,
          actorRole: req.auth!.role,
          note: req.body.note,
          timestamp: new Date(),
        });
        await ticket.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'SUPPORT_TICKET_UPDATED',
          targetType: 'SupportTicket',
          targetId: ticket._id.toString(),
          reason: req.body.note,
          beforeState: { status: prevStatus },
          afterState: { status: ticket.status, priority: ticket.priority },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { ticket }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/support/tickets/:ticketId/responses',
    requirePermission(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    validateParams(idParam('ticketId')),
    validateBody(ticketAdminResponseSchema),
    async (req, res, next) => {
      try {
        const ticket = await SupportTicketModel.findById(req.params.ticketId);
        if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');

        ticket.responses.push({
          authorUserId: req.auth!.userId as unknown as typeof ticket.submittedByUserId,
          authorRole: req.auth!.role,
          visibility: req.body.visibility,
          message: req.body.message,
          createdAt: new Date(),
        });
        await ticket.save();

        res.status(201).json({ status: 'ok', data: { ticket }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 16. Platform Configuration (Strictly non-secret settings)
  router.get(
    '/config',
    requirePermission(PERMISSIONS.ADMIN_DASHBOARD_READ),
    async (req, res, next) => {
      try {
        const cfg = await getOrCreatePlatformConfig();
        res.status(200).json({ status: 'ok', data: { config: cfg }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/config',
    requirePermission(PERMISSIONS.ADMIN_CONFIG_MANAGE),
    validateBody(platformConfigUpdateSchema),
    async (req, res, next) => {
      try {
        const cfg = await getOrCreatePlatformConfig();
        if (req.body.industries) cfg.industries = req.body.industries;
        if (req.body.locations) cfg.locations = req.body.locations;
        if (req.body.verificationRequirements) {
          cfg.verificationRequirements = {
            ...req.body.verificationRequirements,
            governmentApiClaimEnabled: false,
          };
        }
        if (req.body.announcement) {
          cfg.announcements.unshift({
            id: `ann-${Date.now().toString(36)}`,
            title: req.body.announcement.title,
            message: req.body.announcement.message,
            audience: req.body.announcement.audience,
            active: req.body.announcement.active,
            createdBy: req.auth!.userId as unknown as typeof cfg._id,
            createdAt: new Date(),
          });
        }
        if (req.body.notificationTemplate) {
          const idx = cfg.notificationTemplates.findIndex(
            (t) => t.key === req.body.notificationTemplate.key,
          );
          const entry = { ...req.body.notificationTemplate, updatedAt: new Date() };
          if (idx >= 0) cfg.notificationTemplates[idx] = entry;
          else cfg.notificationTemplates.push(entry);
        }
        if (req.body.featureFlags) {
          cfg.featureFlags = { ...cfg.featureFlags, ...req.body.featureFlags };
        }
        if (req.body.publicContent) {
          cfg.publicContent = { ...cfg.publicContent, ...req.body.publicContent };
        }
        cfg.updatedByUserId = req.auth!.userId as unknown as typeof cfg._id;
        await cfg.save();

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'PLATFORM_CONFIG_UPDATED',
          targetType: 'PlatformConfig',
          targetId: 'GLOBAL',
          reason: req.body.reason,
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { config: cfg }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 17. Platform BI Analytics
  router.get(
    '/analytics',
    requirePermission(PERMISSIONS.ADMIN_ANALYTICS_READ),
    async (req, res, next) => {
      try {
        const analytics = await computePlatformAnalytics();
        res.status(200).json({ status: 'ok', data: analytics, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 18. Admin AI Analyst (Advisory only; deterministic fallback when AI keys are unconfigured)
  router.post(
    '/ai-analyst',
    requirePermission(PERMISSIONS.ADMIN_AI_ANALYST_USE),
    validateBody(aiAnalystBodySchema),
    async (req, res, next) => {
      try {
        const report = await runAdminAiAnalyst(req.body.mode, aiProvider);
        res.status(200).json({ status: 'ok', data: report, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );
}
