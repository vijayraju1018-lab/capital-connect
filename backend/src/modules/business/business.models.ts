import mongoose, { Schema, type Document, type Types } from 'mongoose';

// 1. BusinessCategory
export interface BusinessCategoryDoc extends Document {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  sector:
    | 'INDUSTRIAL_MECHANICAL'
    | 'MANUFACTURING'
    | 'TRADING'
    | 'SERVICES'
    | 'AGRI'
    | 'RETAIL'
    | 'OTHER';
  parentCategoryId?: Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const businessCategorySchema = new Schema<BusinessCategoryDoc>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 80,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sector: {
      type: String,
      enum: [
        'INDUSTRIAL_MECHANICAL',
        'MANUFACTURING',
        'TRADING',
        'SERVICES',
        'AGRI',
        'RETAIL',
        'OTHER',
      ],
      required: true,
      index: true,
    },
    parentCategoryId: { type: Schema.Types.ObjectId, ref: 'BusinessCategory' },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'business_categories' },
);

export const BusinessCategoryModel =
  (mongoose.models.BusinessCategory as mongoose.Model<BusinessCategoryDoc> | undefined) ??
  mongoose.model<BusinessCategoryDoc>('BusinessCategory', businessCategorySchema);

// 2. Business
export type BusinessEntityType =
  'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PRIVATE_LIMITED' | 'PUBLIC_LIMITED' | 'OPC';

export type BusinessLifecycleStatus =
  'DRAFT' | 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';

export type BusinessVisibilityTier = 'OWNER_PRIVATE' | 'INVESTOR_DISCLOSED' | 'PUBLIC';

export interface BusinessDoc extends Document {
  _id: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  legalName: string;
  tradeName?: string;
  slug: string;
  categoryId?: Types.ObjectId;
  categoryName: string;
  entityType: BusinessEntityType;
  state: string;
  district: string;
  city: string;
  isIndustrial: boolean;
  status: BusinessLifecycleStatus;
  visibilityTier: BusinessVisibilityTier;
  createdAt: Date;
  updatedAt: Date;
}

const businessSchema = new Schema<BusinessDoc>(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    legalName: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
    tradeName: { type: String, trim: true, maxlength: 180 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 120,
    },
    categoryId: { type: Schema.Types.ObjectId, ref: 'BusinessCategory' },
    categoryName: { type: String, required: true, trim: true, maxlength: 120 },
    entityType: {
      type: String,
      enum: ['PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'OPC'],
      required: true,
    },
    state: { type: String, required: true, trim: true, default: 'Andhra Pradesh', maxlength: 80 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    isIndustrial: { type: Boolean, required: true, default: false },
    status: {
      type: String,
      enum: ['DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'],
      required: true,
      default: 'DRAFT',
    },
    visibilityTier: {
      type: String,
      enum: ['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC'],
      required: true,
      default: 'OWNER_PRIVATE',
    },
  },
  { timestamps: true, collection: 'businesses' },
);

businessSchema.index({ ownerUserId: 1, status: 1 });
businessSchema.index({ categoryName: 1, state: 1, district: 1 });
businessSchema.index({ visibilityTier: 1, status: 1 });

export const BusinessModel =
  (mongoose.models.Business as mongoose.Model<BusinessDoc> | undefined) ??
  mongoose.model<BusinessDoc>('Business', businessSchema);

// 3. BusinessProfile
export interface BusinessProfileDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  tagline?: string;
  description?: string;
  establishedYear?: number;
  employeeCount?: number;
  annualRevenueBandPaise?: number;
  websiteUrl?: string;
  publicContactEmail?: string;
  publicContactPhone?: string;
  whatsappEnabled: boolean;
  services: string[];
  createdAt: Date;
  updatedAt: Date;
}

const businessProfileSchema = new Schema<BusinessProfileDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tagline: { type: String, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2500 },
    establishedYear: { type: Number, min: 1900, max: 2100 },
    employeeCount: { type: Number, min: 0, max: 1000000 },
    annualRevenueBandPaise: { type: Number, min: 0 },
    websiteUrl: { type: String, trim: true, maxlength: 300 },
    publicContactEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    publicContactPhone: { type: String, trim: true, maxlength: 20 },
    whatsappEnabled: { type: Boolean, required: true, default: false },
    services: { type: [String], required: true, default: [] },
  },
  { timestamps: true, collection: 'business_profiles' },
);

export const BusinessProfileModel =
  (mongoose.models.BusinessProfile as mongoose.Model<BusinessProfileDoc> | undefined) ??
  mongoose.model<BusinessProfileDoc>('BusinessProfile', businessProfileSchema);

// 4. BusinessRegistration (Stores Indian tax/entity IDs securely as SHA-256 hashes + masked display strings)
export interface BusinessRegistrationDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  gstinHash?: string;
  gstinMasked?: string;
  panHash?: string;
  panMasked?: string;
  cinOrLlpinHash?: string;
  cinOrLlpinMasked?: string;
  udyamHash?: string;
  udyamMasked?: string;
  registrationState: string;
  financialYearStartMonth: number;
  createdAt: Date;
  updatedAt: Date;
}

const businessRegistrationSchema = new Schema<BusinessRegistrationDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    gstinHash: { type: String, select: false },
    gstinMasked: { type: String, trim: true, maxlength: 30 },
    panHash: { type: String, select: false },
    panMasked: { type: String, trim: true, maxlength: 20 },
    cinOrLlpinHash: { type: String, select: false },
    cinOrLlpinMasked: { type: String, trim: true, maxlength: 30 },
    udyamHash: { type: String, select: false },
    udyamMasked: { type: String, trim: true, maxlength: 30 },
    registrationState: {
      type: String,
      required: true,
      trim: true,
      default: 'Andhra Pradesh',
      maxlength: 80,
    },
    financialYearStartMonth: { type: Number, required: true, default: 4, min: 1, max: 12 },
  },
  { timestamps: true, collection: 'business_registrations' },
);

businessRegistrationSchema.index({ gstinHash: 1 }, { unique: true, sparse: true });
businessRegistrationSchema.index({ cinOrLlpinHash: 1 }, { unique: true, sparse: true });
businessRegistrationSchema.index({ udyamHash: 1 }, { unique: true, sparse: true });

export const BusinessRegistrationModel =
  (mongoose.models.BusinessRegistration as mongoose.Model<BusinessRegistrationDoc> | undefined) ??
  mongoose.model<BusinessRegistrationDoc>('BusinessRegistration', businessRegistrationSchema);

// 5. BusinessDocument
export type BusinessDocumentType =
  | 'GST_CERTIFICATE'
  | 'PAN_CARD'
  | 'INCORPORATION_CERT'
  | 'UDYAM_CERT'
  | 'FINANCIAL_STATEMENT'
  | 'FACTORY_LICENSE'
  | 'POLLUTION_NOC'
  | 'OTHER';

export interface BusinessDocumentDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  uploadedBy: Types.ObjectId;
  documentType: BusinessDocumentType;
  fileName: string;
  storageKey: string;
  sha256Checksum: string;
  mimeType: string;
  sizeBytes: number;
  accessLevel: 'OWNER_ADMIN_ONLY' | 'INVESTOR_AUTHORIZED' | 'PUBLIC';
  status: 'UPLOADED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewerUserId?: Types.ObjectId;
  reviewerComment?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const businessDocumentSchema = new Schema<BusinessDocumentDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    documentType: {
      type: String,
      enum: [
        'GST_CERTIFICATE',
        'PAN_CARD',
        'INCORPORATION_CERT',
        'UDYAM_CERT',
        'FINANCIAL_STATEMENT',
        'FACTORY_LICENSE',
        'POLLUTION_NOC',
        'OTHER',
      ],
      required: true,
    },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    storageKey: { type: String, required: true, trim: true, maxlength: 400 },
    sha256Checksum: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    mimeType: { type: String, required: true, trim: true, maxlength: 100 },
    sizeBytes: { type: Number, required: true, min: 1, max: 50 * 1024 * 1024 },
    accessLevel: {
      type: String,
      enum: ['OWNER_ADMIN_ONLY', 'INVESTOR_AUTHORIZED', 'PUBLIC'],
      required: true,
      default: 'OWNER_ADMIN_ONLY',
    },
    status: {
      type: String,
      enum: ['UPLOADED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'],
      required: true,
      default: 'UPLOADED',
    },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewerComment: { type: String, trim: true, maxlength: 500 },
    reviewedAt: { type: Date },
  },
  { timestamps: true, collection: 'business_documents' },
);

businessDocumentSchema.index({ businessId: 1, documentType: 1, status: 1 });

export const BusinessDocumentModel =
  (mongoose.models.BusinessDocument as mongoose.Model<BusinessDocumentDoc> | undefined) ??
  mongoose.model<BusinessDocumentDoc>('BusinessDocument', businessDocumentSchema);

// 6. BusinessVerification
export type VerificationStatus =
  'DRAFT' | 'PENDING' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'VERIFIED' | 'REJECTED';

export interface BusinessVerificationDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  status: VerificationStatus;
  submittedAt?: Date;
  reviewerUserId?: Types.ObjectId;
  decisionReason?: string;
  reviewedAt?: Date;
  history: Array<{
    status: VerificationStatus;
    actorUserId: Types.ObjectId;
    reason?: string;
    timestamp: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const businessVerificationSchema = new Schema<BusinessVerificationDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['DRAFT', 'PENDING', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED'],
      required: true,
      default: 'DRAFT',
    },
    submittedAt: { type: Date },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    decisionReason: { type: String, trim: true, maxlength: 500 },
    reviewedAt: { type: Date },
    history: {
      type: [
        {
          status: {
            type: String,
            enum: ['DRAFT', 'PENDING', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED'],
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
  },
  { timestamps: true, collection: 'business_verifications' },
);

businessVerificationSchema.index({ status: 1, updatedAt: -1 });

export const BusinessVerificationModel =
  (mongoose.models.BusinessVerification as mongoose.Model<BusinessVerificationDoc> | undefined) ??
  mongoose.model<BusinessVerificationDoc>('BusinessVerification', businessVerificationSchema);

// 7. BusinessOwnership
export interface BusinessOwnershipDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  userId: Types.ObjectId;
  ownershipPercent: number;
  roleType: 'PRIMARY_OWNER' | 'CO_OWNER' | 'DIRECTOR' | 'PARTNER';
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const businessOwnershipSchema = new Schema<BusinessOwnershipDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    ownershipPercent: { type: Number, required: true, min: 0, max: 100 },
    roleType: {
      type: String,
      enum: ['PRIMARY_OWNER', 'CO_OWNER', 'DIRECTOR', 'PARTNER'],
      required: true,
      default: 'PRIMARY_OWNER',
    },
    isPrimary: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: 'business_ownerships' },
);

businessOwnershipSchema.index({ businessId: 1, userId: 1 }, { unique: true });

export const BusinessOwnershipModel =
  (mongoose.models.BusinessOwnership as mongoose.Model<BusinessOwnershipDoc> | undefined) ??
  mongoose.model<BusinessOwnershipDoc>('BusinessOwnership', businessOwnershipSchema);

// 8. BusinessTeamMember
export interface BusinessTeamMemberDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  userId: Types.ObjectId;
  designation: string;
  memberPermissions: string[];
  status: 'INVITED' | 'ACTIVE' | 'REVOKED';
  createdAt: Date;
  updatedAt: Date;
}

const businessTeamMemberSchema = new Schema<BusinessTeamMemberDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    designation: { type: String, required: true, trim: true, maxlength: 100 },
    memberPermissions: { type: [String], required: true, default: [] },
    status: {
      type: String,
      enum: ['INVITED', 'ACTIVE', 'REVOKED'],
      required: true,
      default: 'ACTIVE',
    },
  },
  { timestamps: true, collection: 'business_team_members' },
);

businessTeamMemberSchema.index({ businessId: 1, userId: 1 }, { unique: true });

export const BusinessTeamMemberModel =
  (mongoose.models.BusinessTeamMember as mongoose.Model<BusinessTeamMemberDoc> | undefined) ??
  mongoose.model<BusinessTeamMemberDoc>('BusinessTeamMember', businessTeamMemberSchema);
