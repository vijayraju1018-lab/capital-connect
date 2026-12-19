import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { INDIAN_FY_REGEX, INDUSTRIAL_UNITS, type IndustrialUnit } from '../../shared/indianFinance';

const paiseValidator = {
  validator: (v: number) => Number.isSafeInteger(v) && v >= 0,
  message: 'Monetary value must be a non-negative safe integer in paise (minor units)',
};

// 8. PurchaseOrder
export interface PurchaseOrderDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  supplierId: Types.ObjectId;
  poNumber: string;
  financialYear: string;
  orderDate: Date;
  expectedDeliveryDate?: Date;
  status: 'DRAFT' | 'ISSUED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  items: Array<{
    rawMaterialId: Types.ObjectId;
    quantity: number;
    unit: IndustrialUnit;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  totalAmountPaise: number;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseOrderSchema = new Schema<PurchaseOrderDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialSupplier', required: true },
    poNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
    orderDate: { type: Date, required: true, default: () => new Date() },
    expectedDeliveryDate: { type: Date },
    status: {
      type: String,
      enum: ['DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'],
      required: true,
      default: 'DRAFT',
    },
    items: {
      type: [
        {
          rawMaterialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
          quantity: { type: Number, required: true, min: 0.0001 },
          unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
          unitPricePaise: { type: Number, required: true, validate: paiseValidator },
          lineTotalPaise: { type: Number, required: true, validate: paiseValidator },
        },
      ],
      required: true,
      validate: {
        validator: (arr: unknown[]) => Array.isArray(arr) && arr.length > 0,
        message: 'Purchase order must contain at least one line item',
      },
    },
    totalAmountPaise: { type: Number, required: true, validate: paiseValidator },
  },
  { timestamps: true, collection: 'industrial_purchase_orders' },
);

purchaseOrderSchema.index({ businessId: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ businessId: 1, financialYear: 1, status: 1 });

export const PurchaseOrderModel =
  (mongoose.models.CoreIndustrialPurchaseOrder as mongoose.Model<PurchaseOrderDoc> | undefined) ??
  mongoose.model<PurchaseOrderDoc>('CoreIndustrialPurchaseOrder', purchaseOrderSchema);

// 9. StockMovement
export interface StockMovementDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  rawMaterialId: Types.ObjectId;
  movementType: 'OPENING' | 'RECEIPT' | 'ISSUE' | 'CONSUMPTION' | 'ADJUSTMENT' | 'RETURN';
  quantity: number;
  unit: IndustrialUnit;
  unitCostPaise: number;
  totalCostPaise: number;
  referenceType: 'PURCHASE_ORDER' | 'WORK_ORDER' | 'PRODUCTION_ORDER' | 'MANUAL';
  referenceId?: Types.ObjectId;
  financialYear: string;
  movementDate: Date;
  createdAt: Date;
}

const stockMovementSchema = new Schema<StockMovementDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rawMaterialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    movementType: {
      type: String,
      enum: ['OPENING', 'RECEIPT', 'ISSUE', 'CONSUMPTION', 'ADJUSTMENT', 'RETURN'],
      required: true,
    },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
    unitCostPaise: { type: Number, required: true, validate: paiseValidator },
    totalCostPaise: { type: Number, required: true, validate: paiseValidator },
    referenceType: {
      type: String,
      enum: ['PURCHASE_ORDER', 'WORK_ORDER', 'PRODUCTION_ORDER', 'MANUAL'],
      required: true,
      default: 'MANUAL',
    },
    referenceId: { type: Schema.Types.ObjectId },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
    movementDate: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'industrial_stock_movements' },
);

stockMovementSchema.index({ businessId: 1, rawMaterialId: 1, movementDate: -1 });
stockMovementSchema.index({ businessId: 1, financialYear: 1, movementType: 1 });

export const StockMovementModel =
  (mongoose.models.CoreIndustrialStockMovement as mongoose.Model<StockMovementDoc> | undefined) ??
  mongoose.model<StockMovementDoc>('CoreIndustrialStockMovement', stockMovementSchema);

// 10. ProductionOrder
export interface ProductionOrderDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  productId: Types.ObjectId;
  orderNumber: string;
  plannedQuantity: number;
  completedQuantity: number;
  unit: IndustrialUnit;
  labourCostPaise: number;
  materialCostPaise: number;
  overheadCostPaise: number;
  totalCostPaise: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD' | 'CANCELLED';
  financialYear: string;
  createdAt: Date;
  updatedAt: Date;
}

const productionOrderSchema = new Schema<ProductionOrderDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    orderNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    plannedQuantity: { type: Number, required: true, min: 0.0001 },
    completedQuantity: { type: Number, required: true, min: 0, default: 0 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
    labourCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    materialCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    overheadCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    totalCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    status: {
      type: String,
      enum: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'ON_HOLD', 'CANCELLED'],
      required: true,
      default: 'PLANNED',
    },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
  },
  { timestamps: true, collection: 'industrial_production_orders' },
);

productionOrderSchema.index({ businessId: 1, orderNumber: 1 }, { unique: true });
productionOrderSchema.index({ businessId: 1, status: 1, financialYear: 1 });

export const ProductionOrderModel =
  (mongoose.models.ProductionOrder as mongoose.Model<ProductionOrderDoc> | undefined) ??
  mongoose.model<ProductionOrderDoc>('ProductionOrder', productionOrderSchema);

// 11. Project
export interface ProjectDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  projectCode: string;
  name: string;
  clientName: string;
  budgetPaise: number;
  actualCostPaise: number;
  contractValuePaise: number;
  status: 'PLANNED' | 'ACTIVE' | 'DELAYED' | 'COMPLETED' | 'CANCELLED';
  startDate: Date;
  targetEndDate?: Date;
  financialYear: string;
  createdAt: Date;
  updatedAt: Date;
}

const projectSchema = new Schema<ProjectDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 180 },
    clientName: { type: String, required: true, trim: true, maxlength: 160 },
    budgetPaise: { type: Number, required: true, validate: paiseValidator },
    actualCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    contractValuePaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    status: {
      type: String,
      enum: ['PLANNED', 'ACTIVE', 'DELAYED', 'COMPLETED', 'CANCELLED'],
      required: true,
      default: 'PLANNED',
    },
    startDate: { type: Date, required: true, default: () => new Date() },
    targetEndDate: { type: Date },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
  },
  { timestamps: true, collection: 'industrial_projects' },
);

projectSchema.index({ businessId: 1, projectCode: 1 }, { unique: true });
projectSchema.index({ businessId: 1, status: 1, financialYear: 1 });

export const ProjectModel =
  (mongoose.models.CoreIndustrialProject as mongoose.Model<ProjectDoc> | undefined) ??
  mongoose.model<ProjectDoc>('CoreIndustrialProject', projectSchema);

// 12. WorkOrder
export interface WorkOrderDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  projectId: Types.ObjectId;
  machineId?: Types.ObjectId;
  workOrderNumber: string;
  title: string;
  estimatedCostPaise: number;
  actualCostPaise: number;
  status: 'OPEN' | 'IN_PROGRESS' | 'DELAYED' | 'COMPLETED' | 'CANCELLED';
  dueDate?: Date;
  completedAt?: Date;
  financialYear: string;
  createdAt: Date;
  updatedAt: Date;
}

const workOrderSchema = new Schema<WorkOrderDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialProject', required: true },
    machineId: { type: Schema.Types.ObjectId, ref: 'Machine' },
    workOrderNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    estimatedCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    actualCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'DELAYED', 'COMPLETED', 'CANCELLED'],
      required: true,
      default: 'OPEN',
    },
    dueDate: { type: Date },
    completedAt: { type: Date },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
  },
  { timestamps: true, collection: 'industrial_work_orders' },
);

workOrderSchema.index({ businessId: 1, workOrderNumber: 1 }, { unique: true });
workOrderSchema.index({ businessId: 1, projectId: 1, status: 1 });

export const WorkOrderModel =
  (mongoose.models.CoreIndustrialWorkOrder as mongoose.Model<WorkOrderDoc> | undefined) ??
  mongoose.model<WorkOrderDoc>('CoreIndustrialWorkOrder', workOrderSchema);

// 13. ProjectMilestone
export interface ProjectMilestoneDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  projectId: Types.ObjectId;
  workOrderId?: Types.ObjectId;
  title: string;
  dueDate: Date;
  completedAt?: Date;
  status: 'PENDING' | 'IN_PROGRESS' | 'DELAYED' | 'COMPLETED';
  weightPercent: number;
  createdAt: Date;
  updatedAt: Date;
}

const projectMilestoneSchema = new Schema<ProjectMilestoneDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialProject', required: true },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialWorkOrder' },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    dueDate: { type: Date, required: true },
    completedAt: { type: Date },
    status: {
      type: String,
      enum: ['PENDING', 'IN_PROGRESS', 'DELAYED', 'COMPLETED'],
      required: true,
      default: 'PENDING',
    },
    weightPercent: { type: Number, required: true, min: 0, max: 100, default: 0 },
  },
  { timestamps: true, collection: 'industrial_project_milestones' },
);

projectMilestoneSchema.index({ businessId: 1, projectId: 1, dueDate: 1 });

export const ProjectMilestoneModel =
  (mongoose.models.ProjectMilestone as mongoose.Model<ProjectMilestoneDoc> | undefined) ??
  mongoose.model<ProjectMilestoneDoc>('ProjectMilestone', projectMilestoneSchema);

// 14. MaterialConsumption
export interface MaterialConsumptionDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  rawMaterialId: Types.ObjectId;
  projectId?: Types.ObjectId;
  workOrderId?: Types.ObjectId;
  productionOrderId?: Types.ObjectId;
  stockMovementId?: Types.ObjectId;
  quantity: number;
  unit: IndustrialUnit;
  unitCostPaise: number;
  totalCostPaise: number;
  consumedAt: Date;
  financialYear: string;
  createdAt: Date;
}

const materialConsumptionSchema = new Schema<MaterialConsumptionDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rawMaterialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialProject' },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialWorkOrder' },
    productionOrderId: { type: Schema.Types.ObjectId, ref: 'ProductionOrder' },
    stockMovementId: { type: Schema.Types.ObjectId, ref: 'CoreIndustrialStockMovement' },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
    unitCostPaise: { type: Number, required: true, validate: paiseValidator },
    totalCostPaise: { type: Number, required: true, validate: paiseValidator },
    consumedAt: { type: Date, required: true, default: () => new Date() },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'industrial_material_consumptions',
  },
);

materialConsumptionSchema.index({ businessId: 1, projectId: 1, consumedAt: -1 });
materialConsumptionSchema.index({ businessId: 1, workOrderId: 1 });

export const MaterialConsumptionModel =
  (mongoose.models.MaterialConsumption as mongoose.Model<MaterialConsumptionDoc> | undefined) ??
  mongoose.model<MaterialConsumptionDoc>('MaterialConsumption', materialConsumptionSchema);
