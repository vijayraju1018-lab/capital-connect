import { ForbiddenError, NotFoundError } from '../../../core/errors';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { MasterAiConversationModel } from '../models/master-ai-conversation.model';
import {
  FeedbackRating,
  MasterAiFeedbackModel,
} from '../models/master-ai-feedback.model';

/**
 * Records user helpful / not_helpful feedback on an assistant message inside their own conversation.
 * Feedback is strictly observational — it NEVER modifies business records or auto-retrains models.
 */
export async function submitMasterAiFeedback(params: {
  auth: SrinuAuthContext;
  conversationId: string;
  messageId: string;
  agentType: string;
  rating: FeedbackRating;
  comment?: string;
}) {
  const conv = await MasterAiConversationModel.findOne({
    conversationId: params.conversationId,
  })
    .select('userId messages.messageId')
    .lean();

  if (!conv) {
    throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
  }
  if (conv.userId !== params.auth.userId) {
    throw new ForbiddenError(
      'You can only submit feedback for your own conversation messages',
      'FORBIDDEN_FEEDBACK_ACCESS',
    );
  }

  const messageExists = conv.messages.some((m) => m.messageId === params.messageId);
  if (!messageExists) {
    throw new NotFoundError('Message not found in conversation', 'MESSAGE_NOT_FOUND');
  }

  const record = await MasterAiFeedbackModel.findOneAndUpdate(
    {
      userId: params.auth.userId,
      conversationId: params.conversationId,
      messageId: params.messageId,
    },
    {
      $set: {
        userRole: params.auth.role,
        agentType: params.agentType.trim(),
        rating: params.rating,
        comment: params.comment?.trim() || undefined,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
    },
  ).lean();

  return {
    id: record._id.toString(),
    conversationId: record.conversationId,
    messageId: record.messageId,
    agentType: record.agentType,
    rating: record.rating,
    comment: record.comment ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * PII-free aggregate AI feedback statistics for authorized platform administrators.
 */
export async function getAdminMasterAiFeedbackSummary() {
  const [byRating, byAgent, byRole, recentComments] = await Promise.all([
    MasterAiFeedbackModel.aggregate<{ _id: FeedbackRating; count: number }>([
      { $group: { _id: '$rating', count: { $sum: 1 } } },
    ]),
    MasterAiFeedbackModel.aggregate<{
      _id: { agentType: string; rating: FeedbackRating };
      count: number;
    }>([
      { $group: { _id: { agentType: '$agentType', rating: '$rating' }, count: { $sum: 1 } } },
    ]),
    MasterAiFeedbackModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$userRole', count: { $sum: 1 } } },
    ]),
    MasterAiFeedbackModel.find({ comment: { $exists: true, $ne: '' } })
      .select('agentType userRole rating comment createdAt')
      .sort({ createdAt: -1 })
      .limit(15)
      .lean(),
  ]);

  const ratingMap = new Map(byRating.map((r) => [r._id, r.count]));
  const helpfulCount = ratingMap.get('helpful') ?? 0;
  const notHelpfulCount = ratingMap.get('not_helpful') ?? 0;
  const totalFeedback = helpfulCount + notHelpfulCount;
  const helpfulRatePercent =
    totalFeedback > 0 ? Number(((helpfulCount / totalFeedback) * 100).toFixed(2)) : null;

  const agentStatsMap = new Map<
    string,
    { agentType: string; helpful: number; notHelpful: number; total: number }
  >();
  for (const row of byAgent) {
    const entry = agentStatsMap.get(row._id.agentType) ?? {
      agentType: row._id.agentType,
      helpful: 0,
      notHelpful: 0,
      total: 0,
    };
    if (row._id.rating === 'helpful') entry.helpful += row.count;
    else entry.notHelpful += row.count;
    entry.total += row.count;
    agentStatsMap.set(row._id.agentType, entry);
  }

  return {
    totalFeedback,
    helpfulCount,
    notHelpfulCount,
    helpfulRatePercent,
    byAgentType: Array.from(agentStatsMap.values()).sort((a, b) => b.total - a.total),
    byRole: byRole.map((r) => ({ role: r._id, count: r.count })),
    recentComments: recentComments.map((c) => ({
      agentType: c.agentType,
      role: c.userRole,
      rating: c.rating,
      comment: c.comment,
      createdAt: c.createdAt,
    })),
    governanceNote:
      'Feedback metrics are strictly observational for human review and never automatically retrain models or alter business records.',
  };
}
