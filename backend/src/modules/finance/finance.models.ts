import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { INDIAN_FY_REGEX } from '../../shared/indianFinance';

export const FINANCIAL_KINDS = ['SALE', 'INCOME', 'PURCHASE', 'EXPENSE'] as const;
export type FinancialKind = (typeof FINANCIAL_KINDS)[number];
export const PAYMENT_MODES = ['CASH', 'BANK', 'UPI', 'CHEQUE', 'CREDIT'] as const;

export interface FinancialRecordDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  kind: FinancialKind;
  category: string;
  counterparty?: string;
  description?: string;
  amountPaise: number;
  paidAmountPaise: number;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  paymentMode: (typeof PAYMENT_MODES)[number];
  bankReference?: string;
  occurredOn: Date;
  dueDate?: Date;
  financialYear: string;
  payments: Array<{
    amountPaise: number;
    paidOn: Date;
    mode: (typeof PAYMENT_MODES)[number];
    bankReference?: string;
    recordedBy: Types.ObjectId;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const safePaise = {
  validator: (v: number) => Number.isSafeInteger(v) && v >= 0,
  message: 'Amount must be a non-negative safe integer in paise',
};

const financialRecordSchema = new Schema<FinancialRecordDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: FINANCIAL_KINDS, required: true },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    counterparty: { type: String, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 500 },
    amountPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => Number.isSafeInteger(v) && v > 0,
        message: 'amountPaise must be a positive safe integer',
      },
    },
    paidAmountPaise: { type: Number, required: true, default: 0, validate: safePaise },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID'],
      required: true,
      default: 'UNPAID',
    },
    paymentMode: { type: String, enum: PAYMENT_MODES, required: true, default: 'BANK' },
    bankReference: { type: String, trim: true, maxlength: 80 },
    occurredOn: { type: Date, required: true },
    dueDate: { type: Date },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
    payments: {
      type: [
        {
          amountPaise: { type: Number, required: true, validate: safePaise },
          paidOn: { type: Date, required: true },
          mode: { type: String, enum: PAYMENT_MODES, required: true },
          bankReference: { type: String, trim: true, maxlength: 80 },
          recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'financial_records' },
);

financialRecordSchema.index({ businessId: 1, occurredOn: -1 });
financialRecordSchema.index({ businessId: 1, financialYear: 1, kind: 1 });
financialRecordSchema.index({ businessId: 1, paymentStatus: 1, dueDate: 1 });

export const FinancialRecordModel =
  (mongoose.models.FinancialRecord as mongoose.Model<FinancialRecordDoc> | undefined) ??
  mongoose.model<FinancialRecordDoc>('FinancialRecord', financialRecordSchema);

// Investor <-> owner enquiry thread (communication only; no funds movement)
export interface InvestorEnquiryMessageDoc extends Document {
  _id: Types.ObjectId;
  interestId: Types.ObjectId;
  businessId: Types.ObjectId;
  investorUserId: Types.ObjectId;
  senderUserId: Types.ObjectId;
  senderRole: 'BUSINESS_OWNER' | 'INVESTOR';
  body: string;
  createdAt: Date;
}

const investorEnquiryMessageSchema = new Schema<InvestorEnquiryMessageDoc>(
  {
    interestId: { type: Schema.Types.ObjectId, ref: 'InvestorBusinessInterest', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderRole: { type: String, enum: ['BUSINESS_OWNER', 'INVESTOR'], required: true },
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_enquiry_messages' },
);

investorEnquiryMessageSchema.index({ interestId: 1, createdAt: 1 });

export const InvestorEnquiryMessageModel =
  (mongoose.models.InvestorEnquiryMessage as
    mongoose.Model<InvestorEnquiryMessageDoc> | undefined) ??
  mongoose.model<InvestorEnquiryMessageDoc>('InvestorEnquiryMessage', investorEnquiryMessageSchema);
