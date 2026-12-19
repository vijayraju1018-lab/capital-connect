import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  PDF_REPORT_TYPES,
  PdfReportType,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  ReportCategory,
  ReportStatus,
} from '../constants/phase10-reports-notifications.constants';

export interface GeneratedReportParameters {
  financialYear?: string;
  quarter?: string;
  month?: string;
  fromDate?: Date;
  toDate?: Date;
  currency: CurrencyCode;
  upcomingDays?: number;
}

export interface GeneratedReportDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  requestedBy: string;
  reportType: PdfReportType;
  reportCategory: ReportCategory;
  title: string;
  status: ReportStatus;
  parameters: GeneratedReportParameters;
  fileName: string;
  mimeType: 'application/pdf';
  pageCount?: number;
  sizeBytes?: number;
  sha256Checksum?: string;
  storageKey?: string;
  storageProvider?: string;
  failureReason?: string;
  generatedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const generatedReportSchema = new Schema<GeneratedReportDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    requestedBy: { type: String, required: true, trim: true },
    reportType: { type: String, enum: PDF_REPORT_TYPES, required: true },
    reportCategory: { type: String, enum: REPORT_CATEGORIES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    status: { type: String, enum: REPORT_STATUSES, default: 'pending', required: true },
    parameters: {
      financialYear: { type: String, trim: true },
      quarter: { type: String, trim: true },
      month: { type: String, trim: true },
      fromDate: { type: Date },
      toDate: { type: Date },
      currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
      upcomingDays: { type: Number },
    },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, enum: ['application/pdf'], default: 'application/pdf', required: true },
    pageCount: { type: Number },
    sizeBytes: { type: Number },
    sha256Checksum: { type: String, trim: true },
    storageKey: { type: String, trim: true },
    storageProvider: { type: String, trim: true },
    failureReason: { type: String, trim: true, maxlength: 500 },
    generatedAt: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'generated_reports',
    timestamps: true,
  }
);

generatedReportSchema.index({ businessId: 1, createdAt: -1 });
generatedReportSchema.index({ businessId: 1, reportType: 1, createdAt: -1 });
generatedReportSchema.index({ status: 1, expiresAt: 1 });

export const GeneratedReportModel: Model<GeneratedReportDocument> =
  model<GeneratedReportDocument>('GeneratedReport', generatedReportSchema);
