import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export const PORTAL_TYPES = ['BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'CUSTOMER'] as const;
export type PortalType = (typeof PORTAL_TYPES)[number];

export const CONVERSATION_STATUSES = ['active', 'archived'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const MAX_CONVERSATION_MESSAGES = 100;

export interface StoredConversationMessage {
  messageId: string;
  sender: 'user' | 'assistant';
  content: string;
  summary?: string;
  intent?: string;
  status?: string;
  agentNames: string[];
  provider?: string;
  model?: string | null;
  confidence?: {
    intentScore: number;
    calibrated: boolean;
    method: string;
  };
  metrics?: unknown[];
  findings?: unknown[];
  risks?: unknown[];
  recommendations?: unknown[];
  sourceRecordIds: string[];
  limitations: string[];
  executionId?: string;
  createdAt: Date;
}

export interface StoredBusinessContext {
  businessId?: Types.ObjectId;
  businessName?: string;
  compareBusinessIds: Types.ObjectId[];
  financialYear?: string;
  lastIntent?: string;
}

export interface MasterAiConversationDoc extends Document {
  conversationId: string;
  userId: string;
  userRole: string;
  portalType: PortalType;
  title: string;
  businessContext: StoredBusinessContext;
  messages: StoredConversationMessage[];
  agentExecutionRefs: string[];
  status: ConversationStatus;
  createdAt: Date;
  updatedAt: Date;
}

const storedMessageSchema = new Schema<StoredConversationMessage>(
  {
    messageId: { type: String, required: true, trim: true },
    sender: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 8000 },
    summary: { type: String, maxlength: 1000 },
    intent: { type: String, trim: true },
    status: { type: String, trim: true },
    agentNames: { type: [String], default: [] },
    provider: { type: String, trim: true },
    model: { type: String, default: null },
    confidence: {
      intentScore: { type: Number },
      calibrated: { type: Boolean },
      method: { type: String },
    },
    metrics: { type: [Schema.Types.Mixed], default: [] },
    findings: { type: [Schema.Types.Mixed], default: [] },
    risks: { type: [Schema.Types.Mixed], default: [] },
    recommendations: { type: [Schema.Types.Mixed], default: [] },
    sourceRecordIds: { type: [String], default: [] },
    limitations: { type: [String], default: [] },
    executionId: { type: String, trim: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const masterAiConversationSchema = new Schema<MasterAiConversationDoc>(
  {
    conversationId: { type: String, required: true, unique: true, trim: true },
    userId: { type: String, required: true, trim: true, index: true },
    userRole: { type: String, required: true, trim: true },
    portalType: { type: String, enum: PORTAL_TYPES, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    businessContext: {
      businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
      businessName: { type: String, trim: true },
      compareBusinessIds: { type: [Schema.Types.ObjectId], default: [] },
      financialYear: { type: String, trim: true },
      lastIntent: { type: String, trim: true },
    },
    messages: { type: [storedMessageSchema], default: [] },
    agentExecutionRefs: { type: [String], default: [] },
    status: {
      type: String,
      enum: CONVERSATION_STATUSES,
      required: true,
      default: 'active',
      index: true,
    },
  },
  {
    collection: 'master_ai_conversations',
    timestamps: true,
    versionKey: false,
  },
);

masterAiConversationSchema.index({ userId: 1, status: 1, updatedAt: -1 });
masterAiConversationSchema.index({ userId: 1, portalType: 1, updatedAt: -1 });
masterAiConversationSchema.index({ 'businessContext.businessId': 1, updatedAt: -1 });

export const MasterAiConversationModel: Model<MasterAiConversationDoc> =
  (mongoose.models.MasterAiConversation as Model<MasterAiConversationDoc> | undefined) ??
  mongoose.model<MasterAiConversationDoc>(
    'MasterAiConversation',
    masterAiConversationSchema,
  );
