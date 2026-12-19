import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  PAYMENT_METHODS,
  PaymentMethod,
  REVENUE_CATEGORIES,
  REVENUE_SOURCES,
  RevenueCategory,
  RevenueSource,
} from '../constants/financial.constants';

export interface RevenueRecordDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  source: RevenueSource;
  category: RevenueCategory;
  description: string;
  amount: Types.Decimal128;
  currency: CurrencyCode;
  revenueDate: Date;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  customerName?: string;
  debitAccountId: Types.ObjectId;
  revenueAccountId: Types.ObjectId;
  ledgerTransactionId: Types.ObjectId;
  status: 'posted' | 'reversed';
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const revenueRecordSchema = new Schema<RevenueRecordDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    source: { type: String, enum: REVENUE_SOURCES, required: true },
    category: { type: String, enum: REVENUE_CATEGORIES, required: true },
    description: { type: String, required: true, trim: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    revenueDate: { type: Date, required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    customerName: { type: String, trim: true },
    debitAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    revenueAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true },
    status: { type: String, enum: ['posted', 'reversed'], required: true, default: 'posted' },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'revenue_records',
    timestamps: true,
  }
);

revenueRecordSchema.index({ businessId: 1, revenueDate: -1 });
revenueRecordSchema.index({ businessId: 1, status: 1, revenueDate: -1 });
revenueRecordSchema.index({ businessId: 1, source: 1, category: 1 });
revenueRecordSchema.index(
  { businessId: 1, referenceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { referenceNumber: { $type: 'string' } },
  }
);
revenueRecordSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const RevenueRecordModel: Model<RevenueRecordDocument> = model<RevenueRecordDocument>(
  'RevenueRecord',
  revenueRecordSchema
);
