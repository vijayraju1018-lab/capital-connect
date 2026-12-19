import { Document, Model, Schema, Types, model } from 'mongoose';

export type AuditEntityType =
  | 'business'
  | 'owner_profile'
  | 'document'
  | 'verification'
  | 'financial_account'
  | 'ledger_transaction'
  | 'revenue_record'
  | 'expense_record'
  | 'business_asset'
  | 'asset_depreciation'
  | 'business_liability'
  | 'liability_repayment'
  | 'financial_period'
  | 'inventory_item'
  | 'stock_movement'
  | 'supplier'
  | 'purchase_order'
  | 'goods_receipt'
  | 'supplier_payment'
  | 'project'
  | 'work_order'
  | 'machinery'
  | 'maintenance_record'
  | 'production_plan'
  | 'production_batch'
  | 'ai_conversation'
  | 'ai_analysis'
  | 'generated_report'
  | 'notification'
  | 'notification_preference'
  | 'investor_disclosure'
  | 'funding_requirement'
  | 'reminder_run';

export interface BusinessAuditLogDocument extends Document {
  businessId?: Types.ObjectId;
  ownerId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  previousState?: Record<string, unknown>;
  newState?: Record<string, unknown>;
  notes?: string;
  requestId?: string;
  createdAt: Date;
}

const businessAuditLogSchema = new Schema<BusinessAuditLogDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    ownerId: { type: String, required: true, trim: true },
    actorUserId: { type: String, required: true, trim: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true },
    entityType: {
      type: String,
      enum: [
        'business',
        'owner_profile',
        'document',
        'verification',
        'financial_account',
        'ledger_transaction',
        'revenue_record',
        'expense_record',
        'business_asset',
        'asset_depreciation',
        'business_liability',
        'liability_repayment',
        'financial_period',
        'inventory_item',
        'stock_movement',
        'supplier',
        'purchase_order',
        'goods_receipt',
        'supplier_payment',
        'project',
        'work_order',
        'machinery',
        'maintenance_record',
        'production_plan',
        'production_batch',
        'ai_conversation',
        'ai_analysis',
        'generated_report',
        'notification',
        'notification_preference',
        'investor_disclosure',
        'funding_requirement',
        'reminder_run',
      ],
      required: true,
    },
    entityId: { type: String, required: true, trim: true },
    previousState: { type: Schema.Types.Mixed },
    newState: { type: Schema.Types.Mixed },
    notes: { type: String, trim: true },
    requestId: { type: String, trim: true },
  },
  {
    collection: 'business_audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

businessAuditLogSchema.index({ businessId: 1, createdAt: -1 });
businessAuditLogSchema.index({ ownerId: 1, createdAt: -1 });

export const BusinessAuditLogModel: Model<BusinessAuditLogDocument> =
  model<BusinessAuditLogDocument>('BusinessAuditLog', businessAuditLogSchema);
