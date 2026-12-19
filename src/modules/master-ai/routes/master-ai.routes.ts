import crypto from 'crypto';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../../config';
import { BadRequestError, ForbiddenError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import { computeAdminDashboard } from '../../admin/admin-governance.module';
import { SharedAuthConfig } from '../../auth/auth.config';
import { createAuthenticateMiddleware, requirePermissions } from '../../auth/auth.middleware';
import { isAdminRole, PERMISSIONS } from '../../auth/permissions';
import { BusinessModel } from '../../business-owner/models';
import { InvestorWatchlistModel } from '../../investor/investor-foundation.module';
import {
  conversationMessageRequestSchema,
  createConversationRequestSchema,
  executionIdParamSchema,
  exportMasterReportRequestSchema,
  listConversationsQuerySchema,
  masterAiChatRequestSchema,
  masterAiPlanRequestSchema,
  masterBusinessHealthRequestSchema,
  masterCompareBusinessesRequestSchema,
  masterInsightsQuerySchema,
  masterInvestorResearchRequestSchema,
  masterRiskAnalysisRequestSchema,
  submitFeedbackRequestSchema,
  updateConversationRequestSchema,
} from '../contracts/master-ai.validators';
import { computeAuthorizedBusinessHealth } from '../services/business-health.service';
import {
  createMasterConversation,
  deleteMasterConversation,
  getMasterConversation,
  listMasterConversations,
  sendMasterConversationMessage,
  updateMasterConversation,
} from '../services/conversation.service';
import {
  getAdminMasterAiFeedbackSummary,
  submitMasterAiFeedback,
} from '../services/feedback.service';
import {
  compareBusinessesForInvestor,
  generateInvestorDecisionResearch,
} from '../services/investor-decision.service';
import {
  MasterAiOrchestratorOptions,
  MasterAiOrchestratorService,
} from '../services/master-ai-orchestrator.service';
import { exportMasterAiPdfReport } from '../services/report-export.service';
import { runMasterRiskAnalysis } from '../services/risk-intelligence.service';
import { computeAuthorizedR2RiskScore } from '../services/risk-scoring-engine';
import { runRiskModelSyntheticValidation } from '../services/risk-validation.service';
import {
  createMasterAiApprovalTask,
  decideMasterAiApprovalTask,
  listMasterAiApprovalTasks,
} from '../services/approval-workflow.service';
import { z } from 'zod/v3';

export interface MasterAiRouterOptions extends MasterAiOrchestratorOptions {
  authConfig?: SharedAuthConfig;
  rateLimitMaxPerMinute?: number;
}

export function createMasterAiRouter(options: MasterAiRouterOptions = {}): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(options.authConfig);
  const orchestrator = new MasterAiOrchestratorService({
    registry: options.registry,
    providerService: options.providerService,
  });

  const aiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: options.rateLimitMaxPerMinute ?? env.AI_RATE_LIMIT_MAX_PER_MINUTE,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip ?? '127.0.0.1'),
    message: {
      success: false,
      error: {
        code: 'MASTER_AI_RATE_LIMITED',
        message: 'Too many Master AI requests. Please wait a minute and try again.',
      },
    },
  });

  router.use(authenticate);

  /**
   * POST /api/v1/ai/master/chat
   * Main Master AI conversational orchestration endpoint.
   */
  router.post(
    '/master/chat',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = masterAiChatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const requestId = req.requestId ?? `req_${crypto.randomUUID()}`;
      const outcome = await orchestrator.handleChat({
        requestId,
        auth: req.auth!,
        request: parsed.data,
      });

      sendSuccess(res, {
        statusCode: outcome.httpStatus,
        message:
          outcome.response.status === 'UNAUTHORIZED'
            ? 'Master AI request blocked by role authorization'
            : 'Master AI request processed',
        data: outcome.response,
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/capabilities
   * Returns role-filtered agent capabilities and provider availability (never exposes secrets).
   */
  router.get(
    '/master/capabilities',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const agents = await orchestrator.registry.discoverForRole(auth.role, auth.permissions);
      const capabilities = Array.from(
        new Set(
          agents.flatMap((agent) =>
            agent.capabilities.filter(
              (cap) => !agent.availability.unavailableCapabilities?.includes(cap),
            ),
          ),
        ),
      );

      sendSuccess(res, {
        message: 'Authorized Master AI capabilities discovered',
        data: {
          role: auth.role,
          providerAvailability: orchestrator.providerService.getAvailability(),
          availableCapabilities: capabilities,
          agents,
        },
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/agents
   * Lists registered specialized agents visible to the caller's role (Admins view full registry).
   */
  router.get(
    '/master/agents',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const agents = isAdminRole(auth.role)
        ? await orchestrator.registry.describeAll()
        : await orchestrator.registry.discoverForRole(auth.role, auth.permissions);

      sendSuccess(res, {
        message: 'Registered Master AI agents fetched',
        data: {
          role: auth.role,
          totalAgents: agents.length,
          agents,
        },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/plan
   * Generates a validated execution plan (DAG) without executing specialized agents.
   */
  router.post(
    '/master/plan',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = masterAiPlanRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const requestId = req.requestId ?? `req_${crypto.randomUUID()}`;
      const result = await orchestrator.generatePlan({
        requestId,
        auth: req.auth!,
        request: parsed.data,
      });

      sendSuccess(res, {
        message: 'Master AI execution plan generated',
        data: result,
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/executions/:id
   * Fetches an execution tracking record (strictly owner or ADMIN_AUDIT_READ only).
   */
  router.get(
    '/master/executions/:id',
    asyncHandler(async (req, res) => {
      const parsed = executionIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid execution ID parameter', 'INVALID_EXECUTION_ID');
      }

      const record = await orchestrator.getExecutionById({
        id: parsed.data.id,
        auth: req.auth!,
      });

      sendSuccess(res, {
        message: 'Master AI execution record fetched',
        data: { execution: record },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/risk-analysis
   * Runs the 10-category Master Risk Intelligence Engine for an owned business.
   */
  router.post(
    '/master/risk-analysis',
    aiRateLimiter,
    requirePermissions(PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN),
    asyncHandler(async (req, res) => {
      const parsed = masterRiskAnalysisRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const result = await runMasterRiskAnalysis({
        businessId: parsed.data.businessId,
        ownerId: req.auth!.userId,
        financialYear: parsed.data.financialYear,
        currency: parsed.data.currency,
        providerService: orchestrator.providerService,
      });

      sendSuccess(res, {
        message: 'Master risk analysis computed',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/business-health
   * Computes transparent 0-100 Business Health Score with historical comparison.
   */
  router.post(
    '/master/business-health',
    aiRateLimiter,
    requirePermissions(PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN),
    asyncHandler(async (req, res) => {
      const parsed = masterBusinessHealthRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const result = await computeAuthorizedBusinessHealth({
        businessId: parsed.data.businessId,
        ownerId: req.auth!.userId,
        financialYear: parsed.data.financialYear,
        currency: parsed.data.currency,
        providerService: orchestrator.providerService,
      });

      sendSuccess(res, {
        message: 'Business health score computed',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/investor-research
   * Generates evidence-based investor research & due-diligence readiness dossier.
   */
  router.post(
    '/master/investor-research',
    aiRateLimiter,
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      const parsed = masterInvestorResearchRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const dossier = await generateInvestorDecisionResearch({
        businessId: parsed.data.businessId,
        investorUserId: req.auth!.userId,
        financialYear: parsed.data.financialYear,
        providerService: orchestrator.providerService,
      });

      sendSuccess(res, {
        message: 'Investor decision research dossier generated',
        data: dossier,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/compare-businesses
   * Side-by-side comparison over 2-5 approved, discoverable businesses.
   */
  router.post(
    '/master/compare-businesses',
    aiRateLimiter,
    requirePermissions(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    asyncHandler(async (req, res) => {
      const parsed = masterCompareBusinessesRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const comparison = await compareBusinessesForInvestor({
        businessIds: parsed.data.businessIds,
        investorUserId: req.auth!.userId,
        financialYear: parsed.data.financialYear,
        providerService: orchestrator.providerService,
      });

      sendSuccess(res, {
        message: 'Investor business comparison generated',
        data: comparison,
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/insights
   * Role-aware unified Decision Intelligence summary (Business Owner, Investor, Admin).
   */
  router.get(
    '/master/insights',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = masterInsightsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const auth = req.auth!;
      if (auth.role === 'CUSTOMER') {
        throw new ForbiddenError(
          'Customer accounts cannot access private business or investor decision insights',
          'FORBIDDEN_DECISION_INSIGHTS',
        );
      }

      if (auth.role === 'BUSINESS_OWNER') {
        let targetBusinessId = parsed.data.businessId;
        if (!targetBusinessId) {
          const owned = await BusinessModel.findOne({ ownerId: auth.userId, isActive: true })
            .select('_id')
            .sort({ createdAt: -1 })
            .lean();
          targetBusinessId = owned?._id.toString();
        }
        if (!targetBusinessId) {
          sendSuccess(res, {
            message: 'No active business found for decision insights',
            data: {
              role: auth.role,
              status: 'INSUFFICIENT_DATA',
              health: null,
              riskAnalysis: null,
              note: 'Register an active business to unlock Business Health & Risk Intelligence.',
            },
          });
          return;
        }

        const [health, riskAnalysis] = await Promise.all([
          computeAuthorizedBusinessHealth({
            businessId: targetBusinessId,
            ownerId: auth.userId,
            financialYear: parsed.data.financialYear,
            providerService: orchestrator.providerService,
            persistSnapshot: false,
          }),
          runMasterRiskAnalysis({
            businessId: targetBusinessId,
            ownerId: auth.userId,
            financialYear: parsed.data.financialYear,
            providerService: orchestrator.providerService,
          }),
        ]);

        sendSuccess(res, {
          message: 'Business Owner decision insights computed',
          data: {
            role: auth.role,
            status: health.status === 'INSUFFICIENT_DATA' && riskAnalysis.status === 'INSUFFICIENT_DATA'
              ? 'INSUFFICIENT_DATA'
              : 'SUCCESS',
            health,
            riskAnalysis,
          },
        });
        return;
      }

      if (auth.role === 'INVESTOR') {
        const watchlist = await InvestorWatchlistModel.find({ investorUserId: auth.userId })
          .select('businessId')
          .limit(5)
          .lean();
        const dossiers = [];
        for (const item of watchlist) {
          try {
            dossiers.push(
              await generateInvestorDecisionResearch({
                businessId: item.businessId.toString(),
                investorUserId: auth.userId,
                financialYear: parsed.data.financialYear,
                skipAiNarrative: true,
              }),
            );
          } catch {
            // Skip businesses whose disclosure was revoked
          }
        }

        sendSuccess(res, {
          message: 'Investor decision insights computed',
          data: {
            role: auth.role,
            status: dossiers.length > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
            watchlistedDossiersCount: dossiers.length,
            watchlistedDossiers: dossiers,
            disclaimer:
              'Evidence-based informational insights only. Does not execute investments or issue regulated buy/sell advice.',
          },
        });
        return;
      }

      if (isAdminRole(auth.role)) {
        const dashboard = await computeAdminDashboard();
        sendSuccess(res, {
          message: 'Admin platform decision insights computed',
          data: {
            role: auth.role,
            status: 'SUCCESS',
            kpis: dashboard.kpis,
            verificationWorkload: dashboard.verificationWorkload,
            note: 'Strictly PII-free administrative governance insights.',
          },
        });
        return;
      }

      throw new ForbiddenError('Role not authorized for decision insights', 'FORBIDDEN_DECISION_INSIGHTS');
    }),
  );

  /**
   * POST /api/v1/ai/master/conversations
   * Starts a new persistent multi-turn conversation scoped to the authenticated user & portal.
   */
  router.post(
    '/master/conversations',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = createConversationRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const conversation = await createMasterConversation({
        auth: req.auth!,
        ...parsed.data,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Master AI conversation created',
        data: { conversation },
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/conversations
   * Lists the authenticated user's own conversations with pagination.
   */
  router.get(
    '/master/conversations',
    asyncHandler(async (req, res) => {
      const parsed = listConversationsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid conversation list query', 'MASTER_AI_VALIDATION_ERROR');
      }

      const result = await listMasterConversations({
        auth: req.auth!,
        ...parsed.data,
      });

      sendSuccess(res, {
        message: 'Master AI conversations fetched',
        data: result,
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/conversations/:id
   * Fetches full message history for the authenticated user's own conversation.
   */
  router.get(
    '/master/conversations/:id',
    asyncHandler(async (req, res) => {
      const parsed = executionIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid conversation ID', 'INVALID_CONVERSATION_ID');
      }

      const conversation = await getMasterConversation({
        auth: req.auth!,
        conversationId: parsed.data.id,
      });

      sendSuccess(res, {
        message: 'Master AI conversation fetched',
        data: { conversation },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/conversations/:id/messages
   * Sends a context-aware follow-up message in an owned active conversation.
   */
  router.post(
    '/master/conversations/:id/messages',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const paramParsed = executionIdParamSchema.safeParse(req.params);
      if (!paramParsed.success) {
        throw new BadRequestError('Invalid conversation ID', 'INVALID_CONVERSATION_ID');
      }
      const bodyParsed = conversationMessageRequestSchema.safeParse(req.body);
      if (!bodyParsed.success) {
        throw new BadRequestError(
          bodyParsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const requestId = req.requestId ?? `req_${crypto.randomUUID()}`;
      const result = await sendMasterConversationMessage({
        auth: req.auth!,
        conversationId: paramParsed.data.id,
        requestId,
        query: bodyParsed.data.query,
        businessId: bodyParsed.data.businessId,
        compareBusinessIds: bodyParsed.data.compareBusinessIds,
        financialYear: bodyParsed.data.financialYear,
        orchestrator,
      });

      sendSuccess(res, {
        statusCode: result.httpStatus,
        message:
          result.response.status === 'UNAUTHORIZED'
            ? 'Master AI request blocked by role authorization'
            : 'Master AI conversation message processed',
        data: result,
      });
    }),
  );

  /**
   * PATCH /api/v1/ai/master/conversations/:id
   * Renames or archives/unarchives the authenticated user's own conversation.
   */
  router.patch(
    '/master/conversations/:id',
    asyncHandler(async (req, res) => {
      const paramParsed = executionIdParamSchema.safeParse(req.params);
      if (!paramParsed.success) {
        throw new BadRequestError('Invalid conversation ID', 'INVALID_CONVERSATION_ID');
      }
      const bodyParsed = updateConversationRequestSchema.safeParse(req.body);
      if (!bodyParsed.success) {
        throw new BadRequestError(
          bodyParsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const conversation = await updateMasterConversation({
        auth: req.auth!,
        conversationId: paramParsed.data.id,
        ...bodyParsed.data,
      });

      sendSuccess(res, {
        message: 'Master AI conversation updated',
        data: { conversation },
      });
    }),
  );

  /**
   * DELETE /api/v1/ai/master/conversations/:id
   * Deletes the authenticated user's own conversation.
   */
  router.delete(
    '/master/conversations/:id',
    asyncHandler(async (req, res) => {
      const paramParsed = executionIdParamSchema.safeParse(req.params);
      if (!paramParsed.success) {
        throw new BadRequestError('Invalid conversation ID', 'INVALID_CONVERSATION_ID');
      }

      const result = await deleteMasterConversation({
        auth: req.auth!,
        conversationId: paramParsed.data.id,
      });

      sendSuccess(res, {
        message: 'Master AI conversation deleted',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/feedback
   * Submits helpful / not_helpful user feedback for an assistant message.
   */
  router.post(
    '/master/feedback',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = submitFeedbackRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const feedback = await submitMasterAiFeedback({
        auth: req.auth!,
        ...parsed.data,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Master AI feedback recorded',
        data: { feedback },
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/feedback/summary
   * Authorized admin-level aggregate AI feedback statistics (PII-free).
   */
  router.get(
    '/master/feedback/summary',
    requirePermissions(PERMISSIONS.ADMIN_ANALYTICS_READ),
    asyncHandler(async (_req, res) => {
      const summary = await getAdminMasterAiFeedbackSummary();
      sendSuccess(res, {
        message: 'Master AI feedback summary computed',
        data: summary,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/reports/export
   * Exports an authorized Master AI PDF report with SHA-256 checksum header.
   */
  router.post(
    '/master/reports/export',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = exportMasterReportRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const exported = await exportMasterAiPdfReport({
        auth: req.auth!,
        reportType: parsed.data.reportType,
        businessId: parsed.data.businessId,
        compareBusinessIds: parsed.data.compareBusinessIds,
        financialYear: parsed.data.financialYear,
        horizonMonths: parsed.data.horizonMonths,
        providerService: orchestrator.providerService,
      });

      res.status(200);
      res.setHeader('Content-Type', exported.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.fileName}"`);
      res.setHeader('X-LBI-Report-Type', exported.reportType);
      res.setHeader('X-LBI-Report-Pages', String(exported.pageCount));
      res.setHeader('X-LBI-Report-SHA256', exported.sha256Checksum);
      res.send(exported.buffer);
    }),
  );

  /**
   * POST /api/v1/ai/master/risk-score
   * Fast-track R2 deterministic explainable business risk scoring (0-100, top 3 reasons, metrics, red flags, mitigations).
   */
  router.post(
    '/master/risk-score',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = masterRiskAnalysisRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const auth = req.auth!;
      const result = await computeAuthorizedR2RiskScore({
        businessId: parsed.data.businessId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        financialYear: parsed.data.financialYear,
      });

      sendSuccess(res, {
        message: 'Deterministic business risk score computed',
        data: result,
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/risk-validation
   * Runs the reproducible 100-business synthetic validation benchmark (in-memory only) and reports actual ROC-AUC, precision, recall, and confusion matrix.
   */
  router.get(
    '/master/risk-validation',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      if (auth.role === 'CUSTOMER') {
        throw new ForbiddenError(
          'Customers cannot access risk model validation metrics',
          'RISK_VALIDATION_FORBIDDEN',
        );
      }

      const thresholdRaw = req.query.threshold ? Number(req.query.threshold) : 50;
      const threshold =
        Number.isFinite(thresholdRaw) && thresholdRaw >= 1 && thresholdRaw <= 99 ? thresholdRaw : 50;
      const report = runRiskModelSyntheticValidation(threshold, 100);

      sendSuccess(res, {
        message: 'Synthetic 100-business risk model validation computed',
        data: report,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/approvals
   * Proposes an AI task requiring explicit human approval (blocks prohibited actions with 403).
   */
  router.post(
    '/master/approvals',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          actionType: z.string().trim().min(3).max(100),
          targetType: z.string().trim().min(2).max(80),
          targetId: z.string().trim().min(2).max(120),
          proposedSummary: z.string().trim().min(5).max(500),
          rationale: z.string().trim().min(5).max(1000),
          payload: z.record(z.unknown()).optional(),
          executionId: z.string().trim().optional(),
          conversationId: z.string().trim().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid AI approval task payload', 'MASTER_AI_VALIDATION_ERROR');
      }

      const task = await createMasterAiApprovalTask({
        auth: req.auth!,
        ...parsed.data,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'AI approval task created and queued for human review',
        data: { task },
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/approvals
   * Lists pending/decided AI approval tasks scoped by role.
   */
  router.get(
    '/master/approvals',
    asyncHandler(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const tasks = await listMasterAiApprovalTasks({
        auth: req.auth!,
        status,
      });

      sendSuccess(res, {
        message: 'AI approval tasks fetched',
        data: { tasks },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/approvals/:taskId/decision
   * Records authorized human APPROVE or REJECT decision with mandatory reason and audit log.
   */
  router.post(
    '/master/approvals/:taskId/decision',
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          decision: z.enum(['APPROVE', 'REJECT']),
          reason: z.string().trim().min(5).max(500),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Decision (APPROVE|REJECT) and reason (min 5 chars) are required', 'MASTER_AI_VALIDATION_ERROR');
      }

      const task = await decideMasterAiApprovalTask({
        auth: req.auth!,
        taskId: String(req.params.taskId ?? ''),
        decision: parsed.data.decision,
        reason: parsed.data.reason,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: `AI approval task ${task.status.toLowerCase()}`,
        data: { task },
      });
    }),
  );

  return router;
}
