import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_STATUSES,
  EquipmentCategory,
  EquipmentStatus,
} from '../constants/phase7-operations.constants';

export interface MaintenanceScheduleMeta {
  intervalDays?: number;
  lastMaintenanceDate?: Date;
  nextMaintenanceDueDate?: Date;
}

export interface EquipmentAssignmentMeta {
  projectId?: Types.ObjectId;
  workOrderId?: Types.ObjectId;
  assignedAt?: Date;
  assignedBy?: string;
}

export interface MachineryDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  equipmentCode: string;
  name: string;
  category: EquipmentCategory;
  manufacturer?: string;
  modelNumber?: string;
  serialNumber?: string;
  specifications?: Record<string, string | number | boolean>;
  purchaseDate?: Date;
  purchaseCost?: Types.Decimal128;
  currency: CurrencyCode;
  linkedAssetId?: Types.ObjectId;
  location: string;
  operationalStatus: EquipmentStatus;
  maintenanceSchedule: MaintenanceScheduleMeta;
  currentAssignment?: EquipmentAssignmentMeta;
  totalDowntimeMinutes: number;
  totalMaintenanceCost: Types.Decimal128;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const machinerySchema = new Schema<MachineryDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    equipmentCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    category: { type: String, enum: EQUIPMENT_CATEGORIES, required: true },
    manufacturer: { type: String, trim: true, maxlength: 120 },
    modelNumber: { type: String, trim: true, maxlength: 80 },
    serialNumber: { type: String, trim: true, maxlength: 80 },
    specifications: { type: Schema.Types.Mixed },
    purchaseDate: { type: Date },
    purchaseCost: { type: Schema.Types.Decimal128 },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    linkedAssetId: { type: Schema.Types.ObjectId, ref: 'BusinessAsset' },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    operationalStatus: {
      type: String,
      enum: EQUIPMENT_STATUSES,
      default: 'operational',
      required: true,
    },
    maintenanceSchedule: {
      intervalDays: { type: Number, min: 1 },
      lastMaintenanceDate: { type: Date },
      nextMaintenanceDueDate: { type: Date },
    },
    currentAssignment: {
      projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
      workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder' },
      assignedAt: { type: Date },
      assignedBy: { type: String, trim: true },
    },
    totalDowntimeMinutes: { type: Number, required: true, default: 0, min: 0 },
    totalMaintenanceCost: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'machinery_equipment',
    timestamps: true,
  }
);

machinerySchema.index({ businessId: 1, equipmentCode: 1 }, { unique: true });
machinerySchema.index({ businessId: 1, operationalStatus: 1 });
machinerySchema.index({ businessId: 1, 'maintenanceSchedule.nextMaintenanceDueDate': 1 });

export const MachineryModel: Model<MachineryDocument> = model<MachineryDocument>(
  'Machinery',
  machinerySchema
);
