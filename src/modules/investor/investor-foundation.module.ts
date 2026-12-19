import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import {
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  sha256Hex,
  SharedAuthConfig,
} from '../auth';
import {
  businessFinancialReadService,
  businessInvestorReadService,
  businessReadService,
  BusinessModel,
} from '../business-owner';

export interface InvestorProfileDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  displayName: string;
  investorType: 'INDIVIDUAL' | 'ANGEL' | 'FAMILY_OFFICE' | 'INSTITUTIONAL';
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  preferredStates: string[];
  createdAt: Date;
  updatedAt: Date;
}

const investorProfileSchema = new Schema<InvestorProfileDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    investorType: {
      type: String,
      enum: ['INDIVIDUAL', 'ANGEL', 'FAMILY_OFFICE', 'INSTITUTIONAL'],
      default: 'INDIVIDUAL',
    },
    kycStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED'],
      default: 'NOT_STARTED',
    },
    preferredStates: { type: [String], default: ['Andhra Pradesh'] },
  },
  { timestamps: true, collection: 'investor_profiles' },
);

export const InvestorProfileModel: Model<InvestorProfileDoc> =
  (mongoose.models.InvestorProfile as Model<InvestorProfileDoc> | undefined) ??
  mongoose.model<InvestorProfileDoc>('InvestorProfile', investorProfileSchema);

export interface InvestorComplianceFlag {
  flagType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  note: string;
  flaggedByUserId: Types.ObjectId;
  createdAt: Date;
}

export interface InvestorVerificationDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED';
  panHash?: string;
  panMasked?: string;
  documentStorageKeys: string[];
  complianceFlags: InvestorComplianceFlag[];
  reviewerUserId?: Types.ObjectId;
  decisionReason?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const investorVerificationSchema = new Schema<InvestorVerificationDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    kycStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED'],
      default: 'NOT_STARTED',
    },
    panHash: { type: String, select: false },
    panMasked: { type: String, maxlength: 20 },
    documentStorageKeys: { type: [String], default: [] },
    complianceFlags: {
      type: [
        {
          flagType: { type: String, required: true, maxlength: 80 },
          severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], required: true },
          note: { type: String, required: true, maxlength: 500 },
          flaggedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          createdAt: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    decisionReason: { type: String, maxlength: 500 },
    reviewedAt: { type: Date },
  },
  { timestamps: true, collection: 'investor_verifications' },
);
investorVerificationSchema.index({ kycStatus: 1, updatedAt: -1 });
investorVerificationSchema.index({ panHash: 1 }, { unique: true, sparse: true });

export const InvestorVerificationModel: Model<InvestorVerificationDoc> =
  (mongoose.models.InvestorVerification as Model<InvestorVerificationDoc> | undefined) ??
  mongoose.model<InvestorVerificationDoc>('InvestorVerification', investorVerificationSchema);

export interface InvestorWatchlistDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  folderName: string;
  privateNotes?: string;
  createdAt: Date;
}

const investorWatchlistSchema = new Schema<InvestorWatchlistDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    folderName: { type: String, default: 'Default', maxlength: 80 },
    privateNotes: { type: String, maxlength: 1000 },
  },
  { timestamps: true, collection: 'investor_watchlists' },
);
investorWatchlistSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });

export const InvestorWatchlistModel: Model<InvestorWatchlistDoc> =
  (mongoose.models.InvestorWatchlist as Model<InvestorWatchlistDoc> | undefined) ??
  mongoose.model<InvestorWatchlistDoc>('InvestorWatchlist', investorWatchlistSchema);

export interface InvestorBusinessInterestDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  interestType: 'EXPRESSION_OF_INTEREST' | 'DUE_DILIGENCE_REQUEST' | 'MEETING_REQUEST';
  proposedAmountPaise?: number;
  status: 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  note?: string;
  isNonBindingExpressionOnly: true;
  createdAt: Date;
  updatedAt: Date;
}

const investorInterestSchema = new Schema<InvestorBusinessInterestDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    interestType: {
      type: String,
      enum: ['EXPRESSION_OF_INTEREST', 'DUE_DILIGENCE_REQUEST', 'MEETING_REQUEST'],
      default: 'EXPRESSION_OF_INTEREST',
    },
    proposedAmountPaise: { type: Number, min: 0 },
    status: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'],
      default: 'SUBMITTED',
    },
    note: { type: String, maxlength: 1500 },
    isNonBindingExpressionOnly: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'investor_business_interests' },
);
investorInterestSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });

export const InvestorBusinessInterestModel: Model<InvestorBusinessInterestDoc> =
  (mongoose.models.InvestorBusinessInterest as Model<InvestorBusinessInterestDoc> | undefined) ??
  mongoose.model<InvestorBusinessInterestDoc>('InvestorBusinessInterest', investorInterestSchema);

export interface InvestorDueDiligenceNoteDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  title: string;
  content: string;
  riskRating: 'LOW' | 'MEDIUM' | 'HIGH';
  createdAt: Date;
}

const ddNoteSchema = new Schema<InvestorDueDiligenceNoteDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    title: { type: String, required: true, maxlength: 160 },
    content: { type: String, required: true, maxlength: 3000 },
    riskRating: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'MEDIUM' },
  },
  { timestamps: true, collection: 'investor_due_diligence_notes' },
);
ddNoteSchema.index({ investorUserId: 1, businessId: 1, createdAt: -1 });

export const InvestorDueDiligenceNoteModel: Model<InvestorDueDiligenceNoteDoc> =
  (mongoose.models.InvestorDueDiligenceNote as Model<InvestorDueDiligenceNoteDoc> | undefined) ??
  mongoose.model<InvestorDueDiligenceNoteDoc>('InvestorDueDiligenceNote', ddNoteSchema);

function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}${'*'.repeat(clean.length - 4)}${clean.slice(-2)}`;
}

export function createInvestorFoundationRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  router.post(
    '/kyc',
    requirePermissions(PERMISSIONS.INVESTOR_VERIFICATION_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          pan: z.string().trim().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/i, 'Invalid Indian PAN format'),
          documentStorageKeys: z.array(z.string().min(3).max(400)).min(1).max(10),
        })
        .parse(req.body);

      const kyc = await InvestorVerificationModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId },
        {
          $set: {
            kycStatus: 'PENDING',
            panHash: sha256Hex(body.pan.toUpperCase()),
            panMasked: maskPan(body.pan),
            documentStorageKeys: body.documentStorageKeys,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, {
        message: 'Investor KYC submitted for manual administrative review',
        data: { id: kyc._id.toString(), kycStatus: kyc.kycStatus, panMasked: kyc.panMasked },
      });
    }),
  );

  // Discovers ONLY approved + investor-disclosed businesses from Lasya's canonical BusinessModel
  router.get(
    '/opportunities',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (_req, res) => {
      const businesses = await BusinessModel.find({
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('businessName description businessType industry category address verificationStatus')
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean();

      sendSuccess(res, {
        message: 'Approved investor-disclosed opportunities fetched',
        data: {
          opportunities: businesses.map((b) => ({
            businessId: b._id.toString(),
            businessName: b.businessName,
            description: b.description,
            businessType: b.businessType,
            industry: b.industry,
            category: b.category,
            location: {
              city: b.address.city,
              district: b.address.district,
              state: b.address.state,
            },
          })),
        },
      });
    }),
  );

  router.get(
    '/opportunities/:businessId/financial-summary',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      if (!req.user || req.user.role !== 'investor') {
        throw new ForbiddenError('Investor role required', 'FORBIDDEN_ROLE');
      }
      const summary = await businessFinancialReadService.getApprovedBusinessFinancialSummary(
        String(req.params.businessId),
        req.user,
      );
      sendSuccess(res, {
        message: 'Disclosed business financial summary fetched',
        data: { summary },
      });
    }),
  );

  router.get(
    '/opportunities/:businessId/documents',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      if (!req.user || req.user.role !== 'investor') {
        throw new ForbiddenError('Investor role required', 'FORBIDDEN_ROLE');
      }
      const documents = await businessInvestorReadService.listApprovedDocuments({
        businessId: String(req.params.businessId),
        actor: req.user,
      });
      sendSuccess(res, { message: 'Disclosed business documents fetched', data: { documents } });
    }),
  );

  router.post(
    '/watchlist',
    requirePermissions(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/),
          folderName: z.string().trim().max(80).default('Default'),
          privateNotes: z.string().trim().max(1000).optional(),
        })
        .parse(req.body);

      const summary = await businessReadService.getApprovedBusinessSummary(body.businessId);
      if (!summary) {
        throw new NotFoundError('Discoverable approved business not found', 'BUSINESS_NOT_FOUND');
      }

      const item = await InvestorWatchlistModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId, businessId: body.businessId },
        { $set: { folderName: body.folderName, privateNotes: body.privateNotes } },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, { statusCode: 201, message: 'Business added to watchlist', data: { item } });
    }),
  );

  router.post(
    '/interests',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/),
          interestType: z
            .enum(['EXPRESSION_OF_INTEREST', 'DUE_DILIGENCE_REQUEST', 'MEETING_REQUEST'])
            .default('EXPRESSION_OF_INTEREST'),
          proposedAmountPaise: z.number().int().nonnegative().optional(),
          note: z.string().trim().max(1500).optional(),
        })
        .parse(req.body);

      const summary = await businessReadService.getApprovedBusinessSummary(body.businessId);
      if (!summary) {
        throw new NotFoundError('Discoverable approved business not found', 'BUSINESS_NOT_FOUND');
      }

      const interest = await InvestorBusinessInterestModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId, businessId: body.businessId },
        {
          $set: {
            interestType: body.interestType,
            proposedAmountPaise: body.proposedAmountPaise,
            note: body.note,
            status: 'SUBMITTED',
            isNonBindingExpressionOnly: true,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, {
        statusCode: 201,
        message: 'Non-binding expression of interest recorded',
        data: { interest },
      });
    }),
  );

  router.post(
    '/due-diligence',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/),
          title: z.string().trim().min(2).max(160),
          content: z.string().trim().min(2).max(3000),
          riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
        })
        .parse(req.body);

      const note = await InvestorDueDiligenceNoteModel.create({
        investorUserId: req.auth!.userId,
        ...body,
      });

      sendSuccess(res, { statusCode: 201, message: 'Due diligence note saved', data: { note } });
    }),
  );

  router.get(
    '/due-diligence',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const notes = await InvestorDueDiligenceNoteModel.find({
        investorUserId: req.auth!.userId,
      })
        .sort({ createdAt: -1 })
        .lean();
      sendSuccess(res, { message: 'Due diligence notes fetched', data: { notes } });
    }),
  );

  return router;
}
