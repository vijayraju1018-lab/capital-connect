import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type SessionStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'COMPROMISED';

export interface SessionDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenFamilyId: string;
  currentRefreshTokenHash: string;
  previousRefreshTokenHashes: string[];
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  status: SessionStatus;
  revokedAt?: Date;
  revokedReason?: string;
  lastUsedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenFamilyId: {
      type: String,
      required: true,
      index: true,
    },
    currentRefreshTokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    previousRefreshTokenHashes: {
      type: [String],
      required: true,
      default: [],
    },
    deviceName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      default: 'Unknown Device',
    },
    userAgent: {
      type: String,
      required: true,
      maxlength: 512,
      default: 'unknown',
    },
    ipAddress: {
      type: String,
      required: true,
      maxlength: 64,
      default: 'unknown',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'REVOKED', 'EXPIRED', 'COMPROMISED'],
      required: true,
      default: 'ACTIVE',
    },
    revokedAt: {
      type: Date,
    },
    revokedReason: {
      type: String,
      maxlength: 200,
    },
    lastUsedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'sessions',
  },
);

sessionSchema.index({ userId: 1, status: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel =
  (mongoose.models.Session as mongoose.Model<SessionDoc> | undefined) ??
  mongoose.model<SessionDoc>('Session', sessionSchema);
