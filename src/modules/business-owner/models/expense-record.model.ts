import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_STATUSES,
  ExpenseCategory,
  ExpensePaymentStatus,
  PAYMENT_METHODS,
  PaymentMethod,
  RECURRENCE_FREQUENCIES,
  RecurrenceFrequency,
} from '../constants/financial.constants';

export interface ExpenseRecordDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  category: ExpenseCategory;
  vendorName: string;
  description: string;
  amount: Types.Decimal128;
  currency: CurrencyCode;
  expenseDate: Date;
  dueDate?: Date;
  paidDate?: Date;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  paymentStatus: ExpensePaymentStatus;
  isRecurring: boolean;
  recurrenceFrequency?: RecurrenceFrequency;
  nextDueDate?: Date;
  expenseAccountId: Types.ObjectId;
  payableAccountId?: Types.ObjectId;
  paymentAccountId?: Types.ObjectId;
  accrualLedgerTransactionId?: Types.ObjectId;
  paymentLedgerTransactionId?: Types.ObjectId;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const expenseRecordSchema = new Schema<ExpenseRecordDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    vendorName: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    expenseDate: { type: Date, required: true },
    dueDate: { type: Date },
    paidDate: { type: Date },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    paymentStatus: {
      type: String,
      enum: EXPENSE_PAYMENT_STATUSES,
      required: true,
      default: 'pending',
    },
    isRecurring: { type: Boolean, required: true, default: false },
    recurrenceFrequency: { type: String, enum: RECURRENCE_FREQUENCIES },
    nextDueDate: { type: Date },
    expenseAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    payableAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    paymentAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    accrualLedgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    paymentLedgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'expense_records',
    timestamps: true,
  }
);

expenseRecordSchema.index({ businessId: 1, expenseDate: -1 });
expenseRecordSchema.index({ businessId: 1, status: 1, expenseDate: -1 });
expenseRecordSchema.index({ businessId: 1, paymentStatus: 1, dueDate: 1 });
expenseRecordSchema.index({ businessId: 1, category: 1 });
expenseRecordSchema.index(
  { businessId: 1, referenceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { referenceNumber: { $type: 'string' } },
  }
);
expenseRecordSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const ExpenseRecordModel: Model<ExpenseRecordDocument> = model<ExpenseRecordDocument>(
  'ExpenseRecord',
  expenseRecordSchema
);
