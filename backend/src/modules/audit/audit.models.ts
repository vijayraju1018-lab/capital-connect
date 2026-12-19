import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { redactSensitive } from '../../shared/security';

// 1. AuditLog (Domain & business operations audit trail — distinct from login_security_events)
export interface AuditLogDoc extends Document {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  businessId?: Types.ObjectId;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ipAddress?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, required: true, maxlength: 40 },
    action: { type: String, required: true, trim: true, maxlength: 100 },
    resourceType: { type: String, required: true, trim: true, maxlength: 80 },
    resourceId: { type: String, required: true, trim: true, maxlength: 120 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    outcome: { type: String, enum: ['SUCCESS', 'FAILURE', 'BLOCKED'], required: true },
    ipAddress: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 128 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' },
);

auditLogSchema.index({ actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<AuditLogDoc> | undefined) ??
  mongoose.model<AuditLogDoc>('AuditLog', auditLogSchema);

// 2. AdminActionLog (Governance-specific audit trail requiring explicit justification reason)
export interface AdminActionLogDoc extends Document {
  _id: Types.ObjectId;
  adminUserId: Types.ObjectId;
  adminRole: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  ipAddress?: string;
  requestId?: string;
  createdAt: Date;
}

const adminActionLogSchema = new Schema<AdminActionLogDoc>(
  {
    adminUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    adminRole: { type: String, required: true, maxlength: 40 },
    action: { type: String, required: true, trim: true, maxlength: 100 },
    targetType: { type: String, required: true, trim: true, maxlength: 80 },
    targetId: { type: String, required: true, trim: true, maxlength: 120 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    beforeState: { type: Schema.Types.Mixed },
    afterState: { type: Schema.Types.Mixed },
    ipAddress: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 128 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'admin_action_logs' },
);

adminActionLogSchema.index({ adminUserId: 1, createdAt: -1 });
adminActionLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export const AdminActionLogModel =
  (mongoose.models.AdminActionLog as mongoose.Model<AdminActionLogDoc> | undefined) ??
  mongoose.model<AdminActionLogDoc>('AdminActionLog', adminActionLogSchema);

export async function recordAuditLog(input: {
  actorUserId: Types.ObjectId | string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  businessId?: Types.ObjectId | string;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ipAddress?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await AuditLogModel.create({
    ...input,
    metadata: input.metadata ? redactSensitive(input.metadata) : undefined,
  });
}

export async function recordAdminActionLog(input: {
  adminUserId: Types.ObjectId | string;
  adminRole: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  ipAddress?: string;
  requestId?: string;
}): Promise<void> {
  await AdminActionLogModel.create({
    ...input,
    beforeState: input.beforeState ? redactSensitive(input.beforeState) : undefined,
    afterState: input.afterState ? redactSensitive(input.afterState) : undefined,
  });
}
