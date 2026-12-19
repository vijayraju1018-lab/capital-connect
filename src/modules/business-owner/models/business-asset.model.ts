import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  AssetCategory,
  AssetStatus,
  DEPRECIATION_METHODS,
  DepreciationMethod,
} from '../constants/financial.constants';

export interface AssetDisposalMeta {
  disposalDate?: Date;
  disposalProceeds?: Types.Decimal128;
  gainOrLoss?: Types.Decimal128;
  disposalLedgerTransactionId?: Types.ObjectId;
  reason?: string;
}

export interface BusinessAssetDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  assetCode: string;
  name: string;
  category: AssetCategory;
  description?: string;
  purchaseDate: Date;
  purchaseCost: Types.Decimal128;
  salvageValue: Types.Decimal128;
  usefulLifeMonths: number;
  depreciationMethod: DepreciationMethod;
  annualDepreciationRateBps?: number;
  accumulatedDepreciation: Types.Decimal128;
  currentBookValue: Types.Decimal128;
  currency: CurrencyCode;
  status: AssetStatus;
  assetAccountId: Types.ObjectId;
  fundingAccountId: Types.ObjectId;
  acquisitionLedgerTransactionId: Types.ObjectId;
  disposal?: AssetDisposalMeta;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const assetDisposalSubSchema = new Schema<AssetDisposalMeta>(
  {
    disposalDate: { type: Date },
    disposalProceeds: { type: Schema.Types.Decimal128 },
    gainOrLoss: { type: Schema.Types.Decimal128 },
    disposalLedgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    reason: { type: String, trim: true },
  },
  { _id: false }
);

const businessAssetSchema = new Schema<BusinessAssetDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    assetCode: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: ASSET_CATEGORIES, required: true },
    description: { type: String, trim: true },
    purchaseDate: { type: Date, required: true },
    purchaseCost: { type: Schema.Types.Decimal128, required: true },
    salvageValue: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    usefulLifeMonths: { type: Number, required: true, min: 1 },
    depreciationMethod: { type: String, enum: DEPRECIATION_METHODS, required: true },
    annualDepreciationRateBps: { type: Number, min: 1, max: 10000 },
    accumulatedDepreciation: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    currentBookValue: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    status: { type: String, enum: ASSET_STATUSES, required: true, default: 'active' },
    assetAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    fundingAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    acquisitionLedgerTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'LedgerTransaction',
      required: true,
    },
    disposal: { type: assetDisposalSubSchema },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'business_assets',
    timestamps: true,
  }
);

businessAssetSchema.index({ businessId: 1, assetCode: 1 }, { unique: true });
businessAssetSchema.index({ businessId: 1, status: 1, category: 1 });

export const BusinessAssetModel: Model<BusinessAssetDocument> = model<BusinessAssetDocument>(
  'BusinessAsset',
  businessAssetSchema
);
