import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  LIABILITY_STATUSES,
  LIABILITY_TYPES,
  LiabilityStatus,
  LiabilityType,
} from '../constants/financial.constants';

export interface BusinessLiabilityDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  liabilityCode: string;
  name: string;
  liabilityType: LiabilityType;
  lenderName: string;
  description?: string;
  principalAmount: Types.Decimal128;
  interestRateBps: number;
  startDate: Date;
  dueDate?: Date;
  currency: CurrencyCode;
  principalPaid: Types.Decimal128;
  interestPaid: Types.Decimal128;
  outstandingPrincipal: Types.Decimal128;
  status: LiabilityStatus;
  liabilityAccountId: Types.ObjectId;
  proceedsAccountId?: Types.ObjectId;
  originationLedgerTransactionId?: Types.ObjectId;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const businessLiabilitySchema = new Schema<BusinessLiabilityDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    liabilityCode: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    liabilityType: { type: String, enum: LIABILITY_TYPES, required: true },
    lenderName: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    principalAmount: { type: Schema.Types.Decimal128, required: true },
    interestRateBps: { type: Number, required: true, min: 0, max: 10000, default: 0 },
    startDate: { type: Date, required: true },
    dueDate: { type: Date },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    principalPaid: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    interestPaid: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    outstandingPrincipal: { type: Schema.Types.Decimal128, required: true },
    status: { type: String, enum: LIABILITY_STATUSES, required: true, default: 'active' },
    liabilityAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    proceedsAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    originationLedgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'business_liabilities',
    timestamps: true,
  }
);

businessLiabilitySchema.index({ businessId: 1, liabilityCode: 1 }, { unique: true });
businessLiabilitySchema.index({ businessId: 1, status: 1, dueDate: 1 });

export const BusinessLiabilityModel: Model<BusinessLiabilityDocument> =
  model<BusinessLiabilityDocument>('BusinessLiability', businessLiabilitySchema);
