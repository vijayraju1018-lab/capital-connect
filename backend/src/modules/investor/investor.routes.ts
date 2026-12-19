import { Router } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { INDIAN_FY_REGEX, maskIdentifier } from '../../shared/indianFinance';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { sha256Hex } from '../../shared/security';
import { recordAuditLog } from '../audit/audit.models';
import { BusinessModel } from '../business/business.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  InvestorBusinessInterestModel,
  InvestorFinancialProfileModel,
  InvestorPreferencesModel,
  InvestorVerificationModel,
  InvestorWatchlistModel,
} from './investor.models';
import { InvestorProfileModel } from './investorProfile.model';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const upsertInvestorProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  investorType: z
    .enum(['INDIVIDUAL', 'ANGEL', 'FAMILY_OFFICE', 'INSTITUTIONAL'])
    .default('INDIVIDUAL'),
  preferredStates: z
    .array(z.string().trim().min(2).max(80))
    .min(1)
    .max(15)
    .default(['Andhra Pradesh']),
  privateNotes: z.string().trim().max(1000).optional(),
});

const profileIdParamSchema = z.object({
  profileId: z.string().regex(objectIdRegex, 'Invalid investor profile identifier'),
});

const businessIdParamSchema = z.object({
  businessId: z.string().regex(objectIdRegex, 'Invalid business identifier'),
});

const preferencesSchema = z.object({
  preferredSectors: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  preferredStates: z
    .array(z.string().trim().min(2).max(80))
    .min(1)
    .max(20)
    .default(['Andhra Pradesh']),
  preferredDistricts: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
  minTicketPaise: z.number().int().min(0).default(0),
  maxTicketPaise: z.number().int().min(0).default(0),
  riskAppetite: z.enum(['CONSERVATIVE', 'MODERATE', 'GROWTH']).default('MODERATE'),
  horizonMonths: z.number().int().min(1).max(360).default(36),
});

const financialProfileSchema = z.object({
  financialYear: z.string().regex(INDIAN_FY_REGEX, 'Expected Indian FY format e.g. FY2025-26'),
  annualIncomeBandPaise: z.number().int().min(0),
  investableCapitalPaise: z.number().int().min(0),
  netWorthBandPaise: z.number().int().min(0).optional(),
});

const kycSubmitSchema = z.object({
  pan: z
    .string()
    .trim()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format'),
  documentStorageKeys: z.array(z.string().trim().min(5).max(400)).min(1).max(10),
});

const watchlistAddSchema = z.object({
  businessId: z.string().regex(objectIdRegex),
  folderName: z.string().trim().min(1).max(80).default('Default'),
  privateNotes: z.string().trim().max(1000).optional(),
  alertOnFinancialUpdate: z.boolean().default(true),
});

const interestSchema = z.object({
  businessId: z.string().regex(objectIdRegex),
  interestType: z
    .enum(['EXPRESSION_OF_INTEREST', 'DUE_DILIGENCE_REQUEST', 'MEETING_REQUEST'])
    .default('EXPRESSION_OF_INTEREST'),
  proposedAmountPaise: z.number().int().min(0).optional(),
  note: z.string().trim().max(1500).optional(),
});

export function createInvestorRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  // --- Phase 1 Core Investor Profile ---
  router.put(
    '/profile',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    validateBody(upsertInvestorProfileSchema),
    async (req, res, next) => {
      try {
        const profile = await InvestorProfileModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId },
          {
            $set: {
              displayName: req.body.displayName,
              investorType: req.body.investorType,
              preferredStates: req.body.preferredStates,
              privateNotes: req.body.privateNotes,
            },
            $setOnInsert: {
              investorUserId: req.auth!.userId,
              kycStatus: 'NOT_STARTED',
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        res.status(200).json({
          status: 'ok',
          data: {
            id: profile._id.toString(),
            investorUserId: profile.investorUserId.toString(),
            displayName: profile.displayName,
            investorType: profile.investorType,
            kycStatus: profile.kycStatus,
            preferredStates: profile.preferredStates,
            privateNotes: profile.privateNotes,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/profile/me',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    async (req, res, next) => {
      try {
        const profile = await InvestorProfileModel.findOne({ investorUserId: req.auth!.userId });
        if (!profile) {
          throw new NotFoundError('Investor profile not found', 'INVESTOR_PROFILE_NOT_FOUND');
        }

        res.status(200).json({
          status: 'ok',
          data: {
            id: profile._id.toString(),
            investorUserId: profile.investorUserId.toString(),
            displayName: profile.displayName,
            investorType: profile.investorType,
            kycStatus: profile.kycStatus,
            preferredStates: profile.preferredStates,
            privateNotes: profile.privateNotes,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/profiles/:profileId',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    validateParams(profileIdParamSchema),
    async (req, res, next) => {
      try {
        const profileId = req.params.profileId as string;
        const profile = await InvestorProfileModel.findById(profileId);
        if (!profile) {
          throw new NotFoundError('Investor profile not found', 'INVESTOR_PROFILE_NOT_FOUND');
        }

        await assertOwnership(
          req,
          profile.investorUserId.toString(),
          'InvestorProfile',
          profileId,
          PERMISSIONS.ADMIN_INVESTOR_KYC_REVIEW,
        );

        res.status(200).json({
          status: 'ok',
          data: {
            id: profile._id.toString(),
            investorUserId: profile.investorUserId.toString(),
            displayName: profile.displayName,
            investorType: profile.investorType,
            kycStatus: profile.kycStatus,
            preferredStates: profile.preferredStates,
            privateNotes: profile.privateNotes,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Phase 2 Investor Preferences, Financial Profile, KYC, Watchlist & Interests ---
  router.put(
    '/preferences',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    validateBody(preferencesSchema),
    async (req, res, next) => {
      try {
        const prefs = await InvestorPreferencesModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId },
          { $set: { ...req.body, investorUserId: req.auth!.userId } },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );
        res
          .status(200)
          .json({ status: 'ok', data: { preferences: prefs }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/preferences',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    async (req, res, next) => {
      try {
        const prefs = await InvestorPreferencesModel.findOne({ investorUserId: req.auth!.userId });
        res
          .status(200)
          .json({ status: 'ok', data: { preferences: prefs }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/financial-profile',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    validateBody(financialProfileSchema),
    async (req, res, next) => {
      try {
        const fp = await InvestorFinancialProfileModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId },
          {
            $set: {
              ...req.body,
              investorUserId: req.auth!.userId,
              currency: 'INR',
              selfDeclaredAt: new Date(),
              accessLevel: 'INVESTOR_ADMIN_ONLY',
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_FINANCIAL_PROFILE_UPDATED',
          resourceType: 'InvestorFinancialProfile',
          resourceId: fp._id.toString(),
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res
          .status(200)
          .json({ status: 'ok', data: { financialProfile: fp }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/financial-profile',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    async (req, res, next) => {
      try {
        const fp = await InvestorFinancialProfileModel.findOne({
          investorUserId: req.auth!.userId,
        });
        res
          .status(200)
          .json({ status: 'ok', data: { financialProfile: fp }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/kyc',
    requirePermission(PERMISSIONS.INVESTOR_VERIFICATION_MANAGE_OWN),
    validateBody(kycSubmitSchema),
    async (req, res, next) => {
      try {
        const kyc = await InvestorVerificationModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId },
          {
            $set: {
              investorUserId: req.auth!.userId,
              kycStatus: 'PENDING',
              panHash: sha256Hex(req.body.pan.toUpperCase()),
              panMasked: maskIdentifier(req.body.pan),
              documentStorageKeys: req.body.documentStorageKeys,
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_KYC_SUBMITTED',
          resourceType: 'InvestorVerification',
          resourceId: kyc._id.toString(),
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: {
            id: kyc._id.toString(),
            kycStatus: kyc.kycStatus,
            panMasked: kyc.panMasked,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/watchlist',
    requirePermission(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    validateBody(watchlistAddSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.body.businessId).lean();
        if (
          !business ||
          business.status !== 'ACTIVE' ||
          business.visibilityTier === 'OWNER_PRIVATE'
        ) {
          throw new ForbiddenError(
            'BUSINESS_NOT_DISCLOSED',
            'Only verified businesses authorized for disclosure can be added to a watchlist',
          );
        }

        const item = await InvestorWatchlistModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId, businessId: business._id },
          {
            $set: {
              folderName: req.body.folderName,
              privateNotes: req.body.privateNotes,
              alertOnFinancialUpdate: req.body.alertOnFinancialUpdate,
            },
            $setOnInsert: {
              investorUserId: req.auth!.userId,
              businessId: business._id,
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        res.status(201).json({
          status: 'ok',
          data: {
            id: item._id.toString(),
            businessId: item.businessId.toString(),
            folderName: item.folderName,
            privateNotes: item.privateNotes,
            alertOnFinancialUpdate: item.alertOnFinancialUpdate,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/watchlist',
    requirePermission(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { investorUserId: req.auth!.userId };
        const [items, total] = await Promise.all([
          InvestorWatchlistModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          InvestorWatchlistModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            watchlist: items.map((w) => ({
              id: w._id.toString(),
              businessId: w.businessId.toString(),
              folderName: w.folderName,
              privateNotes: w.privateNotes,
              alertOnFinancialUpdate: w.alertOnFinancialUpdate,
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

  router.delete(
    '/watchlist/:businessId',
    requirePermission(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    validateParams(businessIdParamSchema),
    async (req, res, next) => {
      try {
        const deleted = await InvestorWatchlistModel.findOneAndDelete({
          investorUserId: req.auth!.userId,
          businessId: req.params.businessId,
        });
        if (!deleted) {
          throw new NotFoundError('Watchlist entry not found', 'WATCHLIST_NOT_FOUND');
        }
        res.status(200).json({
          status: 'ok',
          data: { removedBusinessId: req.params.businessId },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/interests',
    requirePermission(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    validateBody(interestSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.body.businessId).lean();
        if (
          !business ||
          business.status !== 'ACTIVE' ||
          business.visibilityTier === 'OWNER_PRIVATE'
        ) {
          throw new ForbiddenError(
            'BUSINESS_NOT_DISCLOSED',
            'Expressions of interest are permitted only for verified disclosed businesses',
          );
        }

        const interest = await InvestorBusinessInterestModel.findOneAndUpdate(
          { investorUserId: req.auth!.userId, businessId: business._id },
          {
            $set: {
              interestType: req.body.interestType,
              proposedAmountPaise: req.body.proposedAmountPaise,
              note: req.body.note,
              status: 'SUBMITTED',
              isNonBindingExpressionOnly: true,
            },
            $setOnInsert: {
              investorUserId: req.auth!.userId,
              businessId: business._id,
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_INTEREST_SUBMITTED',
          resourceType: 'InvestorBusinessInterest',
          resourceId: interest._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({
          status: 'ok',
          data: {
            id: interest._id.toString(),
            businessId: interest.businessId.toString(),
            interestType: interest.interestType,
            status: interest.status,
            isNonBindingExpressionOnly: interest.isNonBindingExpressionOnly,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/interests',
    requirePermission(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { investorUserId: req.auth!.userId };
        const [items, total] = await Promise.all([
          InvestorBusinessInterestModel.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
          InvestorBusinessInterestModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            interests: items.map((i) => ({
              id: i._id.toString(),
              businessId: i.businessId.toString(),
              interestType: i.interestType,
              proposedAmountPaise: i.proposedAmountPaise,
              status: i.status,
              isNonBindingExpressionOnly: i.isNonBindingExpressionOnly,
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
