import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  ACCOUNT_STATUSES,
  ALL_PERMISSIONS,
  ROLES,
  type AccountStatus,
  type Permission,
  type Role,
} from '../rbac/permissions';

export interface UserDoc extends Document {
  _id: Types.ObjectId;
  email: string;
  fullName: string;
  passwordHash: string;
  role: Role;
  customPermissions?: Permission[];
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
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ROLES,
      required: true,
    },
    customPermissions: {
      type: [String],
      enum: ALL_PERMISSIONS,
      required: true,
      default: [],
    },
    status: {
      type: String,
      enum: ACCOUNT_STATUSES,
      required: true,
      default: 'PENDING_VERIFICATION',
    },
    emailVerified: {
      type: Boolean,
      required: true,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    failedLoginAttempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    lockedUntil: {
      type: Date,
    },
    suspendedAt: {
      type: Date,
    },
    suspendedReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    suspendedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    lastLoginAt: {
      type: Date,
    },
    lastLoginIp: {
      type: String,
      maxlength: 64,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  },
);

userSchema.index({ role: 1, status: 1 });
userSchema.index({ status: 1 });

export const UserModel =
  (mongoose.models.User as mongoose.Model<UserDoc> | undefined) ??
  mongoose.model<UserDoc>('User', userSchema);
