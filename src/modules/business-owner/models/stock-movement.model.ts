import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  STOCK_MOVEMENT_TYPES,
  StockMovementType,
} from '../constants/industrial.constants';

export interface StockMovementDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  itemId: Types.ObjectId;
  movementType: StockMovementType;
  movementDate: Date;
  quantity: Types.Decimal128;
  unitCost: Types.Decimal128;
  totalCost: Types.Decimal128;
  currency: CurrencyCode;
  availableBefore: Types.Decimal128;
  availableAfter: Types.Decimal128;
  reservedAfter: Types.Decimal128;
  damagedAfter: Types.Decimal128;
  weightedAvgUnitCostBefore: Types.Decimal128;
  weightedAvgUnitCostAfter: Types.Decimal128;
  totalValueAfter: Types.Decimal128;
  reason: string;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  idempotencyKey?: string;
  ledgerTransactionId?: Types.ObjectId;
  recordedBy: string;
  createdAt: Date;
}

const stockMovementSchema = new Schema<StockMovementDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    movementType: { type: String, enum: STOCK_MOVEMENT_TYPES, required: true },
    movementDate: { type: Date, required: true },
    quantity: { type: Schema.Types.Decimal128, required: true },
    unitCost: { type: Schema.Types.Decimal128, required: true },
    totalCost: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    availableBefore: { type: Schema.Types.Decimal128, required: true },
    availableAfter: { type: Schema.Types.Decimal128, required: true },
    reservedAfter: { type: Schema.Types.Decimal128, required: true },
    damagedAfter: { type: Schema.Types.Decimal128, required: true },
    weightedAvgUnitCostBefore: { type: Schema.Types.Decimal128, required: true },
    weightedAvgUnitCostAfter: { type: Schema.Types.Decimal128, required: true },
    totalValueAfter: { type: Schema.Types.Decimal128, required: true },
    reason: { type: String, required: true, trim: true },
    referenceType: { type: String, trim: true },
    referenceId: { type: String, trim: true },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    recordedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'stock_movements',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

stockMovementSchema.index({ businessId: 1, itemId: 1, movementDate: -1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, movementType: 1, movementDate: -1 });
stockMovementSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const StockMovementModel: Model<StockMovementDocument> = model<StockMovementDocument>(
  'StockMovement',
  stockMovementSchema
);
