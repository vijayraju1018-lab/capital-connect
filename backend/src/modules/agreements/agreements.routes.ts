import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { sha256Hex } from '../../shared/security';
import { recordAdminActionLog, recordAuditLog } from '../audit/audit.models';
import { PERMISSIONS, ROLES } from '../rbac/permissions';
import {
  AGREEMENT_CATEGORIES,
  AgreementTemplateModel,
  AgreementVersionModel,
  ConsentRecordModel,
  UserAgreementModel,
} from './agreements.models';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const createTemplateSchema = z.object({
  code: z.string().trim().min(3).max(80),
  category: z.enum(AGREEMENT_CATEGORIES),
  title: z.string().trim().min(3).max(200),
  applicableRoles: z.array(z.enum(ROLES)).min(1),
  isMandatory: z.boolean().default(true),
  revocable: z.boolean().default(false),
});

const publishVersionSchema = z.object({
  templateId: z.string().regex(objectIdRegex),
  versionNumber: z.string().trim().min(1).max(32),
  effectiveDate: z.coerce.date(),
  contentMarkdown: z.string().trim().min(10),
  reason: z.string().trim().min(5).max(500).default('Published new agreement version'),
});

const acceptAgreementSchema = z.object({
  agreementVersionId: z.string().regex(objectIdRegex),
  purpose: z.string().trim().min(3).max(200),
});

const revokeParamSchema = z.object({
  agreementVersionId: z.string().regex(objectIdRegex),
});

const revokeBodySchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export function createAgreementsRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  router.post(
    '/templates',
    requirePermission(PERMISSIONS.AGREEMENT_MANAGE_ADMIN),
    validateBody(createTemplateSchema),
    async (req, res, next) => {
      try {
        const template = await AgreementTemplateModel.create(req.body);
        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'AGREEMENT_TEMPLATE_CREATED',
          targetType: 'AgreementTemplate',
          targetId: template._id.toString(),
          reason: `Created agreement template ${template.code}`,
          afterState: { code: template.code, category: template.category },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: template._id.toString(),
            code: template.code,
            category: template.category,
            title: template.title,
            applicableRoles: template.applicableRoles,
            isMandatory: template.isMandatory,
            revocable: template.revocable,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/versions',
    requirePermission(PERMISSIONS.AGREEMENT_MANAGE_ADMIN),
    validateBody(publishVersionSchema),
    async (req, res, next) => {
      try {
        const template = await AgreementTemplateModel.findById(req.body.templateId);
        if (!template) {
          throw new NotFoundError('Agreement template not found', 'AGREEMENT_TEMPLATE_NOT_FOUND');
        }

        const contentSha256 = sha256Hex(req.body.contentMarkdown);

        // Supersede previous active versions for this template
        await AgreementVersionModel.updateMany(
          { templateId: template._id, isActive: true },
          { $set: { isActive: false } },
        );

        const version = await AgreementVersionModel.create({
          templateId: template._id,
          category: template.category,
          versionNumber: req.body.versionNumber,
          effectiveDate: req.body.effectiveDate,
          contentMarkdown: req.body.contentMarkdown,
          contentSha256,
          isActive: true,
          publishedBy: req.auth!.userId,
        });

        await recordAdminActionLog({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'AGREEMENT_VERSION_PUBLISHED',
          targetType: 'AgreementVersion',
          targetId: version._id.toString(),
          reason: req.body.reason,
          afterState: {
            templateCode: template.code,
            versionNumber: version.versionNumber,
            contentSha256,
          },
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: version._id.toString(),
            templateId: version.templateId.toString(),
            category: version.category,
            versionNumber: version.versionNumber,
            effectiveDate: version.effectiveDate.toISOString(),
            contentSha256: version.contentSha256,
            isActive: version.isActive,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/active',
    requirePermission(PERMISSIONS.AGREEMENT_READ_ACTIVE),
    async (req, res, next) => {
      try {
        const templates = await AgreementTemplateModel.find({
          applicableRoles: req.auth!.role,
        }).lean();
        const templateIds = templates.map((t) => t._id);

        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { templateId: mongoose.trusted({ $in: templateIds }), isActive: true };
        const [versions, total] = await Promise.all([
          AgreementVersionModel.find(filter).sort({ effectiveDate: -1 }).skip(skip).limit(limit),
          AgreementVersionModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            agreements: versions.map((v) => ({
              id: v._id.toString(),
              templateId: v.templateId.toString(),
              category: v.category,
              versionNumber: v.versionNumber,
              effectiveDate: v.effectiveDate.toISOString(),
              contentSha256: v.contentSha256,
              contentMarkdown: v.contentMarkdown,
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
    '/accept',
    requirePermission(PERMISSIONS.AGREEMENT_ACCEPT_OWN),
    validateBody(acceptAgreementSchema),
    async (req, res, next) => {
      try {
        const version = await AgreementVersionModel.findById(req.body.agreementVersionId);
        if (!version || !version.isActive) {
          throw new NotFoundError('Active agreement version not found', 'AGREEMENT_NOT_FOUND');
        }

        const template = await AgreementTemplateModel.findById(version.templateId);
        if (!template || !template.applicableRoles.includes(req.auth!.role)) {
          throw new ForbiddenError(
            'AGREEMENT_NOT_APPLICABLE',
            'This agreement version does not apply to your role',
          );
        }

        const now = new Date();
        const acceptance = await UserAgreementModel.findOneAndUpdate(
          { userId: req.auth!.userId, agreementVersionId: version._id },
          {
            $set: {
              userRole: req.auth!.role,
              templateId: template._id,
              category: version.category,
              versionNumber: version.versionNumber,
              status: 'ACCEPTED',
              acceptedAt: now,
              revokedAt: undefined,
              revocationReason: undefined,
              evidence: {
                ipAddress: req.ip,
                userAgent: req.header('user-agent'),
                contentSha256: version.contentSha256,
                requestId: req.requestId,
              },
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        await ConsentRecordModel.create({
          userId: req.auth!.userId,
          userRole: req.auth!.role,
          agreementVersionId: version._id,
          category: version.category,
          purpose: req.body.purpose,
          granted: true,
          recordedAt: now,
          evidence: {
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
          },
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'AGREEMENT_ACCEPTED',
          resourceType: 'UserAgreement',
          resourceId: acceptance._id.toString(),
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: {
            category: version.category,
            versionNumber: version.versionNumber,
            purpose: req.body.purpose,
          },
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: acceptance._id.toString(),
            category: acceptance.category,
            versionNumber: acceptance.versionNumber,
            status: acceptance.status,
            acceptedAt: acceptance.acceptedAt.toISOString(),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:agreementVersionId/revoke',
    requirePermission(PERMISSIONS.AGREEMENT_ACCEPT_OWN),
    validateParams(revokeParamSchema),
    validateBody(revokeBodySchema),
    async (req, res, next) => {
      try {
        const versionId = req.params.agreementVersionId as string;
        const acceptance = await UserAgreementModel.findOne({
          userId: req.auth!.userId,
          agreementVersionId: versionId,
        });
        if (!acceptance) {
          throw new NotFoundError('Accepted agreement not found', 'USER_AGREEMENT_NOT_FOUND');
        }

        const template = await AgreementTemplateModel.findById(acceptance.templateId);
        if (!template || !template.revocable) {
          throw new ForbiddenError(
            'AGREEMENT_NOT_REVOCABLE',
            'This agreement category cannot be revoked via self-service',
          );
        }

        const now = new Date();
        acceptance.status = 'REVOKED';
        acceptance.revokedAt = now;
        acceptance.revocationReason = req.body.reason;
        await acceptance.save();

        await ConsentRecordModel.create({
          userId: req.auth!.userId,
          userRole: req.auth!.role,
          agreementVersionId: acceptance.agreementVersionId,
          category: acceptance.category,
          purpose: 'User consent revocation',
          granted: false,
          recordedAt: now,
          revocationReason: req.body.reason,
          evidence: {
            ipAddress: req.ip,
            userAgent: req.header('user-agent'),
            requestId: req.requestId,
          },
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'AGREEMENT_REVOKED',
          resourceType: 'UserAgreement',
          resourceId: acceptance._id.toString(),
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { category: acceptance.category, reason: req.body.reason },
        });

        res.status(200).json({
          status: 'ok',
          data: {
            id: acceptance._id.toString(),
            status: acceptance.status,
            revokedAt: acceptance.revokedAt.toISOString(),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/my',
    requirePermission(PERMISSIONS.AGREEMENT_READ_ACTIVE),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { userId: req.auth!.userId };
        const [items, total] = await Promise.all([
          UserAgreementModel.find(filter).sort({ acceptedAt: -1 }).skip(skip).limit(limit),
          UserAgreementModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            agreements: items.map((a) => ({
              id: a._id.toString(),
              agreementVersionId: a.agreementVersionId.toString(),
              category: a.category,
              versionNumber: a.versionNumber,
              status: a.status,
              acceptedAt: a.acceptedAt.toISOString(),
              revokedAt: a.revokedAt?.toISOString(),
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

  return router;
}
