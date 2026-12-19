import crypto from 'crypto';
import mongoose from 'mongoose';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../core/errors';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { isAdminRole, Role } from '../../auth/permissions';
import { BusinessModel } from '../../business-owner/models';
import { MasterAIResponse } from '../contracts/master-ai.types';
import {
  ConversationStatus,
  MasterAiConversationDoc,
  MasterAiConversationModel,
  MAX_CONVERSATION_MESSAGES,
  PortalType,
} from '../models/master-ai-conversation.model';
import { MasterAiOrchestratorService } from './master-ai-orchestrator.service';

const CONTEXT_WINDOW_TURNS = 6;

export function resolvePortalTypeForRole(role: Role): PortalType {
  if (role === 'BUSINESS_OWNER') return 'BUSINESS_OWNER';
  if (role === 'INVESTOR') return 'INVESTOR';
  if (role === 'CUSTOMER') return 'CUSTOMER';
  return 'ADMIN';
}

async function validateAndResolveBusinessContext(params: {
  auth: SrinuAuthContext;
  businessId?: string;
  compareBusinessIds?: readonly string[];
}): Promise<{
  businessId?: mongoose.Types.ObjectId;
  businessName?: string;
  compareBusinessIds: mongoose.Types.ObjectId[];
}> {
  const { auth, businessId, compareBusinessIds } = params;
  let resolvedBizId: mongoose.Types.ObjectId | undefined;
  let resolvedBizName: string | undefined;
  const resolvedCompareIds: mongoose.Types.ObjectId[] = [];

  if (auth.role === 'BUSINESS_OWNER' && businessId) {
    const owned = await BusinessModel.findOne({
      _id: businessId,
      ownerId: auth.userId,
      isActive: true,
    })
      .select('_id businessName')
      .lean();
    if (!owned) {
      throw new ForbiddenError(
        'Cannot attach unowned businessId to conversation context',
        'FORBIDDEN_BUSINESS_OWNERSHIP',
      );
    }
    resolvedBizId = owned._id;
    resolvedBizName = owned.businessName;
  } else if (auth.role === 'INVESTOR') {
    if (businessId) {
      const disc = await BusinessModel.findOne({
        _id: businessId,
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('_id businessName')
        .lean();
      if (!disc) {
        throw new ForbiddenError(
          'Cannot attach non-discoverable businessId to investor conversation',
          'FORBIDDEN_INVESTOR_BUSINESS_ACCESS',
        );
      }
      resolvedBizId = disc._id;
      resolvedBizName = disc.businessName;
    }
    if (compareBusinessIds && compareBusinessIds.length > 0) {
      const unique = Array.from(new Set(compareBusinessIds));
      const found = await BusinessModel.find({
        _id: { $in: unique },
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('_id')
        .lean();
      if (found.length !== unique.length) {
        throw new ForbiddenError(
          'One or more comparison businessIds are not approved or investor-discoverable',
          'FORBIDDEN_INVESTOR_COMPARISON',
        );
      }
      for (const b of found) resolvedCompareIds.push(b._id);
    }
  } else if (isAdminRole(auth.role) && businessId) {
    const biz = await BusinessModel.findById(businessId).select('_id businessName').lean();
    if (biz) {
      resolvedBizId = biz._id;
      resolvedBizName = biz.businessName;
    }
  }
  // CUSTOMER never attaches private business financial context.

  return {
    businessId: resolvedBizId,
    businessName: resolvedBizName,
    compareBusinessIds: resolvedCompareIds,
  };
}

/**
 * Resolves context-aware follow-up queries using server-side stored conversation context
 * (never relies solely on external LLM memory and never weakens RBAC).
 */
function buildContextAwareQuery(params: {
  rawQuery: string;
  role: Role;
  conversation: MasterAiConversationDoc;
}): { effectiveQuery: string; recentContextSummary: string } {
  const trimmed = params.rawQuery.trim();
  const recentMessages = params.conversation.messages.slice(-CONTEXT_WINDOW_TURNS);
  const recentContextSummary = recentMessages
    .map((m) => `${m.sender.toUpperCase()}: ${m.content.slice(0, 220)}`)
    .join(' | ');

  // Carry forward explicit comparison context on follow-up prompts like
  // "Which business has higher operational risk?"
  if (
    params.role === 'INVESTOR' &&
    params.conversation.businessContext.compareBusinessIds.length >= 2 &&
    /\b(which\s+(business|one|company)|higher\s+(operational\s+)?risk|lower\s+risk|better\s+margin|compare\s+their)\b/i.test(
      trimmed,
    )
  ) {
    return {
      effectiveQuery: `Compare these two businesses and evaluate: ${trimmed}`,
      recentContextSummary,
    };
  }

  // Carry forward improvement follow-up like "What can I improve next month?"
  if (
    params.role === 'BUSINESS_OWNER' &&
    /\b(what\s+can\s+i\s+improve|how\s+can\s+i\s+fix\s+that|what\s+should\s+i\s+do\s+next)\b/i.test(
      trimmed,
    )
  ) {
    return {
      effectiveQuery: `Business recommendation: how can I improve profit and efficiency — ${trimmed}`,
      recentContextSummary,
    };
  }

  return { effectiveQuery: trimmed, recentContextSummary };
}

export async function createMasterConversation(params: {
  auth: SrinuAuthContext;
  title?: string;
  businessId?: string;
  compareBusinessIds?: readonly string[];
  financialYear?: string;
}) {
  const portalType = resolvePortalTypeForRole(params.auth.role);
  const ctx = await validateAndResolveBusinessContext({
    auth: params.auth,
    businessId: params.businessId,
    compareBusinessIds: params.compareBusinessIds,
  });

  const conversationId = `conv_${crypto.randomUUID()}`;
  const doc = await MasterAiConversationModel.create({
    conversationId,
    userId: params.auth.userId,
    userRole: params.auth.role,
    portalType,
    title: params.title?.trim() || `${portalType.replace('_', ' ')} AI Session`,
    businessContext: {
      businessId: ctx.businessId,
      businessName: ctx.businessName,
      compareBusinessIds: ctx.compareBusinessIds,
      financialYear: params.financialYear,
    },
    messages: [],
    agentExecutionRefs: [],
    status: 'active',
  });

  return doc.toObject();
}

export async function listMasterConversations(params: {
  auth: SrinuAuthContext;
  status?: ConversationStatus;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.max(1, Math.min(50, params.limit ?? 20));
  const filter: Record<string, unknown> = {
    userId: params.auth.userId,
    portalType: resolvePortalTypeForRole(params.auth.role),
  };
  if (params.status) {
    filter.status = params.status;
  }

  const [items, total] = await Promise.all([
    MasterAiConversationModel.find(filter)
      .select(
        'conversationId userId userRole portalType title businessContext status createdAt updatedAt messages',
      )
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    MasterAiConversationModel.countDocuments(filter),
  ]);

  return {
    conversations: items.map((c) => ({
      conversationId: c.conversationId,
      title: c.title,
      portalType: c.portalType,
      status: c.status,
      businessContext: {
        businessId: c.businessContext?.businessId?.toString(),
        businessName: c.businessContext?.businessName,
        compareBusinessIds: (c.businessContext?.compareBusinessIds ?? []).map((id) =>
          id.toString(),
        ),
        financialYear: c.businessContext?.financialYear,
        lastIntent: c.businessContext?.lastIntent,
      },
      messageCount: c.messages.length,
      lastMessagePreview:
        c.messages.length > 0 ? c.messages[c.messages.length - 1].content.slice(0, 140) : null,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function loadOwnedConversation(
  auth: SrinuAuthContext,
  conversationId: string,
): Promise<MasterAiConversationDoc> {
  const conv = await MasterAiConversationModel.findOne({ conversationId });
  if (!conv) {
    throw new NotFoundError('Master AI conversation not found', 'CONVERSATION_NOT_FOUND');
  }
  if (conv.userId !== auth.userId) {
    throw new ForbiddenError(
      'You do not have permission to access another user conversation',
      'FORBIDDEN_CONVERSATION_ACCESS',
    );
  }
  return conv;
}

export async function getMasterConversation(params: {
  auth: SrinuAuthContext;
  conversationId: string;
}) {
  const conv = await loadOwnedConversation(params.auth, params.conversationId);
  return conv.toObject();
}

export async function updateMasterConversation(params: {
  auth: SrinuAuthContext;
  conversationId: string;
  title?: string;
  status?: ConversationStatus;
}) {
  const conv = await loadOwnedConversation(params.auth, params.conversationId);
  if (params.title !== undefined) {
    conv.title = params.title.trim();
  }
  if (params.status !== undefined) {
    conv.status = params.status;
  }
  await conv.save();
  return conv.toObject();
}

export async function deleteMasterConversation(params: {
  auth: SrinuAuthContext;
  conversationId: string;
}) {
  const conv = await loadOwnedConversation(params.auth, params.conversationId);
  await MasterAiConversationModel.deleteOne({ _id: conv._id, userId: params.auth.userId });
  return { deleted: true, conversationId: params.conversationId };
}

export async function sendMasterConversationMessage(params: {
  auth: SrinuAuthContext;
  conversationId: string;
  requestId: string;
  query: string;
  businessId?: string;
  compareBusinessIds?: readonly string[];
  financialYear?: string;
  orchestrator: MasterAiOrchestratorService;
}): Promise<{
  httpStatus: number;
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  contextWindowTurnsUsed: number;
  response: MasterAIResponse;
}> {
  const conv = await loadOwnedConversation(params.auth, params.conversationId);
  if (conv.status === 'archived') {
    throw new BadRequestError(
      'Cannot send messages to an archived conversation. Unarchive or start a new conversation.',
      'CONVERSATION_ARCHIVED',
    );
  }
  if (conv.messages.length + 2 > MAX_CONVERSATION_MESSAGES) {
    throw new BadRequestError(
      `Conversation reached maximum message limit (${MAX_CONVERSATION_MESSAGES}). Please start a new conversation.`,
      'CONVERSATION_LIMIT_REACHED',
    );
  }

  // Merge new context overrides with stored server-side conversation context
  const incomingBusinessId =
    params.businessId ?? conv.businessContext.businessId?.toString();
  const incomingCompareIds =
    params.compareBusinessIds && params.compareBusinessIds.length > 0
      ? params.compareBusinessIds
      : conv.businessContext.compareBusinessIds.map((id) => id.toString());
  const incomingFy = params.financialYear ?? conv.businessContext.financialYear;

  // Validate any newly provided context before invoking orchestrator
  if (params.businessId || (params.compareBusinessIds && params.compareBusinessIds.length > 0)) {
    const validated = await validateAndResolveBusinessContext({
      auth: params.auth,
      businessId: incomingBusinessId,
      compareBusinessIds: incomingCompareIds,
    });
    if (validated.businessId) {
      conv.businessContext.businessId = validated.businessId;
      conv.businessContext.businessName = validated.businessName;
    }
    if (validated.compareBusinessIds.length > 0) {
      conv.businessContext.compareBusinessIds = validated.compareBusinessIds;
    }
  }
  if (incomingFy) {
    conv.businessContext.financialYear = incomingFy;
  }

  const contextWindowTurnsUsed = Math.min(conv.messages.length, CONTEXT_WINDOW_TURNS);
  const { effectiveQuery } = buildContextAwareQuery({
    rawQuery: params.query,
    role: params.auth.role,
    conversation: conv,
  });

  const outcome = await params.orchestrator.handleChat({
    requestId: params.requestId,
    auth: params.auth,
    request: {
      query: effectiveQuery,
      conversationId: conv.conversationId,
      businessId: incomingBusinessId,
      compareBusinessIds: incomingCompareIds,
      financialYear: incomingFy,
    },
  });

  const userMessageId = `msg_${crypto.randomUUID()}`;
  const assistantMessageId = `msg_${crypto.randomUUID()}`;
  const now = new Date();

  // Auto-title conversation on first message if it still has a generic default title
  if (conv.messages.length === 0 && /AI Session$/i.test(conv.title)) {
    conv.title = params.query.trim().slice(0, 72);
  }

  conv.businessContext.lastIntent = outcome.response.intent;
  if (
    !conv.businessContext.businessId &&
    params.auth.role === 'BUSINESS_OWNER' &&
    outcome.response.sourceRecordIds.length > 0 &&
    mongoose.Types.ObjectId.isValid(outcome.response.sourceRecordIds[0])
  ) {
    const owned = await BusinessModel.findOne({
      _id: outcome.response.sourceRecordIds[0],
      ownerId: params.auth.userId,
      isActive: true,
    })
      .select('_id businessName')
      .lean();
    if (owned) {
      conv.businessContext.businessId = owned._id;
      conv.businessContext.businessName = owned.businessName;
    }
  }

  conv.messages.push(
    {
      messageId: userMessageId,
      sender: 'user',
      content: params.query.trim(),
      agentNames: [],
      sourceRecordIds: [],
      limitations: [],
      createdAt: now,
    },
    {
      messageId: assistantMessageId,
      sender: 'assistant',
      content: outcome.response.answer,
      summary: outcome.response.summary,
      intent: outcome.response.intent,
      status: outcome.response.status,
      agentNames: [...outcome.response.agentNames],
      provider: outcome.response.provider,
      model: outcome.response.model,
      confidence: {
        intentScore: outcome.response.confidence.intentScore,
        calibrated: outcome.response.confidence.calibrated,
        method: outcome.response.confidence.method,
      },
      metrics: [...outcome.response.metrics],
      findings: [...outcome.response.findings],
      risks: [...outcome.response.risks],
      recommendations: [...outcome.response.recommendations],
      sourceRecordIds: [...outcome.response.sourceRecordIds],
      limitations: [...outcome.response.limitations],
      executionId: outcome.response.executionId,
      createdAt: new Date(),
    },
  );

  if (outcome.response.executionId) {
    conv.agentExecutionRefs.push(outcome.response.executionId);
  }

  await conv.save();

  return {
    httpStatus: outcome.httpStatus,
    conversationId: conv.conversationId,
    userMessageId,
    assistantMessageId,
    contextWindowTurnsUsed,
    response: outcome.response,
  };
}
