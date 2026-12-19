import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import { MAINTENANCE_TYPES, MaintenanceType } from '../constants/phase7-operations.constants';

export interface MaintenanceRecordDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  machineryId: Types.ObjectId;
  projectId?: Types.ObjectId;
  workOrderId?: Types.ObjectId;
  maintenanceType: MaintenanceType;
  performedDate: Date;
  description: string;
  technicianOrVendor: string;
  downtimeMinutes: number;
  cost: Types.Decimal128;
  currency: CurrencyCode;
  partsReplaced: string[];
  nextScheduledDate?: Date;
  idempotencyKey?: string;
  referenceNumber?: string;
  ledgerTransactionId?: Types.ObjectId;
  recordedBy: string;
  createdAt: Date;
}

const maintenanceRecordSchema = new Schema<MaintenanceRecordDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    machineryId: { type: Schema.Types.ObjectId, ref: 'Machinery', required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder' },
    maintenanceType: { type: String, enum: MAINTENANCE_TYPES, required: true },
    performedDate: { type: Date, required: true },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    technicianOrVendor: { type: String, required: true, trim: true, maxlength: 160 },
    downtimeMinutes: { type: Number, required: true, min: 0 },
    cost: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    partsReplaced: { type: [String], default: [] },
    nextScheduledDate: { type: Date },
    idempotencyKey: { type: String, trim: true },
    referenceNumber: { type: String, trim: true },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    recordedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'maintenance_records',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

maintenanceRecordSchema.index({ businessId: 1, machineryId: 1, performedDate: -1 });
maintenanceRecordSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const MaintenanceRecordModel: Model<MaintenanceRecordDocument> =
  model<MaintenanceRecordDocument>('MaintenanceRecord', maintenanceRecordSchema);
