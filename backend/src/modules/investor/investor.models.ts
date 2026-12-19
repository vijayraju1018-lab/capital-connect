import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { INDIAN_FY_REGEX } from '../../shared/indianFinance';

// 1. InvestorPreferences
export interface InvestorPreferencesDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  preferredSectors: string[];
  preferredStates: string[];
  preferredDistricts: string[];
  minTicketPaise: number;
  maxTicketPaise: number;
  riskAppetite: 'CONSERVATIVE' | 'MODERATE' | 'GROWTH';
  horizonMonths: number;
  createdAt: Date;
  updatedAt: Date;
}

const investorPreferencesSchema = new Schema<InvestorPreferencesDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    preferredSectors: { type: [String], required: true, default: [] },
    preferredStates: { type: [String], required: true, default: ['Andhra Pradesh'] },
    preferredDistricts: { type: [String], required: true, default: [] },
    minTicketPaise: { type: Number, required: true, min: 0, default: 0 },
    maxTicketPaise: { type: Number, required: true, min: 0, default: 0 },
    riskAppetite: {
      type: String,
      enum: ['CONSERVATIVE', 'MODERATE', 'GROWTH'],
      required: true,
      default: 'MODERATE',
    },
    horizonMonths: { type: Number, required: true, min: 1, max: 360, default: 36 },
  },
  { timestamps: true, collection: 'investor_preferences' },
);

export const InvestorPreferencesModel =
  (mongoose.models.InvestorPreferences as mongoose.Model<InvestorPreferencesDoc> | undefined) ??
  mongoose.model<InvestorPreferencesDoc>('InvestorPreferences', investorPreferencesSchema);

// 2. InvestorFinancialProfile (Strictly private to owning investor + authorized admin)
export interface InvestorFinancialProfileDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  currency: 'INR';
  financialYear: string;
  annualIncomeBandPaise: number;
  investableCapitalPaise: number;
  netWorthBandPaise?: number;
  selfDeclaredAt: Date;
  accessLevel: 'INVESTOR_ADMIN_ONLY';
  createdAt: Date;
  updatedAt: Date;
}

const investorFinancialProfileSchema = new Schema<InvestorFinancialProfileDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    currency: { type: String, enum: ['INR'], required: true, default: 'INR' },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
    annualIncomeBandPaise: { type: Number, required: true, min: 0 },
    investableCapitalPaise: { type: Number, required: true, min: 0 },
    netWorthBandPaise: { type: Number, min: 0 },
    selfDeclaredAt: { type: Date, required: true, default: () => new Date() },
    accessLevel: {
      type: String,
      enum: ['INVESTOR_ADMIN_ONLY'],
      required: true,
      default: 'INVESTOR_ADMIN_ONLY',
    },
  },
  { timestamps: true, collection: 'investor_financial_profiles' },
);

export const InvestorFinancialProfileModel =
  (mongoose.models.InvestorFinancialProfile as
    mongoose.Model<InvestorFinancialProfileDoc> | undefined) ??
  mongoose.model<InvestorFinancialProfileDoc>(
    'InvestorFinancialProfile',
    investorFinancialProfileSchema,
  );

// 3. InvestorVerification (KYC workflow)
export interface InvestorVerificationDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  kycStatus:
    'NOT_STARTED' | 'PENDING' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED';
  panHash?: string;
  panMasked?: string;
  documentStorageKeys: string[];
  reviewerUserId?: Types.ObjectId;
  decisionReason?: string;
  reviewedAt?: Date;
  history: Array<{
    status:
      'NOT_STARTED' | 'PENDING' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED';
    actorUserId: Types.ObjectId;
    reason?: string;
    timestamp: Date;
  }>;
  complianceFlags: Array<{
    flagType: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    note: string;
    flaggedByUserId: Types.ObjectId;
    resolved: boolean;
    resolvedAt?: Date;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const investorVerificationSchema = new Schema<InvestorVerificationDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    kycStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED'],
      required: true,
      default: 'NOT_STARTED',
    },
    panHash: { type: String, select: false },
    panMasked: { type: String, trim: true, maxlength: 20 },
    documentStorageKeys: { type: [String], required: true, default: [] },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    decisionReason: { type: String, trim: true, maxlength: 500 },
    reviewedAt: { type: Date },
    history: {
      type: [
        {
          status: {
            type: String,
            enum: [
              'NOT_STARTED',
              'PENDING',
              'UNDER_REVIEW',
              'ACTION_REQUIRED',
              'VERIFIED',
              'REJECTED',
            ],
            required: true,
          },
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          reason: { type: String, trim: true, maxlength: 500 },
          timestamp: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    complianceFlags: {
      type: [
        {
          flagType: { type: String, required: true, trim: true, maxlength: 80 },
          severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], required: true },
          note: { type: String, required: true, trim: true, maxlength: 500 },
          flaggedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          resolved: { type: Boolean, required: true, default: false },
          resolvedAt: { type: Date },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
  },
  { timestamps: true, collection: 'investor_verifications' },
);

investorVerificationSchema.index({ kycStatus: 1, updatedAt: -1 });
investorVerificationSchema.index({ panHash: 1 }, { unique: true, sparse: true });

export const InvestorVerificationModel =
  (mongoose.models.InvestorVerification as mongoose.Model<InvestorVerificationDoc> | undefined) ??
  mongoose.model<InvestorVerificationDoc>('InvestorVerification', investorVerificationSchema);

// 4. InvestorWatchlist
export interface InvestorWatchlistDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  folderName: string;
  privateNotes?: string;
  alertOnFinancialUpdate: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const investorWatchlistSchema = new Schema<InvestorWatchlistDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    folderName: { type: String, required: true, trim: true, default: 'Default', maxlength: 80 },
    privateNotes: { type: String, trim: true, maxlength: 1000 },
    alertOnFinancialUpdate: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'investor_watchlists' },
);

investorWatchlistSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });
investorWatchlistSchema.index({ investorUserId: 1, folderName: 1, createdAt: -1 });

export const InvestorWatchlistModel =
  (mongoose.models.InvestorWatchlist as mongoose.Model<InvestorWatchlistDoc> | undefined) ??
  mongoose.model<InvestorWatchlistDoc>('InvestorWatchlist', investorWatchlistSchema);

// 5. InvestorBusinessInterest (Explicitly non-binding expression only; never regulated brokerage/custody)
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

const investorBusinessInterestSchema = new Schema<InvestorBusinessInterestDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    interestType: {
      type: String,
      enum: ['EXPRESSION_OF_INTEREST', 'DUE_DILIGENCE_REQUEST', 'MEETING_REQUEST'],
      required: true,
      default: 'EXPRESSION_OF_INTEREST',
    },
    proposedAmountPaise: { type: Number, min: 0 },
    status: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'],
      required: true,
      default: 'SUBMITTED',
    },
    note: { type: String, trim: true, maxlength: 1500 },
    isNonBindingExpressionOnly: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'investor_business_interests' },
);

investorBusinessInterestSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });
investorBusinessInterestSchema.index({ businessId: 1, status: 1, createdAt: -1 });

export const InvestorBusinessInterestModel =
  (mongoose.models.InvestorBusinessInterest as
    mongoose.Model<InvestorBusinessInterestDoc> | undefined) ??
  mongoose.model<InvestorBusinessInterestDoc>(
    'InvestorBusinessInterest',
    investorBusinessInterestSchema,
  );
