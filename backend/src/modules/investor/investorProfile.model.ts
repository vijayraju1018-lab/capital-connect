import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface InvestorProfileDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  displayName: string;
  investorType: 'INDIVIDUAL' | 'ANGEL' | 'FAMILY_OFFICE' | 'INSTITUTIONAL';
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  preferredStates: string[];
  privateNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const investorProfileSchema = new Schema<InvestorProfileDoc>(
  {
    investorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    investorType: {
      type: String,
      enum: ['INDIVIDUAL', 'ANGEL', 'FAMILY_OFFICE', 'INSTITUTIONAL'],
      required: true,
      default: 'INDIVIDUAL',
    },
    kycStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED'],
      required: true,
      default: 'NOT_STARTED',
    },
    preferredStates: {
      type: [String],
      required: true,
      default: ['Andhra Pradesh'],
    },
    privateNotes: {
      type: String,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    collection: 'investor_profiles',
  },
);

export const InvestorProfileModel =
  (mongoose.models.InvestorProfile as mongoose.Model<InvestorProfileDoc> | undefined) ??
  mongoose.model<InvestorProfileDoc>('InvestorProfile', investorProfileSchema);
