import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import { DEPRECIATION_METHODS, DepreciationMethod } from '../constants/financial.constants';

export interface AssetDepreciationRecordDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  assetId: Types.ObjectId;
  periodLabel: string;
  periodMonths: number;
  depreciationDate: Date;
  method: DepreciationMethod;
  openingBookValue: Types.Decimal128;
  depreciationAmount: Types.Decimal128;
  closingBookValue: Types.Decimal128;
  currency: CurrencyCode;
  ledgerTransactionId: Types.ObjectId;
  recordedBy: string;
  createdAt: Date;
}

const assetDepreciationSchema = new Schema<AssetDepreciationRecordDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'BusinessAsset', required: true },
    periodLabel: { type: String, required: true, trim: true },
    periodMonths: { type: Number, required: true, min: 1 },
    depreciationDate: { type: Date, required: true },
    method: { type: String, enum: DEPRECIATION_METHODS, required: true },
    openingBookValue: { type: Schema.Types.Decimal128, required: true },
    depreciationAmount: { type: Schema.Types.Decimal128, required: true },
    closingBookValue: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true },
    recordedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'asset_depreciation_records',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

assetDepreciationSchema.index({ businessId: 1, assetId: 1, periodLabel: 1 }, { unique: true });
assetDepreciationSchema.index({ businessId: 1, depreciationDate: -1 });

export const AssetDepreciationRecordModel: Model<AssetDepreciationRecordDocument> =
  model<AssetDepreciationRecordDocument>('AssetDepreciationRecord', assetDepreciationSchema);
