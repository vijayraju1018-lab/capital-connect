import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  WORK_ORDER_COST_TYPES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
  WorkOrderCostType,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../constants/phase7-operations.constants';

export interface WorkOrderBomItem {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  unitOfMeasure: string;
  plannedQuantity: Types.Decimal128;
  reservedQuantity: Types.Decimal128;
  issuedQuantity: Types.Decimal128;
  returnedQuantity: Types.Decimal128;
  consumedCost: Types.Decimal128;
}

export interface WorkOrderCostEntry {
  _id: Types.ObjectId;
  costType: WorkOrderCostType;
  description: string;
  amount: Types.Decimal128;
  incurredDate: Date;
  idempotencyKey?: string;
  referenceNumber?: string;
  ledgerTransactionId?: Types.ObjectId;
  recordedBy: string;
  createdAt: Date;
}

export interface WorkOrderDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  projectId?: Types.ObjectId;
  workOrderNumber: string;
  title: string;
  description?: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  currency: CurrencyCode;
  scheduledStartDate?: Date;
  dueDate: Date;
  startedAt?: Date;
  completedAt?: Date;
  plannedQuantity: Types.Decimal128;
  actualQuantity: Types.Decimal128;
  bomItems: WorkOrderBomItem[];
  costEntries: WorkOrderCostEntry[];
  totalMaterialCost: Types.Decimal128;
  totalLabourAndOperationalCost: Types.Decimal128;
  totalActualCost: Types.Decimal128;
  assignedEquipmentIds: Types.ObjectId[];
  approvedAt?: Date;
  approvedBy?: string;
  cancellationReason?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const workOrderBomItemSchema = new Schema<WorkOrderBomItem>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    itemCode: { type: String, required: true, trim: true },
    itemName: { type: String, required: true, trim: true },
    unitOfMeasure: { type: String, required: true, trim: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    reservedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    issuedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    returnedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    consumedCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
  },
  { _id: true }
);

const workOrderCostEntrySchema = new Schema<WorkOrderCostEntry>(
  {
    costType: { type: String, enum: WORK_ORDER_COST_TYPES, required: true },
    description: { type: String, required: true, trim: true, maxlength: 400 },
    amount: { type: Schema.Types.Decimal128, required: true },
    incurredDate: { type: Date, required: true },
    idempotencyKey: { type: String, trim: true },
    referenceNumber: { type: String, trim: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    recordedBy: { type: String, required: true, trim: true },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: true }
);

const workOrderSchema = new Schema<WorkOrderDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    workOrderNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    priority: {
      type: String,
      enum: WORK_ORDER_PRIORITIES,
      default: 'medium',
      required: true,
    },
    status: {
      type: String,
      enum: WORK_ORDER_STATUSES,
      default: 'draft',
      required: true,
    },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    scheduledStartDate: { type: Date },
    dueDate: { type: Date, required: true },
    startedAt: { type: Date },
    completedAt: { type: Date },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    actualQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    bomItems: { type: [workOrderBomItemSchema], default: [] },
    costEntries: { type: [workOrderCostEntrySchema], default: [] },
    totalMaterialCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalLabourAndOperationalCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalActualCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    assignedEquipmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Machinery' }],
      default: [],
    },
    approvedAt: { type: Date },
    approvedBy: { type: String, trim: true },
    cancellationReason: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'work_orders',
    timestamps: true,
  }
);

workOrderSchema.index({ businessId: 1, workOrderNumber: 1 }, { unique: true });
workOrderSchema.index({ businessId: 1, projectId: 1, status: 1 });
workOrderSchema.index({ businessId: 1, status: 1, dueDate: 1 });

export const WorkOrderModel: Model<WorkOrderDocument> = model<WorkOrderDocument>(
  'WorkOrder',
  workOrderSchema
);
