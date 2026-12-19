import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import {
  ACCOUNT_STATUSES,
  ALL_PERMISSIONS,
  AccountStatus,
  Permission,
  ROLES,
  Role,
} from './permissions';

// 1. User (Shared collection: users)
export interface UserDoc extends Document {
  _id: Types.ObjectId;
  email: string;
  fullName: string;
  passwordHash: string;
  role: Role;
  customPermissions: Permission[];
  status: AccountStatus;
  emailVerified: boolean;
  emailVerifiedAt?: Date;
  tokenVersion: number;
  failedLoginAttempts: number;
  lockedUntil?: Date;
  suspendedAt?: Date;
  suspendedReason?: string;
  suspendedBy?: Types.ObjectId;
  lastLoginAt?: Date;
  lastLoginIp?: string;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    customPermissions: { type: [String], enum: ALL_PERMISSIONS, required: true, default: [] },
    status: {
      type: String,
      enum: ACCOUNT_STATUSES,
      required: true,
      default: 'PENDING_VERIFICATION',
    },
    emailVerified: { type: Boolean, required: true, default: false },
    emailVerifiedAt: { type: Date },
    tokenVersion: { type: Number, required: true, default: 0, min: 0 },
    failedLoginAttempts: { type: Number, required: true, default: 0, min: 0 },
    lockedUntil: { type: Date },
    suspendedAt: { type: Date },
    suspendedReason: { type: String, trim: true, maxlength: 500 },
    suspendedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastLoginAt: { type: Date },
    lastLoginIp: { type: String, maxlength: 64 },
  },
  { timestamps: true, collection: 'users' },
);
userSchema.index({ role: 1, status: 1 });
userSchema.index({ status: 1 });

export const UserModel: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc> | undefined) ?? mongoose.model<UserDoc>('User', userSchema);

// 2. Session (Shared collection: sessions)
export interface SessionDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenFamilyId: string;
  currentRefreshTokenHash: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'COMPROMISED';
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt?: Date;
  revokedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenFamilyId: { type: String, required: true, unique: true, maxlength: 64 },
    currentRefreshTokenHash: { type: String, required: true, index: true },
    deviceName: { type: String, required: true, default: 'Unknown Device', maxlength: 120 },
    userAgent: { type: String, required: true, default: 'unknown', maxlength: 400 },
    ipAddress: { type: String, required: true, default: 'unknown', maxlength: 64 },
    status: {
      type: String,
      enum: ['ACTIVE', 'REVOKED', 'EXPIRED', 'COMPROMISED'],
      required: true,
      default: 'ACTIVE',
    },
    lastUsedAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    revokedReason: { type: String, maxlength: 200 },
  },
  { timestamps: true, collection: 'sessions' },
);
sessionSchema.index({ userId: 1, status: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel: Model<SessionDoc> =
  (mongoose.models.Session as Model<SessionDoc> | undefined) ??
  mongoose.model<SessionDoc>('Session', sessionSchema);

// 3. RevokedToken (Shared collection: revoked_tokens)
export interface RevokedTokenDoc extends Document {
  _id: Types.ObjectId;
  tokenHash: string;
  tokenType: 'refresh' | 'access';
  userId: Types.ObjectId;
  sessionId?: Types.ObjectId;
  tokenFamilyId?: string;
  reason: string;
  revokedAt: Date;
  expiresAt: Date;
}

const revokedTokenSchema = new Schema<RevokedTokenDoc>(
  {
    tokenHash: { type: String, required: true, unique: true },
    tokenType: { type: String, enum: ['refresh', 'access'], required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session' },
    tokenFamilyId: { type: String, index: true },
    reason: { type: String, required: true, maxlength: 120 },
    revokedAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: false, collection: 'revoked_tokens' },
);
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RevokedTokenModel: Model<RevokedTokenDoc> =
  (mongoose.models.RevokedToken as Model<RevokedTokenDoc> | undefined) ??
  mongoose.model<RevokedTokenDoc>('RevokedToken', revokedTokenSchema);

// 4. EmailVerificationToken (Shared collection: email_verification_tokens)
export interface EmailVerificationTokenDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
}

const emailVerifySchema = new Schema<EmailVerificationTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'email_verification_tokens' },
);
emailVerifySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailVerificationTokenModel: Model<EmailVerificationTokenDoc> =
  (mongoose.models.EmailVerificationToken as Model<EmailVerificationTokenDoc> | undefined) ??
  mongoose.model<EmailVerificationTokenDoc>('EmailVerificationToken', emailVerifySchema);

// 5. PasswordResetToken (Shared collection: password_reset_tokens)
export interface PasswordResetTokenDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
}

const passwordResetSchema = new Schema<PasswordResetTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'password_reset_tokens' },
);
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordResetTokenModel: Model<PasswordResetTokenDoc> =
  (mongoose.models.PasswordResetToken as Model<PasswordResetTokenDoc> | undefined) ??
  mongoose.model<PasswordResetTokenDoc>('PasswordResetToken', passwordResetSchema);

// 6. SecurityEvent (Shared collection: login_security_events)
export interface SecurityEventDoc extends Document {
  _id: Types.ObjectId;
  eventType: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  userId?: Types.ObjectId;
  actorUserId?: Types.ObjectId;
  actorRole?: string;
  targetUserId?: Types.ObjectId;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const securityEventSchema = new Schema<SecurityEventDoc>(
  {
    eventType: { type: String, required: true, maxlength: 80, index: true },
    outcome: { type: String, enum: ['SUCCESS', 'FAILURE', 'BLOCKED'], required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: { type: String, maxlength: 40 },
    targetUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    ipAddress: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 400 },
    requestId: { type: String, maxlength: 128 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'login_security_events' },
);
securityEventSchema.index({ createdAt: -1 });

export const SecurityEventModel: Model<SecurityEventDoc> =
  (mongoose.models.SecurityEvent as Model<SecurityEventDoc> | undefined) ??
  mongoose.model<SecurityEventDoc>('SecurityEvent', securityEventSchema);

// 7. AdminActionLog (Shared collection: admin_action_logs)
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

export const AdminActionLogModel: Model<AdminActionLogDoc> =
  (mongoose.models.AdminActionLog as Model<AdminActionLogDoc> | undefined) ??
  mongoose.model<AdminActionLogDoc>('AdminActionLog', adminActionLogSchema);
