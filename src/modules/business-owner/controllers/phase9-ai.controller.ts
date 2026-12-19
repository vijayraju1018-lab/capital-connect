import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import { AiProviderContract } from '../ai/ai-provider.interface';
import { MasterAiAgentAdapter } from '../ai/master-ai-agent.interface';
import {
  deleteAiConversation,
  getAiConversationById,
  listAiConversations,
  sendAiChatMessage,
} from '../services/ai-chat.service';
import { getBusinessInsights, runRootCauseAnalysis } from '../services/ai-root-cause.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  aiChatRequestSchema,
  aiInsightsQuerySchema,
  aiRootCauseRequestSchema,
  listAiConversationsQuerySchema,
} from '../validators/phase9-ai.validators';

function parseParamId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

export function createPhase9AiControllers(
  aiProvider: AiProviderContract,
  masterAiAgent?: MasterAiAgentAdapter
) {
  return {
    chatWithAiAnalystHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = aiChatRequestSchema.parse(req.body);
      const data = await sendAiChatMessage(
        req.params.businessId,
        input,
        req.user,
        aiProvider,
        req.requestId
      );
      sendSuccess(res, {
        statusCode: 201,
        message: 'AI Business Analyst response generated',
        data,
      });
    }),

    listAiConversationsHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const query = listAiConversationsQuerySchema.parse(req.query);
      const { items, total } = await listAiConversations(
        req.params.businessId,
        req.user.userId,
        query
      );
      sendPaginated(res, {
        message: 'AI conversations retrieved successfully',
        data: items,
        page: query.page,
        limit: query.limit,
        total,
      });
    }),

    getAiConversationHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const conversationId = parseParamId(req.params.conversationId, 'conversationId');
      const data = await getAiConversationById(
        req.params.businessId,
        req.user.userId,
        conversationId
      );
      sendSuccess(res, { message: 'AI conversation retrieved successfully', data });
    }),

    deleteAiConversationHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const conversationId = parseParamId(req.params.conversationId, 'conversationId');
      const data = await deleteAiConversation(
        req.params.businessId,
        req.user.userId,
        conversationId,
        req.user,
        req.requestId
      );
      sendSuccess(res, { message: 'AI conversation deleted successfully', data });
    }),

    getAiInsightsHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const query = aiInsightsQuerySchema.parse(req.query);
      const data = await getBusinessInsights(
        req.params.businessId,
        query,
        req.user,
        masterAiAgent,
        req.requestId
      );
      sendSuccess(res, { message: 'Business insights generated successfully', data });
    }),

    runRootCauseAnalysisHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = aiRootCauseRequestSchema.parse(req.body ?? {});
      const data = await runRootCauseAnalysis(
        req.params.businessId,
        input,
        req.user,
        masterAiAgent,
        req.requestId
      );
      sendSuccess(res, {
        message: 'Evidence-based root-cause analysis completed',
        data,
      });
    }),
  };
}
