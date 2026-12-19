import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { ROLES, type Role } from '../rbac/permissions';

export const AGREEMENT_CATEGORIES = [
  'TERMS_AND_CONDITIONS',
  'PRIVACY_POLICY',
  'COOKIE_POLICY',
  'BUSINESS_OWNER_AGREEMENT',
  'INVESTOR_AGREEMENT',
  'CUSTOMER_TERMS',
  'KYC_CONSENT',
  'FINANCIAL_DISCLOSURE_CONSENT',
  'RISK_DISCLOSURE',
  'NDA',
  'ELECTRONIC_COMMUNICATION_CONSENT',
  'E_SIGNATURE_CONSENT',
] as const;

export type AgreementCategory = (typeof AGREEMENT_CATEGORIES)[number];

// 1. AgreementTemplate
export interface AgreementTemplateDoc extends Document {
  _id: Types.ObjectId;
  code: string;
  category: AgreementCategory;
  title: string;
  applicableRoles: Role[];
  isMandatory: boolean;
  revocable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const agreementTemplateSchema = new Schema<AgreementTemplateDoc>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 80,
    },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    applicableRoles: { type: [String], enum: ROLES, required: true },
    isMandatory: { type: Boolean, required: true, default: true },
    revocable: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: 'agreement_templates' },
);

export const AgreementTemplateModel =
  (mongoose.models.AgreementTemplate as mongoose.Model<AgreementTemplateDoc> | undefined) ??
  mongoose.model<AgreementTemplateDoc>('AgreementTemplate', agreementTemplateSchema);

// 2. AgreementVersion
export interface AgreementVersionDoc extends Document {
  _id: Types.ObjectId;
  templateId: Types.ObjectId;
  category: AgreementCategory;
  versionNumber: string;
  effectiveDate: Date;
  contentMarkdown: string;
  contentSha256: string;
  isActive: boolean;
  publishedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const agreementVersionSchema = new Schema<AgreementVersionDoc>(
  {
    templateId: { type: Schema.Types.ObjectId, ref: 'AgreementTemplate', required: true },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    versionNumber: { type: String, required: true, trim: true, maxlength: 32 },
    effectiveDate: { type: Date, required: true },
    contentMarkdown: { type: String, required: true, minlength: 10 },
    contentSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    isActive: { type: Boolean, required: true, default: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'agreement_versions' },
);

agreementVersionSchema.index({ templateId: 1, versionNumber: 1 }, { unique: true });
agreementVersionSchema.index({ category: 1, isActive: 1, effectiveDate: -1 });

export const AgreementVersionModel =
  (mongoose.models.AgreementVersion as mongoose.Model<AgreementVersionDoc> | undefined) ??
  mongoose.model<AgreementVersionDoc>('AgreementVersion', agreementVersionSchema);

// 3. UserAgreement
export interface UserAgreementDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  userRole: Role;
  templateId: Types.ObjectId;
  agreementVersionId: Types.ObjectId;
  category: AgreementCategory;
  versionNumber: string;
  status: 'ACCEPTED' | 'REVOKED' | 'SUPERSEDED';
  acceptedAt: Date;
  revokedAt?: Date;
  revocationReason?: string;
  evidence: {
    ipAddress?: string;
    userAgent?: string;
    contentSha256: string;
    requestId?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const userAgreementSchema = new Schema<UserAgreementDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userRole: { type: String, enum: ROLES, required: true },
    templateId: { type: Schema.Types.ObjectId, ref: 'AgreementTemplate', required: true },
    agreementVersionId: { type: Schema.Types.ObjectId, ref: 'AgreementVersion', required: true },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    versionNumber: { type: String, required: true, maxlength: 32 },
    status: {
      type: String,
      enum: ['ACCEPTED', 'REVOKED', 'SUPERSEDED'],
      required: true,
      default: 'ACCEPTED',
    },
    acceptedAt: { type: Date, required: true, default: () => new Date() },
    revokedAt: { type: Date },
    revocationReason: { type: String, trim: true, maxlength: 500 },
    evidence: {
      ipAddress: { type: String, maxlength: 64 },
      userAgent: { type: String, maxlength: 512 },
      contentSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
      requestId: { type: String, maxlength: 128 },
    },
  },
  { timestamps: true, collection: 'user_agreements' },
);

userAgreementSchema.index({ userId: 1, agreementVersionId: 1 }, { unique: true });
userAgreementSchema.index({ userId: 1, category: 1, status: 1 });

export const UserAgreementModel =
  (mongoose.models.UserAgreement as mongoose.Model<UserAgreementDoc> | undefined) ??
  mongoose.model<UserAgreementDoc>('UserAgreement', userAgreementSchema);

// 4. ConsentRecord (Append-only ledger of consent grants & revocations)
export interface ConsentRecordDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  userRole: Role;
  agreementVersionId: Types.ObjectId;
  category: AgreementCategory;
  purpose: string;
  granted: boolean;
  recordedAt: Date;
  revocationReason?: string;
  evidence: {
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  };
}

const consentRecordSchema = new Schema<ConsentRecordDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userRole: { type: String, enum: ROLES, required: true },
    agreementVersionId: { type: Schema.Types.ObjectId, ref: 'AgreementVersion', required: true },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    purpose: { type: String, required: true, trim: true, maxlength: 200 },
    granted: { type: Boolean, required: true },
    recordedAt: { type: Date, required: true, default: () => new Date() },
    revocationReason: { type: String, trim: true, maxlength: 500 },
    evidence: {
      ipAddress: { type: String, maxlength: 64 },
      userAgent: { type: String, maxlength: 512 },
      requestId: { type: String, maxlength: 128 },
    },
  },
  { timestamps: false, collection: 'consent_records' },
);

consentRecordSchema.index({ userId: 1, category: 1, recordedAt: -1 });

export const ConsentRecordModel =
  (mongoose.models.ConsentRecord as mongoose.Model<ConsentRecordDoc> | undefined) ??
  mongoose.model<ConsentRecordDoc>('ConsentRecord', consentRecordSchema);
