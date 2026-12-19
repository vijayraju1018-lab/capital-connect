import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_ITEM_STATUSES,
  INVENTORY_ITEM_TYPES,
  INVENTORY_VALUATION_METHODS,
  InventoryCategory,
  InventoryItemStatus,
  InventoryItemType,
  InventoryValuationMethod,
  UNITS_OF_MEASURE,
  UnitOfMeasure,
} from '../constants/industrial.constants';

export interface InventoryItemDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  itemCode: string;
  name: string;
  description?: string;
  itemType: InventoryItemType;
  category: InventoryCategory;
  unitOfMeasure: UnitOfMeasure;
  specifications?: Record<string, string>;
  availableQuantity: Types.Decimal128;
  reservedQuantity: Types.Decimal128;
  damagedQuantity: Types.Decimal128;
  minimumStockQuantity: Types.Decimal128;
  allowNegativeStock: boolean;
  valuationMethod: InventoryValuationMethod;
  currency: CurrencyCode;
  weightedAverageUnitCost: Types.Decimal128;
  totalInventoryValue: Types.Decimal128;
  status: InventoryItemStatus;
  inventoryAccountId?: Types.ObjectId;
  version: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const inventoryItemSchema = new Schema<InventoryItemDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    itemCode: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    itemType: { type: String, enum: INVENTORY_ITEM_TYPES, required: true },
    category: { type: String, enum: INVENTORY_CATEGORIES, required: true },
    unitOfMeasure: { type: String, enum: UNITS_OF_MEASURE, required: true },
    specifications: { type: Map, of: String },
    availableQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    reservedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    damagedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    minimumStockQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    allowNegativeStock: { type: Boolean, required: true, default: false },
    valuationMethod: {
      type: String,
      enum: INVENTORY_VALUATION_METHODS,
      required: true,
      default: 'weighted_average',
    },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    weightedAverageUnitCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalInventoryValue: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    status: {
      type: String,
      enum: INVENTORY_ITEM_STATUSES,
      required: true,
      default: 'active',
    },
    inventoryAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    version: { type: Number, required: true, default: 0 },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'inventory_items',
    timestamps: true,
  }
);

inventoryItemSchema.index({ businessId: 1, itemCode: 1 }, { unique: true });
inventoryItemSchema.index({ businessId: 1, itemType: 1, status: 1 });
inventoryItemSchema.index({ businessId: 1, category: 1 });

export const InventoryItemModel: Model<InventoryItemDocument> = model<InventoryItemDocument>(
  'InventoryItem',
  inventoryItemSchema
);
