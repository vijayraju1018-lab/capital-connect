import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface EmailVerificationTokenDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  usedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
}

const emailVerificationTokenSchema = new Schema<EmailVerificationTokenDoc>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    usedAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'email_verification_tokens',
  },
);

emailVerificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailVerificationTokenModel =
  (mongoose.models.EmailVerificationToken as
    mongoose.Model<EmailVerificationTokenDoc> | undefined) ??
  mongoose.model<EmailVerificationTokenDoc>('EmailVerificationToken', emailVerificationTokenSchema);
