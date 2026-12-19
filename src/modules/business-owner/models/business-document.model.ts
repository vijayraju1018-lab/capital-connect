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

export interface BusinessUploadedDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  documentType: DocumentType;
  title: string;
  description?: string;
  fileMetadata: DocumentFileMetadata;
  verificationStatus: DocumentVerificationStatus;
  verification: DocumentVerificationMeta;
  investorDisclosure: InvestorDocumentDisclosure;
  version: number;
  uploadedBy: string;
  isActive: boolean;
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
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    documentType: { type: String, enum: DOCUMENT_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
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
    version: { type: Number, required: true, default: 1, min: 1 },
    uploadedBy: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  {
    collection: 'business_documents',
    timestamps: true,
  }
);

businessDocumentSchema.index({ businessId: 1, documentType: 1, isActive: 1 });
businessDocumentSchema.index({ ownerId: 1, businessId: 1, isActive: 1 });
businessDocumentSchema.index({ businessId: 1, verificationStatus: 1 });

export const BusinessDocumentRecordModel: Model<BusinessUploadedDocument> =
  (mongoose.models.BusinessDocument as Model<BusinessUploadedDocument> | undefined) ??
  model<BusinessUploadedDocument>('BusinessDocument', businessDocumentSchema);
