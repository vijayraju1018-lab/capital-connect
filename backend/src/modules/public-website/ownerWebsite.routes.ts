import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { recordAuditLog } from '../audit/audit.models';
import { BusinessModel } from '../business/business.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  BusinessWebsiteModel,
  CUSTOMER_ENQUIRY_STATUSES,
  CustomerActivityModel,
  CustomerEnquiryModel,
  WebsiteVisitEventModel,
} from './publicWebsite.models';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const bizIdParam = z.object({
  businessId: z.string().regex(objectIdRegex, 'Invalid businessId'),
});

const enquiryParam = z.object({
  businessId: z.string().regex(objectIdRegex, 'Invalid businessId'),
  enquiryId: z.string().regex(objectIdRegex, 'Invalid enquiryId'),
});

const websiteUpsertSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/)
    .min(3)
    .max(120)
    .optional(),
  displayName: z.string().trim().min(2).max(180),
  tagline: z.string().trim().max(220).optional(),
  logoUrl: z.string().trim().max(400).optional(),
  coverImageUrl: z.string().trim().max(400).optional(),
  heroHeadline: z.string().trim().max(200).optional(),
  heroSubheadline: z.string().trim().max(500).optional(),
  aboutText: z.string().trim().max(4000).optional(),
  highlights: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
  services: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(140),
        description: z.string().trim().max(600).optional(),
        priceHint: z.string().trim().max(80).optional(),
      }),
    )
    .max(30)
    .optional(),
  products: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(140),
        description: z.string().trim().max(600).optional(),
        unit: z.string().trim().max(40).optional(),
        priceHint: z.string().trim().max(80).optional(),
        imageUrl: z.string().trim().max(400).optional(),
      }),
    )
    .max(40)
    .optional(),
  gallery: z
    .array(
      z.object({
        mediaType: z.enum(['PHOTO', 'VIDEO']).default('PHOTO'),
        url: z.string().trim().min(4).max(500),
        caption: z.string().trim().max(200).optional(),
        sortOrder: z.number().int().min(0).max(500).default(0),
      }),
    )
    .max(30)
    .optional(),
  addressLine: z.string().trim().max(300).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  district: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  pincode: z.string().trim().max(12).optional(),
  mapUrl: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(24).optional(),
  whatsappNumber: z.string().trim().max(24).optional(),
  email: z.string().trim().email().max(254).optional(),
  openingHours: z
    .array(
      z.object({
        day: z.string().trim().min(2).max(20),
        open: z.string().trim().max(10),
        close: z.string().trim().max(10),
        closed: z.boolean(),
      }),
    )
    .max(7)
    .optional(),
  seoTitle: z.string().trim().max(120).optional(),
  seoDescription: z.string().trim().max(320).optional(),
  ogImageUrl: z.string().trim().max(400).optional(),
});

const ownerEnquiryRespondSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  status: z.enum(CUSTOMER_ENQUIRY_STATUSES).default('RESPONDED'),
});

export function createOwnerWebsiteRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  // 1. Get Owner's Website Draft / Published Configuration
  router.get(
    '/businesses/:businessId/website',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    validateParams(bizIdParam),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const website = await BusinessWebsiteModel.findOne({ businessId: business._id }).lean();
        res.status(200).json({
          status: 'ok',
          data: {
            website,
            defaultSlug: business.slug,
            publicPath: website ? `/b/${website.slug}` : `/b/${business.slug}`,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 2. Create or Update Website Draft / Content
  router.put(
    '/businesses/:businessId/website',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(bizIdParam),
    validateBody(websiteUpsertSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const desiredSlug = (req.body.slug ?? business.slug).toLowerCase();
        const conflicting = await BusinessWebsiteModel.findOne({
          slug: desiredSlug,
          businessId: mongoose.trusted({ $ne: business._id }),
        }).lean();
        if (conflicting) {
          throw new ConflictError(
            'WEBSITE_SLUG_TAKEN',
            'This public business URL slug is already taken',
          );
        }

        const website = await BusinessWebsiteModel.findOneAndUpdate(
          { businessId: business._id },
          {
            $set: {
              ownerUserId: business.ownerUserId,
              slug: desiredSlug,
              displayName: req.body.displayName,
              tagline: req.body.tagline,
              logoUrl: req.body.logoUrl,
              coverImageUrl: req.body.coverImageUrl,
              heroHeadline: req.body.heroHeadline,
              heroSubheadline: req.body.heroSubheadline,
              aboutText: req.body.aboutText,
              ...(req.body.highlights ? { highlights: req.body.highlights } : {}),
              ...(req.body.services ? { services: req.body.services } : {}),
              ...(req.body.products ? { products: req.body.products } : {}),
              ...(req.body.gallery ? { gallery: req.body.gallery } : {}),
              addressLine: req.body.addressLine,
              city: req.body.city ?? business.city,
              district: req.body.district ?? business.district,
              state: req.body.state ?? business.state,
              pincode: req.body.pincode,
              mapUrl: req.body.mapUrl,
              phone: req.body.phone,
              whatsappNumber: req.body.whatsappNumber,
              email: req.body.email,
              ...(req.body.openingHours ? { openingHours: req.body.openingHours } : {}),
              seoTitle: req.body.seoTitle,
              seoDescription: req.body.seoDescription,
              ogImageUrl: req.body.ogImageUrl,
            },
          },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
        );

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_WEBSITE_SAVED',
          resourceType: 'BusinessWebsite',
          resourceId: website._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: { website, publicPath: `/b/${website.slug}` },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 3. Publish / Unpublish Website
  router.post(
    '/businesses/:businessId/website/publish',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(bizIdParam),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );
        if (business.status === 'SUSPENDED' || business.status === 'ARCHIVED') {
          throw new ForbiddenError(
            'BUSINESS_NOT_PUBLISHABLE',
            'Suspended or archived businesses cannot publish a public website',
          );
        }

        const website = await BusinessWebsiteModel.findOne({ businessId: business._id });
        if (!website) {
          throw new NotFoundError(
            'Save your website draft before publishing',
            'WEBSITE_DRAFT_REQUIRED',
          );
        }

        website.status = 'PUBLISHED';
        website.publishedAt = new Date();
        await website.save();

        if (business.status === 'ACTIVE' && business.visibilityTier === 'OWNER_PRIVATE') {
          business.visibilityTier = 'PUBLIC';
          await business.save();
        }

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_WEBSITE_PUBLISHED',
          resourceType: 'BusinessWebsite',
          resourceId: website._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({
          status: 'ok',
          data: { website, publicPath: `/b/${website.slug}` },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/businesses/:businessId/website/unpublish',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(bizIdParam),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const website = await BusinessWebsiteModel.findOne({ businessId: business._id });
        if (!website) throw new NotFoundError('Website not found', 'WEBSITE_NOT_FOUND');

        website.status = 'UNPUBLISHED';
        await website.save();

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'BUSINESS_WEBSITE_UNPUBLISHED',
          resourceType: 'BusinessWebsite',
          resourceId: website._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(200).json({ status: 'ok', data: { website }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // 4. Real Website Visits & Customer Enquiry Analytics (zero fabricated metrics)
  router.get(
    '/businesses/:businessId/website/analytics',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    validateParams(bizIdParam),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const [totalVisits, last30DaysVisits, visitsBySection, enquiryCounts] = await Promise.all([
          WebsiteVisitEventModel.countDocuments({ businessId: business._id }),
          WebsiteVisitEventModel.countDocuments({
            businessId: business._id,
            createdAt: mongoose.trusted({ $gte: thirtyDaysAgo }),
          }),
          WebsiteVisitEventModel.aggregate<{ _id: string; count: number }>([
            { $match: { businessId: business._id } },
            { $group: { _id: '$pageSection', count: { $sum: 1 } } },
          ]),
          CustomerEnquiryModel.aggregate<{ _id: string; count: number }>([
            { $match: { businessId: business._id } },
            { $group: { _id: '$status', count: { $sum: 1 } } },
          ]),
        ]);

        const enqMap = new Map(enquiryCounts.map((e) => [e._id, e.count]));
        const totalEnquiries = enquiryCounts.reduce((acc, e) => acc + e.count, 0);

        res.status(200).json({
          status: 'ok',
          data: {
            visits: {
              total: totalVisits,
              last30Days: last30DaysVisits,
              bySection: visitsBySection.map((s) => ({ section: s._id, count: s.count })),
            },
            enquiries: {
              total: totalEnquiries,
              newCount: enqMap.get('NEW') ?? 0,
              respondedCount: enqMap.get('RESPONDED') ?? 0,
              scheduledCount: enqMap.get('SCHEDULED') ?? 0,
              closedCount: enqMap.get('CLOSED') ?? 0,
            },
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 5. Owner Customer Enquiries Inbox & Response Workflow
  router.get(
    '/businesses/:businessId/enquiries',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    validateParams(bizIdParam),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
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

  router.post(
    '/businesses/:businessId/enquiries/:enquiryId/respond',
    requirePermission(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    validateParams(enquiryParam),
    validateBody(ownerEnquiryRespondSchema),
    async (req, res, next) => {
      try {
        const business = await BusinessModel.findById(req.params.businessId);
        if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
        await assertOwnership(
          req,
          business.ownerUserId.toString(),
          'Business',
          business._id.toString(),
        );

        const enquiry = await CustomerEnquiryModel.findOne({
          _id: req.params.enquiryId,
          businessId: business._id,
        });
        if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');

        enquiry.messages.push({
          senderUserId: req.auth!.userId as unknown as typeof enquiry.ownerUserId,
          senderRole: 'BUSINESS_OWNER',
          body: req.body.body,
          createdAt: new Date(),
        });
        enquiry.status = req.body.status;
        enquiry.ownerUnread = false;
        enquiry.customerUnread = true;
        await enquiry.save();

        if (enquiry.customerUserId) {
          await CustomerActivityModel.updateOne(
            { customerUserId: enquiry.customerUserId },
            {
              $push: {
                notifications: {
                  $each: [
                    {
                      id: `ntf-${Date.now().toString(36)}`,
                      title: `Response from ${business.legalName}`,
                      message: `Your enquiry (${enquiry.enquiryCode}) status is now ${enquiry.status}.`,
                      enquiryId: enquiry._id.toString(),
                      read: false,
                      createdAt: new Date(),
                    },
                  ],
                  $position: 0,
                  $slice: 50,
                },
              },
            },
            { upsert: true },
          );
        }

        res.status(200).json({ status: 'ok', data: { enquiry }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
