import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface BusinessWorkspaceDoc extends Document {
  _id: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  businessName: string;
  industryCategory: string;
  state: string;
  district: string;
  verificationStatus: 'DRAFT' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  createdAt: Date;
  updatedAt: Date;
}

const businessWorkspaceSchema = new Schema<BusinessWorkspaceDoc>(
  {
    ownerUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    businessName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    industryCategory: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    state: {
      type: String,
      required: true,
      trim: true,
      default: 'Andhra Pradesh',
      maxlength: 80,
    },
    district: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    verificationStatus: {
      type: String,
      enum: ['DRAFT', 'PENDING', 'VERIFIED', 'REJECTED'],
      required: true,
      default: 'DRAFT',
    },
  },
  {
    timestamps: true,
    collection: 'business_workspaces',
  },
);

businessWorkspaceSchema.index({ ownerUserId: 1, createdAt: -1 });

export const BusinessWorkspaceModel =
  (mongoose.models.BusinessWorkspace as mongoose.Model<BusinessWorkspaceDoc> | undefined) ??
  mongoose.model<BusinessWorkspaceDoc>('BusinessWorkspace', businessWorkspaceSchema);
