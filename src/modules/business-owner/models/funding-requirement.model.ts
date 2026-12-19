import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  FUNDING_REQUIREMENT_STATUSES,
  FundingRequirementStatus,
} from '../constants/funding.constants';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';

export interface FundingStatusHistoryEntry {
  fromStatus: FundingRequirementStatus | null;
  toStatus: FundingRequirementStatus;
  changedBy: string;
  changedAt: Date;
  note?: string;
}

export interface FundingRequirementDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  fundingAmount: Types.Decimal128;
  currency: CurrencyCode;
  purpose: string;
  intendedUse: string;
  supportingBusinessInformation?: string;
  status: FundingRequirementStatus;
  statusHistory: FundingStatusHistoryEntry[];
  submittedAt?: Date;
  openedAt?: Date;
  closedAt?: Date;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const fundingRequirementSchema = new Schema<FundingRequirementDocument>(
  {
    businessId: {
      type: Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    ownerId: { type: String, required: true, trim: true, index: true },
    fundingAmount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    purpose: { type: String, required: true, trim: true, maxlength: 1000 },
    intendedUse: { type: String, required: true, trim: true, maxlength: 2000 },
    supportingBusinessInformation: { type: String, trim: true, maxlength: 4000 },
    status: {
      type: String,
      enum: FUNDING_REQUIREMENT_STATUSES,
      required: true,
      default: 'DRAFT',
      index: true,
    },
    statusHistory: {
      type: [
        {
          fromStatus: {
            type: String,
            enum: [...FUNDING_REQUIREMENT_STATUSES, null],
            default: null,
          },
          toStatus: { type: String, enum: FUNDING_REQUIREMENT_STATUSES, required: true },
          changedBy: { type: String, required: true, trim: true },
          changedAt: { type: Date, required: true },
          note: { type: String, trim: true, maxlength: 1000 },
        },
      ],
      default: [],
    },
    submittedAt: { type: Date },
    openedAt: { type: Date },
    closedAt: { type: Date },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  { collection: 'funding_requirements', timestamps: true }
);

fundingRequirementSchema.index({ businessId: 1, createdAt: -1 });
fundingRequirementSchema.index({ businessId: 1, status: 1, openedAt: -1 });
fundingRequirementSchema.index({ businessId: 1, ownerId: 1, createdAt: -1 });

export const FundingRequirementModel: Model<FundingRequirementDocument> =
  model<FundingRequirementDocument>('FundingRequirement', fundingRequirementSchema);
