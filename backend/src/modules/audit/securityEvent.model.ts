import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { redactSensitive } from '../../shared/security';

export type SecurityEventType =
  | 'REGISTER'
  | 'EMAIL_VERIFIED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_LOCKED'
  | 'LOGOUT'
  | 'LOGOUT_ALL'
  | 'REFRESH_ROTATED'
  | 'REFRESH_REUSE_DETECTED'
  | 'SESSION_REVOKED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET_COMPLETED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_REACTIVATED'
  | 'ROLE_CHANGED'
  | 'ACCESS_DENIED'
  | 'OWNERSHIP_VIOLATION';

export interface SecurityEventDoc extends Document {
  _id: Types.ObjectId;
  eventType: SecurityEventType;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  userId?: Types.ObjectId;
  actorUserId?: Types.ObjectId;
  actorRole?: string;
  targetUserId?: Types.ObjectId;
  resourceType?: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const securityEventSchema = new Schema<SecurityEventDoc>(
  {
    eventType: {
      type: String,
      required: true,
      index: true,
    },
    outcome: {
      type: String,
      enum: ['SUCCESS', 'FAILURE', 'BLOCKED'],
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    actorRole: {
      type: String,
      maxlength: 40,
    },
    targetUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    resourceType: {
      type: String,
      maxlength: 80,
    },
    resourceId: {
      type: String,
      maxlength: 120,
    },
    ipAddress: {
      type: String,
      maxlength: 64,
    },
    userAgent: {
      type: String,
      maxlength: 512,
    },
    requestId: {
      type: String,
      maxlength: 128,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'login_security_events',
  },
);

securityEventSchema.index({ userId: 1, createdAt: -1 });
securityEventSchema.index({ eventType: 1, createdAt: -1 });
securityEventSchema.index({ createdAt: -1 });

export const SecurityEventModel =
  (mongoose.models.SecurityEvent as mongoose.Model<SecurityEventDoc> | undefined) ??
  mongoose.model<SecurityEventDoc>('SecurityEvent', securityEventSchema);

export interface RecordSecurityEventInput {
  eventType: SecurityEventType;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  userId?: Types.ObjectId | string;
  actorUserId?: Types.ObjectId | string;
  actorRole?: string;
  targetUserId?: Types.ObjectId | string;
  resourceType?: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

export async function recordSecurityEvent(input: RecordSecurityEventInput): Promise<void> {
  try {
    await SecurityEventModel.create({
      ...input,
      metadata: input.metadata ? redactSensitive(input.metadata) : undefined,
    });
  } catch {
    // Do not break auth request flow if audit persistence encounters a transient error
  }
}
