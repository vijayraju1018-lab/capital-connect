import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { env } from '../../config';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import { UserAgreementModel } from '../agreements/agreements.module';
import {
  AdminActionLogModel,
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  SecurityEventModel,
  sha256Hex,
  SharedAuthConfig,
} from '../auth';
import {
  businessFinancialReadService,
  businessInvestorReadService,
  businessReadService,
  BusinessModel,
  ExpenseRecordModel,
  InventoryItemModel,
  ProductionPlanModel,
  ProjectModel,
  RevenueRecordModel,
} from '../business-owner';
import { InvestmentOpportunityModel } from './investment-opportunity.model';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function assertObjectId(id: string | undefined, label: string): string {
  const value = String(id ?? '');
  if (!OBJECT_ID_REGEX.test(value)) {
    throw new BadRequestError(`Invalid ${label}`, 'INVALID_IDENTIFIER');
  }
  return value;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}${'*'.repeat(clean.length - 4)}${clean.slice(-2)}`;
}

/* ============================================================================
 * CANONICAL INVESTOR DOMAIN MODELS (11 UNIQUE MODELS / COLLECTIONS)
 * ========================================================================== */

export interface InvestorProfileDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  displayName: string;
  investorType: 'INDIVIDUAL' | 'ANGEL' | 'FAMILY_OFFICE' | 'INSTITUTIONAL';
  organizationName?: string;
  bio?: string;
  city?: string;
  district?: string;
  state?: string;
  phone?: string;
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
    organizationName: { type: String, trim: true, maxlength: 160 },
    bio: { type: String, trim: true, maxlength: 1000 },
    city: { type: String, trim: true, maxlength: 80 },
    district: { type: String, trim: true, maxlength: 80 },
    state: { type: String, trim: true, maxlength: 80 },
    phone: { type: String, trim: true, maxlength: 30 },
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

export interface InvestorPreferencesDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  preferredSectors: string[];
  preferredStates: string[];
  preferredDistricts: string[];
  minTicketPaise: number;
  maxTicketPaise: number;
  riskAppetite: 'CONSERVATIVE' | 'MODERATE' | 'GROWTH';
  investmentHorizonMonths: number;
  updatedAt: Date;
}

const investorPreferencesSchema = new Schema<InvestorPreferencesDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    preferredSectors: { type: [String], default: [] },
    preferredStates: { type: [String], default: ['Andhra Pradesh'] },
    preferredDistricts: { type: [String], default: [] },
    minTicketPaise: { type: Number, default: 10000000, min: 0 },
    maxTicketPaise: { type: Number, default: 250000000, min: 0 },
    riskAppetite: { type: String, enum: ['CONSERVATIVE', 'MODERATE', 'GROWTH'], default: 'MODERATE' },
    investmentHorizonMonths: { type: Number, default: 36, min: 1, max: 240 },
  },
  { timestamps: true, collection: 'investor_preferences' },
);

export const InvestorPreferencesModel: Model<InvestorPreferencesDoc> =
  (mongoose.models.InvestorPreferences as Model<InvestorPreferencesDoc> | undefined) ??
  mongoose.model<InvestorPreferencesDoc>('InvestorPreferences', investorPreferencesSchema);

export interface InvestorFinancialProfileDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  annualIncomeBand: 'UNDER_10L' | '10L_TO_25L' | '25L_TO_1CR' | 'ABOVE_1CR';
  investableSurplusPaise: number;
  experienceYears: number;
  suitabilityDeclared: boolean;
  declaredAt?: Date;
  updatedAt: Date;
}

const investorFinancialProfileSchema = new Schema<InvestorFinancialProfileDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    annualIncomeBand: {
      type: String,
      enum: ['UNDER_10L', '10L_TO_25L', '25L_TO_1CR', 'ABOVE_1CR'],
      default: '10L_TO_25L',
    },
    investableSurplusPaise: { type: Number, required: true, min: 0, default: 0 },
    experienceYears: { type: Number, required: true, min: 0, max: 80, default: 0 },
    suitabilityDeclared: { type: Boolean, required: true, default: false },
    declaredAt: { type: Date },
  },
  { timestamps: true, collection: 'investor_financial_profiles' },
);

export const InvestorFinancialProfileModel: Model<InvestorFinancialProfileDoc> =
  (mongoose.models.InvestorFinancialProfile as Model<InvestorFinancialProfileDoc> | undefined) ??
  mongoose.model<InvestorFinancialProfileDoc>(
    'InvestorFinancialProfile',
    investorFinancialProfileSchema,
  );

export interface InvestorWatchlistDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  folderName: string;
  privateNotes?: string;
  alertOnUpdates: boolean;
  createdAt: Date;
}

const investorWatchlistSchema = new Schema<InvestorWatchlistDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    folderName: { type: String, default: 'Default', maxlength: 80 },
    privateNotes: { type: String, maxlength: 1000 },
    alertOnUpdates: { type: Boolean, default: true },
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
  opportunityId?: Types.ObjectId;
  interestType: 'EXPRESSION_OF_INTEREST' | 'DUE_DILIGENCE_REQUEST' | 'MEETING_REQUEST';
  proposedAmountPaise?: number;
  status: 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  note?: string;
  ownerResponseNote?: string;
  respondedAt?: Date;
  isNonBindingExpressionOnly: true;
  createdAt: Date;
  updatedAt: Date;
}

const investorInterestSchema = new Schema<InvestorBusinessInterestDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    opportunityId: { type: Schema.Types.ObjectId, ref: 'InvestmentOpportunity' },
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
    ownerResponseNote: { type: String, maxlength: 1500 },
    respondedAt: { type: Date },
    isNonBindingExpressionOnly: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'investor_business_interests' },
);
investorInterestSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });
investorInterestSchema.index({ businessId: 1, updatedAt: -1 });

export const InvestorBusinessInterestModel: Model<InvestorBusinessInterestDoc> =
  (mongoose.models.InvestorBusinessInterest as Model<InvestorBusinessInterestDoc> | undefined) ??
  mongoose.model<InvestorBusinessInterestDoc>('InvestorBusinessInterest', investorInterestSchema);

export interface InvestorDueDiligenceNoteDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  title: string;
  category: 'FINANCIAL' | 'OPERATIONAL' | 'LEGAL' | 'MARKET' | 'GENERAL';
  content: string;
  riskRating: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'REVIEWED' | 'CLOSED';
  createdAt: Date;
  updatedAt: Date;
}

const ddNoteSchema = new Schema<InvestorDueDiligenceNoteDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    title: { type: String, required: true, maxlength: 160 },
    category: {
      type: String,
      enum: ['FINANCIAL', 'OPERATIONAL', 'LEGAL', 'MARKET', 'GENERAL'],
      default: 'GENERAL',
    },
    content: { type: String, required: true, maxlength: 3000 },
    riskRating: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'MEDIUM' },
    status: { type: String, enum: ['OPEN', 'REVIEWED', 'CLOSED'], default: 'OPEN' },
  },
  { timestamps: true, collection: 'investor_due_diligence_notes' },
);
ddNoteSchema.index({ investorUserId: 1, businessId: 1, createdAt: -1 });

export const InvestorDueDiligenceNoteModel: Model<InvestorDueDiligenceNoteDoc> =
  (mongoose.models.InvestorDueDiligenceNote as Model<InvestorDueDiligenceNoteDoc> | undefined) ??
  mongoose.model<InvestorDueDiligenceNoteDoc>('InvestorDueDiligenceNote', ddNoteSchema);

export interface InvestorComparisonDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  name: string;
  financialYear: string;
  businessIds: Types.ObjectId[];
  snapshot: Array<{
    businessId: string;
    businessName: string;
    industry: string;
    district: string;
    state: string;
    targetAmountPaise: number | null;
    revenuePaise: number;
    expensesPaise: number;
    netProfitPaise: number;
    lowStockAlerts: number;
    riskScore: number;
    riskBand: 'LOW' | 'MODERATE' | 'HIGH';
  }>;
  createdAt: Date;
}

const investorComparisonSchema = new Schema<InvestorComparisonDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    financialYear: { type: String, required: true, maxlength: 20, default: 'FY2026-27' },
    businessIds: [{ type: Schema.Types.ObjectId, ref: 'Business', required: true }],
    snapshot: {
      type: [
        {
          businessId: { type: String, required: true },
          businessName: { type: String, required: true },
          industry: { type: String, required: true },
          district: { type: String, required: true },
          state: { type: String, required: true },
          targetAmountPaise: { type: Number, default: null },
          revenuePaise: { type: Number, required: true },
          expensesPaise: { type: Number, required: true },
          netProfitPaise: { type: Number, required: true },
          lowStockAlerts: { type: Number, required: true },
          riskScore: { type: Number, required: true },
          riskBand: { type: String, enum: ['LOW', 'MODERATE', 'HIGH'], required: true },
        },
      ],
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_comparisons' },
);
investorComparisonSchema.index({ investorUserId: 1, createdAt: -1 });

export const InvestorComparisonModel: Model<InvestorComparisonDoc> =
  (mongoose.models.InvestorComparison as Model<InvestorComparisonDoc> | undefined) ??
  mongoose.model<InvestorComparisonDoc>('InvestorComparison', investorComparisonSchema);

export interface InvestorOwnerMessageDoc extends Document {
  _id: Types.ObjectId;
  interestId: Types.ObjectId;
  businessId: Types.ObjectId;
  investorUserId: Types.ObjectId;
  ownerUserId: string;
  senderUserId: string;
  senderRole: 'INVESTOR' | 'BUSINESS_OWNER';
  body: string;
  readByRecipient: boolean;
  createdAt: Date;
}

const investorOwnerMessageSchema = new Schema<InvestorOwnerMessageDoc>(
  {
    interestId: { type: Schema.Types.ObjectId, ref: 'InvestorBusinessInterest', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    ownerUserId: { type: String, required: true, trim: true },
    senderUserId: { type: String, required: true, trim: true },
    senderRole: { type: String, enum: ['INVESTOR', 'BUSINESS_OWNER'], required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    readByRecipient: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_owner_messages' },
);
investorOwnerMessageSchema.index({ interestId: 1, createdAt: 1 });

export const InvestorOwnerMessageModel: Model<InvestorOwnerMessageDoc> =
  (mongoose.models.InvestorOwnerMessage as Model<InvestorOwnerMessageDoc> | undefined) ??
  mongoose.model<InvestorOwnerMessageDoc>('InvestorOwnerMessage', investorOwnerMessageSchema);

export interface InvestorNotificationDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  type: 'INTEREST_STATUS' | 'OWNER_MESSAGE' | 'KYC_UPDATE' | 'OPPORTUNITY_ALERT';
  title: string;
  message: string;
  businessId?: Types.ObjectId;
  interestId?: Types.ObjectId;
  read: boolean;
  createdAt: Date;
}

const investorNotificationSchema = new Schema<InvestorNotificationDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: ['INTEREST_STATUS', 'OWNER_MESSAGE', 'KYC_UPDATE', 'OPPORTUNITY_ALERT'],
      required: true,
    },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 1000 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    interestId: { type: Schema.Types.ObjectId, ref: 'InvestorBusinessInterest' },
    read: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_notifications' },
);
investorNotificationSchema.index({ investorUserId: 1, read: 1, createdAt: -1 });

export const InvestorNotificationModel: Model<InvestorNotificationDoc> =
  (mongoose.models.InvestorNotification as Model<InvestorNotificationDoc> | undefined) ??
  mongoose.model<InvestorNotificationDoc>('InvestorNotification', investorNotificationSchema);

export interface InvestorResearchReportDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  businessName: string;
  financialYear: string;
  revenuePaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  riskScore: number;
  riskBand: 'LOW' | 'MODERATE' | 'HIGH';
  deterministicFindings: string[];
  dataGaps: string[];
  dueDiligenceQuestions: string[];
  aiAvailable: boolean;
  aiProvider?: string;
  aiModel?: string;
  aiNarrative?: string;
  disclaimer: string;
  createdAt: Date;
}

const investorResearchReportSchema = new Schema<InvestorResearchReportDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    businessName: { type: String, required: true, maxlength: 180 },
    financialYear: { type: String, required: true, maxlength: 20 },
    revenuePaise: { type: Number, required: true, default: 0 },
    expensesPaise: { type: Number, required: true, default: 0 },
    netProfitPaise: { type: Number, required: true, default: 0 },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    riskBand: { type: String, enum: ['LOW', 'MODERATE', 'HIGH'], required: true },
    deterministicFindings: { type: [String], default: [] },
    dataGaps: { type: [String], default: [] },
    dueDiligenceQuestions: { type: [String], default: [] },
    aiAvailable: { type: Boolean, default: false },
    aiProvider: { type: String, maxlength: 40 },
    aiModel: { type: String, maxlength: 80 },
    aiNarrative: { type: String, maxlength: 4000 },
    disclaimer: { type: String, required: true, maxlength: 600 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_research_reports' },
);
investorResearchReportSchema.index({ investorUserId: 1, createdAt: -1 });

export const InvestorResearchReportModel: Model<InvestorResearchReportDoc> =
  (mongoose.models.InvestorResearchReport as Model<InvestorResearchReportDoc> | undefined) ??
  mongoose.model<InvestorResearchReportDoc>('InvestorResearchReport', investorResearchReportSchema);

/* ============================================================================
 * REAL-DATA FINANCIAL, OPERATIONAL & DETERMINISTIC RISK ENGINE (INTEGER PAISE)
 * ========================================================================== */

interface BusinessInvestorSnapshot {
  businessId: string;
  businessName: string;
  industry: string;
  category: string;
  businessType: string;
  city: string;
  district: string;
  state: string;
  financialSummaryEnabled: boolean;
  publishedOpportunity: {
    id: string;
    title: string;
    summary: string;
    targetAmountPaise: number;
    fundingPurpose: string;
    businessStage: string;
    proposedTerms?: string;
  } | null;
  financialsPaise: {
    revenuePaise: number;
    expensesPaise: number;
    netProfitPaise: number;
    profitMarginBps: number | null;
  };
  operationalIndicators: {
    inventoryItemsCount: number;
    lowStockAlerts: number;
    totalProjects: number;
    productionPlansCount: number;
  };
  riskAssessment: {
    riskScore: number;
    riskBand: 'LOW' | 'MODERATE' | 'HIGH';
    factors: string[];
    dataGaps: string[];
  };
}

async function buildDiscoverableBusinessSnapshot(
  businessId: string,
): Promise<BusinessInvestorSnapshot> {
  const oid = new Types.ObjectId(businessId);
  const biz = await BusinessModel.findOne({
    _id: oid,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  }).lean();

  if (!biz) {
    throw new NotFoundError('Discoverable approved business not found', 'BUSINESS_NOT_FOUND');
  }

  const [publishedOpp, revAgg, expAgg, invItems, projectCount, prodPlanCount] = await Promise.all([
    InvestmentOpportunityModel.findOne({
      businessId: oid,
      publicationStatus: 'PUBLISHED',
    })
      .sort({ updatedAt: -1 })
      .lean(),
    biz.investorDisclosure.financialSummaryEnabled
      ? RevenueRecordModel.aggregate<{ totalRupees: number }>([
          { $match: { businessId: oid, status: 'posted' } },
          { $group: { _id: null, totalRupees: { $sum: { $toDouble: '$amount' } } } },
        ])
      : Promise.resolve([]),
    biz.investorDisclosure.financialSummaryEnabled
      ? ExpenseRecordModel.aggregate<{ totalRupees: number }>([
          { $match: { businessId: oid } },
          { $group: { _id: null, totalRupees: { $sum: { $toDouble: '$amount' } } } },
        ])
      : Promise.resolve([]),
    InventoryItemModel.find({ businessId: oid, status: 'active' })
      .select('availableQuantity minimumStockQuantity')
      .lean(),
    ProjectModel.countDocuments({ businessId: oid }),
    ProductionPlanModel.countDocuments({ businessId: oid }),
  ]);

  const revenuePaise = Math.round((revAgg[0]?.totalRupees ?? 0) * 100);
  const expensesPaise = Math.round((expAgg[0]?.totalRupees ?? 0) * 100);
  const netProfitPaise = revenuePaise - expensesPaise;
  const profitMarginBps =
    revenuePaise > 0 ? Math.round((netProfitPaise / revenuePaise) * 10000) : null;

  let lowStockAlerts = 0;
  for (const item of invItems) {
    const avail = Number(item.availableQuantity?.toString() ?? '0');
    const min = Number(item.minimumStockQuantity?.toString() ?? '0');
    if (avail <= min && min > 0) lowStockAlerts += 1;
  }

  // Deterministic risk score (0 = lowest risk, 100 = highest risk) strictly derived from DB facts
  let riskScore = 25;
  const factors: string[] = [];
  const dataGaps: string[] = [];

  if (!biz.investorDisclosure.financialSummaryEnabled) {
    riskScore += 25;
    dataGaps.push('Owner has not enabled investor financial summary disclosure.');
  } else if (revenuePaise === 0) {
    riskScore += 20;
    dataGaps.push('No posted revenue records found in the canonical ledger yet.');
  } else {
    factors.push(
      `Posted revenue: ₹${(revenuePaise / 100).toLocaleString('en-IN')}; net profit: ₹${(netProfitPaise / 100).toLocaleString('en-IN')}.`,
    );
    if (netProfitPaise < 0) {
      riskScore += 25;
      factors.push('Operating expenses currently exceed recorded revenue (negative net profit).');
    } else if (profitMarginBps !== null && profitMarginBps >= 1500) {
      riskScore -= 5;
      factors.push(`Healthy positive operating margin (${(profitMarginBps / 100).toFixed(2)}%).`);
    }
  }

  if (lowStockAlerts > 0) {
    riskScore += Math.min(15, lowStockAlerts * 5);
    factors.push(`${lowStockAlerts} active inventory item(s) at or below minimum reorder threshold.`);
  }

  if (!publishedOpp) {
    dataGaps.push('No admin-approved investment opportunity listing published for this business yet.');
  } else {
    factors.push(
      `Admin-approved opportunity "${publishedOpp.title}" targeting ₹${(publishedOpp.targetAmountPaise / 100).toLocaleString('en-IN')}.`,
    );
  }

  riskScore = Math.max(0, Math.min(100, riskScore));
  const riskBand: 'LOW' | 'MODERATE' | 'HIGH' =
    riskScore <= 35 ? 'LOW' : riskScore <= 65 ? 'MODERATE' : 'HIGH';

  return {
    businessId: biz._id.toString(),
    businessName: biz.businessName,
    industry: biz.industry,
    category: biz.category,
    businessType: biz.businessType,
    city: biz.address.city,
    district: biz.address.district,
    state: biz.address.state,
    financialSummaryEnabled: biz.investorDisclosure.financialSummaryEnabled,
    publishedOpportunity: publishedOpp
      ? {
          id: publishedOpp._id.toString(),
          title: publishedOpp.title,
          summary: publishedOpp.summary,
          targetAmountPaise: publishedOpp.targetAmountPaise,
          fundingPurpose: publishedOpp.fundingPurpose,
          businessStage: publishedOpp.businessStage,
          proposedTerms: publishedOpp.proposedTerms,
        }
      : null,
    financialsPaise: {
      revenuePaise,
      expensesPaise,
      netProfitPaise,
      profitMarginBps,
    },
    operationalIndicators: {
      inventoryItemsCount: invItems.length,
      lowStockAlerts,
      totalProjects: projectCount,
      productionPlansCount: prodPlanCount,
    },
    riskAssessment: {
      riskScore,
      riskBand,
      factors,
      dataGaps,
    },
  };
}

/* ============================================================================
 * UNIFIED INVESTOR PORTAL ROUTER (/api/v1/investor)
 * ========================================================================== */

export function createInvestorFoundationRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  // 1. Onboarding Status Checklist
  router.get(
    '/onboarding-status',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const uid = req.auth!.userId;
      const [profile, prefs, finProf, kyc, agreementsCount] = await Promise.all([
        InvestorProfileModel.findOne({ investorUserId: uid }).lean(),
        InvestorPreferencesModel.findOne({ investorUserId: uid }).lean(),
        InvestorFinancialProfileModel.findOne({ investorUserId: uid }).lean(),
        InvestorVerificationModel.findOne({ investorUserId: uid }).lean(),
        UserAgreementModel.countDocuments({ userId: uid, status: 'ACCEPTED' }),
      ]);

      sendSuccess(res, {
        message: 'Investor onboarding status fetched',
        data: {
          steps: {
            profileCompleted: Boolean(profile),
            preferencesCompleted: Boolean(prefs),
            financialSuitabilityDeclared: Boolean(finProf?.suitabilityDeclared),
            kycSubmitted: Boolean(kyc && kyc.kycStatus !== 'NOT_STARTED'),
            kycStatus: kyc?.kycStatus ?? 'NOT_STARTED',
            agreementsAcceptedCount: agreementsCount,
          },
          verificationNotice:
            'Investor KYC is verified manually by authorized LBI administrators; no government KYC API verification is claimed.',
        },
      });
    }),
  );

  // 2. Profile, Preferences & Financial Suitability
  router.get(
    '/profile',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const profile = await InvestorProfileModel.findOne({ investorUserId: req.auth!.userId }).lean();
      sendSuccess(res, { message: 'Investor profile fetched', data: { profile } });
    }),
  );

  router.put(
    '/profile',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          displayName: z.string().trim().min(2).max(120),
          investorType: z.enum(['INDIVIDUAL', 'ANGEL', 'FAMILY_OFFICE', 'INSTITUTIONAL']).default('INDIVIDUAL'),
          organizationName: z.string().trim().max(160).optional(),
          bio: z.string().trim().max(1000).optional(),
          city: z.string().trim().max(80).optional(),
          district: z.string().trim().max(80).optional(),
          state: z.string().trim().max(80).optional(),
          phone: z.string().trim().max(30).optional(),
          preferredStates: z.array(z.string().trim().min(2).max(80)).max(20).optional(),
        })
        .parse(req.body);

      const profile = await InvestorProfileModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId },
        { $set: body },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, { message: 'Investor profile saved', data: { profile } });
    }),
  );

  router.get(
    '/preferences',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const preferences = await InvestorPreferencesModel.findOne({
        investorUserId: req.auth!.userId,
      }).lean();
      sendSuccess(res, { message: 'Investor preferences fetched', data: { preferences } });
    }),
  );

  router.put(
    '/preferences',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          preferredSectors: z.array(z.string().trim().min(2).max(100)).max(20).default([]),
          preferredStates: z.array(z.string().trim().min(2).max(80)).max(20).default(['Andhra Pradesh']),
          preferredDistricts: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
          minTicketPaise: z.number().int().nonnegative().default(10000000),
          maxTicketPaise: z.number().int().nonnegative().default(250000000),
          riskAppetite: z.enum(['CONSERVATIVE', 'MODERATE', 'GROWTH']).default('MODERATE'),
          investmentHorizonMonths: z.number().int().min(1).max(240).default(36),
        })
        .parse(req.body);

      if (body.maxTicketPaise < body.minTicketPaise) {
        throw new BadRequestError(
          'maxTicketPaise must be greater than or equal to minTicketPaise',
          'INVALID_TICKET_RANGE',
        );
      }

      const preferences = await InvestorPreferencesModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId },
        { $set: body },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, { message: 'Investor preferences saved', data: { preferences } });
    }),
  );

  router.get(
    '/financial-profile',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const financialProfile = await InvestorFinancialProfileModel.findOne({
        investorUserId: req.auth!.userId,
      }).lean();
      sendSuccess(res, { message: 'Investor financial suitability fetched', data: { financialProfile } });
    }),
  );

  router.put(
    '/financial-profile',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_WRITE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          annualIncomeBand: z.enum(['UNDER_10L', '10L_TO_25L', '25L_TO_1CR', 'ABOVE_1CR']),
          investableSurplusPaise: z.number().int().nonnegative(),
          experienceYears: z.number().int().min(0).max(80),
          suitabilityDeclared: z.boolean(),
        })
        .parse(req.body);

      const financialProfile = await InvestorFinancialProfileModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId },
        {
          $set: {
            ...body,
            declaredAt: body.suitabilityDeclared ? new Date() : undefined,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, { message: 'Investor financial suitability saved', data: { financialProfile } });
    }),
  );

  // 3. Investor KYC Submission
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

      await SecurityEventModel.create({
        eventType: 'INVESTOR_KYC_SUBMITTED',
        outcome: 'SUCCESS',
        userId: req.auth!.userId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Investor KYC submitted for manual administrative review',
        data: { id: kyc._id.toString(), kycStatus: kyc.kycStatus, panMasked: kyc.panMasked },
      });
    }),
  );

  // 4. Searchable & Filterable Opportunity Discovery (Verified + Disclosed Businesses Only)
  router.get(
    '/opportunities',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;

      const filter: Record<string, unknown> = {
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      };

      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const industry = typeof req.query.industry === 'string' ? req.query.industry.trim() : '';
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
      const district = typeof req.query.district === 'string' ? req.query.district.trim() : '';
      const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
      const businessStage =
        typeof req.query.businessStage === 'string' ? req.query.businessStage.trim().toUpperCase() : '';
      const maxTargetPaise = req.query.maxTargetPaise ? Number(req.query.maxTargetPaise) : null;
      const onlyPublished = req.query.onlyPublished === 'true';

      if (q) {
        const rx = new RegExp(escapeRegex(q), 'i');
        filter.$or = [{ businessName: rx }, { description: rx }, { industry: rx }];
      }
      if (industry) filter.industry = new RegExp(escapeRegex(industry), 'i');
      if (category) filter.category = category;
      if (state) filter['address.state'] = new RegExp(escapeRegex(state), 'i');
      if (district) filter['address.district'] = new RegExp(escapeRegex(district), 'i');
      if (city) filter['address.city'] = new RegExp(escapeRegex(city), 'i');

      if (onlyPublished || businessStage || (maxTargetPaise !== null && !Number.isNaN(maxTargetPaise))) {
        const oppFilter: Record<string, unknown> = { publicationStatus: 'PUBLISHED' };
        if (businessStage) oppFilter.businessStage = businessStage;
        if (maxTargetPaise !== null && !Number.isNaN(maxTargetPaise)) {
          oppFilter.targetAmountPaise = { $lte: maxTargetPaise };
        }
        const matchingOpps = await InvestmentOpportunityModel.find(oppFilter)
          .select('businessId')
          .lean();
        filter._id = { $in: matchingOpps.map((o) => o.businessId) };
      }

      const [businesses, total] = await Promise.all([
        BusinessModel.find(filter)
          .select(
            'businessName slug description businessType industry category address verificationStatus investorDisclosure visibilityTier',
          )
          .sort({ updatedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        BusinessModel.countDocuments(filter),
      ]);

      const bizIds = businesses.map((b) => b._id);
      const publishedOpps = await InvestmentOpportunityModel.find({
        businessId: { $in: bizIds },
        publicationStatus: 'PUBLISHED',
      })
        .sort({ updatedAt: -1 })
        .lean();
      const oppMap = new Map(publishedOpps.map((o) => [o.businessId.toString(), o]));

      const opportunities = businesses.map((b) => {
        const opp = oppMap.get(b._id.toString());
        return {
          businessId: b._id.toString(),
          businessName: b.businessName,
          slug: b.slug,
          description: b.description,
          businessType: b.businessType,
          industry: b.industry,
          category: b.category,
          location: {
            city: b.address.city,
            district: b.address.district,
            state: b.address.state,
          },
          financialSummaryDisclosed: b.investorDisclosure.financialSummaryEnabled,
          publishedOpportunity: opp
            ? {
                id: opp._id.toString(),
                title: opp.title,
                summary: opp.summary,
                targetAmountPaise: opp.targetAmountPaise,
                fundingPurpose: opp.fundingPurpose,
                businessStage: opp.businessStage,
              }
            : null,
        };
      });

      sendSuccess(res, {
        message: 'Approved investor-disclosed opportunities fetched',
        data: {
          opportunities,
          pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
        },
      });
    }),
  );

  // 5. Complete Research Dossier, Risk Assessment, Financial Summary & Disclosed Documents
  router.get(
    '/opportunities/:businessId/dossier',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      if (!req.user || req.user.role !== 'investor') {
        throw new ForbiddenError('Investor role required', 'FORBIDDEN_ROLE');
      }
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const fy = typeof req.query.fy === 'string' ? req.query.fy : 'FY2026-27';

      const [snapshot, documents, myNotes] = await Promise.all([
        buildDiscoverableBusinessSnapshot(businessId),
        businessInvestorReadService
          .listApprovedDocuments({ businessId, actor: req.user })
          .catch(() => []),
        InvestorDueDiligenceNoteModel.find({
          investorUserId: req.auth!.userId,
          businessId,
        })
          .sort({ createdAt: -1 })
          .lean(),
      ]);

      sendSuccess(res, {
        message: 'Investor research dossier fetched',
        data: {
          reportingPeriod: fy,
          currency: 'INR',
          ...snapshot,
          authorizedDocuments: documents,
          myDueDiligenceNotes: myNotes,
        },
      });
    }),
  );

  router.get(
    '/opportunities/:businessId/risk-assessment',
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const snapshot = await buildDiscoverableBusinessSnapshot(businessId);
      sendSuccess(res, {
        message: 'Deterministic investor risk assessment computed',
        data: {
          businessId: snapshot.businessId,
          businessName: snapshot.businessName,
          financialsPaise: snapshot.financialsPaise,
          operationalIndicators: snapshot.operationalIndicators,
          riskAssessment: snapshot.riskAssessment,
          disclaimer:
            'Informational risk indicator computed from verified owner disclosures only. Not SEBI investment advice.',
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
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const summary = await businessFinancialReadService.getApprovedBusinessFinancialSummary(
        businessId,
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
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const documents = await businessInvestorReadService.listApprovedDocuments({
        businessId,
        actor: req.user,
      });
      sendSuccess(res, { message: 'Disclosed business documents fetched', data: { documents } });
    }),
  );

  // 6. Business Comparison (Side-by-Side Real-DB Snapshots in Integer Paise)
  router.get(
    '/comparisons',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const comparisons = await InvestorComparisonModel.find({
        investorUserId: req.auth!.userId,
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      sendSuccess(res, { message: 'Saved business comparisons fetched', data: { comparisons } });
    }),
  );

  router.post(
    '/comparisons',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          name: z.string().trim().min(2).max(140),
          financialYear: z.string().trim().max(20).default('FY2026-27'),
          businessIds: z.array(z.string().regex(OBJECT_ID_REGEX)).min(2).max(4),
        })
        .parse(req.body);

      const uniqueIds = Array.from(new Set(body.businessIds));
      if (uniqueIds.length < 2) {
        throw new BadRequestError('Provide at least 2 distinct businesses to compare', 'INVALID_COMPARISON');
      }

      const snapshots = await Promise.all(uniqueIds.map((id) => buildDiscoverableBusinessSnapshot(id)));
      const comparison = await InvestorComparisonModel.create({
        investorUserId: req.auth!.userId,
        name: body.name,
        financialYear: body.financialYear,
        businessIds: uniqueIds.map((id) => new Types.ObjectId(id)),
        snapshot: snapshots.map((s) => ({
          businessId: s.businessId,
          businessName: s.businessName,
          industry: s.industry,
          district: s.district,
          state: s.state,
          targetAmountPaise: s.publishedOpportunity?.targetAmountPaise ?? null,
          revenuePaise: s.financialsPaise.revenuePaise,
          expensesPaise: s.financialsPaise.expensesPaise,
          netProfitPaise: s.financialsPaise.netProfitPaise,
          lowStockAlerts: s.operationalIndicators.lowStockAlerts,
          riskScore: s.riskAssessment.riskScore,
          riskBand: s.riskAssessment.riskBand,
        })),
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Business comparison saved',
        data: { comparison },
      });
    }),
  );

  router.delete(
    '/comparisons/:comparisonId',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const comparisonId = assertObjectId(req.params.comparisonId, 'comparisonId');
      const deleted = await InvestorComparisonModel.findOneAndDelete({
        _id: comparisonId,
        investorUserId: req.auth!.userId,
      });
      if (!deleted) throw new NotFoundError('Comparison not found', 'COMPARISON_NOT_FOUND');
      sendSuccess(res, { message: 'Comparison removed', data: { comparisonId } });
    }),
  );

  // 7. Investor Watchlists (Named Folders + Private Notes + Isolated Per Investor)
  router.get(
    '/watchlist',
    requirePermissions(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const items = await InvestorWatchlistModel.find({ investorUserId: req.auth!.userId })
        .sort({ createdAt: -1 })
        .lean();
      const bizIds = items.map((i) => i.businessId);
      const businesses = await BusinessModel.find({ _id: { $in: bizIds } })
        .select('businessName industry address verificationStatus')
        .lean();
      const bizMap = new Map(businesses.map((b) => [b._id.toString(), b]));

      sendSuccess(res, {
        message: 'Investor watchlist fetched',
        data: {
          watchlist: items.map((i) => {
            const b = bizMap.get(i.businessId.toString());
            return {
              id: i._id.toString(),
              businessId: i.businessId.toString(),
              businessName: b?.businessName ?? 'Unknown Business',
              industry: b?.industry,
              city: b?.address.city,
              folderName: i.folderName,
              privateNotes: i.privateNotes,
              alertOnUpdates: i.alertOnUpdates,
              createdAt: i.createdAt,
            };
          }),
        },
      });
    }),
  );

  router.post(
    '/watchlist',
    requirePermissions(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(OBJECT_ID_REGEX),
          folderName: z.string().trim().max(80).default('Default'),
          privateNotes: z.string().trim().max(1000).optional(),
          alertOnUpdates: z.boolean().default(true),
        })
        .parse(req.body);

      const summary = await businessReadService.getApprovedBusinessSummary(body.businessId);
      if (!summary) {
        throw new NotFoundError('Discoverable approved business not found', 'BUSINESS_NOT_FOUND');
      }

      const item = await InvestorWatchlistModel.findOneAndUpdate(
        { investorUserId: req.auth!.userId, businessId: body.businessId },
        {
          $set: {
            folderName: body.folderName,
            privateNotes: body.privateNotes,
            alertOnUpdates: body.alertOnUpdates,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      sendSuccess(res, { statusCode: 201, message: 'Business added to watchlist', data: { item } });
    }),
  );

  router.delete(
    '/watchlist/:businessId',
    requirePermissions(PERMISSIONS.INVESTOR_WATCHLIST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      await InvestorWatchlistModel.deleteOne({
        investorUserId: req.auth!.userId,
        businessId,
      });
      sendSuccess(res, { message: 'Business removed from watchlist', data: { businessId } });
    }),
  );

  // 8. AI Investor Analyst & Persisted Investment Research Reports
  router.post(
    '/opportunities/:businessId/ai-research',
    requirePermissions(PERMISSIONS.INVESTOR_AI_ANALYST_USE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const body = z
        .object({
          fy: z.string().trim().max(20).default('FY2026-27'),
        })
        .parse(req.body ?? {});

      const snapshot = await buildDiscoverableBusinessSnapshot(businessId);
      const dueDiligenceQuestions: string[] = [
        `What customer concentration backs the ₹${(snapshot.financialsPaise.revenuePaise / 100).toLocaleString('en-IN')} recorded revenue in ${body.fy}?`,
        'Are GST filings, audited statements, and bank reconciliations available for independent verification?',
        snapshot.operationalIndicators.lowStockAlerts > 0
          ? `How is the business mitigating its ${snapshot.operationalIndicators.lowStockAlerts} low-stock inventory alert(s)?`
          : 'What working-capital buffer covers raw material price volatility?',
      ];
      if (snapshot.publishedOpportunity) {
        dueDiligenceQuestions.push(
          `What milestone schedule governs deployment of the ₹${(snapshot.publishedOpportunity.targetAmountPaise / 100).toLocaleString('en-IN')} funding requirement for "${snapshot.publishedOpportunity.fundingPurpose}"?`,
        );
      }

      const disclaimer =
        'Informational AI & deterministic research summary over disclosed LBI records only. Does not constitute regulated investment advice or guarantee returns.';

      let aiAvailable = false;
      let aiProvider: string | undefined;
      let aiModel: string | undefined;
      let aiNarrative: string | undefined;

      const activeProvider =
        env.AI_PROVIDER === 'openai' && env.OPENAI_API_KEY
          ? { name: 'openai', baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL }
          : env.AI_PROVIDER === 'grok' && env.GROK_API_KEY
            ? { name: 'grok', baseUrl: env.GROK_BASE_URL, apiKey: env.GROK_API_KEY, model: env.GROK_MODEL }
            : null;

      if (activeProvider) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), env.AI_REQUEST_TIMEOUT_MS);
          const response = await fetch(`${activeProvider.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeProvider.apiKey}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: activeProvider.model,
              max_tokens: Math.min(512, env.AI_MAX_OUTPUT_TOKENS),
              temperature: 0.2,
              messages: [
                {
                  role: 'system',
                  content:
                    'You are an informational Investor Research Analyst for LBI. Cite ONLY the provided verified business figures. Never invent numbers, never guarantee returns, and clearly label opinions as AI commentary.',
                },
                {
                  role: 'user',
                  content: JSON.stringify({
                    reportingPeriod: body.fy,
                    businessName: snapshot.businessName,
                    industry: snapshot.industry,
                    financialsPaise: snapshot.financialsPaise,
                    operationalIndicators: snapshot.operationalIndicators,
                    riskAssessment: snapshot.riskAssessment,
                  }),
                },
              ],
            }),
          });
          clearTimeout(timeout);
          if (response.ok) {
            const json = (await response.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            const content = json.choices?.[0]?.message?.content?.trim();
            if (content) {
              aiAvailable = true;
              aiProvider = activeProvider.name;
              aiModel = activeProvider.model;
              aiNarrative = content;
            }
          }
        } catch {
          // Graceful deterministic fallback
        }
      }

      const report = await InvestorResearchReportModel.create({
        investorUserId: req.auth!.userId,
        businessId: snapshot.businessId,
        businessName: snapshot.businessName,
        financialYear: body.fy,
        revenuePaise: snapshot.financialsPaise.revenuePaise,
        expensesPaise: snapshot.financialsPaise.expensesPaise,
        netProfitPaise: snapshot.financialsPaise.netProfitPaise,
        riskScore: snapshot.riskAssessment.riskScore,
        riskBand: snapshot.riskAssessment.riskBand,
        deterministicFindings: snapshot.riskAssessment.factors,
        dataGaps: snapshot.riskAssessment.dataGaps,
        dueDiligenceQuestions,
        aiAvailable,
        aiProvider,
        aiModel,
        aiNarrative,
        disclaimer,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Investor AI research report generated',
        data: {
          reportId: report._id.toString(),
          businessId: snapshot.businessId,
          businessName: snapshot.businessName,
          reportingPeriod: body.fy,
          financialsPaise: snapshot.financialsPaise,
          riskAssessment: snapshot.riskAssessment,
          deterministicFacts: {
            findings: snapshot.riskAssessment.factors,
            dataGaps: snapshot.riskAssessment.dataGaps,
          },
          dueDiligenceQuestions,
          ai: {
            available: aiAvailable,
            provider: aiProvider ?? null,
            model: aiModel ?? null,
            narrative: aiNarrative ?? null,
            reason: aiAvailable
              ? undefined
              : 'External AI provider unconfigured; deterministic database analysis returned.',
          },
          disclaimer,
        },
      });
    }),
  );

  router.get(
    '/reports',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const reports = await InvestorResearchReportModel.find({
        investorUserId: req.auth!.userId,
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      sendSuccess(res, { message: 'Investor research reports fetched', data: { reports } });
    }),
  );

  // 9. Investment Interests (Strictly Non-Binding EOI) & Investor–Owner Messaging
  router.get(
    '/interests',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const interests = await InvestorBusinessInterestModel.find({
        investorUserId: req.auth!.userId,
      })
        .sort({ updatedAt: -1 })
        .lean();
      sendSuccess(res, { message: 'Investor expressions of interest fetched', data: { interests } });
    }),
  );

  router.post(
    '/interests',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(OBJECT_ID_REGEX),
          opportunityId: z.string().regex(OBJECT_ID_REGEX).optional(),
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
            opportunityId: body.opportunityId,
            interestType: body.interestType,
            proposedAmountPaise: body.proposedAmountPaise,
            note: body.note,
            status: 'SUBMITTED',
            isNonBindingExpressionOnly: true,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      await SecurityEventModel.create({
        eventType: 'INVESTOR_INTEREST_SUBMITTED',
        outcome: 'SUCCESS',
        userId: req.auth!.userId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        ipAddress: req.ip,
        requestId: req.requestId,
        metadata: {
          businessId: body.businessId,
          interestId: interest._id.toString(),
          interestType: body.interestType,
        },
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Non-binding expression of interest recorded',
        data: { interest },
      });
    }),
  );

  router.patch(
    '/interests/:interestId/withdraw',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      const interest = await InvestorBusinessInterestModel.findOne({
        _id: interestId,
        investorUserId: req.auth!.userId,
      });
      if (!interest) throw new NotFoundError('Interest record not found', 'INTEREST_NOT_FOUND');
      interest.status = 'WITHDRAWN';
      await interest.save();
      sendSuccess(res, { message: 'Expression of interest withdrawn', data: { interest } });
    }),
  );

  router.get(
    '/interests/:interestId/messages',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      const interest = await InvestorBusinessInterestModel.findById(interestId).lean();
      if (!interest) throw new NotFoundError('Interest record not found', 'INTEREST_NOT_FOUND');
      if (interest.investorUserId.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to access this conversation', 'FORBIDDEN_PARTICIPANT');
      }

      const messages = await InvestorOwnerMessageModel.find({ interestId })
        .sort({ createdAt: 1 })
        .lean();
      sendSuccess(res, { message: 'Conversation messages fetched', data: { messages } });
    }),
  );

  router.post(
    '/interests/:interestId/messages',
    requirePermissions(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      const body = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body);

      const interest = await InvestorBusinessInterestModel.findById(interestId).lean();
      if (!interest) throw new NotFoundError('Interest record not found', 'INTEREST_NOT_FOUND');
      if (interest.investorUserId.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to message on this interest', 'FORBIDDEN_PARTICIPANT');
      }

      const biz = await BusinessModel.findById(interest.businessId).select('ownerId').lean();
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const message = await InvestorOwnerMessageModel.create({
        interestId: interest._id,
        businessId: interest.businessId,
        investorUserId: interest.investorUserId,
        ownerUserId: biz.ownerId,
        senderUserId: req.auth!.userId,
        senderRole: 'INVESTOR',
        body: body.body,
      });

      sendSuccess(res, { statusCode: 201, message: 'Message sent to business owner', data: { message } });
    }),
  );

  // 10. Portfolio, Investor Analytics & Notifications (Non-Binding Only)
  router.get(
    '/portfolio',
    requirePermissions(PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN),
    asyncHandler(async (req, res) => {
      const uid = req.auth!.userId;
      const [interests, watchlistCount, openDdCount, comparisonsCount, reportsCount] =
        await Promise.all([
          InvestorBusinessInterestModel.find({ investorUserId: uid }).sort({ updatedAt: -1 }).lean(),
          InvestorWatchlistModel.countDocuments({ investorUserId: uid }),
          InvestorDueDiligenceNoteModel.countDocuments({ investorUserId: uid, status: 'OPEN' }),
          InvestorComparisonModel.countDocuments({ investorUserId: uid }),
          InvestorResearchReportModel.countDocuments({ investorUserId: uid }),
        ]);

      let totalIndicativeCommitmentPaise = 0;
      let acceptedIndicativeCommitmentPaise = 0;
      for (const item of interests) {
        if (item.status !== 'WITHDRAWN' && item.status !== 'DECLINED') {
          totalIndicativeCommitmentPaise += item.proposedAmountPaise ?? 0;
        }
        if (item.status === 'ACCEPTED') {
          acceptedIndicativeCommitmentPaise += item.proposedAmountPaise ?? 0;
        }
      }

      sendSuccess(res, {
        message: 'Investor portfolio overview fetched',
        data: {
          summary: {
            totalInterests: interests.length,
            totalIndicativeCommitmentPaise,
            acceptedIndicativeCommitmentPaise,
            watchlistCount,
            openDueDiligenceTasks: openDdCount,
            savedComparisonsCount: comparisonsCount,
            researchReportsCount: reportsCount,
            mode: 'NON_BINDING_INFORMATIONAL_ONLY',
          },
          interests: interests.map((i) => ({
            id: i._id.toString(),
            businessId: i.businessId.toString(),
            interestType: i.interestType,
            proposedAmountPaise: i.proposedAmountPaise,
            status: i.status,
            isNonBindingExpressionOnly: true,
            ownerResponseNote: i.ownerResponseNote,
            updatedAt: i.updatedAt.toISOString(),
          })),
          legalNotice:
            'Informational non-binding portfolio tracking only. LBI does not execute securities trades, hold custody of funds, or process deposits/withdrawals.',
        },
      });
    }),
  );

  router.get(
    '/analytics',
    requirePermissions(PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN),
    asyncHandler(async (req, res) => {
      const uid = new Types.ObjectId(req.auth!.userId);
      const [interestsByStatus, reportsByRisk, watchlistItems] = await Promise.all([
        InvestorBusinessInterestModel.aggregate<{ _id: string; count: number; totalPaise: number }>([
          { $match: { investorUserId: uid } },
          {
            $group: {
              _id: '$status',
              count: { $sum: 1 },
              totalPaise: { $sum: { $ifNull: ['$proposedAmountPaise', 0] } },
            },
          },
        ]),
        InvestorResearchReportModel.aggregate<{ _id: string; count: number; avgRisk: number }>([
          { $match: { investorUserId: uid } },
          { $group: { _id: '$riskBand', count: { $sum: 1 }, avgRisk: { $avg: '$riskScore' } } },
        ]),
        InvestorWatchlistModel.find({ investorUserId: uid }).select('businessId').lean(),
      ]);

      const bizIds = watchlistItems.map((w) => w.businessId);
      const sectorDist =
        bizIds.length > 0
          ? await BusinessModel.aggregate<{ _id: string; count: number }>([
              { $match: { _id: { $in: bizIds } } },
              { $group: { _id: '$industry', count: { $sum: 1 } } },
              { $sort: { count: -1 } },
            ])
          : [];

      sendSuccess(res, {
        message: 'Investor analytics computed',
        data: {
          interestsByStatus: interestsByStatus.map((r) => ({
            status: r._id,
            count: r.count,
            totalIndicativePaise: r.totalPaise,
          })),
          researchRiskDistribution: reportsByRisk.map((r) => ({
            riskBand: r._id,
            count: r.count,
            avgRiskScore: Math.round(r.avgRisk),
          })),
          watchlistSectorDistribution: sectorDist.map((r) => ({
            industry: r._id,
            count: r.count,
          })),
        },
      });
    }),
  );

  router.get(
    '/notifications',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const notifications = await InvestorNotificationModel.find({
        investorUserId: req.auth!.userId,
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      const unreadCount = notifications.filter((n) => !n.read).length;
      sendSuccess(res, {
        message: 'Investor notifications fetched',
        data: { notifications, unreadCount },
      });
    }),
  );

  router.patch(
    '/notifications/:notificationId/read',
    requirePermissions(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    asyncHandler(async (req, res) => {
      const notificationId = assertObjectId(req.params.notificationId, 'notificationId');
      const notif = await InvestorNotificationModel.findOneAndUpdate(
        { _id: notificationId, investorUserId: req.auth!.userId },
        { $set: { read: true } },
        { returnDocument: 'after' },
      );
      if (!notif) throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
      sendSuccess(res, { message: 'Notification marked read', data: { notification: notif } });
    }),
  );

  // 11. Due Diligence Notes (Strictly Investor-Isolated)
  router.post(
    '/due-diligence',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(OBJECT_ID_REGEX),
          title: z.string().trim().min(2).max(160),
          category: z.enum(['FINANCIAL', 'OPERATIONAL', 'LEGAL', 'MARKET', 'GENERAL']).default('GENERAL'),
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
      const filter: Record<string, unknown> = { investorUserId: req.auth!.userId };
      if (typeof req.query.businessId === 'string' && OBJECT_ID_REGEX.test(req.query.businessId)) {
        filter.businessId = req.query.businessId;
      }
      const notes = await InvestorDueDiligenceNoteModel.find(filter)
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      sendSuccess(res, { message: 'Due diligence notes fetched', data: { notes } });
    }),
  );

  router.patch(
    '/due-diligence/:noteId',
    requirePermissions(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const noteId = assertObjectId(req.params.noteId, 'noteId');
      const body = z
        .object({
          status: z.enum(['OPEN', 'REVIEWED', 'CLOSED']).optional(),
          riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
          content: z.string().trim().min(2).max(3000).optional(),
        })
        .parse(req.body);

      const note = await InvestorDueDiligenceNoteModel.findOneAndUpdate(
        { _id: noteId, investorUserId: req.auth!.userId },
        { $set: body },
        { returnDocument: 'after' },
      );
      if (!note) throw new NotFoundError('Due diligence note not found', 'NOTE_NOT_FOUND');
      sendSuccess(res, { message: 'Due diligence note updated', data: { note } });
    }),
  );

  return router;
}

/* ============================================================================
 * BUSINESS OWNER INVESTOR-RELATIONS SUB-ROUTER (Mounted under /api/v1/business-owner)
 * Enables complete cross-portal workflow:
 *   Owner submits opportunity -> Admin approves -> Investor submits EOI ->
 *   Owner reviews/accepts/declines -> Bi-directional Owner-Investor messaging
 * ========================================================================== */

export function createOwnerInvestorRelationsSubRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);

  async function requireOwnedBusiness(businessId: string, ownerUserId: string) {
    const biz = await BusinessModel.findOne({ _id: businessId, ownerId: ownerUserId });
    if (!biz) {
      throw new ForbiddenError(
        'Business not found or not owned by authenticated business owner',
        'FORBIDDEN_BUSINESS_OWNERSHIP',
      );
    }
    return biz;
  }

  // Owner submits an investment opportunity for Admin review
  router.post(
    '/businesses/:businessId/opportunities',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const biz = await requireOwnedBusiness(businessId, req.auth!.userId);
      if (biz.verificationStatus !== 'approved') {
        throw new ConflictError(
          'Business must be verified by an administrator before submitting an investment opportunity',
          'BUSINESS_NOT_VERIFIED',
        );
      }

      const body = z
        .object({
          title: z.string().trim().min(4).max(180),
          summary: z.string().trim().min(10).max(2000),
          targetAmountPaise: z.number().int().nonnegative(),
          fundingPurpose: z.string().trim().min(4).max(300),
          businessStage: z.enum(['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION']).default('ESTABLISHED'),
          proposedTerms: z.string().trim().max(1500).optional(),
        })
        .parse(req.body);

      const opportunity = await InvestmentOpportunityModel.create({
        businessId: biz._id,
        createdByUserId: req.auth!.userId,
        ...body,
        publicationStatus: 'PENDING_REVIEW',
        disclosureEligible: true,
      });

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'OWNER_OPPORTUNITY_SUBMITTED',
        targetType: 'InvestmentOpportunity',
        targetId: opportunity._id.toString(),
        reason: `Submitted opportunity "${opportunity.title}" for administrative review`,
        afterState: { publicationStatus: 'PENDING_REVIEW', targetAmountPaise: body.targetAmountPaise },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Investment opportunity submitted for administrative approval',
        data: { opportunity },
      });
    }),
  );

  router.get(
    '/businesses/:businessId/opportunities',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      await requireOwnedBusiness(businessId, req.auth!.userId);
      const opportunities = await InvestmentOpportunityModel.find({ businessId })
        .sort({ createdAt: -1 })
        .lean();
      sendSuccess(res, { message: 'Business opportunities fetched', data: { opportunities } });
    }),
  );

  // Owner views & responds to Investor Interests on their business
  router.get(
    '/businesses/:businessId/investor-interests',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      await requireOwnedBusiness(businessId, req.auth!.userId);
      const interests = await InvestorBusinessInterestModel.find({ businessId })
        .sort({ updatedAt: -1 })
        .lean();
      sendSuccess(res, { message: 'Investor interests fetched for business', data: { interests } });
    }),
  );

  router.patch(
    '/businesses/:businessId/investor-interests/:interestId',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      const biz = await requireOwnedBusiness(businessId, req.auth!.userId);

      const body = z
        .object({
          status: z.enum(['UNDER_REVIEW', 'ACCEPTED', 'DECLINED']),
          ownerResponseNote: z.string().trim().min(3).max(1500),
        })
        .parse(req.body);

      const interest = await InvestorBusinessInterestModel.findOne({
        _id: interestId,
        businessId: biz._id,
      });
      if (!interest) throw new NotFoundError('Investor interest not found', 'INTEREST_NOT_FOUND');

      const prevStatus = interest.status;
      interest.status = body.status;
      interest.ownerResponseNote = body.ownerResponseNote;
      interest.respondedAt = new Date();
      await interest.save();

      await Promise.all([
        InvestorNotificationModel.create({
          investorUserId: interest.investorUserId,
          type: 'INTEREST_STATUS',
          title: `${biz.businessName} updated your expression of interest`,
          message: `Status changed to ${body.status}: ${body.ownerResponseNote}`,
          businessId: biz._id,
          interestId: interest._id,
        }),
        AdminActionLogModel.create({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'OWNER_INVESTOR_INTEREST_RESPONDED',
          targetType: 'InvestorBusinessInterest',
          targetId: interest._id.toString(),
          reason: body.ownerResponseNote,
          beforeState: { status: prevStatus },
          afterState: { status: body.status },
          ipAddress: req.ip,
          requestId: req.requestId,
        }),
      ]);

      sendSuccess(res, {
        message: 'Investor interest status updated',
        data: { interest },
      });
    }),
  );

  router.get(
    '/businesses/:businessId/investor-interests/:interestId/messages',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      await requireOwnedBusiness(businessId, req.auth!.userId);

      const interest = await InvestorBusinessInterestModel.findOne({
        _id: interestId,
        businessId,
      }).lean();
      if (!interest) throw new NotFoundError('Investor interest not found', 'INTEREST_NOT_FOUND');

      const messages = await InvestorOwnerMessageModel.find({ interestId })
        .sort({ createdAt: 1 })
        .lean();
      sendSuccess(res, { message: 'Investor conversation fetched', data: { messages } });
    }),
  );

  router.post(
    '/businesses/:businessId/investor-interests/:interestId/messages',
    authenticate,
    requirePermissions(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const interestId = assertObjectId(req.params.interestId, 'interestId');
      const biz = await requireOwnedBusiness(businessId, req.auth!.userId);

      const body = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body);
      const interest = await InvestorBusinessInterestModel.findOne({
        _id: interestId,
        businessId: biz._id,
      }).lean();
      if (!interest) throw new NotFoundError('Investor interest not found', 'INTEREST_NOT_FOUND');

      const message = await InvestorOwnerMessageModel.create({
        interestId: interest._id,
        businessId: biz._id,
        investorUserId: interest.investorUserId,
        ownerUserId: req.auth!.userId,
        senderUserId: req.auth!.userId,
        senderRole: 'BUSINESS_OWNER',
        body: body.body,
      });

      await InvestorNotificationModel.create({
        investorUserId: interest.investorUserId,
        type: 'OWNER_MESSAGE',
        title: `New message from ${biz.businessName}`,
        message: body.body.slice(0, 200),
        businessId: biz._id,
        interestId: interest._id,
      });

      sendSuccess(res, { statusCode: 201, message: 'Message sent to investor', data: { message } });
    }),
  );

  return router;
}
