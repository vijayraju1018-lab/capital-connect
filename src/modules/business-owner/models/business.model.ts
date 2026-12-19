import mongoose, { Document, Model, Schema, model } from 'mongoose';
import {
  BUSINESS_CATEGORIES,
  BUSINESS_TYPES,
  BusinessCategory,
  BusinessType,
  OWNERSHIP_STRUCTURES,
  OwnershipStructure,
  VERIFICATION_STATUSES,
  VerificationStatus,
} from '../constants/business.constants';

export interface BusinessAddress {
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  country: string;
}

export interface BusinessContact {
  email: string;
  phone: string;
  alternatePhone?: string;
  website?: string;
}

export interface BusinessIdentifiers {
  gstin?: string;
  cin?: string;
  llpin?: string;
  udyamNumber?: string;
  pan?: string;
  otherRegistrationNumber?: string;
}

export interface BusinessVerificationMeta {
  submittedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: string;
  rejectionReason?: string;
  resubmissionNotes?: string;
  requiredActions: string[];
}

export interface BusinessInvestorDisclosure {
  profileDiscoverable: boolean;
  financialSummaryEnabled: boolean;
}

export type BusinessVisibilityTier = 'OWNER_PRIVATE' | 'INVESTOR_DISCLOSED' | 'PUBLIC';
export type BusinessLifecycleStatus =
  | 'DRAFT'
  | 'PENDING_VERIFICATION'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'ARCHIVED';

export interface BusinessDocumentModel extends Document {
  ownerId: string;
  businessName: string;
  normalizedBusinessName: string;
  slug?: string;
  description: string;
  businessType: BusinessType;
  industry: string;
  category: BusinessCategory;
  ownershipStructure: OwnershipStructure;
  address: BusinessAddress;
  contact: BusinessContact;
  identifiers: BusinessIdentifiers;
  verificationStatus: VerificationStatus;
  verification: BusinessVerificationMeta;
  investorDisclosure: BusinessInvestorDisclosure;
  visibilityTier: BusinessVisibilityTier;
  lifecycleStatus: BusinessLifecycleStatus;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const addressSubSchema = new Schema<BusinessAddress>(
  {
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    landmark: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pinCode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: 'India' },
  },
  { _id: false }
);

const contactSubSchema = new Schema<BusinessContact>(
  {
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, required: true, trim: true },
    alternatePhone: { type: String, trim: true },
    website: { type: String, trim: true },
  },
  { _id: false }
);

const identifiersSubSchema = new Schema<BusinessIdentifiers>(
  {
    gstin: { type: String, trim: true, uppercase: true },
    cin: { type: String, trim: true, uppercase: true },
    llpin: { type: String, trim: true, uppercase: true },
    udyamNumber: { type: String, trim: true, uppercase: true },
    pan: { type: String, trim: true, uppercase: true },
    otherRegistrationNumber: { type: String, trim: true },
  },
  { _id: false }
);

const verificationMetaSubSchema = new Schema<BusinessVerificationMeta>(
  {
    submittedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: String, trim: true },
    rejectionReason: { type: String, trim: true },
    resubmissionNotes: { type: String, trim: true },
    requiredActions: { type: [String], default: [] },
  },
  { _id: false }
);

const investorDisclosureSchema = new Schema<BusinessInvestorDisclosure>(
  {
    profileDiscoverable: { type: Boolean, default: false, required: true },
    financialSummaryEnabled: { type: Boolean, default: false, required: true },
  },
  { _id: false }
);

const businessSchema = new Schema<BusinessDocumentModel>(
  {
    ownerId: { type: String, required: true, trim: true, index: true },
    businessName: { type: String, required: true, trim: true },
    normalizedBusinessName: { type: String, required: true, trim: true, lowercase: true },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9-]+$/,
      maxlength: 120,
    },
    description: { type: String, required: true, trim: true },
    businessType: { type: String, enum: BUSINESS_TYPES, required: true },
    industry: { type: String, required: true, trim: true },
    category: { type: String, enum: BUSINESS_CATEGORIES, required: true },
    ownershipStructure: { type: String, enum: OWNERSHIP_STRUCTURES, required: true },
    address: { type: addressSubSchema, required: true },
    contact: { type: contactSubSchema, required: true },
    identifiers: { type: identifiersSubSchema, default: () => ({}) },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: 'draft',
      required: true,
    },
    verification: {
      type: verificationMetaSubSchema,
      default: () => ({ requiredActions: [] }),
    },
    investorDisclosure: {
      type: investorDisclosureSchema,
      default: () => ({}),
    },
    visibilityTier: {
      type: String,
      enum: ['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC'],
      default: 'OWNER_PRIVATE',
      required: true,
    },
    lifecycleStatus: {
      type: String,
      enum: ['DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
    isActive: { type: Boolean, default: true, required: true },
  },
  {
    collection: 'businesses',
    timestamps: true,
  }
);

businessSchema.pre('validate', function normalizeFields() {
  if (this.businessName) {
    this.normalizedBusinessName = this.businessName.trim().toLowerCase().replace(/\s+/g, ' ');
  }
});

businessSchema.index(
  { ownerId: 1, normalizedBusinessName: 1, 'address.pinCode': 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
businessSchema.index({ 'identifiers.gstin': 1 }, { unique: true, sparse: true });
businessSchema.index({ 'identifiers.cin': 1 }, { unique: true, sparse: true });
businessSchema.index({ 'identifiers.llpin': 1 }, { unique: true, sparse: true });
businessSchema.index({ 'identifiers.udyamNumber': 1 }, { unique: true, sparse: true });
businessSchema.index({ 'identifiers.pan': 1 }, { unique: true, sparse: true });
businessSchema.index({ ownerId: 1, verificationStatus: 1 });
businessSchema.index({ category: 1, verificationStatus: 1 });
businessSchema.index({ slug: 1 }, { unique: true, sparse: true });
businessSchema.index({ visibilityTier: 1, lifecycleStatus: 1 });

export const BusinessModel: Model<BusinessDocumentModel> =
  (mongoose.models.Business as Model<BusinessDocumentModel> | undefined) ??
  model<BusinessDocumentModel>('Business', businessSchema);
