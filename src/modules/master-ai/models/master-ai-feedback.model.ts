import mongoose, { Document, Model, Schema } from 'mongoose';

export const FEEDBACK_RATINGS = ['helpful', 'not_helpful'] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number];

export interface MasterAiFeedbackDoc extends Document {
  userId: string;
  userRole: string;
  conversationId: string;
  messageId: string;
  agentType: string;
  rating: FeedbackRating;
  comment?: string;
  createdAt: Date;
  updatedAt: Date;
}

const masterAiFeedbackSchema = new Schema<MasterAiFeedbackDoc>(
  {
    userId: { type: String, required: true, trim: true, index: true },
    userRole: { type: String, required: true, trim: true },
    conversationId: { type: String, required: true, trim: true, index: true },
    messageId: { type: String, required: true, trim: true },
    agentType: { type: String, required: true, trim: true, index: true },
    rating: { type: String, enum: FEEDBACK_RATINGS, required: true, index: true },
    comment: { type: String, trim: true, maxlength: 1000 },
  },
  {
    collection: 'master_ai_feedback',
    timestamps: true,
    versionKey: false,
  },
);

masterAiFeedbackSchema.index(
  { userId: 1, conversationId: 1, messageId: 1 },
  { unique: true },
);
masterAiFeedbackSchema.index({ rating: 1, createdAt: -1 });
masterAiFeedbackSchema.index({ agentType: 1, rating: 1 });

export const MasterAiFeedbackModel: Model<MasterAiFeedbackDoc> =
  (mongoose.models.MasterAiFeedback as Model<MasterAiFeedbackDoc> | undefined) ??
  mongoose.model<MasterAiFeedbackDoc>('MasterAiFeedback', masterAiFeedbackSchema);
