import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { INDIAN_FY_REGEX } from '../../shared/indianFinance';

// 1. InvestorDueDiligenceNote (Strictly private to owning investor)
export interface InvestorDueDiligenceNoteDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  title: string;
  category: 'FINANCIAL' | 'OPERATIONAL' | 'LEGAL' | 'RISK' | 'QUESTION';
  content: string;
  riskRating: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  evidencePeriod?: string;
  createdAt: Date;
  updatedAt: Date;
}

const dueDiligenceNoteSchema = new Schema<InvestorDueDiligenceNoteDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
    category: {
      type: String,
      enum: ['FINANCIAL', 'OPERATIONAL', 'LEGAL', 'RISK', 'QUESTION'],
      required: true,
      default: 'FINANCIAL',
    },
    content: { type: String, required: true, trim: true, minlength: 2, maxlength: 3000 },
    riskRating: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH'],
      required: true,
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'],
      required: true,
      default: 'OPEN',
    },
    evidencePeriod: { type: String, trim: true, maxlength: 40 },
  },
  { timestamps: true, collection: 'investor_due_diligence_notes' },
);

dueDiligenceNoteSchema.index({ investorUserId: 1, businessId: 1, createdAt: -1 });
dueDiligenceNoteSchema.index({ investorUserId: 1, status: 1 });

export const InvestorDueDiligenceNoteModel =
  (mongoose.models.InvestorDueDiligenceNote as
    mongoose.Model<InvestorDueDiligenceNoteDoc> | undefined) ??
  mongoose.model<InvestorDueDiligenceNoteDoc>('InvestorDueDiligenceNote', dueDiligenceNoteSchema);

// 2. InvestorComparison (Saved side-by-side business comparison history)
export interface InvestorComparisonDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  name: string;
  financialYear: string;
  businessIds: Types.ObjectId[];
  snapshot: Array<{
    businessId: string;
    legalName: string;
    categoryName: string;
    state: string;
    district: string;
    revenuePaise: number;
    netProfitPaise: number;
    netCashFlowPaise: number;
    lowStockAlerts: number;
    overBudgetProjects: number;
    hasFinancialData: boolean;
  }>;
  createdAt: Date;
}

const investorComparisonSchema = new Schema<InvestorComparisonDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 140 },
    financialYear: { type: String, required: true, match: INDIAN_FY_REGEX },
    businessIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Business' }],
      required: true,
      validate: {
        validator: (arr: unknown[]) => Array.isArray(arr) && arr.length >= 2 && arr.length <= 5,
        message: 'Comparison must include between 2 and 5 businesses',
      },
    },
    snapshot: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'investor_comparisons' },
);

investorComparisonSchema.index({ investorUserId: 1, createdAt: -1 });

export const InvestorComparisonModel =
  (mongoose.models.InvestorComparison as mongoose.Model<InvestorComparisonDoc> | undefined) ??
  mongoose.model<InvestorComparisonDoc>('InvestorComparison', investorComparisonSchema);
