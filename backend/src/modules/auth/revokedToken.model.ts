import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type RevocationReason =
  | 'LOGOUT'
  | 'ROTATED'
  | 'REUSE_DETECTED'
  | 'SESSION_REVOKED'
  | 'ACCOUNT_SUSPENDED'
  | 'PASSWORD_RESET'
  | 'ADMIN_REVOKED';

export interface RevokedTokenDoc extends Document {
  _id: Types.ObjectId;
  tokenHash: string;
  tokenType: 'refresh' | 'access_jti';
  userId: Types.ObjectId;
  sessionId?: Types.ObjectId;
  tokenFamilyId?: string;
  reason: RevocationReason;
  revokedAt: Date;
  expiresAt: Date;
}

const revokedTokenSchema = new Schema<RevokedTokenDoc>(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    tokenType: {
      type: String,
      enum: ['refresh', 'access_jti'],
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sessionId: {
      type: Schema.Types.ObjectId,
      ref: 'Session',
    },
    tokenFamilyId: {
      type: String,
      index: true,
    },
    reason: {
      type: String,
      enum: [
        'LOGOUT',
        'ROTATED',
        'REUSE_DETECTED',
        'SESSION_REVOKED',
        'ACCOUNT_SUSPENDED',
        'PASSWORD_RESET',
        'ADMIN_REVOKED',
      ],
      required: true,
    },
    revokedAt: {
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
    timestamps: false,
    collection: 'revoked_tokens',
  },
);

revokedTokenSchema.index({ userId: 1, revokedAt: -1 });
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RevokedTokenModel =
  (mongoose.models.RevokedToken as mongoose.Model<RevokedTokenDoc> | undefined) ??
  mongoose.model<RevokedTokenDoc>('RevokedToken', revokedTokenSchema);
