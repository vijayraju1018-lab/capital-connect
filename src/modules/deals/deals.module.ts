import crypto from 'crypto';
import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import {
  AdminActionLogModel,
  createAuthenticateMiddleware,
  isAdminRole,
  Role,
  SecurityEventModel,
  SharedAuthConfig,
  UserModel,
} from '../auth';
import { BusinessModel, BusinessDocumentRecordModel } from '../business-owner';
import { renderStructuredReportPdf } from '../business-owner/utils/pdf-renderer.util';
import { toCentralDocumentDto } from '../documents/central-document.service';
import {
  analyzeAuthorizedDeal,
  analyzeDealMilestones,
  analyzeDealTermSheets,
} from '../master-ai/services/deal-intelligence.service';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export const DEAL_INSTRUMENT_TYPES = [
  'EQUITY',
  'REVENUE_SHARE',
  'CONVERTIBLE_NOTE',
  'TERM_DEBT',
] as const;
export type DealInstrumentType = (typeof DEAL_INSTRUMENT_TYPES)[number];

export const DEAL_STATUSES = [
  'INTERESTED',
  'DISCUSSION',
  'DUE_DILIGENCE',
  'DRAFT',
  'TERM_SHEET_DRAFT',
  'TERM_SHEET_ISSUED',
  'UNDER_REVIEW',
  'NEGOTIATION',
  'APPROVED',
  'ACTIVE',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const DEAL_MILESTONE_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'DELAYED',
  'VERIFIED',
] as const;
export type DealMilestoneStatus = (typeof DEAL_MILESTONE_STATUSES)[number];

export const DEAL_DOCUMENT_TYPES = [
  'TERM_SHEET',
  'SHA',
  'DD_REPORT',
  'FINANCIAL_STATEMENT',
  'COMPLIANCE_CERT',
  'OTHER',
] as const;
export type DealDocumentType = (typeof DEAL_DOCUMENT_TYPES)[number];

export interface DealTermSheetVersion {
  version: number;
  title: string;
  generatedAt: Date;
  generatedBy: string;
  generatedByRole: string;
  instrumentType: DealInstrumentType;
  investmentAmountPaise: number;
  preMoneyValuationPaise?: number;
  equityPercentage?: number;
  fundingPurpose?: string;
  expectedReturnTerms?: string;
  investorRightsAndObligations: string[];
  conditionsPrecedent: string[];
  expiryDate?: Date;
  referencedDocumentIds: string[];
  missingInformation: string[];
  governingLaw: string;
  summary: string;
  revisionNotes?: string;
  sha256Checksum: string;
  nonBindingNotice: string;
  status: 'DRAFT' | 'PROPOSAL' | 'ISSUED' | 'ACCEPTED' | 'SUPERSEDED';
}

export interface DealMilestoneHistoryEntry {
  status: DealMilestoneStatus;
  note?: string;
  updatedBy: string;
  updatedByRole: string;
  updatedAt: Date;
}

export interface DealMilestone {
  milestoneId: string;
  sequence: number;
  title: string;
  description?: string;
  dueDate: Date;
  trancheAmountPaise: number;
  status: DealMilestoneStatus;
  evidenceNote?: string;
  updatedBy: string;
  updatedAt: Date;
  history: DealMilestoneHistoryEntry[];
}

export interface DealDocumentVersion {
  documentId: string;
  documentKey: string;
  documentType: DealDocumentType;
  title: string;
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  changeSummary: string;
  uploadedBy: string;
  uploadedByRole: string;
  isLatest: boolean;
  createdAt: Date;
}

export interface DealDoc extends Document {
  _id: Types.ObjectId;
  dealCode: string;
  businessId: Types.ObjectId;
  businessName: string;
  ownerId: string;
  investorUserId: string;
  opportunityId?: Types.ObjectId;
  interestId?: Types.ObjectId;
  title: string;
  instrumentType: DealInstrumentType;
  investmentAmountPaise: number;
  preMoneyValuationPaise?: number;
  equityPercentage?: number;
  expectedReturnTerms?: string;
  currency: 'INR';
  status: DealStatus;
  termSheets: DealTermSheetVersion[];
  milestones: DealMilestone[];
  documents: DealDocumentVersion[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const termSheetSchema = new Schema<DealTermSheetVersion>(
  {
    version: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    generatedAt: { type: Date, required: true, default: () => new Date() },
    generatedBy: { type: String, required: true, trim: true },
    generatedByRole: { type: String, required: true, trim: true },
    instrumentType: { type: String, enum: DEAL_INSTRUMENT_TYPES, required: true },
    investmentAmountPaise: { type: Number, required: true, min: 1 },
    preMoneyValuationPaise: { type: Number, min: 0 },
    equityPercentage: { type: Number, min: 0, max: 100 },
    fundingPurpose: { type: String, trim: true, maxlength: 600 },
    expectedReturnTerms: { type: String, trim: true, maxlength: 500 },
    investorRightsAndObligations: { type: [String], default: [] },
    conditionsPrecedent: { type: [String], default: [] },
    expiryDate: { type: Date },
    referencedDocumentIds: { type: [String], default: [] },
    missingInformation: { type: [String], default: [] },
    governingLaw: { type: String, required: true, default: 'Laws of India (Jurisdiction: Andhra Pradesh / Telangana)' },
    summary: { type: String, required: true, maxlength: 1500 },
    revisionNotes: { type: String, trim: true, maxlength: 500 },
    sha256Checksum: { type: String, required: true, trim: true },
    nonBindingNotice: {
      type: String,
      required: true,
      default: 'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY. NOT A LEGALLY EXECUTED AGREEMENT.',
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PROPOSAL', 'ISSUED', 'ACCEPTED', 'SUPERSEDED'],
      default: 'DRAFT',
    },
  },
  { _id: false },
);

const milestoneHistorySchema = new Schema<DealMilestoneHistoryEntry>(
  {
    status: { type: String, enum: DEAL_MILESTONE_STATUSES, required: true },
    note: { type: String, trim: true, maxlength: 600 },
    updatedBy: { type: String, required: true, trim: true },
    updatedByRole: { type: String, required: true, trim: true },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const milestoneSchema = new Schema<DealMilestone>(
  {
    milestoneId: { type: String, required: true, trim: true },
    sequence: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 800 },
    dueDate: { type: Date, required: true },
    trancheAmountPaise: { type: Number, required: true, min: 0, default: 0 },
    status: { type: String, enum: DEAL_MILESTONE_STATUSES, default: 'PENDING', required: true },
    evidenceNote: { type: String, trim: true, maxlength: 800 },
    updatedBy: { type: String, required: true, trim: true },
    updatedAt: { type: Date, required: true, default: () => new Date() },
    history: { type: [milestoneHistorySchema], default: [] },
  },
  { _id: false },
);

const dealDocumentSchema = new Schema<DealDocumentVersion>(
  {
    documentId: { type: String, required: true, trim: true },
    documentKey: { type: String, required: true, trim: true },
    documentType: { type: String, enum: DEAL_DOCUMENT_TYPES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    version: { type: Number, required: true, min: 1 },
    fileName: { type: String, required: true, trim: true, maxlength: 220 },
    mimeType: { type: String, required: true, trim: true, maxlength: 100 },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256Checksum: { type: String, required: true, trim: true },
    changeSummary: { type: String, required: true, trim: true, maxlength: 500 },
    uploadedBy: { type: String, required: true, trim: true },
    uploadedByRole: { type: String, required: true, trim: true },
    isLatest: { type: Boolean, required: true, default: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const dealSchema = new Schema<DealDoc>(
  {
    dealCode: { type: String, required: true, unique: true, trim: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    businessName: { type: String, required: true, trim: true },
    ownerId: { type: String, required: true, trim: true, index: true },
    investorUserId: { type: String, required: true, trim: true, index: true },
    opportunityId: { type: Schema.Types.ObjectId },
    interestId: { type: Schema.Types.ObjectId },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    instrumentType: { type: String, enum: DEAL_INSTRUMENT_TYPES, required: true },
    investmentAmountPaise: { type: Number, required: true, min: 1 },
    preMoneyValuationPaise: { type: Number, min: 0 },
    equityPercentage: { type: Number, min: 0, max: 100 },
    expectedReturnTerms: { type: String, trim: true, maxlength: 500 },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    status: { type: String, enum: DEAL_STATUSES, default: 'DRAFT', required: true, index: true },
    termSheets: { type: [termSheetSchema], default: [] },
    milestones: { type: [milestoneSchema], default: [] },
    documents: { type: [dealDocumentSchema], default: [] },
    createdBy: { type: String, required: true, trim: true },
  },
  { collection: 'deals', timestamps: true, versionKey: false },
);

dealSchema.index({ investorUserId: 1, updatedAt: -1 });
dealSchema.index({ ownerId: 1, updatedAt: -1 });
dealSchema.index({ businessId: 1, status: 1 });

export const DealModel: Model<DealDoc> =
  (mongoose.models.Deal as Model<DealDoc> | undefined) ??
  mongoose.model<DealDoc>('Deal', dealSchema);

export interface DealNotificationDoc extends Document {
  _id: Types.ObjectId;
  recipientUserId: string;
  dealId: Types.ObjectId;
  dealCode: string;
  eventType:
    | 'DEAL_CREATED'
    | 'TERM_SHEET_GENERATED'
    | 'MILESTONE_ADDED'
    | 'MILESTONE_UPDATED'
    | 'DOCUMENT_VERSION_UPLOADED'
    | 'DEAL_STATUS_CHANGED';
  title: string;
  message: string;
  isRead: boolean;
  createdAt: Date;
}

const dealNotificationSchema = new Schema<DealNotificationDoc>(
  {
    recipientUserId: { type: String, required: true, trim: true, index: true },
    dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true, index: true },
    dealCode: { type: String, required: true, trim: true },
    eventType: {
      type: String,
      enum: [
        'DEAL_CREATED',
        'TERM_SHEET_GENERATED',
        'MILESTONE_ADDED',
        'MILESTONE_UPDATED',
        'DOCUMENT_VERSION_UPLOADED',
        'DEAL_STATUS_CHANGED',
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    message: { type: String, required: true, trim: true, maxlength: 600 },
    isRead: { type: Boolean, default: false, required: true },
  },
  { collection: 'deal_notifications', timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

dealNotificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

export const DealNotificationModel: Model<DealNotificationDoc> =
  (mongoose.models.DealNotification as Model<DealNotificationDoc> | undefined) ??
  mongoose.model<DealNotificationDoc>('DealNotification', dealNotificationSchema);

/* ============================================================================
 * VALIDATION SCHEMAS & HELPERS
 * ========================================================================== */

const milestoneInputSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(800).optional(),
  dueDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Valid ISO dueDate required'),
  trancheAmountPaise: z.number().int().min(0).default(0),
});

const createDealSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, 'Valid businessId required'),
  investorUserId: z.string().regex(OBJECT_ID_REGEX).optional(),
  opportunityId: z.string().regex(OBJECT_ID_REGEX).optional(),
  interestId: z.string().regex(OBJECT_ID_REGEX).optional(),
  title: z.string().trim().min(4).max(180),
  instrumentType: z.enum(DEAL_INSTRUMENT_TYPES).default('EQUITY'),
  investmentAmountPaise: z.number().int().min(100),
  preMoneyValuationPaise: z.number().int().min(0).optional(),
  equityPercentage: z.number().min(0).max(100).optional(),
  expectedReturnTerms: z.string().trim().max(500).optional(),
  milestones: z.array(milestoneInputSchema).min(3, 'At least 3 dated milestones are required'),
});

const updateDealStatusSchema = z.object({
  status: z.enum(DEAL_STATUSES),
  reason: z.string().trim().max(500).optional(),
});

const generateTermSheetSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  proposalStatus: z.enum(['DRAFT', 'PROPOSAL']).default('DRAFT'),
  fundingPurpose: z.string().trim().min(5).max(600).optional(),
  investorRightsAndObligations: z.array(z.string().trim().min(3).max(300)).max(15).optional(),
  conditionsPrecedent: z.array(z.string().trim().min(3).max(300)).max(15).optional(),
  expiryDate: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Valid ISO expiryDate required')
    .optional(),
  referencedDocumentIds: z.array(z.string().trim().min(4).max(80)).max(30).optional(),
  governingLaw: z.string().trim().min(5).max(200).optional(),
  expectedReturnTerms: z.string().trim().max(500).optional(),
  summary: z.string().trim().max(1500).optional(),
  revisionNotes: z.string().trim().max(500).optional(),
});

const updateMilestoneSchema = z.object({
  status: z.enum(DEAL_MILESTONE_STATUSES),
  evidenceNote: z.string().trim().max(800).optional(),
  dueDate: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Valid ISO dueDate required')
    .optional(),
});

const uploadDealDocSchema = z.object({
  documentKey: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/, 'documentKey must be alphanumeric with - or _'),
  documentType: z.enum(DEAL_DOCUMENT_TYPES),
  title: z.string().trim().min(2).max(180),
  fileName: z.string().trim().min(2).max(220),
  mimeType: z.string().trim().min(3).max(100).default('application/pdf'),
  contentBase64: z.string().trim().min(4).max(2_000_000).optional(),
  contentText: z.string().trim().min(4).max(500_000).optional(),
  changeSummary: z.string().trim().min(3).max(500),
});

function formatInrPaise(paise: number): string {
  const rupees = paise / 100;
  return `INR ${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function assertDealParticipant(deal: DealDoc, userId: string, role: Role): void {
  if (isAdminRole(role)) return;
  if (deal.investorUserId === userId || deal.ownerId === userId) return;
  throw new ForbiddenError('You are not authorized to access this deal', 'DEAL_ACCESS_FORBIDDEN');
}

async function notifyCounterparties(params: {
  deal: DealDoc;
  actorUserId: string;
  eventType: DealNotificationDoc['eventType'];
  title: string;
  message: string;
}): Promise<void> {
  const recipients = Array.from(
    new Set([params.deal.investorUserId, params.deal.ownerId].filter((id) => id && id !== params.actorUserId)),
  );
  if (recipients.length === 0) return;

  await DealNotificationModel.insertMany(
    recipients.map((recipientUserId) => ({
      recipientUserId,
      dealId: params.deal._id,
      dealCode: params.deal.dealCode,
      eventType: params.eventType,
      title: params.title,
      message: params.message,
      isRead: false,
    })),
  );
}

async function recordDealAudit(params: {
  actorUserId: string;
  actorRole: string;
  action: string;
  deal: DealDoc;
  details: Record<string, unknown>;
}): Promise<void> {
  const actorObjId = OBJECT_ID_REGEX.test(params.actorUserId)
    ? new Types.ObjectId(params.actorUserId)
    : undefined;

  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.actorRole,
    eventType: params.action,
    outcome: 'SUCCESS',
    metadata: {
      dealId: params.deal._id.toString(),
      dealCode: params.deal.dealCode,
      businessId: params.deal.businessId.toString(),
      actorRole: params.actorRole,
      ...params.details,
    },
  });

  if (actorObjId) {
    await AdminActionLogModel.create({
      adminUserId: actorObjId,
      adminRole: params.actorRole,
      action: params.action,
      targetType: 'DEAL',
      targetId: params.deal._id.toString(),
      reason: `${params.action} on ${params.deal.dealCode}`,
      afterState: params.details,
    });
  }
}

/* ============================================================================
 * ROUTER
 * ========================================================================== */

export function createDealsRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  /**
   * GET /api/v1/deals/notifications
   * Lists persisted deal notifications for the authenticated user.
   */
  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const onlyUnread = req.query.unreadOnly === 'true';
      const query: Record<string, unknown> = { recipientUserId: auth.userId };
      if (onlyUnread) query.isRead = false;

      const notifications = await DealNotificationModel.find(query)
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const unreadCount = await DealNotificationModel.countDocuments({
        recipientUserId: auth.userId,
        isRead: false,
      });

      sendSuccess(res, {
        message: 'Deal notifications retrieved',
        data: { unreadCount, notifications },
      });
    }),
  );

  /**
   * PATCH /api/v1/deals/notifications/:notificationId/read
   */
  router.patch(
    '/notifications/:notificationId/read',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const id = String(req.params.notificationId ?? '');
      if (!OBJECT_ID_REGEX.test(id)) {
        throw new BadRequestError('Invalid notification ID', 'INVALID_IDENTIFIER');
      }

      const updated = await DealNotificationModel.findOneAndUpdate(
        { _id: id, recipientUserId: auth.userId },
        { $set: { isRead: true } },
        { new: true },
      );
      if (!updated) {
        throw new NotFoundError('Deal notification not found', 'NOTIFICATION_NOT_FOUND');
      }

      sendSuccess(res, {
        message: 'Notification marked as read',
        data: { notification: updated },
      });
    }),
  );

  /**
   * POST /api/v1/deals
   * Creates a structured investment deal with >= 3 dated milestones.
   * Allowed roles: INVESTOR, BUSINESS_OWNER, ADMIN/SUPER_ADMIN. CUSTOMER is blocked (403).
   */
  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      if (auth.role === 'CUSTOMER') {
        throw new ForbiddenError('Customers cannot create investment deals', 'DEAL_ROLE_FORBIDDEN');
      }

      const parsed = createDealSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DEAL_VALIDATION_ERROR',
        );
      }

      const business = await BusinessModel.findOne({
        _id: parsed.data.businessId,
        isActive: true,
      });
      if (!business) {
        throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
      }

      if (business.verificationStatus !== 'approved') {
        throw new BadRequestError(
          'Deals can only be created for admin-verified businesses',
          'BUSINESS_NOT_VERIFIED',
        );
      }

      let investorUserId = auth.userId;
      if (auth.role === 'BUSINESS_OWNER') {
        if (business.ownerId !== auth.userId) {
          throw new ForbiddenError('You can only create deals for your own business', 'OWNERSHIP_FORBIDDEN');
        }
        if (!parsed.data.investorUserId) {
          throw new BadRequestError('investorUserId is required when owner creates a deal', 'INVESTOR_REQUIRED');
        }
        const investorUser = await UserModel.findOne({ _id: parsed.data.investorUserId, role: 'INVESTOR' });
        if (!investorUser) {
          throw new NotFoundError('Target investor account not found', 'INVESTOR_NOT_FOUND');
        }
        investorUserId = investorUser._id.toString();
      } else if (isAdminRole(auth.role)) {
        if (!parsed.data.investorUserId) {
          throw new BadRequestError('investorUserId is required', 'INVESTOR_REQUIRED');
        }
        investorUserId = parsed.data.investorUserId;
      }

      const now = new Date();
      const dealCode = `DEAL-${now.getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const milestones: DealMilestone[] = parsed.data.milestones.map((m, idx) => ({
        milestoneId: `ms_${crypto.randomUUID().slice(0, 12)}`,
        sequence: idx + 1,
        title: m.title,
        description: m.description,
        dueDate: new Date(m.dueDate),
        trancheAmountPaise: m.trancheAmountPaise,
        status: 'PENDING',
        updatedBy: auth.userId,
        updatedAt: now,
        history: [
          {
            status: 'PENDING',
            note: 'Milestone created with deal',
            updatedBy: auth.userId,
            updatedByRole: auth.role,
            updatedAt: now,
          },
        ],
      }));

      const deal = await DealModel.create({
        dealCode,
        businessId: business._id,
        businessName: business.businessName,
        ownerId: business.ownerId,
        investorUserId,
        opportunityId: parsed.data.opportunityId ? new Types.ObjectId(parsed.data.opportunityId) : undefined,
        interestId: parsed.data.interestId ? new Types.ObjectId(parsed.data.interestId) : undefined,
        title: parsed.data.title,
        instrumentType: parsed.data.instrumentType,
        investmentAmountPaise: parsed.data.investmentAmountPaise,
        preMoneyValuationPaise: parsed.data.preMoneyValuationPaise,
        equityPercentage: parsed.data.equityPercentage,
        expectedReturnTerms: parsed.data.expectedReturnTerms,
        currency: 'INR',
        status: 'DRAFT',
        termSheets: [],
        milestones,
        documents: [],
        createdBy: auth.userId,
      });

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'DEAL_CREATED',
        title: `New Deal Created: ${deal.dealCode}`,
        message: `${deal.title} (${formatInrPaise(deal.investmentAmountPaise)}) created with ${deal.milestones.length} dated milestones.`,
      });

      await recordDealAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'DEAL_CREATED',
        deal,
        details: {
          investmentAmountPaise: deal.investmentAmountPaise,
          milestoneCount: deal.milestones.length,
        },
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Deal created successfully',
        data: { deal },
      });
    }),
  );

  /**
   * GET /api/v1/deals
   * Lists deals strictly scoped to authenticated participant (or all deals for Admin).
   */
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      if (auth.role === 'CUSTOMER') {
        throw new ForbiddenError('Customers cannot access private investment deals', 'DEAL_ROLE_FORBIDDEN');
      }

      const query: Record<string, unknown> = {};
      if (auth.role === 'INVESTOR') {
        query.investorUserId = auth.userId;
      } else if (auth.role === 'BUSINESS_OWNER') {
        query.ownerId = auth.userId;
      }

      if (typeof req.query.businessId === 'string' && OBJECT_ID_REGEX.test(req.query.businessId)) {
        query.businessId = new Types.ObjectId(req.query.businessId);
      }
      if (typeof req.query.status === 'string' && DEAL_STATUSES.includes(req.query.status as DealStatus)) {
        query.status = req.query.status;
      }

      const deals = await DealModel.find(query).sort({ updatedAt: -1 }).limit(100);
      sendSuccess(res, {
        message: 'Deals retrieved successfully',
        data: { deals },
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId
   */
  router.get(
    '/:dealId',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) {
        throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      }

      assertDealParticipant(deal, auth.userId, auth.role);
      sendSuccess(res, {
        message: 'Deal retrieved successfully',
        data: { deal },
      });
    }),
  );

  /**
   * PATCH /api/v1/deals/:dealId/status
   */
  router.patch(
    '/:dealId/status',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const parsed = updateDealStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid status update payload', 'DEAL_VALIDATION_ERROR');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      if (parsed.data.status === 'ACTIVE' && deal.milestones.length < 3) {
        throw new BadRequestError(
          'A deal must have at least 3 dated milestones before activation',
          'INSUFFICIENT_MILESTONES',
        );
      }

      const previousStatus = deal.status;
      deal.status = parsed.data.status;
      await deal.save();

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'DEAL_STATUS_CHANGED',
        title: `Deal ${deal.dealCode} Status Updated`,
        message: `Deal status changed from ${previousStatus} to ${deal.status}${parsed.data.reason ? `: ${parsed.data.reason}` : '.'}`,
      });

      await recordDealAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'DEAL_STATUS_CHANGED',
        deal,
        details: { previousStatus, newStatus: deal.status, reason: parsed.data.reason },
      });

      sendSuccess(res, {
        message: 'Deal status updated',
        data: { deal },
      });
    }),
  );

  /**
   * POST /api/v1/deals/:dealId/term-sheet
   * Generates a versioned structured Term Sheet (v1, v2...) + SHA-256 checksum & adds a versioned document entry.
   */
  router.post(
    '/:dealId/term-sheet',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }

      const parsed = generateTermSheetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError('Invalid term-sheet parameters', 'DEAL_VALIDATION_ERROR');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      for (const prev of deal.termSheets) {
        if (prev.status === 'ISSUED' || prev.status === 'DRAFT' || prev.status === 'PROPOSAL') {
          prev.status = 'SUPERSEDED';
        }
      }

      const nextVersion = deal.termSheets.length + 1;
      const now = new Date();
      const nonBindingNotice =
        'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY. NOT A LEGALLY EXECUTED AGREEMENT.';
      const conditionsPrecedent =
        parsed.data.conditionsPrecedent && parsed.data.conditionsPrecedent.length > 0
          ? parsed.data.conditionsPrecedent
          : [
              'Completion of legal, financial, and operational due diligence to Investor satisfaction.',
              'Verification of Indian statutory filings (GSTIN, PAN, CIN/LLPIN/Udyam) and board/owner approval.',
              'Execution of definitive Share Subscription / Revenue Share Agreement with milestone tranche schedule.',
            ];
      const investorRightsAndObligations =
        parsed.data.investorRightsAndObligations && parsed.data.investorRightsAndObligations.length > 0
          ? parsed.data.investorRightsAndObligations
          : [
              'Quarterly unaudited financial statements and annual audited accounts within 60 days of FY close.',
              'Milestone-linked tranche disbursement subject to documented verification evidence.',
            ];

      const missingInformation: string[] = [];
      if (deal.preMoneyValuationPaise === undefined) {
        missingInformation.push('Pre-money valuation not yet specified');
      }
      if (deal.instrumentType === 'EQUITY' && deal.equityPercentage === undefined) {
        missingInformation.push('Proposed equity percentage not yet specified');
      }
      if (!parsed.data.fundingPurpose) {
        missingInformation.push('Detailed funding purpose / use-of-proceeds not provided');
      }
      if (!parsed.data.expiryDate) {
        missingInformation.push('Proposal expiry date not set');
      }

      const governingLaw =
        parsed.data.governingLaw ?? 'Laws of India (Jurisdiction: Andhra Pradesh / Telangana)';
      const summary =
        parsed.data.summary ??
        `[${parsed.data.proposalStatus}] Non-binding Term Sheet v${nextVersion} for ${deal.title} (${deal.businessName}) structured as ${deal.instrumentType} for ${formatInrPaise(deal.investmentAmountPaise)} across ${deal.milestones.length} dated milestones. Advisory workflow record only; does not execute securities transfers or custody.`;

      const canonicalPayload = JSON.stringify({
        dealCode: deal.dealCode,
        version: nextVersion,
        proposalStatus: parsed.data.proposalStatus,
        businessId: deal.businessId.toString(),
        investmentAmountPaise: deal.investmentAmountPaise,
        instrumentType: deal.instrumentType,
        fundingPurpose: parsed.data.fundingPurpose ?? null,
        expiryDate: parsed.data.expiryDate ?? null,
        conditionsPrecedent,
        investorRightsAndObligations,
        governingLaw,
        milestones: deal.milestones.map((m) => ({
          sequence: m.sequence,
          title: m.title,
          dueDate: m.dueDate.toISOString(),
          trancheAmountPaise: m.trancheAmountPaise,
        })),
      });
      const sha256Checksum = crypto.createHash('sha256').update(canonicalPayload).digest('hex');

      const termSheet: DealTermSheetVersion = {
        version: nextVersion,
        title: parsed.data.title ?? `${deal.businessName} — ${parsed.data.proposalStatus} Term Sheet v${nextVersion}`,
        generatedAt: now,
        generatedBy: auth.userId,
        generatedByRole: auth.role,
        instrumentType: deal.instrumentType,
        investmentAmountPaise: deal.investmentAmountPaise,
        preMoneyValuationPaise: deal.preMoneyValuationPaise,
        equityPercentage: deal.equityPercentage,
        fundingPurpose: parsed.data.fundingPurpose,
        expectedReturnTerms: parsed.data.expectedReturnTerms ?? deal.expectedReturnTerms,
        investorRightsAndObligations,
        conditionsPrecedent,
        expiryDate: parsed.data.expiryDate ? new Date(parsed.data.expiryDate) : undefined,
        referencedDocumentIds: parsed.data.referencedDocumentIds ?? [],
        missingInformation,
        governingLaw,
        summary,
        revisionNotes: parsed.data.revisionNotes,
        sha256Checksum,
        nonBindingNotice,
        status: parsed.data.proposalStatus,
      };

      deal.termSheets.push(termSheet);
      if (deal.status === 'DRAFT') {
        deal.status = 'TERM_SHEET_ISSUED';
      }

      // Also track Term Sheet in deal document version history under documentKey = 'term_sheet'
      for (const doc of deal.documents) {
        if (doc.documentKey === 'term_sheet') doc.isLatest = false;
      }
      deal.documents.push({
        documentId: `ddoc_${crypto.randomUUID().slice(0, 12)}`,
        documentKey: 'term_sheet',
        documentType: 'TERM_SHEET',
        title: termSheet.title,
        version: nextVersion,
        fileName: `${deal.dealCode.toLowerCase()}-term-sheet-v${nextVersion}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: Buffer.byteLength(canonicalPayload, 'utf8'),
        sha256Checksum,
        changeSummary: `Generated Term Sheet v${nextVersion} (${deal.instrumentType})`,
        uploadedBy: auth.userId,
        uploadedByRole: auth.role,
        isLatest: true,
        createdAt: now,
      });

      await deal.save();

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'TERM_SHEET_GENERATED',
        title: `Term Sheet v${nextVersion} Issued for ${deal.dealCode}`,
        message: `${termSheet.title} (${formatInrPaise(deal.investmentAmountPaise)}) is ready for review and PDF download.`,
      });

      await recordDealAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'TERM_SHEET_GENERATED',
        deal,
        details: { version: nextVersion, sha256Checksum },
      });

      sendSuccess(res, {
        statusCode: 201,
        message: `Term sheet v${nextVersion} generated`,
        data: { termSheet, dealStatus: deal.status },
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/term-sheet/pdf
   * Downloads the latest (or requested ?version=N) Term Sheet as a real %PDF-1.4 document.
   */
  router.get(
    '/:dealId/term-sheet/pdf',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      if (deal.termSheets.length === 0) {
        throw new NotFoundError('No term sheet generated for this deal yet', 'TERM_SHEET_NOT_FOUND');
      }

      const requestedVersion = req.query.version ? Number(req.query.version) : undefined;
      const termSheet = requestedVersion
        ? deal.termSheets.find((t) => t.version === requestedVersion)
        : deal.termSheets[deal.termSheets.length - 1];

      if (!termSheet) {
        throw new NotFoundError('Requested term sheet version not found', 'TERM_SHEET_NOT_FOUND');
      }

      const rendered = renderStructuredReportPdf({
        title: `[${termSheet.status} — NON-BINDING] LBI Term Sheet — ${deal.dealCode} (v${termSheet.version})`,
        subtitle: `${deal.businessName} | ${deal.title} | NOT A LEGALLY BINDING AGREEMENT`,
        generatedAt: termSheet.generatedAt.toISOString(),
        businessName: deal.businessName,
        reportingPeriodLabel: `Term Sheet v${termSheet.version} (${termSheet.status})`,
        currency: 'INR',
        sections: [
          {
            heading: 'Commercial Summary (Draft / Proposal Only)',
            keyValues: [
              { label: 'Proposal Notice', value: termSheet.nonBindingNotice },
              { label: 'Deal Code', value: deal.dealCode },
              { label: 'Term Sheet Version', value: `v${termSheet.version} (${termSheet.status})` },
              { label: 'Instrument Type', value: termSheet.instrumentType },
              { label: 'Proposed Investment', value: formatInrPaise(termSheet.investmentAmountPaise) },
              {
                label: 'Pre-Money Valuation',
                value: termSheet.preMoneyValuationPaise
                  ? formatInrPaise(termSheet.preMoneyValuationPaise)
                  : 'Not specified (missing)',
              },
              {
                label: 'Proposed Equity %',
                value:
                  termSheet.equityPercentage !== undefined
                    ? `${termSheet.equityPercentage}%`
                    : 'Not specified (missing)',
              },
              {
                label: 'Funding Purpose',
                value: termSheet.fundingPurpose ?? 'Not specified (missing)',
              },
              {
                label: 'Proposal Expiry Date',
                value: termSheet.expiryDate ? termSheet.expiryDate.toISOString().slice(0, 10) : 'Not set (missing)',
              },
              { label: 'Governing Law', value: termSheet.governingLaw },
              { label: 'SHA-256 Checksum', value: termSheet.sha256Checksum },
            ],
            paragraphs: [termSheet.summary],
          },
          {
            heading: `Dated Milestone Tranche Schedule (${deal.milestones.length} Milestones)`,
            table: {
              headers: ['#', 'Milestone', 'Due Date', 'Tranche (INR)', 'Status'],
              rows: deal.milestones.map((m) => [
                String(m.sequence),
                m.title,
                m.dueDate.toISOString().slice(0, 10),
                formatInrPaise(m.trancheAmountPaise),
                m.status,
              ]),
            },
          },
          {
            heading: 'Conditions Precedent & Investor Rights',
            paragraphs: [
              ...termSheet.conditionsPrecedent.map((cp, idx) => `CP-${idx + 1}: ${cp}`),
              ...(termSheet.investorRightsAndObligations ?? []).map((r, idx) => `Right-${idx + 1}: ${r}`),
            ],
          },
          ...(termSheet.missingInformation && termSheet.missingInformation.length > 0
            ? [
                {
                  heading: 'Missing Information Requiring Clarification Before Definitive Execution',
                  paragraphs: termSheet.missingInformation.map((m, idx) => `${idx + 1}. ${m}`),
                },
              ]
            : []),
        ],
        notesAndDisclaimers: [
          termSheet.nonBindingNotice,
          'This term sheet is a non-binding commercial proposal prepared on the LBI platform for due diligence and negotiation.',
          'LBI does not execute securities trades, provide brokerage/custody, or guarantee investment returns. Obtain qualified Indian legal counsel before executing binding agreements.',
        ],
      });

      const pdfChecksum = crypto.createHash('sha256').update(rendered.buffer).digest('hex');
      const fileName = `${deal.dealCode.toLowerCase()}-term-sheet-v${termSheet.version}.pdf`;
      res.status(200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('X-LBI-TermSheet-Version', String(termSheet.version));
      res.setHeader('X-LBI-TermSheet-SHA256', pdfChecksum);
      res.send(rendered.buffer);
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/term-sheets
   * Lists full versioned Term Sheet revision history for authorized deal participants.
   */
  router.get(
    '/:dealId/term-sheets',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      sendSuccess(res, {
        message: 'Deal term-sheet revision history retrieved',
        data: {
          dealId: deal._id.toString(),
          dealCode: deal.dealCode,
          totalVersions: deal.termSheets.length,
          termSheets: [...deal.termSheets].sort((a, b) => b.version - a.version),
        },
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/documents
   * Lists deal document references combining embedded metadata and central stored deal documents.
   */
  router.get(
    '/:dealId/documents',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      const centralDocs = await BusinessDocumentRecordModel.find({
        dealId: deal._id,
        archivedAt: { $exists: false },
      }).sort({ createdAt: -1 });

      sendSuccess(res, {
        message: 'Deal documents retrieved',
        data: {
          dealId: deal._id.toString(),
          dealCode: deal.dealCode,
          centralDocuments: centralDocs.map(toCentralDocumentDto),
          embeddedDocuments: deal.documents,
        },
      });
    }),
  );

  /**
   * POST /api/v1/deals/:dealId/milestones
   * Adds an additional dated milestone to an existing deal.
   */
  router.post(
    '/:dealId/milestones',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const parsed = milestoneInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid milestone payload', 'DEAL_VALIDATION_ERROR');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      const now = new Date();
      const milestone: DealMilestone = {
        milestoneId: `ms_${crypto.randomUUID().slice(0, 12)}`,
        sequence: deal.milestones.length + 1,
        title: parsed.data.title,
        description: parsed.data.description,
        dueDate: new Date(parsed.data.dueDate),
        trancheAmountPaise: parsed.data.trancheAmountPaise,
        status: 'PENDING',
        updatedBy: auth.userId,
        updatedAt: now,
        history: [
          {
            status: 'PENDING',
            note: 'Milestone added',
            updatedBy: auth.userId,
            updatedByRole: auth.role,
            updatedAt: now,
          },
        ],
      };

      deal.milestones.push(milestone);
      await deal.save();

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'MILESTONE_ADDED',
        title: `New Milestone Added to ${deal.dealCode}`,
        message: `Milestone #${milestone.sequence} "${milestone.title}" due ${milestone.dueDate.toISOString().slice(0, 10)}.`,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Milestone added successfully',
        data: { milestone, totalMilestones: deal.milestones.length },
      });
    }),
  );

  /**
   * PATCH /api/v1/deals/:dealId/milestones/:milestoneId
   * Updates milestone status/evidence, logs audit trail, and notifies counterparty.
   */
  router.patch(
    '/:dealId/milestones/:milestoneId',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      const milestoneId = String(req.params.milestoneId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const parsed = updateMilestoneSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid milestone update payload', 'DEAL_VALIDATION_ERROR');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      const milestone = deal.milestones.find((m) => m.milestoneId === milestoneId);
      if (!milestone) {
        throw new NotFoundError('Milestone not found', 'MILESTONE_NOT_FOUND');
      }

      const previousStatus = milestone.status;
      const now = new Date();
      milestone.status = parsed.data.status;
      if (parsed.data.evidenceNote !== undefined) milestone.evidenceNote = parsed.data.evidenceNote;
      if (parsed.data.dueDate) milestone.dueDate = new Date(parsed.data.dueDate);
      milestone.updatedBy = auth.userId;
      milestone.updatedAt = now;
      milestone.history.push({
        status: parsed.data.status,
        note: parsed.data.evidenceNote,
        updatedBy: auth.userId,
        updatedByRole: auth.role,
        updatedAt: now,
      });

      await deal.save();

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'MILESTONE_UPDATED',
        title: `Milestone Updated: ${milestone.title} (${deal.dealCode})`,
        message: `Status changed ${previousStatus} -> ${milestone.status}${parsed.data.evidenceNote ? ` | Note: ${parsed.data.evidenceNote}` : ''}`,
      });

      await recordDealAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'DEAL_MILESTONE_UPDATED',
        deal,
        details: {
          milestoneId: milestone.milestoneId,
          previousStatus,
          newStatus: milestone.status,
        },
      });

      sendSuccess(res, {
        message: 'Milestone updated and counterparty notified',
        data: { milestone, dealStatus: deal.status },
      });
    }),
  );

  /**
   * POST /api/v1/deals/:dealId/documents
   * Uploads/registers a versioned deal document (auto-increments version per documentKey).
   */
  router.post(
    '/:dealId/documents',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }
      const parsed = uploadDealDocSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DEAL_VALIDATION_ERROR',
        );
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      const contentBuf = parsed.data.contentBase64
        ? Buffer.from(parsed.data.contentBase64, 'base64')
        : Buffer.from(parsed.data.contentText ?? `${parsed.data.title}|${parsed.data.changeSummary}`, 'utf8');
      const sha256Checksum = crypto.createHash('sha256').update(contentBuf).digest('hex');

      const existingSameKey = deal.documents.filter((d) => d.documentKey === parsed.data.documentKey);
      const nextVersion = existingSameKey.reduce((max, d) => Math.max(max, d.version), 0) + 1;
      for (const prev of existingSameKey) {
        prev.isLatest = false;
      }

      const docEntry: DealDocumentVersion = {
        documentId: `ddoc_${crypto.randomUUID().slice(0, 12)}`,
        documentKey: parsed.data.documentKey,
        documentType: parsed.data.documentType,
        title: parsed.data.title,
        version: nextVersion,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        sizeBytes: Math.max(1, contentBuf.length),
        sha256Checksum,
        changeSummary: parsed.data.changeSummary,
        uploadedBy: auth.userId,
        uploadedByRole: auth.role,
        isLatest: true,
        createdAt: new Date(),
      };

      deal.documents.push(docEntry);
      await deal.save();

      await notifyCounterparties({
        deal,
        actorUserId: auth.userId,
        eventType: 'DOCUMENT_VERSION_UPLOADED',
        title: `Document v${nextVersion} Uploaded: ${docEntry.title}`,
        message: `${docEntry.fileName} (v${nextVersion}) uploaded to ${deal.dealCode}: ${docEntry.changeSummary}`,
      });

      await recordDealAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'DEAL_DOCUMENT_VERSION_UPLOADED',
        deal,
        details: {
          documentKey: docEntry.documentKey,
          version: docEntry.version,
          sha256Checksum,
        },
      });

      sendSuccess(res, {
        statusCode: 201,
        message: `Document version v${nextVersion} uploaded`,
        data: { document: docEntry },
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/documents/versions
   * Returns complete document version history grouped by documentKey and chronologically sorted.
   */
  router.get(
    '/:dealId/documents/versions',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const dealId = String(req.params.dealId ?? '');
      if (!OBJECT_ID_REGEX.test(dealId)) {
        throw new BadRequestError('Invalid deal ID', 'INVALID_IDENTIFIER');
      }

      const deal = await DealModel.findById(dealId);
      if (!deal) throw new NotFoundError('Deal not found', 'DEAL_NOT_FOUND');
      assertDealParticipant(deal, auth.userId, auth.role);

      const filterKey = typeof req.query.documentKey === 'string' ? req.query.documentKey : undefined;
      const filtered = filterKey
        ? deal.documents.filter((d) => d.documentKey === filterKey)
        : deal.documents;

      const sorted = [...filtered].sort((a, b) => {
        if (a.documentKey !== b.documentKey) return a.documentKey.localeCompare(b.documentKey);
        return b.version - a.version;
      });

      const byDocumentKey: Record<string, DealDocumentVersion[]> = {};
      for (const doc of sorted) {
        if (!byDocumentKey[doc.documentKey]) byDocumentKey[doc.documentKey] = [];
        byDocumentKey[doc.documentKey].push(doc);
      }

      sendSuccess(res, {
        message: 'Deal document version history retrieved',
        data: {
          dealId: deal._id.toString(),
          dealCode: deal.dealCode,
          totalVersions: sorted.length,
          versions: sorted,
          byDocumentKey,
        },
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/ai-analysis
   * Complete Deal Intelligence AI analysis (attractiveness, readiness, financial health,
   * funding analysis, risk classification, illustrative non-guaranteed return scenarios,
   * negotiation insights, DD gaps, red flags, milestone delays, next actions).
   */
  router.get(
    '/:dealId/ai-analysis',
    asyncHandler(async (req, res) => {
      const data = await analyzeAuthorizedDeal({
        auth: req.auth!,
        dealId: String(req.params.dealId ?? ''),
        financialYear:
          typeof req.query.financialYear === 'string' ? req.query.financialYear : undefined,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, {
        message: 'Deal Intelligence AI analysis completed',
        data,
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/term-sheet/intelligence
   * AI-assisted term-sheet version comparison, changed terms, financial implications,
   * missing information, negotiation considerations, and risk warnings (draft-only).
   */
  router.get(
    '/:dealId/term-sheet/intelligence',
    asyncHandler(async (req, res) => {
      const fromVersion =
        req.query.fromVersion !== undefined ? Number(req.query.fromVersion) : undefined;
      const toVersion =
        req.query.toVersion !== undefined ? Number(req.query.toVersion) : undefined;
      if (
        (fromVersion !== undefined && (!Number.isInteger(fromVersion) || fromVersion < 1)) ||
        (toVersion !== undefined && (!Number.isInteger(toVersion) || toVersion < 1))
      ) {
        throw new BadRequestError('Invalid term-sheet version query parameter', 'INVALID_VERSION');
      }

      const data = await analyzeDealTermSheets({
        auth: req.auth!,
        dealId: String(req.params.dealId ?? ''),
        fromVersion,
        toVersion,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, {
        message: 'Term-sheet intelligence analysis completed',
        data,
      });
    }),
  );

  /**
   * GET /api/v1/deals/:dealId/milestones/intelligence
   * Deal Milestone Intelligence (completed, pending, overdue, delayed dependencies,
   * funding release conditions, progress %, and recommended follow-ups).
   */
  router.get(
    '/:dealId/milestones/intelligence',
    asyncHandler(async (req, res) => {
      const data = await analyzeDealMilestones({
        auth: req.auth!,
        dealId: String(req.params.dealId ?? ''),
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, {
        message: 'Deal milestone intelligence analysis completed',
        data,
      });
    }),
  );

  return router;
}
