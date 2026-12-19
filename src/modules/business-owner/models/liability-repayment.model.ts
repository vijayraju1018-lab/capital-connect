import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import { PAYMENT_METHODS, PaymentMethod } from '../constants/financial.constants';

export interface LiabilityRepaymentDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  liabilityId: Types.ObjectId;
  paymentDate: Date;
  principalAmount: Types.Decimal128;
  interestAmount: Types.Decimal128;
  totalAmount: Types.Decimal128;
  outstandingAfter: Types.Decimal128;
  currency: CurrencyCode;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  ledgerTransactionId: Types.ObjectId;
  notes?: string;
  recordedBy: string;
  createdAt: Date;
}

const liabilityRepaymentSchema = new Schema<LiabilityRepaymentDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    liabilityId: { type: Schema.Types.ObjectId, ref: 'BusinessLiability', required: true },
    paymentDate: { type: Date, required: true },
    principalAmount: { type: Schema.Types.Decimal128, required: true },
    interestAmount: { type: Schema.Types.Decimal128, required: true },
    totalAmount: { type: Schema.Types.Decimal128, required: true },
    outstandingAfter: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true },
    notes: { type: String, trim: true },
    recordedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'liability_repayments',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

liabilityRepaymentSchema.index({ businessId: 1, liabilityId: 1, paymentDate: -1 });
liabilityRepaymentSchema.index(
  { businessId: 1, liabilityId: 1, referenceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { referenceNumber: { $type: 'string' } },
  }
);
liabilityRepaymentSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const LiabilityRepaymentModel: Model<LiabilityRepaymentDocument> =
  model<LiabilityRepaymentDocument>('LiabilityRepayment', liabilityRepaymentSchema);
