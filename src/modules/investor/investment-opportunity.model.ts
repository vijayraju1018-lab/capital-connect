import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export const OPPORTUNITY_PUBLICATION_STATUSES = [
  'PENDING_REVIEW',
  'PUBLISHED',
  'CORRECTION_REQUIRED',
  'REJECTED',
  'UNPUBLISHED',
] as const;

export type OpportunityPublicationStatus = (typeof OPPORTUNITY_PUBLICATION_STATUSES)[number];

export interface InvestmentOpportunityDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdByUserId: Types.ObjectId;
  title: string;
  summary: string;
  targetAmountPaise: number;
  fundingPurpose: string;
  businessStage: 'EARLY' | 'GROWTH' | 'ESTABLISHED' | 'EXPANSION';
  proposedTerms?: string;
  publicationStatus: OpportunityPublicationStatus;
  disclosureEligible: boolean;
  reportCount: number;
  reviewReason?: string;
  approvalHistory: Array<{
    decision: string;
    reason: string;
    adminUserId: Types.ObjectId;
    adminRole: string;
    timestamp: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const investmentOpportunitySchema = new Schema<InvestmentOpportunityDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    summary: { type: String, required: true, trim: true, maxlength: 2000 },
    targetAmountPaise: { type: Number, required: true, min: 0 },
    fundingPurpose: { type: String, required: true, trim: true, maxlength: 300 },
    businessStage: {
      type: String,
      enum: ['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION'],
      default: 'ESTABLISHED',
    },
    proposedTerms: { type: String, trim: true, maxlength: 1500 },
    publicationStatus: {
      type: String,
      enum: OPPORTUNITY_PUBLICATION_STATUSES,
      default: 'PENDING_REVIEW',
    },
    disclosureEligible: { type: Boolean, default: false },
    reportCount: { type: Number, default: 0, min: 0 },
    reviewReason: { type: String, maxlength: 500 },
    approvalHistory: {
      type: [
        {
          decision: { type: String, required: true, maxlength: 40 },
          reason: { type: String, required: true, maxlength: 500 },
          adminUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          adminRole: { type: String, required: true, maxlength: 40 },
          timestamp: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'investment_opportunities' },
);
investmentOpportunitySchema.index({ publicationStatus: 1, updatedAt: -1 });
investmentOpportunitySchema.index({ businessId: 1, publicationStatus: 1 });

export const InvestmentOpportunityModel: Model<InvestmentOpportunityDoc> =
  (mongoose.models.InvestmentOpportunity as Model<InvestmentOpportunityDoc> | undefined) ??
  mongoose.model<InvestmentOpportunityDoc>('InvestmentOpportunity', investmentOpportunitySchema);
