import mongoose, { Document, Model, Schema, Types, model } from 'mongoose';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  AllowedDocumentMimeType,
  DOCUMENT_TYPES,
  DOCUMENT_VERIFICATION_STATUSES,
  DocumentType,
  DocumentVerificationStatus,
} from '../constants/business.constants';

export interface DocumentFileMetadata {
  originalFileName: string;
  storedFileName: string;
  storageKey: string;
  storageProvider: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256Checksum: string;
}

export interface DocumentVerificationMeta {
  reviewedBy?: string;
  reviewedAt?: Date;
  remarks?: string;
}

export interface InvestorDocumentDisclosure {
  approved: boolean;
  approvedAt?: Date;
  approvedBy?: string;
}

export const DOCUMENT_SCOPES = ['BUSINESS', 'DEAL'] as const;
export type DocumentScope = (typeof DOCUMENT_SCOPES)[number];

export const DOCUMENT_ACCESS_CLASSIFICATIONS = [
  'OWNER_PRIVATE',
  'INVESTOR_DISCLOSED',
  'DEAL_PARTICIPANTS',
  'ADMIN_CONFIDENTIAL',
  'PUBLIC_APPROVED',
] as const;
export type DocumentAccessClassification = (typeof DOCUMENT_ACCESS_CLASSIFICATIONS)[number];

export interface BusinessUploadedDocument extends Document {
  logicalDocumentId?: string;
  documentScope: DocumentScope;
  businessId: Types.ObjectId;
  dealId?: Types.ObjectId;
  ownerId: string;
  documentType: DocumentType;
  title: string;
  description?: string;
  changeSummary?: string;
  fileMetadata: DocumentFileMetadata;
  verificationStatus: DocumentVerificationStatus;
  verification: DocumentVerificationMeta;
  investorDisclosure: InvestorDocumentDisclosure;
  accessClassification: DocumentAccessClassification;
  version: number;
  uploadedBy: string;
  isActive: boolean;
  archivedAt?: Date;
  archivedBy?: string;
  archiveReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const fileMetadataSchema = new Schema<DocumentFileMetadata>(
  {
    originalFileName: { type: String, required: true, trim: true },
    storedFileName: { type: String, required: true, trim: true },
    storageKey: { type: String, required: true, trim: true },
    storageProvider: { type: String, required: true, trim: true },
    mimeType: { type: String, enum: ALLOWED_DOCUMENT_MIME_TYPES, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256Checksum: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const documentVerificationSchema = new Schema<DocumentVerificationMeta>(
  {
    reviewedBy: { type: String, trim: true },
    reviewedAt: { type: Date },
    remarks: { type: String, trim: true },
  },
  { _id: false }
);

const investorDocumentDisclosureSchema = new Schema<InvestorDocumentDisclosure>(
  {
    approved: { type: Boolean, default: false, required: true },
    approvedAt: { type: Date },
    approvedBy: { type: String, trim: true },
  },
  { _id: false }
);

const businessDocumentSchema = new Schema<BusinessUploadedDocument>(
  {
    logicalDocumentId: { type: String, trim: true },
    documentScope: {
      type: String,
      enum: DOCUMENT_SCOPES,
      default: 'BUSINESS',
      required: true,
    },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    dealId: { type: Schema.Types.ObjectId, ref: 'Deal' },
    ownerId: { type: String, required: true, trim: true },
    documentType: { type: String, enum: DOCUMENT_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    changeSummary: { type: String, trim: true, maxlength: 500 },
    fileMetadata: { type: fileMetadataSchema, required: true },
    verificationStatus: {
      type: String,
      enum: DOCUMENT_VERIFICATION_STATUSES,
      default: 'pending',
      required: true,
    },
    verification: { type: documentVerificationSchema, default: () => ({}) },
    investorDisclosure: {
      type: investorDocumentDisclosureSchema,
      default: () => ({}),
    },
    accessClassification: {
      type: String,
      enum: DOCUMENT_ACCESS_CLASSIFICATIONS,
      default: 'OWNER_PRIVATE',
      required: true,
    },
    version: { type: Number, required: true, default: 1, min: 1 },
    uploadedBy: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true, required: true },
    archivedAt: { type: Date },
    archivedBy: { type: String, trim: true },
    archiveReason: { type: String, trim: true, maxlength: 500 },
  },
  {
    collection: 'business_documents',
    timestamps: true,
  }
);

businessDocumentSchema.index({ businessId: 1, documentType: 1, isActive: 1 });
businessDocumentSchema.index({ ownerId: 1, businessId: 1, isActive: 1 });
businessDocumentSchema.index({ businessId: 1, verificationStatus: 1 });
businessDocumentSchema.index(
  { logicalDocumentId: 1, version: 1 },
  {
    unique: true,
    partialFilterExpression: { logicalDocumentId: { $type: 'string' } },
  }
);
businessDocumentSchema.index({ dealId: 1, isActive: 1, createdAt: -1 });
businessDocumentSchema.index({ 'fileMetadata.sha256Checksum': 1, businessId: 1 });

export const BusinessDocumentRecordModel: Model<BusinessUploadedDocument> =
  (mongoose.models.BusinessDocument as Model<BusinessUploadedDocument> | undefined) ??
  model<BusinessUploadedDocument>('BusinessDocument', businessDocumentSchema);
