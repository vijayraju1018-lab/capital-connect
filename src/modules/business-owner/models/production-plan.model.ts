import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  PRODUCTION_PLAN_STATUSES,
  ProductionPlanStatus,
} from '../constants/phase7-operations.constants';

export interface ProductionPlanDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  planCode: string;
  title: string;
  projectId?: Types.ObjectId;
  finishedGoodItemId: Types.ObjectId;
  finishedGoodItemCode: string;
  finishedGoodItemName: string;
  unitOfMeasure: string;
  plannedQuantity: Types.Decimal128;
  producedQuantity: Types.Decimal128;
  scheduledStartDate: Date;
  scheduledEndDate: Date;
  status: ProductionPlanStatus;
  notes?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const productionPlanSchema = new Schema<ProductionPlanDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    planCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    finishedGoodItemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    finishedGoodItemCode: { type: String, required: true, trim: true },
    finishedGoodItemName: { type: String, required: true, trim: true },
    unitOfMeasure: { type: String, required: true, trim: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    producedQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.000'),
    },
    scheduledStartDate: { type: Date, required: true },
    scheduledEndDate: { type: Date, required: true },
    status: {
      type: String,
      enum: PRODUCTION_PLAN_STATUSES,
      default: 'draft',
      required: true,
    },
    notes: { type: String, trim: true, maxlength: 1000 },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'production_plans',
    timestamps: true,
  }
);

productionPlanSchema.index({ businessId: 1, planCode: 1 }, { unique: true });
productionPlanSchema.index({ businessId: 1, status: 1, scheduledStartDate: 1 });

export const ProductionPlanModel: Model<ProductionPlanDocument> = model<ProductionPlanDocument>(
  'ProductionPlan',
  productionPlanSchema
);
