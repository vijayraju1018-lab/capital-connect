import { Router } from 'express';
import { z } from 'zod';
import { withOptionalTransaction } from '../../config/database';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors';
import { maskIdentifier } from '../../shared/indianFinance';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { sha256Hex } from '../../shared/security';
import { recordAuditLog } from '../audit/audit.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  BusinessDocumentModel,
  BusinessModel,
  BusinessOwnershipModel,
  BusinessProfileModel,
  BusinessRegistrationModel,
  BusinessVerificationModel,
} from './business.models';
import { BusinessWorkspaceModel } from './businessWorkspace.model';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const createWorkspaceSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  industryCategory: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80).default('Andhra Pradesh'),
  district: z.string().trim().min(2).max(80),
});

const workspaceIdParamSchema = z.object({
  businessId: z.string().regex(objectIdRegex, 'Invalid business identifier'),
});

const registerBusinessSchema = z.object({
  legalName: z.string().trim().min(2).max(180),
  tradeName: z.string().trim().min(2).max(180).optional(),
  slug: z
    .string()
    .trim()
    .lowercase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be URL-safe lowercase kebab-case')
    .min(3)
    .max(120),
  categoryName: z.string().trim().min(2).max(120),
  entityType: z.enum([
    'PROPRIETORSHIP',
    'PARTNERSHIP',
    'LLP',
    'PRIVATE_LIMITED',
    'PUBLIC_LIMITED',
    'OPC',
  ]),
  state: z.string().trim().min(2).max(80).default('Andhra Pradesh'),
  district: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  isIndustrial: z.boolean().default(false),
  tagline: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2500).optional(),
  gstin: z
    .string()
    .trim()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid GSTIN format')
    .optional(),
  pan: z
    .string()
    .trim()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format')
    .optional(),
  cinOrLlpin: z.string().trim().min(7).max(25).optional(),
  udyamNumber: z.string().trim().min(10).max(25).optional(),
});

const updateProfileSchema = z.object({
  tagline: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2500).optional(),
  establishedYear: z.number().int().min(1900).max(2100).optional(),
  employeeCount: z.number().int().min(0).max(1000000).optional(),
  annualRevenueBandPaise: z.number().int().min(0).optional(),
  websiteUrl: z.string().url().max(300).optional(),
  publicContactEmail: z.string().email().max(254).optional(),
  publicContactPhone: z.string().trim().max(20).optional(),
  whatsappEnabled: z.boolean().optional(),
  services: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

const createDocumentSchema = z.object({
  documentType: z.enum([
    'GST_CERTIFICATE',
    'PAN_CARD',
    'INCORPORATION_CERT',
    'UDYAM_CERT',
    'FINANCIAL_STATEMENT',
    'FACTORY_LICENSE',
    'POLLUTION_NOC',
    'OTHER',
  ]),
  fileName: z.string().trim().min(1).max(200),
  storageKey: z.string().trim().min(5).max(400),
  sha256Checksum: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'sha256Checksum must be 64 lowercase hex chars'),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(20 * 1024 * 1024),
  accessLevel: z
    .enum(['OWNER_ADMIN_ONLY', 'INVESTOR_AUTHORIZED', 'PUBLIC'])
    .default('OWNER_ADMIN_ONLY'),
});

export function createBusinessRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  // --- Phase 1 Backward-Compatible Workspace Endpoints ---
  router.post(
    '/workspaces',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateBody(createWorkspaceSchema),
    async (req, res, next) => {
      try {
        const workspace = await BusinessWorkspaceModel.create({
          ownerUserId: req.auth!.userId,
          businessName: req.body.businessName,
          industryCategory: req.body.industryCategory,
          state: req.body.state,
          district: req.body.district,
          verificationStatus: 'DRAFT',
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: workspace._id.toString(),
            ownerUserId: workspace.ownerUserId.toString(),
            businessName: workspace.businessName,
            industryCategory: workspace.industryCategory,
            state: workspace.state,
            district: workspace.district,
            verificationStatus: workspace.verificationStatus,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workspaces',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    async (req, res, next) => {
      try {
        const workspaces = await BusinessWorkspaceModel.find({
          ownerUserId: req.auth!.userId,
        }).sort({ createdAt: -1 });

        res.status(200).json({
          status: 'ok',
          data: {
            workspaces: workspaces.map((w) => ({
              id: w._id.toString(),
              ownerUserId: w.ownerUserId.toString(),
              businessName: w.businessName,
              industryCategory: w.industryCategory,
              state: w.state,
              district: w.district,
              verificationStatus: w.verificationStatus,
            })),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workspaces/:businessId',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    validateParams(workspaceIdParamSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const workspace = await BusinessWorkspaceModel.findById(businessId);
        if (!workspace) {
          throw new NotFoundError('Business workspace not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(
          req,
          workspace.ownerUserId.toString(),
          'BusinessWorkspace',
          businessId,
          PERMISSIONS.ADMIN_BUSINESS_VERIFY,
        );

        res.status(200).json({
          status: 'ok',
          data: {
            id: workspace._id.toString(),
            ownerUserId: workspace.ownerUserId.toString(),
            businessName: workspace.businessName,
            industryCategory: workspace.industryCategory,
            state: workspace.state,
            district: workspace.district,
            verificationStatus: workspace.verificationStatus,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Phase 2 Core Business Registration, Profile, Documents & Verification ---
  router.post(
    '/',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateBody(registerBusinessSchema),
    async (req, res, next) => {
      try {
        const existingSlug = await BusinessModel.findOne({ slug: req.body.slug }).lean();
        if (existingSlug) {
          throw new ConflictError('BUSINESS_SLUG_EXISTS', 'Business slug is already registered');
        }

        const { result } = await withOptionalTransaction(async (session) => {
          const [business] = await BusinessModel.create(
            [
              {
                ownerUserId: req.auth!.userId,
                legalName: req.body.legalName,
                tradeName: req.body.tradeName,
                slug: req.body.slug,
                categoryName: req.body.categoryName,
                entityType: req.body.entityType,
                state: req.body.state,
                district: req.body.district,
                city: req.body.city,
                isIndustrial: req.body.isIndustrial,
                status: 'DRAFT',
                visibilityTier: 'OWNER_PRIVATE',
              },
            ],
            { session },
          );

          await BusinessProfileModel.create(
            [
              {
                businessId: business!._id,
                ownerUserId: req.auth!.userId,
                tagline: req.body.tagline,
                description: req.body.description,
                whatsappEnabled: false,
                services: [],
              },
            ],
            { session },
          );

          await BusinessOwnershipModel.create(
            [
              {
                businessId: business!._id,
                userId: req.auth!.userId,
                ownershipPercent: 100,
                roleType: 'PRIMARY_OWNER',
                isPrimary: true,
              },
            ],
            { session },
          );

          await BusinessVerificationModel.create(
            [
              {
                businessId: business!._id,
                ownerUserId: req.auth!.userId,
                status: 'DRAFT',
                history: [
                  {
                    status: 'DRAFT',
                    actorUserId: req.auth!.userId,
                    reason: 'Business entity initialized',
                    timestamp: new Date(),
                  },
                ],
              },
            ],
            { session },
          );

          let registrationMasked: Record<string, string | undefined> | undefined;
          if (req.body.gstin || req.body.pan || req.body.cinOrLlpin || req.body.udyamNumber) {
            const [reg] = await BusinessRegistrationModel.create(
              [
                {
                  businessId: business!._id,
                  ownerUserId: req.auth!.userId,
                  gstinHash: req.body.gstin ? sha256Hex(req.body.gstin.toUpperCase()) : undefined,
                  gstinMasked: req.body.gstin ? maskIdentifier(req.body.gstin) : undefined,
                  panHash: req.body.pan ? sha256Hex(req.body.pan.toUpperCase()) : undefined,
                  panMasked: req.body.pan ? maskIdentifier(req.body.pan) : undefined,
                  cinOrLlpinHash: req.body.cinOrLlpin
                    ? sha256Hex(req.body.cinOrLlpin.toUpperCase())
                    : undefined,
                  cinOrLlpinMasked: req.body.cinOrLlpin
                    ? maskIdentifier(req.body.cinOrLlpin)
                    : undefined,
                  udyamHash: req.body.udyamNumber
                    ? sha256Hex(req.body.udyamNumber.toUpperCase())
                    : undefined,
                  udyamMasked: req.body.udyamNumber
                    ? maskIdentifier(req.body.udyamNumber)
                    : undefined,
                  registrationState: req.body.state,
                  financialYearStartMonth: 4,
                },
              ],
              { session },
            );
            registrationMasked = {
              gstinMasked: reg!.gstinMasked,
              panMasked: reg!.panMasked,
              cinOrLlpinMasked: reg!.cinOrLlpinMasked,
              udyamMasked: reg!.udyamMasked,
            };
          }

          return { business: business!, registrationMasked };
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_REGISTERED',
          resourceType: 'Business',
          resourceId: result.business._id.toString(),
          businessId: result.business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { slug: result.business.slug, isIndustrial: result.business.isIndustrial },
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: result.business._id.toString(),
            ownerUserId: result.business.ownerUserId.toString(),
            legalName: result.business.legalName,
            tradeName: result.business.tradeName,
            slug: result.business.slug,
            categoryName: result.business.categoryName,
            entityType: result.business.entityType,
            state: result.business.state,
            district: result.business.district,
            city: result.business.city,
            isIndustrial: result.business.isIndustrial,
            status: result.business.status,
            visibilityTier: result.business.visibilityTier,
            registration: result.registrationMasked,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Query-level ownership filtering with pagination
  router.get(
    '/',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = { ownerUserId: req.auth!.userId };
        if (typeof req.query.status === 'string') {
          filter.status = req.query.status;
        }
        if (typeof req.query.state === 'string') {
          filter.state = req.query.state;
        }

        const [items, total] = await Promise.all([
          BusinessModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          BusinessModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            businesses: items.map((b) => ({
              id: b._id.toString(),
              ownerUserId: b.ownerUserId.toString(),
              legalName: b.legalName,
              slug: b.slug,
              categoryName: b.categoryName,
              state: b.state,
              district: b.district,
              city: b.city,
              isIndustrial: b.isIndustrial,
              status: b.status,
              visibilityTier: b.visibilityTier,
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
    '/:businessId',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    validateParams(workspaceIdParamSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          businessId,
          PERMISSIONS.ADMIN_BUSINESS_VERIFY,
        );

        const [profile, registration, verification] = await Promise.all([
          BusinessProfileModel.findOne({ businessId: business._id }).lean(),
          BusinessRegistrationModel.findOne({ businessId: business._id }).lean(),
          BusinessVerificationModel.findOne({ businessId: business._id }).lean(),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            business: {
              id: business._id.toString(),
              ownerUserId: business.ownerUserId.toString(),
              legalName: business.legalName,
              slug: business.slug,
              categoryName: business.categoryName,
              entityType: business.entityType,
              state: business.state,
              district: business.district,
              city: business.city,
              isIndustrial: business.isIndustrial,
              status: business.status,
              visibilityTier: business.visibilityTier,
            },
            profile,
            registration: registration
              ? {
                  gstinMasked: registration.gstinMasked,
                  panMasked: registration.panMasked,
                  cinOrLlpinMasked: registration.cinOrLlpinMasked,
                  udyamMasked: registration.udyamMasked,
                  registrationState: registration.registrationState,
                  financialYearStartMonth: registration.financialYearStartMonth,
                }
              : null,
            verificationStatus: verification?.status ?? 'DRAFT',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:businessId/profile',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(workspaceIdParamSchema),
    validateBody(updateProfileSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(req, business.ownerUserId.toString(), 'Business', businessId);

        const profile = await BusinessProfileModel.findOneAndUpdate(
          { businessId: business._id, ownerUserId: req.auth!.userId },
          { $set: req.body },
          { returnDocument: 'after', runValidators: true },
        );

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_PROFILE_UPDATED',
          resourceType: 'BusinessProfile',
          resourceId: businessId,
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { profile }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/documents',
    requirePermission(PERMISSIONS.BUSINESS_DOCUMENT_MANAGE_OWN),
    validateParams(workspaceIdParamSchema),
    validateBody(createDocumentSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(req, business.ownerUserId.toString(), 'Business', businessId);

        const doc = await BusinessDocumentModel.create({
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          uploadedBy: req.auth!.userId,
          ...req.body,
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_DOCUMENT_UPLOADED',
          resourceType: 'BusinessDocument',
          resourceId: doc._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { documentType: doc.documentType, accessLevel: doc.accessLevel },
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: doc._id.toString(),
            businessId: doc.businessId.toString(),
            documentType: doc.documentType,
            fileName: doc.fileName,
            accessLevel: doc.accessLevel,
            status: doc.status,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/documents',
    requirePermission(PERMISSIONS.BUSINESS_DOCUMENT_MANAGE_OWN),
    validateParams(workspaceIdParamSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'BusinessDocument',
          businessId,
          PERMISSIONS.ADMIN_BUSINESS_VERIFY,
        );

        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const [docs, total] = await Promise.all([
          BusinessDocumentModel.find({ businessId: business._id })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
          BusinessDocumentModel.countDocuments({ businessId: business._id }),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            documents: docs.map((d) => ({
              id: d._id.toString(),
              documentType: d.documentType,
              fileName: d.fileName,
              mimeType: d.mimeType,
              sizeBytes: d.sizeBytes,
              accessLevel: d.accessLevel,
              status: d.status,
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
    '/:businessId/verification/submit',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(workspaceIdParamSchema),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await BusinessModel.findById(businessId);
        if (!business) {
          throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        }

        await assertOwnership(req, business.ownerUserId.toString(), 'Business', businessId);

        const verification = await BusinessVerificationModel.findOne({ businessId: business._id });
        if (!verification) {
          throw new NotFoundError('Verification record not found', 'VERIFICATION_NOT_FOUND');
        }
        if (verification.status !== 'DRAFT' && verification.status !== 'ACTION_REQUIRED') {
          throw new ValidationError(
            `Cannot submit verification from status "${verification.status}"`,
          );
        }

        const now = new Date();
        verification.status = 'PENDING';
        verification.submittedAt = now;
        verification.history.push({
          status: 'PENDING',
          actorUserId: req.auth!.userId as unknown as typeof verification.ownerUserId,
          reason: 'Submitted by business owner for admin verification',
          timestamp: now,
        });
        await verification.save();

        business.status = 'PENDING_VERIFICATION';
        await business.save();

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_VERIFICATION_SUBMITTED',
          resourceType: 'BusinessVerification',
          resourceId: verification._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: { businessId, verificationStatus: verification.status },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
