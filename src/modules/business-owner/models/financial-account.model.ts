import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  ACCOUNT_NORMAL_BALANCE,
  ACCOUNT_SIDES,
  ACCOUNT_SUB_TYPES,
  ACCOUNT_TYPES,
  AccountSide,
  AccountSubType,
  AccountType,
} from '../constants/financial.constants';

export interface FinancialAccountDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  accountCode: string;
  name: string;
  accountType: AccountType;
  normalBalance: AccountSide;
  subType: AccountSubType;
  currency: CurrencyCode;
  isCashEquivalent: boolean;
  description?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const financialAccountSchema = new Schema<FinancialAccountDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    accountCode: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
    normalBalance: { type: String, enum: ACCOUNT_SIDES, required: true },
    subType: { type: String, enum: ACCOUNT_SUB_TYPES, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    isCashEquivalent: { type: Boolean, required: true, default: false },
    description: { type: String, trim: true },
    isActive: { type: Boolean, required: true, default: true },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'financial_accounts',
    timestamps: true,
  }
);

financialAccountSchema.pre('validate', function syncNormalBalance() {
  if (this.accountType) {
    this.normalBalance = ACCOUNT_NORMAL_BALANCE[this.accountType];
  }
});

financialAccountSchema.index({ businessId: 1, accountCode: 1 }, { unique: true });
financialAccountSchema.index({ businessId: 1, accountType: 1, isActive: 1 });
financialAccountSchema.index({ ownerId: 1, businessId: 1 });

export const FinancialAccountModel: Model<FinancialAccountDocument> =
  model<FinancialAccountDocument>('FinancialAccount', financialAccountSchema);
