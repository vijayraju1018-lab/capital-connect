import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { recordAuditLog } from '../audit/audit.models';
import { BusinessModel } from '../business/business.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  BusinessWebsiteModel,
  CUSTOMER_ENQUIRY_TYPES,
  CustomerActivityModel,
  CustomerEnquiryModel,
} from './publicWebsite.models';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const idParam = (key: string) =>
  z.object({ [key]: z.string().regex(objectIdRegex, `Invalid ${key}`) });

const profileUpdateSchema = z.object({
  phone: z.string().trim().max(24).optional(),
  preferredState: z.string().trim().min(2).max(80).optional(),
  preferredDistrict: z.string().trim().max(80).optional(),
  preferredCity: z.string().trim().max(80).optional(),
});

const recentSearchSchema = z.object({
  query: z.string().trim().min(1).max(140),
  category: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
});

const customerEnquirySchema = z.object({
  businessId: z.string().regex(objectIdRegex),
  enquiryType: z.enum(CUSTOMER_ENQUIRY_TYPES).default('GENERAL_ENQUIRY'),
  preferredDate: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(24).optional(),
  subject: z.string().trim().min(3).max(180),
  message: z.string().trim().min(5).max(2500),
});

const replySchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

async function getOrCreateCustomerActivity(customerUserId: string) {
  const existing = await CustomerActivityModel.findOne({ customerUserId });
  if (existing) return existing;
  return CustomerActivityModel.create({ customerUserId });
}

export function createCustomerPortalRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  // 1. Customer Profile, Saved Businesses, Recent Searches & Notifications
  router.get(
    '/profile',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        const savedSites =
          activity.savedBusinessIds.length > 0
            ? await BusinessWebsiteModel.find({
                businessId: mongoose.trusted({ $in: activity.savedBusinessIds }),
                status: 'PUBLISHED',
              })
                .select('businessId slug displayName tagline city district state')
                .lean()
            : [];

        res.status(200).json({
          status: 'ok',
          data: {
            profile: {
              phone: activity.phone ?? '',
              preferredState: activity.preferredState,
              preferredDistrict: activity.preferredDistrict ?? '',
              preferredCity: activity.preferredCity ?? '',
            },
            savedBusinesses: savedSites.map((s) => ({
              businessId: s.businessId.toString(),
              slug: s.slug,
              displayName: s.displayName,
              tagline: s.tagline,
              city: s.city,
              district: s.district,
              state: s.state,
            })),
            recentSearches: activity.recentSearches.slice(0, 15),
            notifications: activity.notifications.slice(0, 30),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/profile',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateBody(profileUpdateSchema),
    async (req, res, next) => {
      try {
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        if (req.body.phone !== undefined) activity.phone = req.body.phone;
        if (req.body.preferredState !== undefined)
          activity.preferredState = req.body.preferredState;
        if (req.body.preferredDistrict !== undefined) {
          activity.preferredDistrict = req.body.preferredDistrict;
        }
        if (req.body.preferredCity !== undefined) activity.preferredCity = req.body.preferredCity;
        await activity.save();
        res
          .status(200)
          .json({ status: 'ok', data: { profile: activity }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 2. Save / Unsave Published Business
  router.post(
    '/saved-businesses/:businessId',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateParams(idParam('businessId')),
    async (req, res, next) => {
      try {
        const website = await BusinessWebsiteModel.findOne({
          businessId: req.params.businessId,
          status: 'PUBLISHED',
        }).lean();
        if (!website) {
          throw new NotFoundError('Published business not found', 'WEBSITE_NOT_FOUND');
        }
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        if (!activity.savedBusinessIds.some((id) => id.toString() === req.params.businessId)) {
          activity.savedBusinessIds.push(website.businessId);
          await activity.save();
        }
        res.status(200).json({
          status: 'ok',
          data: { savedCount: activity.savedBusinessIds.length },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/saved-businesses/:businessId',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateParams(idParam('businessId')),
    async (req, res, next) => {
      try {
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        activity.savedBusinessIds = activity.savedBusinessIds.filter(
          (id) => id.toString() !== req.params.businessId,
        );
        await activity.save();
        res.status(200).json({
          status: 'ok',
          data: { savedCount: activity.savedBusinessIds.length },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 3. Persist Recent Searches
  router.post(
    '/recent-searches',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateBody(recentSearchSchema),
    async (req, res, next) => {
      try {
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        activity.recentSearches.unshift({
          query: req.body.query,
          category: req.body.category,
          city: req.body.city,
          district: req.body.district,
          searchedAt: new Date(),
        });
        activity.recentSearches = activity.recentSearches.slice(0, 20);
        await activity.save();
        res.status(201).json({
          status: 'ok',
          data: { recentSearches: activity.recentSearches },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 4. Customer Enquiries & Appointment Requests (strictly isolated per customerUserId)
  router.post(
    '/enquiries',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateBody(customerEnquirySchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findOne({
          _id: req.body.businessId,
          status: 'ACTIVE',
        }).lean();
        if (!business) throw new NotFoundError('Business not available', 'BUSINESS_UNAVAILABLE');

        const website = await BusinessWebsiteModel.findOne({
          businessId: business._id,
          status: 'PUBLISHED',
        }).lean();
        if (!website) {
          throw new NotFoundError('Business website is not published', 'WEBSITE_NOT_FOUND');
        }

        const enquiryCode = `ENQ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const enquiry = await CustomerEnquiryModel.create({
          enquiryCode,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          websiteSlug: website.slug,
          customerUserId: req.auth!.userId,
          customerName: req.auth!.fullName,
          customerEmail: req.auth!.email,
          customerPhone: req.body.phone,
          enquiryType: req.body.enquiryType,
          preferredDate: req.body.preferredDate,
          subject: req.body.subject,
          message: req.body.message,
          status: 'NEW',
          ownerUnread: true,
          customerUnread: false,
          messages: [
            {
              senderUserId: req.auth!.userId,
              senderRole: 'CUSTOMER',
              body: req.body.message,
              createdAt: new Date(),
            },
          ],
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'CUSTOMER_ENQUIRY_SUBMITTED',
          resourceType: 'CustomerEnquiry',
          resourceId: enquiry._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({ status: 'ok', data: { enquiry }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/enquiries',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { customerUserId: req.auth!.userId };
        const [enquiries, total] = await Promise.all([
          CustomerEnquiryModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
          CustomerEnquiryModel.countDocuments(filter),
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
    '/enquiries/:enquiryId',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateParams(idParam('enquiryId')),
    async (req, res, next) => {
      try {
        const enquiry = await CustomerEnquiryModel.findById(req.params.enquiryId);
        if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');
        if (enquiry.customerUserId?.toString() !== req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_ENQUIRY_ACCESS',
            'You are not authorized to access this enquiry',
          );
        }
        if (enquiry.customerUnread) {
          enquiry.customerUnread = false;
          await enquiry.save();
        }
        res.status(200).json({ status: 'ok', data: { enquiry }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/enquiries/:enquiryId/reply',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    validateParams(idParam('enquiryId')),
    validateBody(replySchema),
    async (req, res, next) => {
      try {
        const enquiry = await CustomerEnquiryModel.findById(req.params.enquiryId);
        if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');
        if (enquiry.customerUserId?.toString() !== req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_ENQUIRY_ACCESS',
            'You are not authorized to reply to this enquiry',
          );
        }
        enquiry.messages.push({
          senderUserId: req.auth!.userId as unknown as typeof enquiry.ownerUserId,
          senderRole: 'CUSTOMER',
          body: req.body.body,
          createdAt: new Date(),
        });
        enquiry.ownerUnread = true;
        await enquiry.save();
        res.status(201).json({ status: 'ok', data: { enquiry }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/notifications/:notificationId/read',
    requirePermission(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const activity = await getOrCreateCustomerActivity(req.auth!.userId);
        const item = activity.notifications.find((n) => n.id === req.params.notificationId);
        if (item) {
          item.read = true;
          await activity.save();
        }
        res.status(200).json({ status: 'ok', data: { ok: true }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
