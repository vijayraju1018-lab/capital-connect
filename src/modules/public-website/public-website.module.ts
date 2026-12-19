import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../core/utils';
import {
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  SharedAuthConfig,
} from '../auth';
import { BusinessModel } from '../business-owner/models';

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface BusinessWebsiteDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerId: string;
  slug: string;
  status: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED';
  publishedAt?: Date;
  displayName: string;
  tagline?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  aboutText?: string;
  highlights: string[];
  services: Array<{ name: string; description?: string; priceHint?: string }>;
  products: Array<{ name: string; description?: string; unit?: string; priceHint?: string }>;
  gallery: Array<{ mediaType: 'PHOTO' | 'VIDEO'; url: string; caption?: string; sortOrder: number }>;
  addressLine?: string;
  city: string;
  district: string;
  state: string;
  pincode?: string;
  mapUrl?: string;
  phone?: string;
  whatsappNumber?: string;
  email?: string;
  openingHours: Array<{ day: string; open: string; close: string; closed: boolean }>;
  seoTitle?: string;
  seoDescription?: string;
  createdAt: Date;
  updatedAt: Date;
}

const businessWebsiteSchema = new Schema<BusinessWebsiteDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerId: { type: String, required: true, index: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9-]+$/,
      maxlength: 120,
    },
    status: { type: String, enum: ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'], required: true, default: 'DRAFT' },
    publishedAt: { type: Date },
    displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
    tagline: { type: String, trim: true, maxlength: 220 },
    logoUrl: { type: String, trim: true, maxlength: 400 },
    coverImageUrl: { type: String, trim: true, maxlength: 400 },
    heroHeadline: { type: String, trim: true, maxlength: 200 },
    heroSubheadline: { type: String, trim: true, maxlength: 500 },
    aboutText: { type: String, trim: true, maxlength: 4000 },
    highlights: { type: [String], required: true, default: [] },
    services: {
      type: [
        {
          name: { type: String, required: true, trim: true, maxlength: 140 },
          description: { type: String, trim: true, maxlength: 600 },
          priceHint: { type: String, trim: true, maxlength: 80 },
        },
      ],
      required: true,
      default: [],
    },
    products: {
      type: [
        {
          name: { type: String, required: true, trim: true, maxlength: 140 },
          description: { type: String, trim: true, maxlength: 600 },
          unit: { type: String, trim: true, maxlength: 40 },
          priceHint: { type: String, trim: true, maxlength: 80 },
        },
      ],
      required: true,
      default: [],
    },
    gallery: {
      type: [
        {
          mediaType: { type: String, enum: ['PHOTO', 'VIDEO'], required: true, default: 'PHOTO' },
          url: { type: String, required: true, trim: true, maxlength: 500 },
          caption: { type: String, trim: true, maxlength: 200 },
          sortOrder: { type: Number, required: true, default: 0 },
        },
      ],
      required: true,
      default: [],
    },
    addressLine: { type: String, trim: true, maxlength: 300 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: { type: String, trim: true, maxlength: 12 },
    mapUrl: { type: String, trim: true, maxlength: 500 },
    phone: { type: String, trim: true, maxlength: 24 },
    whatsappNumber: { type: String, trim: true, maxlength: 24 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    openingHours: {
      type: [
        {
          day: { type: String, required: true, maxlength: 20 },
          open: { type: String, default: '09:00', maxlength: 10 },
          close: { type: String, default: '18:00', maxlength: 10 },
          closed: { type: Boolean, default: false },
        },
      ],
      required: true,
      default: [],
    },
    seoTitle: { type: String, trim: true, maxlength: 120 },
    seoDescription: { type: String, trim: true, maxlength: 320 },
  },
  { timestamps: true, collection: 'business_websites' },
);
businessWebsiteSchema.index({ status: 1, state: 1, district: 1, city: 1 });

export const BusinessWebsiteModel: Model<BusinessWebsiteDoc> =
  (mongoose.models.BusinessWebsite as Model<BusinessWebsiteDoc> | undefined) ??
  mongoose.model<BusinessWebsiteDoc>('BusinessWebsite', businessWebsiteSchema);

export interface WebsiteVisitEventDoc extends Document {
  _id: Types.ObjectId;
  websiteId: Types.ObjectId;
  businessId: Types.ObjectId;
  slug: string;
  pageSection: string;
  createdAt: Date;
}

const websiteVisitSchema = new Schema<WebsiteVisitEventDoc>(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: 'BusinessWebsite', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    slug: { type: String, required: true, maxlength: 120 },
    pageSection: { type: String, required: true, default: 'HOME', maxlength: 20 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'website_visit_events' },
);
websiteVisitSchema.index({ businessId: 1, createdAt: -1 });

export const WebsiteVisitEventModel: Model<WebsiteVisitEventDoc> =
  (mongoose.models.WebsiteVisitEvent as Model<WebsiteVisitEventDoc> | undefined) ??
  mongoose.model<WebsiteVisitEventDoc>('WebsiteVisitEvent', websiteVisitSchema);

export interface CustomerActivityDoc extends Document {
  _id: Types.ObjectId;
  customerUserId: Types.ObjectId;
  phone?: string;
  preferredState: string;
  preferredDistrict?: string;
  preferredCity?: string;
  savedBusinessIds: Types.ObjectId[];
  recentSearches: Array<{ query: string; city?: string; searchedAt: Date }>;
  notifications: Array<{ id: string; title: string; message: string; read: boolean; createdAt: Date }>;
}

const customerActivitySchema = new Schema<CustomerActivityDoc>(
  {
    customerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    phone: { type: String, maxlength: 24 },
    preferredState: { type: String, default: 'Andhra Pradesh', maxlength: 80 },
    preferredDistrict: { type: String, maxlength: 80 },
    preferredCity: { type: String, maxlength: 80 },
    savedBusinessIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Business' }], default: [] },
    recentSearches: {
      type: [{ query: String, city: String, searchedAt: { type: Date, default: () => new Date() } }],
      default: [],
    },
    notifications: {
      type: [
        {
          id: String,
          title: String,
          message: String,
          read: { type: Boolean, default: false },
          createdAt: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'customer_activities' },
);

export const CustomerActivityModel: Model<CustomerActivityDoc> =
  (mongoose.models.CustomerActivity as Model<CustomerActivityDoc> | undefined) ??
  mongoose.model<CustomerActivityDoc>('CustomerActivity', customerActivitySchema);

export interface CustomerEnquiryDoc extends Document {
  _id: Types.ObjectId;
  enquiryCode: string;
  businessId: Types.ObjectId;
  ownerId: string;
  websiteSlug: string;
  customerUserId?: Types.ObjectId;
  customerName: string;
  customerEmail: string;
  enquiryType: 'GENERAL_ENQUIRY' | 'APPOINTMENT_REQUEST' | 'QUOTE_REQUEST';
  subject: string;
  message: string;
  status: 'NEW' | 'RESPONDED' | 'SCHEDULED' | 'CLOSED';
  messages: Array<{ senderRole: 'CUSTOMER' | 'BUSINESS_OWNER' | 'GUEST'; body: string; createdAt: Date }>;
  createdAt: Date;
  updatedAt: Date;
}

const customerEnquirySchema = new Schema<CustomerEnquiryDoc>(
  {
    enquiryCode: { type: String, required: true, unique: true, maxlength: 40 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, index: true },
    websiteSlug: { type: String, required: true, maxlength: 120 },
    customerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    customerName: { type: String, required: true, maxlength: 120 },
    customerEmail: { type: String, required: true, lowercase: true, maxlength: 254 },
    enquiryType: {
      type: String,
      enum: ['GENERAL_ENQUIRY', 'APPOINTMENT_REQUEST', 'QUOTE_REQUEST'],
      default: 'GENERAL_ENQUIRY',
    },
    subject: { type: String, required: true, maxlength: 180 },
    message: { type: String, required: true, maxlength: 2500 },
    status: { type: String, enum: ['NEW', 'RESPONDED', 'SCHEDULED', 'CLOSED'], default: 'NEW' },
    messages: {
      type: [
        {
          senderRole: { type: String, enum: ['CUSTOMER', 'BUSINESS_OWNER', 'GUEST'], required: true },
          body: { type: String, required: true, maxlength: 2000 },
          createdAt: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'customer_enquiries' },
);
customerEnquirySchema.index({ customerUserId: 1, updatedAt: -1 });
customerEnquirySchema.index({ businessId: 1, status: 1, updatedAt: -1 });

export const CustomerEnquiryModel: Model<CustomerEnquiryDoc> =
  (mongoose.models.CustomerEnquiry as Model<CustomerEnquiryDoc> | undefined) ??
  mongoose.model<CustomerEnquiryDoc>('CustomerEnquiry', customerEnquirySchema);

const upsertWebsiteSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).min(3).max(120).optional(),
  displayName: z.string().trim().min(2).max(180),
  tagline: z.string().trim().max(220).optional(),
  aboutText: z.string().trim().max(4000).optional(),
  addressLine: z.string().trim().max(240).optional(),
  services: z.array(z.object({ name: z.string().min(1).max(140), priceHint: z.string().max(80).optional() })).optional(),
  products: z.array(z.object({ name: z.string().min(1).max(140), unit: z.string().max(40).optional() })).optional(),
  phone: z.string().trim().max(24).optional(),
  whatsappNumber: z.string().trim().max(24).optional(),
});

const customerEnquiryBodySchema = z.object({
  businessId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  enquiryType: z.enum(['GENERAL_ENQUIRY', 'APPOINTMENT_REQUEST', 'QUOTE_REQUEST']).default('GENERAL_ENQUIRY'),
  subject: z.string().trim().min(3).max(180),
  message: z.string().trim().min(5).max(2500),
});

export function createPublicWebsiteRouter(): Router {
  const router = Router();

  router.get(
    '/directory',
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;

      const activeBizFilter: Record<string, unknown> = {
        isActive: true,
        lifecycleStatus: { $ne: 'SUSPENDED' },
      };
      if (req.query.verifiedOnly === 'true') {
        activeBizFilter.verificationStatus = 'approved';
      }
      const activeBusinesses = await BusinessModel.find(activeBizFilter)
        .select('_id category verificationStatus')
        .lean();
      const bizMap = new Map(activeBusinesses.map((b) => [b._id.toString(), b]));

      const siteFilter: Record<string, unknown> = {
        status: 'PUBLISHED',
        businessId: { $in: activeBusinesses.map((b) => b._id) },
      };
      if (typeof req.query.city === 'string' && req.query.city.trim()) {
        siteFilter.city = new RegExp(escapeRegex(req.query.city.trim()), 'i');
      }
      if (typeof req.query.q === 'string' && req.query.q.trim()) {
        const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
        siteFilter.$or = [{ displayName: rx }, { tagline: rx }, { 'services.name': rx }];
      }

      const [sites, total] = await Promise.all([
        BusinessWebsiteModel.find(siteFilter).sort({ publishedAt: -1 }).skip(skip).limit(limit).lean(),
        BusinessWebsiteModel.countDocuments(siteFilter),
      ]);

      sendPaginated(res, {
        message: 'Public business directory fetched',
        data: sites.map((s) => {
          const b = bizMap.get(s.businessId.toString());
          return {
            businessId: s.businessId.toString(),
            slug: s.slug,
            displayName: s.displayName,
            tagline: s.tagline,
            category: b?.category ?? 'other',
            city: s.city,
            district: s.district,
            state: s.state,
            isVerified: b?.verificationStatus === 'approved',
            servicesPreview: s.services.slice(0, 4).map((x) => x.name),
          };
        }),
        page,
        limit,
        total,
      });
    }),
  );

  router.get(
    '/businesses/:slug',
    asyncHandler(async (req, res) => {
      const slug = String(req.params.slug ?? '').trim().toLowerCase();
      const site = await BusinessWebsiteModel.findOne({ slug, status: 'PUBLISHED' }).lean();
      if (!site) throw new NotFoundError('Public business website not found', 'WEBSITE_NOT_FOUND');

      const biz = await BusinessModel.findOne({
        _id: site.businessId,
        isActive: true,
        lifecycleStatus: { $ne: 'SUSPENDED' },
      })
        .select('_id category verificationStatus')
        .lean();
      if (!biz) throw new NotFoundError('Business unavailable', 'BUSINESS_UNAVAILABLE');

      await WebsiteVisitEventModel.create({
        websiteId: site._id,
        businessId: biz._id,
        slug: site.slug,
        pageSection: 'HOME',
      });

      sendSuccess(res, {
        message: 'Public business website fetched',
        data: {
          website: {
            businessId: biz._id.toString(),
            slug: site.slug,
            displayName: site.displayName,
            tagline: site.tagline,
            category: biz.category,
            categoryName: biz.category,
            isVerified: biz.verificationStatus === 'approved',
            aboutText: site.aboutText,
            highlights: [],
            services: site.services,
            products: site.products,
            gallery: site.gallery,
            contact: {
              addressLine: site.addressLine,
              city: site.city,
              district: site.district,
              state: site.state,
              phone: site.phone,
              whatsappNumber: site.whatsappNumber,
              email: site.email,
            },
            openingHours: site.openingHours ?? [],
            seo: {
              title: site.seoTitle ?? `${site.displayName} — ${site.city} | LBI`,
              description: site.seoDescription ?? site.tagline ?? `${site.displayName} on LBI`,
              ogImageUrl: null,
              canonicalPath: `/b/${site.slug}`,
            },
            schemaOrg: { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: site.displayName },
          },
        },
      });
    }),
  );

  router.post(
    '/businesses/:slug/enquiries',
    asyncHandler(async (req, res) => {
      const slug = String(req.params.slug ?? '').trim().toLowerCase();
      const body = z
        .object({
          customerName: z.string().trim().min(2).max(120),
          customerEmail: z.string().trim().email().max(180),
          customerPhone: z.string().trim().max(24).optional(),
          enquiryType: z.enum(['GENERAL_ENQUIRY', 'APPOINTMENT_REQUEST', 'QUOTE_REQUEST']).default('GENERAL_ENQUIRY'),
          preferredDate: z.string().trim().max(40).optional(),
          subject: z.string().trim().min(3).max(180),
          message: z.string().trim().min(5).max(2500),
        })
        .parse(req.body);

      const site = await BusinessWebsiteModel.findOne({ slug, status: 'PUBLISHED' }).lean();
      if (!site) throw new NotFoundError('Public business website not found', 'WEBSITE_NOT_FOUND');
      const biz = await BusinessModel.findOne({ _id: site.businessId, isActive: true }).lean();
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const enquiryCode = `ENQ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const enquiry = await CustomerEnquiryModel.create({
        enquiryCode,
        businessId: biz._id,
        ownerId: biz.ownerId,
        websiteSlug: site.slug,
        customerName: body.customerName,
        customerEmail: body.customerEmail,
        enquiryType: body.enquiryType,
        subject: body.subject,
        message: body.message,
        status: 'NEW',
        messages: [{ senderRole: 'GUEST', body: body.message, createdAt: new Date() }],
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Public enquiry submitted',
        data: {
          enquiry: {
            id: enquiry._id.toString(),
            enquiryCode: enquiry.enquiryCode,
            status: enquiry.status,
          },
        },
      });
    }),
  );

  router.get(
    '/sitemap.xml',
    asyncHandler(async (_req, res) => {
      const activeBusinesses = await BusinessModel.find({
        isActive: true,
        lifecycleStatus: { $ne: 'SUSPENDED' },
      })
        .select('_id')
        .lean();
      const sites = await BusinessWebsiteModel.find({
        status: 'PUBLISHED',
        businessId: { $in: activeBusinesses.map((b) => b._id) },
      })
        .select('slug updatedAt')
        .lean();
      const urls = sites.map(
        (s) => `<url><loc>${escapeXml(`http://localhost:3000/b/${s.slug}`)}</loc><lastmod>${s.updatedAt.toISOString()}</lastmod></url>`,
      );
      res
        .status(200)
        .type('application/xml')
        .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`);
    }),
  );

  return router;
}

export function createCustomerPortalRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  router.get(
    '/profile',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      let activity = await CustomerActivityModel.findOne({ customerUserId: req.auth!.userId });
      if (!activity) {
        activity = await CustomerActivityModel.create({ customerUserId: req.auth!.userId });
      }
      const savedSites =
        activity.savedBusinessIds.length > 0
          ? await BusinessWebsiteModel.find({
              businessId: { $in: activity.savedBusinessIds },
              status: 'PUBLISHED',
            }).lean()
          : [];
      sendSuccess(res, {
        message: 'Customer profile fetched',
        data: {
          activity,
          profile: {
            phone: activity.phone ?? '',
            preferredState: activity.preferredState ?? 'Andhra Pradesh',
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
          recentSearches: activity.recentSearches ?? [],
          notifications: activity.notifications ?? [],
        },
      });
    }),
  );

  router.patch(
    '/profile',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          phone: z.string().trim().max(24).optional(),
          preferredState: z.string().trim().max(80).optional(),
          preferredDistrict: z.string().trim().max(80).optional(),
          preferredCity: z.string().trim().max(80).optional(),
        })
        .parse(req.body);
      const activity = await CustomerActivityModel.findOneAndUpdate(
        { customerUserId: req.auth!.userId },
        { $set: body },
        { upsert: true, returnDocument: 'after' },
      );
      sendSuccess(res, { message: 'Customer profile updated', data: { activity } });
    }),
  );

  router.post(
    '/saved-businesses/:businessId',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const activity = await CustomerActivityModel.findOneAndUpdate(
        { customerUserId: req.auth!.userId },
        { $addToSet: { savedBusinessIds: req.params.businessId } },
        { upsert: true, returnDocument: 'after' },
      );
      sendSuccess(res, { message: 'Business saved', data: { savedCount: activity.savedBusinessIds.length } });
    }),
  );

  router.delete(
    '/saved-businesses/:businessId',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const activity = await CustomerActivityModel.findOneAndUpdate(
        { customerUserId: req.auth!.userId },
        { $pull: { savedBusinessIds: req.params.businessId } },
        { returnDocument: 'after' },
      );
      sendSuccess(res, {
        message: 'Business removed from saved list',
        data: { savedCount: activity?.savedBusinessIds.length ?? 0 },
      });
    }),
  );

  router.post(
    '/recent-searches',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          query: z.string().trim().min(1).max(160),
          category: z.string().trim().max(80).optional(),
          city: z.string().trim().max(80).optional(),
          district: z.string().trim().max(80).optional(),
        })
        .parse(req.body);
      await CustomerActivityModel.updateOne(
        { customerUserId: req.auth!.userId },
        {
          $push: {
            recentSearches: {
              $each: [{ ...body, searchedAt: new Date() }],
              $position: 0,
              $slice: 20,
            },
          },
        },
        { upsert: true },
      );
      sendSuccess(res, { message: 'Search recorded', data: { recorded: true } });
    }),
  );

  router.get(
    '/enquiries',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const enquiries = await CustomerEnquiryModel.find({ customerUserId: req.auth!.userId })
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean();
      sendSuccess(res, { message: 'Customer enquiries fetched', data: { enquiries } });
    }),
  );

  router.post(
    '/enquiries/:enquiryId/reply',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const { body } = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body);
      const enquiry = await CustomerEnquiryModel.findById(req.params.enquiryId);
      if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');
      if (enquiry.customerUserId?.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to reply to this enquiry', 'FORBIDDEN_ENQUIRY_ACCESS');
      }
      enquiry.messages.push({ senderRole: 'CUSTOMER', body, createdAt: new Date() });
      await enquiry.save();
      sendSuccess(res, { message: 'Reply recorded', data: { enquiry } });
    }),
  );

  router.post(
    '/enquiries',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = customerEnquiryBodySchema.parse(req.body);
      const biz = await BusinessModel.findOne({ _id: body.businessId, isActive: true }).lean();
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
      const site = await BusinessWebsiteModel.findOne({ businessId: biz._id, status: 'PUBLISHED' }).lean();
      if (!site) throw new NotFoundError('Business website is not published', 'WEBSITE_NOT_FOUND');

      const enquiryCode = `ENQ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const enquiry = await CustomerEnquiryModel.create({
        enquiryCode,
        businessId: biz._id,
        ownerId: biz.ownerId,
        websiteSlug: site.slug,
        customerUserId: req.auth!.userId,
        customerName: req.auth!.fullName,
        customerEmail: req.auth!.email,
        enquiryType: body.enquiryType,
        subject: body.subject,
        message: body.message,
        status: 'NEW',
        messages: [{ senderRole: 'CUSTOMER', body: body.message, createdAt: new Date() }],
      });

      sendSuccess(res, { statusCode: 201, message: 'Customer enquiry submitted', data: { enquiry } });
    }),
  );

  router.get(
    '/enquiries/:enquiryId',
    requirePermissions(PERMISSIONS.CUSTOMER_ENQUIRY_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const enquiry = await CustomerEnquiryModel.findById(req.params.enquiryId).lean();
      if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');
      if (enquiry.customerUserId?.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to access this enquiry', 'FORBIDDEN_ENQUIRY_ACCESS');
      }
      sendSuccess(res, { message: 'Enquiry fetched', data: { enquiry } });
    }),
  );

  return router;
}

export function createOwnerWebsiteSubRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  router.get(
    '/businesses/:businessId/website',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    asyncHandler(async (req, res) => {
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      }).lean();
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const website = await BusinessWebsiteModel.findOne({ businessId: biz._id }).lean();
      const defaultSlug =
        biz.slug ??
        biz.businessName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 60);
      sendSuccess(res, {
        message: 'Owner website configuration fetched',
        data: { website, defaultSlug, publicPath: `/b/${website?.slug ?? defaultSlug}` },
      });
    }),
  );

  router.put(
    '/businesses/:businessId/website',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const body = upsertWebsiteSchema.parse(req.body);
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      });
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const resolvedSlug =
        body.slug ??
        biz.slug ??
        body.displayName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 60);

      const taken = await BusinessWebsiteModel.findOne({
        slug: resolvedSlug,
        businessId: { $ne: biz._id },
      }).lean();
      if (taken) throw new ConflictError('Slug already taken', 'WEBSITE_SLUG_TAKEN');

      const website = await BusinessWebsiteModel.findOneAndUpdate(
        { businessId: biz._id },
        {
          $set: {
            ownerId: biz.ownerId,
            slug: resolvedSlug,
            displayName: body.displayName,
            tagline: body.tagline,
            aboutText: body.aboutText,
            addressLine: body.addressLine ?? biz.address.line1,
            ...(body.services ? { services: body.services } : {}),
            ...(body.products ? { products: body.products } : {}),
            city: biz.address.city,
            district: biz.address.district,
            state: biz.address.state,
            phone: body.phone ?? biz.contact.phone,
            whatsappNumber: body.whatsappNumber,
            email: biz.contact.email,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      biz.slug = resolvedSlug;
      await biz.save();

      sendSuccess(res, {
        message: 'Public website draft saved',
        data: { website, publicPath: `/b/${website.slug}` },
      });
    }),
  );

  router.post(
    '/businesses/:businessId/website/publish',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      });
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');
      if (biz.lifecycleStatus === 'SUSPENDED') {
        throw new ForbiddenError('Suspended business cannot publish website', 'BUSINESS_NOT_PUBLISHABLE');
      }

      const website = await BusinessWebsiteModel.findOne({ businessId: biz._id });
      if (!website) throw new NotFoundError('Save draft before publishing', 'WEBSITE_DRAFT_REQUIRED');
      website.status = 'PUBLISHED';
      website.publishedAt = new Date();
      await website.save();

      biz.visibilityTier = 'PUBLIC';
      await biz.save();

      sendSuccess(res, {
        message: 'Public website published',
        data: { website, publicPath: `/b/${website.slug}` },
      });
    }),
  );

  router.post(
    '/businesses/:businessId/website/unpublish',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      });
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const website = await BusinessWebsiteModel.findOne({ businessId: biz._id });
      if (!website) throw new NotFoundError('Website not found', 'WEBSITE_NOT_FOUND');
      website.status = 'UNPUBLISHED';
      await website.save();

      sendSuccess(res, { message: 'Public website unpublished', data: { website } });
    }),
  );

  router.get(
    '/businesses/:businessId/website/analytics',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    asyncHandler(async (req, res) => {
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      }).lean();
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const since30 = new Date(Date.now() - 30 * 86400 * 1000);
      const [totalVisits, last30Visits, bySection, enqByStatus] = await Promise.all([
        WebsiteVisitEventModel.countDocuments({ businessId: biz._id }),
        WebsiteVisitEventModel.countDocuments({ businessId: biz._id, visitedAt: { $gte: since30 } }),
        WebsiteVisitEventModel.aggregate<{ _id: string; count: number }>([
          { $match: { businessId: biz._id } },
          { $group: { _id: '$pageSection', count: { $sum: 1 } } },
        ]),
        CustomerEnquiryModel.aggregate<{ _id: string; count: number }>([
          { $match: { businessId: biz._id } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ]),
      ]);
      const stMap = new Map(enqByStatus.map((e) => [e._id, e.count]));
      const totalEnq = enqByStatus.reduce((acc, e) => acc + e.count, 0);

      sendSuccess(res, {
        message: 'Website analytics computed',
        data: {
          visits: {
            total: totalVisits,
            last30Days: last30Visits,
            bySection: bySection.map((s) => ({ section: s._id, count: s.count })),
          },
          enquiries: {
            total: totalEnq,
            newCount: stMap.get('NEW') ?? 0,
            respondedCount: stMap.get('RESPONDED') ?? 0,
            scheduledCount: stMap.get('SCHEDULED') ?? 0,
            closedCount: stMap.get('CLOSED') ?? 0,
          },
        },
      });
    }),
  );

  router.get(
    '/businesses/:businessId/enquiries',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_READ_OWN),
    asyncHandler(async (req, res) => {
      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      }).lean();
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const enquiries = await CustomerEnquiryModel.find({ businessId: biz._id })
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean();
      sendSuccess(res, { message: 'Business enquiries fetched', data: { enquiries } });
    }),
  );

  router.post(
    '/businesses/:businessId/enquiries/:enquiryId/respond',
    requirePermissions(PERMISSIONS.BUSINESS_WORKSPACE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const payload = z
        .object({
          body: z.string().trim().min(1).max(2000),
          status: z.enum(['RESPONDED', 'SCHEDULED', 'CLOSED']).default('RESPONDED'),
        })
        .parse(req.body);

      const biz = await BusinessModel.findOne({
        _id: req.params.businessId,
        ownerId: req.auth!.userId,
        isActive: true,
      }).lean();
      if (!biz) throw new ForbiddenError('Cross-business access denied', 'CROSS_BUSINESS_ACCESS_DENIED');

      const enquiry = await CustomerEnquiryModel.findOne({
        _id: req.params.enquiryId,
        businessId: biz._id,
      });
      if (!enquiry) throw new NotFoundError('Enquiry not found', 'ENQUIRY_NOT_FOUND');

      enquiry.messages.push({ senderRole: 'BUSINESS_OWNER', body: payload.body, createdAt: new Date() });
      enquiry.status = payload.status;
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
                    title: `Response from ${biz.businessName}`,
                    message: `Enquiry ${enquiry.enquiryCode} updated to ${enquiry.status}.`,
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

      sendSuccess(res, { message: 'Owner response recorded', data: { enquiry } });
    }),
  );

  return router;
}
