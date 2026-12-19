import mongoose, { Document, Model, Schema } from 'mongoose';

export const AI_ACTION_TIERS = [
  'READ_ONLY',
  'REVERSIBLE_INTERNAL',
  'APPROVAL_REQUIRED',
  'PROHIBITED',
] as const;
export type AiActionTier = (typeof AI_ACTION_TIERS)[number];

export const APPROVAL_TASK_STATUSES = [
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'EXECUTED',
  'FAILED',
] as const;
export type ApprovalTaskStatus = (typeof APPROVAL_TASK_STATUSES)[number];

export interface MasterAiApprovalTaskDoc extends Document {
  taskId: string;
  executionId?: string;
  conversationId?: string;
  requestedByUserId: string;
  requestedByRole: string;
  actionType: string;
  actionTier: AiActionTier;
  targetType: string;
  targetId: string;
  proposedSummary: string;
  rationale: string;
  payload: Record<string, unknown>;
  status: ApprovalTaskStatus;
  decidedByUserId?: string;
  decidedByRole?: string;
  decisionReason?: string;
  decidedAt?: Date;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const masterAiApprovalTaskSchema = new Schema<MasterAiApprovalTaskDoc>(
  {
    taskId: { type: String, required: true, unique: true, trim: true },
    executionId: { type: String, trim: true },
    conversationId: { type: String, trim: true },
    requestedByUserId: { type: String, required: true, trim: true, index: true },
    requestedByRole: { type: String, required: true, trim: true },
    actionType: { type: String, required: true, trim: true, maxlength: 100 },
    actionTier: { type: String, enum: AI_ACTION_TIERS, required: true },
    targetType: { type: String, required: true, trim: true, maxlength: 80 },
    targetId: { type: String, required: true, trim: true, maxlength: 120 },
    proposedSummary: { type: String, required: true, trim: true, maxlength: 500 },
    rationale: { type: String, required: true, trim: true, maxlength: 1000 },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: APPROVAL_TASK_STATUSES,
      default: 'PENDING_APPROVAL',
      required: true,
      index: true,
    },
    decidedByUserId: { type: String, trim: true },
    decidedByRole: { type: String, trim: true },
    decisionReason: { type: String, trim: true, maxlength: 500 },
    decidedAt: { type: Date },
    retryCount: { type: Number, default: 0, min: 0 },
  },
  {
    collection: 'master_ai_approval_tasks',
    timestamps: true,
    versionKey: false,
  },
);

masterAiApprovalTaskSchema.index({ status: 1, createdAt: -1 });
masterAiApprovalTaskSchema.index({ requestedByUserId: 1, createdAt: -1 });
masterAiApprovalTaskSchema.index({ targetType: 1, targetId: 1 });

export const MasterAiApprovalTaskModel: Model<MasterAiApprovalTaskDoc> =
  (mongoose.models.MasterAiApprovalTask as Model<MasterAiApprovalTaskDoc> | undefined) ??
  mongoose.model<MasterAiApprovalTaskDoc>(
    'MasterAiApprovalTask',
    masterAiApprovalTaskSchema,
  );
