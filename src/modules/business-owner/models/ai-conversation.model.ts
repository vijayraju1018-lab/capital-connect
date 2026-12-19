import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';

export interface AiConversationMetricRef {
  label: string;
  value: string;
  source: string;
}

export interface AiConversationTurn {
  _id: Types.ObjectId;
  role: 'user' | 'assistant';
  content: string;
  citedSources: string[];
  referencedMetrics: AiConversationMetricRef[];
  limitations: string[];
  provider?: string;
  model?: string;
  createdAt: Date;
}

export interface AiConversationDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  userId: string;
  title: string;
  financialYear?: string;
  currency: CurrencyCode;
  messages: AiConversationTurn[];
  messageCount: number;
  lastMessageAt: Date;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const aiConversationMetricRefSchema = new Schema<AiConversationMetricRef>(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    value: { type: String, required: true, trim: true, maxlength: 80 },
    source: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const aiConversationTurnSchema = new Schema<AiConversationTurn>(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 5000 },
    citedSources: { type: [String], default: [] },
    referencedMetrics: { type: [aiConversationMetricRefSchema], default: [] },
    limitations: { type: [String], default: [] },
    provider: { type: String, trim: true },
    model: { type: String, trim: true },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: true }
);

const aiConversationSchema = new Schema<AiConversationDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    userId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    financialYear: { type: String, trim: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, default: 'INR', required: true },
    messages: { type: [aiConversationTurnSchema], default: [] },
    messageCount: { type: Number, required: true, default: 0 },
    lastMessageAt: { type: Date, required: true, default: Date.now },
    isArchived: { type: Boolean, required: true, default: false },
  },
  {
    collection: 'ai_conversations',
    timestamps: true,
  }
);

aiConversationSchema.index({ businessId: 1, userId: 1, lastMessageAt: -1 });
aiConversationSchema.index({ businessId: 1, _id: 1 });

export const AiConversationModel: Model<AiConversationDocument> =
  model<AiConversationDocument>('AiConversation', aiConversationSchema);
