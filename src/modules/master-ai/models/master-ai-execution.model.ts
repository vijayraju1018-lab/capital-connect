import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import {
  AGENT_EXECUTION_STATUSES,
  AgentExecutionStatus,
  DataEnvironment,
  MASTER_AI_INTENTS,
  MASTER_AI_STATUSES,
  MasterAiAgentId,
  MasterAiIntent,
  MasterAiStatus,
} from '../contracts/master-ai.types';

export interface TrackedExecutionStep {
  stepId: string;
  name: string;
  agentId: MasterAiAgentId;
  capability: string;
  status: AgentExecutionStatus;
  attempts: number;
  startedAt?: Date;
  endedAt?: Date;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface TrackedDataSourceRef {
  sourceCollection: string;
  serviceName: string;
  recordCount: number;
  reportingPeriod?: string;
  syntheticData: boolean;
}

export interface MasterAiExecutionDoc extends Document {
  requestId: string;
  conversationId: string;
  userId: string;
  userRole: string;
  authorizedBusinessId?: Types.ObjectId;
  dataEnvironment: DataEnvironment;
  syntheticDataFlag: boolean;
  intent: MasterAiIntent;
  secondaryIntents: MasterAiIntent[];
  classificationMethod: string;
  selectedAgents: string[];
  executionSteps: TrackedExecutionStep[];
  startTime: Date;
  endTime: Date;
  durationMs: number;
  status: MasterAiStatus;
  providerUsed: string;
  modelUsed?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  executionErrors: Array<{ code: string; message: string; stepId?: string }>;
  dataSourceRefs: TrackedDataSourceRef[];
  sourceRecordIds: string[];
  summaryPreview?: string;
  createdAt: Date;
  updatedAt: Date;
}

const trackedStepSchema = new Schema<TrackedExecutionStep>(
  {
    stepId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    agentId: { type: String, required: true, trim: true },
    capability: { type: String, required: true, trim: true },
    status: { type: String, enum: AGENT_EXECUTION_STATUSES, required: true },
    attempts: { type: Number, required: true, default: 0 },
    startedAt: { type: Date },
    endedAt: { type: Date },
    durationMs: { type: Number },
    errorCode: { type: String, trim: true },
    errorMessage: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const trackedDataSourceSchema = new Schema<TrackedDataSourceRef>(
  {
    sourceCollection: { type: String, required: true, trim: true },
    serviceName: { type: String, required: true, trim: true },
    recordCount: { type: Number, required: true, default: 0 },
    reportingPeriod: { type: String, trim: true },
    syntheticData: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

const masterAiExecutionSchema = new Schema<MasterAiExecutionDoc>(
  {
    requestId: { type: String, required: true, unique: true, trim: true },
    conversationId: { type: String, required: true, trim: true, index: true },
    userId: { type: String, required: true, trim: true, index: true },
    userRole: { type: String, required: true, trim: true },
    authorizedBusinessId: { type: Schema.Types.ObjectId, ref: 'Business', index: true },
    dataEnvironment: {
      type: String,
      enum: ['lbi_dev', 'lbi_test', 'lbi_demo', 'lbi_prod'],
      required: true,
    },
    syntheticDataFlag: { type: Boolean, required: true, default: false },
    intent: { type: String, enum: MASTER_AI_INTENTS, required: true, index: true },
    secondaryIntents: { type: [String], enum: MASTER_AI_INTENTS, default: [] },
    classificationMethod: { type: String, required: true, trim: true },
    selectedAgents: { type: [String], default: [] },
    executionSteps: { type: [trackedStepSchema], default: [] },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    status: { type: String, enum: MASTER_AI_STATUSES, required: true, index: true },
    providerUsed: { type: String, required: true, trim: true },
    modelUsed: { type: String, trim: true },
    usage: {
      promptTokens: { type: Number },
      completionTokens: { type: Number },
      totalTokens: { type: Number },
    },
    executionErrors: {
      type: [
        {
          code: { type: String, required: true },
          message: { type: String, required: true, maxlength: 500 },
          stepId: { type: String },
          _id: false,
        },
      ],
      default: [],
    },
    dataSourceRefs: { type: [trackedDataSourceSchema], default: [] },
    sourceRecordIds: { type: [String], default: [] },
    summaryPreview: { type: String, trim: true, maxlength: 400 },
  },
  {
    collection: 'master_ai_executions',
    timestamps: true,
    versionKey: false,
  },
);

masterAiExecutionSchema.index({ userId: 1, createdAt: -1 });
masterAiExecutionSchema.index({ authorizedBusinessId: 1, createdAt: -1 });
masterAiExecutionSchema.index({ intent: 1, status: 1, createdAt: -1 });

export const MasterAiExecutionModel: Model<MasterAiExecutionDoc> =
  (mongoose.models.MasterAiExecution as Model<MasterAiExecutionDoc> | undefined) ??
  mongoose.model<MasterAiExecutionDoc>('MasterAiExecution', masterAiExecutionSchema);
