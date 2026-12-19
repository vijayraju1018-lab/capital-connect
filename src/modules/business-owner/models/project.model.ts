import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  MILESTONE_STATUSES,
  MilestoneStatus,
  PROJECT_STATUSES,
  ProjectStatus,
} from '../constants/phase7-operations.constants';

export interface ProjectMilestone {
  _id: Types.ObjectId;
  title: string;
  description?: string;
  dueDate: Date;
  status: MilestoneStatus;
  weightPercent: number;
  completedAt?: Date;
}

export interface ProjectAssignment {
  _id: Types.ObjectId;
  memberName: string;
  role: string;
  userId?: string;
  email?: string;
  assignedAt: Date;
  isActive: boolean;
}

export interface ProjectDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  projectCode: string;
  name: string;
  description?: string;
  objectives: string[];
  currency: CurrencyCode;
  budgetAmount: Types.Decimal128;
  allocatedBudget: Types.Decimal128;
  startDate: Date;
  targetEndDate: Date;
  actualEndDate?: Date;
  status: ProjectStatus;
  milestones: ProjectMilestone[];
  assignments: ProjectAssignment[];
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const projectMilestoneSchema = new Schema<ProjectMilestone>(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 500 },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: MILESTONE_STATUSES, default: 'pending', required: true },
    weightPercent: { type: Number, default: 0, min: 0, max: 100 },
    completedAt: { type: Date },
  },
  { _id: true }
);

const projectAssignmentSchema = new Schema<ProjectAssignment>(
  {
    memberName: { type: String, required: true, trim: true, maxlength: 120 },
    role: { type: String, required: true, trim: true, maxlength: 100 },
    userId: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    assignedAt: { type: Date, required: true, default: Date.now },
    isActive: { type: Boolean, default: true, required: true },
  },
  { _id: true }
);

const projectSchema = new Schema<ProjectDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    projectCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    objectives: { type: [String], default: [] },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    budgetAmount: { type: Schema.Types.Decimal128, required: true },
    allocatedBudget: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    startDate: { type: Date, required: true },
    targetEndDate: { type: Date, required: true },
    actualEndDate: { type: Date },
    status: { type: String, enum: PROJECT_STATUSES, default: 'planning', required: true },
    milestones: { type: [projectMilestoneSchema], default: [] },
    assignments: { type: [projectAssignmentSchema], default: [] },
    createdBy: { type: String, required: true, trim: true },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'projects',
    timestamps: true,
  }
);

projectSchema.index({ businessId: 1, projectCode: 1 }, { unique: true });
projectSchema.index({ businessId: 1, status: 1, createdAt: -1 });

export const ProjectModel: Model<ProjectDocument> = model<ProjectDocument>(
  'Project',
  projectSchema
);
