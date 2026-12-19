import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';

export const FINANCIAL_PERIOD_STATUSES = ['open', 'closed'] as const;

export type FinancialPeriodStatus = (typeof FINANCIAL_PERIOD_STATUSES)[number];

export interface FinancialPeriodClosingSnapshot {
  currency: CurrencyCode;
  trialBalanceBalanced: boolean;
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  netProfit: string;
  closingCashBalance: string;
  capturedAt: Date;
}

export interface FinancialPeriodDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  financialYear: string;
  startDate: Date;
  endDate: Date;
  status: FinancialPeriodStatus;
  closedAt?: Date;
  closedBy?: string;
  closingNotes?: string;
  reopenedAt?: Date;
  reopenedBy?: string;
  reopenReason?: string;
  closingSnapshot?: FinancialPeriodClosingSnapshot;
  createdAt: Date;
  updatedAt: Date;
}

const closingSnapshotSchema = new Schema<FinancialPeriodClosingSnapshot>(
  {
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true },
    trialBalanceBalanced: { type: Boolean, required: true },
    totalAssets: { type: String, required: true },
    totalLiabilities: { type: String, required: true },
    totalEquity: { type: String, required: true },
    netProfit: { type: String, required: true },
    closingCashBalance: { type: String, required: true },
    capturedAt: { type: Date, required: true },
  },
  { _id: false }
);

const financialPeriodSchema = new Schema<FinancialPeriodDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    financialYear: { type: String, required: true, trim: true, uppercase: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: {
      type: String,
      enum: FINANCIAL_PERIOD_STATUSES,
      required: true,
      default: 'open',
    },
    closedAt: { type: Date },
    closedBy: { type: String, trim: true },
    closingNotes: { type: String, trim: true },
    reopenedAt: { type: Date },
    reopenedBy: { type: String, trim: true },
    reopenReason: { type: String, trim: true },
    closingSnapshot: { type: closingSnapshotSchema },
  },
  {
    collection: 'financial_periods',
    timestamps: true,
  }
);

financialPeriodSchema.index({ businessId: 1, financialYear: 1 }, { unique: true });

export const FinancialPeriodModel: Model<FinancialPeriodDocument> =
  model<FinancialPeriodDocument>('FinancialPeriod', financialPeriodSchema);
