import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import { PAYMENT_METHODS, PaymentMethod } from '../constants/financial.constants';

export interface SupplierPaymentDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  supplierId: Types.ObjectId;
  purchaseOrderId: Types.ObjectId;
  paymentDate: Date;
  amount: Types.Decimal128;
  currency: CurrencyCode;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  payableAccountId: Types.ObjectId;
  paymentAccountId: Types.ObjectId;
  ledgerTransactionId: Types.ObjectId;
  notes?: string;
  recordedBy: string;
  createdAt: Date;
}

const supplierPaymentSchema = new Schema<SupplierPaymentDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    purchaseOrderId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
    paymentDate: { type: Date, required: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    payableAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    paymentAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true },
    notes: { type: String, trim: true },
    recordedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'supplier_payments',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

supplierPaymentSchema.index({ businessId: 1, supplierId: 1, paymentDate: -1 });
supplierPaymentSchema.index({ businessId: 1, purchaseOrderId: 1 });
supplierPaymentSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
supplierPaymentSchema.index(
  { businessId: 1, referenceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { referenceNumber: { $type: 'string' } },
  }
);

export const SupplierPaymentModel: Model<SupplierPaymentDocument> =
  model<SupplierPaymentDocument>('SupplierPayment', supplierPaymentSchema);
