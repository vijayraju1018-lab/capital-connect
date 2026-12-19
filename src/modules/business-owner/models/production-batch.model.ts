import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  PRODUCTION_BATCH_STATUSES,
  PRODUCTION_STAGE_STATUSES,
  ProductionBatchStatus,
  ProductionStageStatus,
  QUALITY_INSPECTION_STATUSES,
  QualityInspectionStatus,
} from '../constants/phase7-operations.constants';

export interface ProductionBatchStage {
  _id: Types.ObjectId;
  stageName: string;
  sequence: number;
  status: ProductionStageStatus;
  startedAt?: Date;
  completedAt?: Date;
  notes?: string;
}

export interface ProductionPlannedMaterial {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  unitOfMeasure: string;
  plannedQuantity: Types.Decimal128;
}

export interface ProductionMaterialConsumption {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  unitOfMeasure: string;
  consumedQuantity: Types.Decimal128;
  unitCost: Types.Decimal128;
  totalCost: Types.Decimal128;
  consumedAt: Date;
  stockMovementId: Types.ObjectId;
  idempotencyKey?: string;
}

export interface ProductionQualityInspection {
  status: QualityInspectionStatus;
  inspectedBy?: string;
  inspectedAt?: Date;
  remarks?: string;
}

export interface ProductionBatchDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  batchNumber: string;
  planId?: Types.ObjectId;
  projectId?: Types.ObjectId;
  workOrderId?: Types.ObjectId;
  finishedGoodItemId: Types.ObjectId;
  finishedGoodItemCode: string;
  finishedGoodItemName: string;
  unitOfMeasure: string;
  assignedEquipmentIds: Types.ObjectId[];
  currency: CurrencyCode;
  plannedQuantity: Types.Decimal128;
  actualOutputQuantity: Types.Decimal128;
  goodOutputQuantity: Types.Decimal128;
  scrapQuantity: Types.Decimal128;
  rejectedQuantity: Types.Decimal128;
  stages: ProductionBatchStage[];
  plannedMaterials: ProductionPlannedMaterial[];
  materialConsumptions: ProductionMaterialConsumption[];
  outputStockMovementId?: Types.ObjectId;
  outputUnitCost: Types.Decimal128;
  totalMaterialCost: Types.Decimal128;
  totalConversionCost: Types.Decimal128;
  totalBatchCost: Types.Decimal128;
  conversionLedgerTransactionId?: Types.ObjectId;
  qualityInspection: ProductionQualityInspection;
  status: ProductionBatchStatus;
  startedAt?: Date;
  completedAt?: Date;
  cancellationReason?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const productionStageSchema = new Schema<ProductionBatchStage>(
  {
    stageName: { type: String, required: true, trim: true, maxlength: 120 },
    sequence: { type: Number, required: true, min: 1 },
    status: { type: String, enum: PRODUCTION_STAGE_STATUSES, default: 'pending', required: true },
    startedAt: { type: Date },
    completedAt: { type: Date },
    notes: { type: String, trim: true, maxlength: 500 },
  },
  { _id: true }
);

const productionPlannedMaterialSchema = new Schema<ProductionPlannedMaterial>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    itemCode: { type: String, required: true, trim: true },
    itemName: { type: String, required: true, trim: true },
    unitOfMeasure: { type: String, required: true, trim: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
  },
  { _id: true }
);

const productionMaterialConsumptionSchema = new Schema<ProductionMaterialConsumption>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    itemCode: { type: String, required: true, trim: true },
    itemName: { type: String, required: true, trim: true },
    unitOfMeasure: { type: String, required: true, trim: true },
    consumedQuantity: { type: Schema.Types.Decimal128, required: true },
    unitCost: { type: Schema.Types.Decimal128, required: true },
    totalCost: { type: Schema.Types.Decimal128, required: true },
    consumedAt: { type: Date, required: true },
    stockMovementId: { type: Schema.Types.ObjectId, ref: 'StockMovement', required: true },
    idempotencyKey: { type: String, trim: true },
  },
  { _id: true }
);

const productionBatchSchema = new Schema<ProductionBatchDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    batchNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    planId: { type: Schema.Types.ObjectId, ref: 'ProductionPlan' },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder' },
    finishedGoodItemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    finishedGoodItemCode: { type: String, required: true, trim: true },
    finishedGoodItemName: { type: String, required: true, trim: true },
    unitOfMeasure: { type: String, required: true, trim: true },
    assignedEquipmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Machinery' }],
      default: [],
    },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    actualOutputQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    goodOutputQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    scrapQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    rejectedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    stages: { type: [productionStageSchema], default: [] },
    plannedMaterials: { type: [productionPlannedMaterialSchema], default: [] },
    materialConsumptions: { type: [productionMaterialConsumptionSchema], default: [] },
    outputStockMovementId: { type: Schema.Types.ObjectId, ref: 'StockMovement' },
    outputUnitCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalMaterialCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalConversionCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalBatchCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    conversionLedgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    qualityInspection: {
      status: {
        type: String,
        enum: QUALITY_INSPECTION_STATUSES,
        default: 'pending',
        required: true,
      },
      inspectedBy: { type: String, trim: true },
      inspectedAt: { type: Date },
      remarks: { type: String, trim: true, maxlength: 1000 },
    },
    status: {
      type: String,
      enum: PRODUCTION_BATCH_STATUSES,
      default: 'planned',
      required: true,
    },
    startedAt: { type: Date },
    completedAt: { type: Date },
    cancellationReason: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'production_batches',
    timestamps: true,
  }
);

productionBatchSchema.index({ businessId: 1, batchNumber: 1 }, { unique: true });
productionBatchSchema.index({ businessId: 1, status: 1, createdAt: -1 });
productionBatchSchema.index({ businessId: 1, planId: 1 });
productionBatchSchema.index({ businessId: 1, projectId: 1 });

export const ProductionBatchModel: Model<ProductionBatchDocument> = model<ProductionBatchDocument>(
  'ProductionBatch',
  productionBatchSchema
);
