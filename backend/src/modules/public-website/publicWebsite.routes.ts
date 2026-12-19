import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validateBody } from '../../middleware/validate';
import { NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { BusinessModel, BusinessVerificationModel } from '../business/business.models';
import {
  BusinessWebsiteModel,
  CUSTOMER_ENQUIRY_TYPES,
  CustomerEnquiryModel,
  WebsiteVisitEventModel,
} from './publicWebsite.models';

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

const publicEnquirySchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().trim().max(24).optional(),
  enquiryType: z.enum(CUSTOMER_ENQUIRY_TYPES).default('GENERAL_ENQUIRY'),
  preferredDate: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(3).max(180),
  message: z.string().trim().min(5).max(2500),
});

export function createPublicWebsiteRouter(): Router {
  const router = Router();

  // 1. Public Business Directory (only PUBLISHED websites of ACTIVE businesses)
  router.get('/directory', async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
      const activeBusinesses = await BusinessModel.find({
        status: 'ACTIVE',
      })
        .select('_id categoryName entityType status visibilityTier')
        .lean();

      const activeBizMap = new Map(activeBusinesses.map((b) => [b._id.toString(), b]));
      const activeIds = activeBusinesses.map((b) => b._id);

      const verifs = await BusinessVerificationModel.find({
        businessId: mongoose.trusted({ $in: activeIds }),
        status: 'VERIFIED',
      })
        .select('businessId')
        .lean();
      const verifiedSet = new Set(verifs.map((v) => v.businessId.toString()));

      const verifiedOnly = req.query.verifiedOnly === 'true';
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

      let eligibleIds = activeIds;
      if (verifiedOnly) {
        eligibleIds = eligibleIds.filter((id) => verifiedSet.has(id.toString()));
      }
      if (category) {
        const catRx = new RegExp(escapeRegex(category), 'i');
        eligibleIds = eligibleIds.filter((id) => {
          const b = activeBizMap.get(id.toString());
          return b ? catRx.test(b.categoryName) : false;
        });
      }

      const siteFilter: Record<string, unknown> = {
        status: 'PUBLISHED',
        businessId: mongoose.trusted({ $in: eligibleIds }),
      };

      if (typeof req.query.state === 'string' && req.query.state.trim()) {
        siteFilter.state = mongoose.trusted({
          $regex: new RegExp(`^${escapeRegex(req.query.state.trim())}$`, 'i'),
        });
      }
      if (typeof req.query.district === 'string' && req.query.district.trim()) {
        siteFilter.district = mongoose.trusted({
          $regex: new RegExp(escapeRegex(req.query.district.trim()), 'i'),
        });
      }
      if (typeof req.query.city === 'string' && req.query.city.trim()) {
        siteFilter.city = mongoose.trusted({
          $regex: new RegExp(escapeRegex(req.query.city.trim()), 'i'),
        });
      }
      if (typeof req.query.service === 'string' && req.query.service.trim()) {
        const srvRx = new RegExp(escapeRegex(req.query.service.trim()), 'i');
        siteFilter['services.name'] = mongoose.trusted({ $regex: srvRx });
      }
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q) {
        const rx = new RegExp(escapeRegex(q), 'i');
        siteFilter.$or = mongoose.trusted([
          { displayName: rx },
          { tagline: rx },
          { 'services.name': rx },
          { 'products.name': rx },
          { city: rx },
          { district: rx },
        ]);
      }

      const [websites, total] = await Promise.all([
        BusinessWebsiteModel.find(siteFilter)
          .sort({ publishedAt: -1, updatedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        BusinessWebsiteModel.countDocuments(siteFilter),
      ]);

      res.status(200).json({
        status: 'ok',
        data: {
          businesses: websites.map((w) => {
            const biz = activeBizMap.get(w.businessId.toString());
            return {
              businessId: w.businessId.toString(),
              slug: w.slug,
              displayName: w.displayName,
              tagline: w.tagline,
              logoUrl: w.logoUrl,
              coverImageUrl: w.coverImageUrl,
              categoryName: biz?.categoryName ?? 'Local Business',
              city: w.city,
              district: w.district,
              state: w.state,
              isVerified: verifiedSet.has(w.businessId.toString()),
              serviceCount: w.services.length,
              productCount: w.products.length,
              servicesPreview: w.services.slice(0, 4).map((s) => s.name),
              publishedAt: w.publishedAt,
            };
          }),
          pagination: buildPaginationMeta(total, page, limit),
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  // 2. Public Business Website by Slug (Strictly public fields only; blocks unpublished/suspended)
  router.get('/businesses/:slug', async (req, res, next) => {
    try {
      const slug = String(req.params.slug ?? '')
        .trim()
        .toLowerCase();
      const website = await BusinessWebsiteModel.findOne({ slug, status: 'PUBLISHED' }).lean();
      if (!website) {
        throw new NotFoundError(
          'Business website is not published or does not exist',
          'WEBSITE_NOT_FOUND',
        );
      }

      const business = await BusinessModel.findOne({
        _id: website.businessId,
        status: 'ACTIVE',
      })
        .select('_id categoryName entityType status state district city')
        .lean();

      if (!business) {
        throw new NotFoundError(
          'Business is currently unavailable or suspended',
          'BUSINESS_UNAVAILABLE',
        );
      }

      const verif = await BusinessVerificationModel.findOne({
        businessId: business._id,
        status: 'VERIFIED',
      }).lean();

      const rawSection =
        typeof req.query.section === 'string' ? req.query.section.toUpperCase() : 'HOME';
      const allowedSections = [
        'HOME',
        'ABOUT',
        'SERVICES',
        'PRODUCTS',
        'GALLERY',
        'CONTACT',
      ] as const;
      const pageSection = (allowedSections as readonly string[]).includes(rawSection)
        ? (rawSection as (typeof allowedSections)[number])
        : 'HOME';

      await WebsiteVisitEventModel.create({
        websiteId: website._id,
        businessId: business._id,
        slug: website.slug,
        pageSection,
      });

      const seoTitle =
        website.seoTitle || `${website.displayName} — ${website.city}, ${website.state} | LBI`;
      const seoDescription =
        website.seoDescription ||
        website.tagline ||
        `Explore ${website.displayName} (${business.categoryName}) in ${website.city}, ${website.district}, ${website.state}.`;

      res.status(200).json({
        status: 'ok',
        data: {
          website: {
            businessId: business._id.toString(),
            slug: website.slug,
            displayName: website.displayName,
            tagline: website.tagline,
            categoryName: business.categoryName,
            isVerified: Boolean(verif),
            logoUrl: website.logoUrl,
            coverImageUrl: website.coverImageUrl,
            heroHeadline: website.heroHeadline,
            heroSubheadline: website.heroSubheadline,
            aboutText: website.aboutText,
            highlights: website.highlights,
            services: website.services,
            products: website.products,
            gallery: website.gallery,
            contact: {
              addressLine: website.addressLine,
              city: website.city,
              district: website.district,
              state: website.state,
              pincode: website.pincode,
              mapUrl: website.mapUrl,
              phone: website.phone,
              whatsappNumber: website.whatsappNumber,
              email: website.email,
            },
            openingHours: website.openingHours,
            seo: {
              title: seoTitle,
              description: seoDescription,
              ogImageUrl: website.ogImageUrl ?? website.coverImageUrl ?? website.logoUrl ?? null,
              canonicalPath: `/b/${website.slug}`,
            },
            schemaOrg: {
              '@context': 'https://schema.org',
              '@type': 'LocalBusiness',
              name: website.displayName,
              description: seoDescription,
              address: {
                '@type': 'PostalAddress',
                streetAddress: website.addressLine ?? '',
                addressLocality: website.city,
                addressRegion: website.state,
                postalCode: website.pincode ?? '',
                addressCountry: 'IN',
              },
              telephone: website.phone ?? undefined,
            },
            publishedAt: website.publishedAt,
          },
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  // 3. Public Customer Enquiry Submission on a Published Website
  router.post(
    '/businesses/:slug/enquiries',
    validateBody(publicEnquirySchema),
    async (req, res, next) => {
      try {
        const slug = String(req.params.slug ?? '')
          .trim()
          .toLowerCase();
        const website = await BusinessWebsiteModel.findOne({ slug, status: 'PUBLISHED' }).lean();
        if (!website) {
          throw new NotFoundError('Business website is not published', 'WEBSITE_NOT_FOUND');
        }
        const business = await BusinessModel.findOne({
          _id: website.businessId,
          status: 'ACTIVE',
        }).lean();
        if (!business) {
          throw new NotFoundError('Business is unavailable', 'BUSINESS_UNAVAILABLE');
        }

        const enquiryCode = `ENQ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const enquiry = await CustomerEnquiryModel.create({
          enquiryCode,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          websiteSlug: website.slug,
          customerName: req.body.customerName,
          customerEmail: req.body.customerEmail,
          customerPhone: req.body.customerPhone,
          enquiryType: req.body.enquiryType,
          preferredDate: req.body.preferredDate,
          subject: req.body.subject,
          message: req.body.message,
          status: 'NEW',
          ownerUnread: true,
          customerUnread: false,
          messages: [
            {
              senderRole: 'GUEST',
              body: req.body.message,
              createdAt: new Date(),
            },
          ],
        });

        res.status(201).json({
          status: 'ok',
          data: {
            enquiry: {
              id: enquiry._id.toString(),
              enquiryCode: enquiry.enquiryCode,
              status: enquiry.status,
              createdAt: enquiry.createdAt,
            },
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 4. XML Sitemap for Published, Active Business Websites
  router.get('/sitemap.xml', async (req, res, next) => {
    try {
      const activeBusinesses = await BusinessModel.find({ status: 'ACTIVE' }).select('_id').lean();
      const activeIds = activeBusinesses.map((b) => b._id);
      const websites = await BusinessWebsiteModel.find({
        status: 'PUBLISHED',
        businessId: mongoose.trusted({ $in: activeIds }),
      })
        .select('slug updatedAt')
        .sort({ updatedAt: -1 })
        .lean();

      const baseUrl =
        typeof req.query.baseUrl === 'string' && req.query.baseUrl.startsWith('http')
          ? req.query.baseUrl.replace(/\/$/, '')
          : 'http://localhost:3000';

      const urls = [
        `<url><loc>${escapeXml(baseUrl)}/directory</loc><changefreq>daily</changefreq></url>`,
        ...websites.map(
          (w) =>
            `<url><loc>${escapeXml(`${baseUrl}/b/${w.slug}`)}</loc><lastmod>${w.updatedAt.toISOString()}</lastmod><changefreq>weekly</changefreq></url>`,
        ),
      ];

      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;

      res.status(200).type('application/xml').send(xml);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
