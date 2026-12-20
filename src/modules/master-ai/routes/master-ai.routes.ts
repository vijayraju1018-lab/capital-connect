import crypto from 'crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../../config';
import { BadRequestError, ForbiddenError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import { computeAdminDashboard } from '../../admin/admin-governance.module';
import { SharedAuthConfig } from '../../auth/auth.config';
import { createAuthenticateMiddleware, requirePermissions } from '../../auth/auth.middleware';
import { isAdminRole, PERMISSIONS } from '../../auth/permissions';
import { BusinessModel, ExpenseRecordModel, RevenueRecordModel } from '../../business-owner/models';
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
  analyzeAuthorizedDeal,
  analyzeDealMilestones,
  analyzeDealTermSheets,
  analyzeInvestorOpportunity,
  compareAuthorizedOpportunities,
} from '../services/deal-intelligence.service';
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
import {
  computeDetailedRiskBreakdown,
  dealIntelligenceAgent,
  decisionIntelligenceAgent,
  financialAnalysisAgent,
  opportunityMatchingAgent,
  riskAssessmentAgent,
} from '../agents/specialist-agents';
import { documentIntelligenceAgent } from '../agents/document-intelligence.agent';
import {
  compareAuthorizedDocumentVersions,
  getOrGenerateDocumentAiSummary,
} from '../../documents/document-intelligence.service';
import { DocumentStorageProvider } from '../../business-owner/storage/document-storage.interface';
import { MasterAiExecutionModel } from '../models/master-ai-execution.model';
import { ChartPayloadDto } from '../../business-owner/utils/chart-response.util';
import { z } from 'zod/v3';

const workspaceSynthesisSchema = z.object({
  executiveSummary: z.string().trim().min(10).max(1600),
});

async function buildAuthorizedMonthlyChartData(
  businessId?: string,
  financialYear = 'FY2025-26',
): Promise<ChartPayloadDto[]> {
  if (!businessId || !Types.ObjectId.isValid(businessId)) {
    return [];
  }
  const bId = new Types.ObjectId(businessId);
  const [revs, exps] = await Promise.all([
    RevenueRecordModel.find({ businessId: bId, status: 'posted' })
      .select('amount revenueDate')
      .sort({ revenueDate: 1 })
      .lean(),
    ExpenseRecordModel.find({ businessId: bId })
      .select('amount expenseDate')
      .sort({ expenseDate: 1 })
      .lean(),
  ]);

  const byMonth = new Map<string, { revenueInr: number; expenseInr: number }>();
  for (const r of revs) {
    const key = new Date(r.revenueDate).toISOString().slice(0, 7);
    const cur = byMonth.get(key) ?? { revenueInr: 0, expenseInr: 0 };
    const val = Number(r.amount?.toString() ?? 0);
    if (Number.isFinite(val)) cur.revenueInr += val;
    byMonth.set(key, cur);
  }
  for (const e of exps) {
    const key = new Date(e.expenseDate).toISOString().slice(0, 7);
    const cur = byMonth.get(key) ?? { revenueInr: 0, expenseInr: 0 };
    const val = Number(e.amount?.toString() ?? 0);
    if (Number.isFinite(val)) cur.expenseInr += val;
    byMonth.set(key, cur);
  }

  const months = Array.from(byMonth.keys()).sort().slice(-12);
  if (months.length === 0) return [];

  const revValues = months.map((m) => byMonth.get(m)!.revenueInr.toFixed(2));
  const expValues = months.map((m) => byMonth.get(m)!.expenseInr.toFixed(2));
  const profitValues = months.map((m) =>
    (byMonth.get(m)!.revenueInr - byMonth.get(m)!.expenseInr).toFixed(2),
  );

  return [
    {
      metricName: 'monthly_financial_trend',
      chartType: 'line',
      reportingPeriod: {
        financialYear,
        quarter: null,
        month: null,
        fromDate: `${months[0]}-01T00:00:00.000Z`,
        toDate: `${months[months.length - 1]}-28T23:59:59.999Z`,
      },
      labels: months,
      values: revValues,
      series: [
        { name: 'Revenue', values: revValues, unit: 'INR' },
        { name: 'Expenses', values: expValues, unit: 'INR' },
        { name: 'Net Profit', values: profitValues, unit: 'INR' },
      ],
      unit: 'INR',
      currency: 'INR',
      metadata: {
        source: 'revenue_records,expense_records',
        calculationMethod: 'authorized_monthly_ledger_aggregation',
        hasData: true,
      },
    },
  ];
}

export interface MasterAiRouterOptions extends MasterAiOrchestratorOptions {
  authConfig?: SharedAuthConfig;
  rateLimitMaxPerMinute?: number;
  documentStorage?: DocumentStorageProvider;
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
   * GET /api/v1/ai/master/providers/status
   * Non-sensitive provider availability, primary/fallback chain, timeout, and rate-limit status.
   */
  router.get(
    '/master/providers/status',
    asyncHandler(async (_req, res) => {
      const availability = orchestrator.providerService.getAvailability();
      sendSuccess(res, {
        message: 'Master AI provider availability status retrieved',
        data: {
          ...availability,
          rateLimitMaxPerMinute: options.rateLimitMaxPerMinute ?? env.AI_RATE_LIMIT_MAX_PER_MINUTE,
          checkedAt: new Date().toISOString(),
        },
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

  /**
   * POST /api/v1/ai/master/workspace/analyze
   * Unified Multi-Agent Master AI Workspace endpoint coordinating all specialist agents
   * with strict role/ownership verification, cross-agent conflict detection, and persisted report history.
   */
  router.post(
    '/master/workspace/analyze',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          question: z.string().trim().min(3).max(800),
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
          analysisType: z
            .enum([
              'COMPREHENSIVE',
              'FINANCIAL_HEALTH',
              'RISK_ASSESSMENT',
              'DOCUMENT_INTELLIGENCE',
              'OPPORTUNITY_MATCHING',
              'DEAL_INTELLIGENCE',
              'MONTHLY_REPORT',
            ])
            .default('COMPREHENSIVE'),
          financialYear: z.string().trim().default('FY2025-26'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          'MASTER_AI_VALIDATION_ERROR',
        );
      }

      const auth = req.auth!;
      const { question, analysisType, financialYear } = parsed.data;
      let targetBusinessId = parsed.data.businessId;
      let targetBusinessName: string | undefined;

      // Enforce strict business authorization
      if (targetBusinessId) {
        const biz = await BusinessModel.findById(targetBusinessId).lean();
        if (!biz) {
          throw new BadRequestError('Selected business not found', 'BUSINESS_NOT_FOUND');
        }
        if (auth.role === 'BUSINESS_OWNER' && biz.ownerId !== auth.userId) {
          throw new ForbiddenError('Cannot analyze another owner’s private business', 'BUSINESS_ACCESS_DENIED');
        }
        if (
          auth.role === 'INVESTOR' &&
          (biz.verificationStatus !== 'approved' || !biz.investorDisclosure?.profileDiscoverable)
        ) {
          throw new ForbiddenError('Business is not approved for investor disclosure', 'INVESTOR_DISCLOSURE_DENIED');
        }
        if (auth.role === 'CUSTOMER') {
          throw new ForbiddenError('Master AI business analysis is restricted to owners, investors, and admins', 'FORBIDDEN_ROLE');
        }
        targetBusinessName = biz.businessName;
      } else if (auth.role === 'BUSINESS_OWNER') {
        const ownBiz = await BusinessModel.findOne({ ownerId: auth.userId }).lean();
        if (ownBiz) {
          targetBusinessId = ownBiz._id.toString();
          targetBusinessName = ownBiz.businessName;
        }
      } else if (auth.role === 'INVESTOR') {
        const approvedBiz = await BusinessModel.findOne({
          verificationStatus: 'approved',
          'investorDisclosure.profileDiscoverable': true,
        }).lean();
        if (approvedBiz) {
          targetBusinessId = approvedBiz._id.toString();
          targetBusinessName = approvedBiz.businessName;
        }
      }

      const requestId = req.requestId ?? `ws_${crypto.randomUUID()}`;
      const startedAt = new Date();
      const startedMs = Date.now();
      const dbName = String((BusinessModel.db?.name ?? env.MONGODB_DB_NAME) || 'lbi_dev');
      const syntheticDataFlag = dbName === 'lbi_demo';

      const baseContext = {
        requestId,
        conversationId: `workspace_${auth.userId}`,
        authenticatedUserId: auth.userId,
        authenticatedRole: auth.role,
        authorizedBusinessId: targetBusinessId,
        authorizedBusinessName: targetBusinessName,
        authorizedInvestorId: auth.role === 'INVESTOR' ? auth.userId : undefined,
        selectedDocumentIds: [] as string[],
        compareBusinessIds: [] as string[],
        analysisPeriod: { label: financialYear, financialYear },
        financialYear,
        currency: 'INR' as const,
        dataEnvironment: (['lbi_dev', 'lbi_test', 'lbi_demo', 'lbi_prod'].includes(dbName)
          ? dbName
          : 'lbi_dev') as 'lbi_dev' | 'lbi_test' | 'lbi_demo' | 'lbi_prod',
        syntheticDataFlag,
        permissions: auth.permissions,
      };

      const planSpecs = [
        {
          agent: financialAnalysisAgent,
          capability: 'specialist_financial_statement_analysis' as const,
          enabled: analysisType === 'COMPREHENSIVE' || analysisType === 'FINANCIAL_HEALTH' || analysisType === 'MONTHLY_REPORT',
        },
        {
          agent: riskAssessmentAgent,
          capability: 'specialist_risk_assessment' as const,
          enabled: analysisType === 'COMPREHENSIVE' || analysisType === 'RISK_ASSESSMENT' || analysisType === 'MONTHLY_REPORT',
        },
        {
          agent: documentIntelligenceAgent,
          capability: 'document_analysis' as const,
          enabled:
            (analysisType === 'COMPREHENSIVE' || analysisType === 'DOCUMENT_INTELLIGENCE' || analysisType === 'MONTHLY_REPORT') &&
            Boolean(targetBusinessId),
        },
        {
          agent: opportunityMatchingAgent,
          capability: 'specialist_opportunity_matching' as const,
          enabled:
            (auth.role === 'INVESTOR' || isAdminRole(auth.role)) &&
            (analysisType === 'COMPREHENSIVE' || analysisType === 'OPPORTUNITY_MATCHING'),
        },
        {
          agent: dealIntelligenceAgent,
          capability: 'specialist_deal_intelligence' as const,
          enabled:
            (auth.role === 'BUSINESS_OWNER' || auth.role === 'INVESTOR' || isAdminRole(auth.role)) &&
            (analysisType === 'COMPREHENSIVE' || analysisType === 'DEAL_INTELLIGENCE'),
        },
        {
          agent: decisionIntelligenceAgent,
          capability: 'specialist_decision_synthesis' as const,
          enabled: Boolean(targetBusinessId),
        },
      ].filter((s) => s.enabled);

      const agentExecutionTrace: Array<{
        agentId: string;
        agentName: string;
        status: string;
        durationMs: number;
        confidence: number;
        summary: string;
        metricsCount: number;
        findingsCount: number;
      }> = [];
      const verifiedFacts: string[] = [];
      const calculatedMetrics: Array<{ label: string; value: string; source: string }> = [];
      const conflictingFindings: string[] = [];
      const recommendedNextActions: string[] = [];
      const evidenceReferences: Array<{ collection: string; recordCount: number; service: string }> = [];
      const limitations = new Set<string>();

      for (const step of planSpecs) {
        const t0 = Date.now();
        try {
          const out = await step.agent.execute({
            requestId,
            query: question,
            intent: 'BUSINESS_ANALYSIS',
            capability: step.capability,
            context: baseContext,
            parameters: { analysisType },
          });
          agentExecutionTrace.push({
            agentId: out.agentId,
            agentName: out.agentName,
            status: out.status,
            durationMs: Date.now() - t0,
            confidence: out.dataAvailable ? 0.9 : 0.45,
            summary: out.summary,
            metricsCount: out.metrics.length,
            findingsCount: out.findings.length,
          });
          verifiedFacts.push(`[${out.agentName}] ${out.summary}`);
          for (const m of out.metrics.slice(0, 5)) {
            calculatedMetrics.push({
              label: m.label,
              value:
                m.value !== null && m.value !== undefined
                  ? `${m.value}${m.unit && !String(m.value).includes(m.unit) ? ` ${m.unit}` : ''}`
                  : 'N/A',
              source: out.agentName,
            });
          }
          for (const f of out.findings) {
            if (f.category === 'conflicting_finding') {
              conflictingFindings.push(f.explanation);
            }
          }
          for (const rec of out.recommendations) {
            recommendedNextActions.push(rec.action);
          }
          for (const ev of out.evidence) {
            evidenceReferences.push({
              collection: ev.sourceCollection,
              recordCount: ev.recordIds.length,
              service: ev.serviceName,
            });
          }
          for (const lim of out.limitations) {
            limitations.add(lim);
          }
        } catch (err) {
          agentExecutionTrace.push({
            agentId: step.agent.agentId,
            agentName: step.agent.agentName,
            status: 'FAILED',
            durationMs: Date.now() - t0,
            confidence: 0,
            summary: err instanceof Error ? err.message : 'Agent execution error',
            metricsCount: 0,
            findingsCount: 0,
          });
        }
      }

      const [riskProfile, chartData] = await Promise.all([
        targetBusinessId
          ? computeDetailedRiskBreakdown({
              businessId: targetBusinessId,
              financialYear,
              actorUserId: auth.userId,
              actorRole: auth.role,
            })
          : Promise.resolve(null),
        buildAuthorizedMonthlyChartData(targetBusinessId, financialYear),
      ]);

      let aiInterpretation = `Multi-agent consolidation complete across ${agentExecutionTrace.length} specialist agent(s) for ${targetBusinessName ?? 'your authorized portfolio'}. ${
        riskProfile
          ? `Overall Risk is ${riskProfile.overallRiskScore}/100 (${riskProfile.riskCategory}) with Business Stability ${riskProfile.businessStabilityScore}/100.`
          : ''
      } ${conflictingFindings.length > 0 ? `Detected ${conflictingFindings.length} cross-agent conflict(s) requiring review.` : 'No cross-agent signal conflicts detected.'}`;
      let providerUsed: string = 'deterministic_fallback';
      let modelUsed: string | null = null;
      let fallbackUsed = true;

      const synthResult = await orchestrator.providerService.completeStructured(
        {
          maxTokens: 500,
          temperature: 0.15,
          messages: [
            {
              role: 'system',
              content:
                'You are LBI Master AI Coordinator. Return valid JSON {"executiveSummary":"..."} synthesizing ONLY the verified multi-agent facts supplied. Highlight any cross-agent conflicts and never invent financial figures or guarantee outcomes.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                question,
                analysisType,
                businessName: targetBusinessName,
                verifiedFacts,
                conflictingFindings,
                riskProfile,
              }),
            },
          ],
        },
        workspaceSynthesisSchema,
      );

      if (synthResult.usedExternalProvider && synthResult.data?.executiveSummary) {
        aiInterpretation = synthResult.data.executiveSummary;
        providerUsed = synthResult.provider;
        modelUsed = synthResult.model;
        fallbackUsed = synthResult.fallbackUsed;
      } else if (synthResult.fallbackReason) {
        limitations.add(synthResult.fallbackReason);
      }

      if (syntheticDataFlag) {
        limitations.add('SYNTHETIC DEMO DATA (lbi_demo): Never treat synthetic demo metrics as live audited statements.');
      }

      const uniqueRecommendations = Array.from(new Set(recommendedNextActions)).slice(0, 6);
      const riskIndicators = riskProfile
        ? [
            {
              category: 'overall_risk',
              label: 'Overall Risk Score',
              score: riskProfile.overallRiskScore,
              level: riskProfile.riskCategory,
            },
            {
              category: 'financial_risk',
              label: 'Financial Risk',
              score: riskProfile.financialRiskScore,
              level: riskProfile.financialRiskScore >= 55 ? 'HIGH' : riskProfile.financialRiskScore >= 30 ? 'MODERATE' : 'LOW',
            },
            {
              category: 'operational_risk',
              label: 'Operational Risk',
              score: riskProfile.operationalRiskScore,
              level: riskProfile.operationalRiskScore >= 55 ? 'HIGH' : riskProfile.operationalRiskScore >= 30 ? 'MODERATE' : 'LOW',
            },
            {
              category: 'documentation_risk',
              label: 'Documentation Risk',
              score: riskProfile.documentationRiskScore,
              level: riskProfile.documentationRiskScore >= 55 ? 'HIGH' : riskProfile.documentationRiskScore >= 30 ? 'MODERATE' : 'LOW',
            },
          ]
        : [];

      // Persist execution report for Workspace Report History
      await MasterAiExecutionModel.create({
        requestId,
        conversationId: `workspace_${auth.userId}`,
        userId: auth.userId,
        userRole: auth.role,
        authorizedBusinessId: targetBusinessId ? new Types.ObjectId(targetBusinessId) : undefined,
        dataEnvironment: baseContext.dataEnvironment,
        syntheticDataFlag,
        intent:
          analysisType === 'RISK_ASSESSMENT'
            ? 'BUSINESS_RISK'
            : analysisType === 'DOCUMENT_INTELLIGENCE'
              ? 'DOCUMENT_ANALYSIS'
              : analysisType === 'DEAL_INTELLIGENCE'
                ? 'DEAL_ANALYSIS'
                : analysisType === 'MONTHLY_REPORT'
                  ? 'REPORT_GENERATION'
                  : 'BUSINESS_ANALYSIS',
        secondaryIntents: [],
        classificationMethod: 'workspace_explicit',
        selectedAgents: agentExecutionTrace.map((a) => a.agentId),
        executionSteps: agentExecutionTrace.map((a, idx) => ({
          stepId: `step_${idx + 1}`,
          name: a.agentName,
          agentId: a.agentId as never,
          capability: analysisType.toLowerCase(),
          status: a.status as never,
          attempts: 1,
          durationMs: a.durationMs,
        })),
        startTime: startedAt,
        endTime: new Date(),
        durationMs: Date.now() - startedMs,
        status: 'SUCCESS',
        providerUsed,
        modelUsed: modelUsed ?? undefined,
        executionErrors: [],
        dataSourceRefs: evidenceReferences.map((e) => ({
          sourceCollection: e.collection,
          serviceName: e.service,
          recordCount: e.recordCount,
          reportingPeriod: financialYear,
          syntheticData: syntheticDataFlag,
        })),
        sourceRecordIds: targetBusinessId ? [targetBusinessId] : [],
        summaryPreview: `[${analysisType}] ${targetBusinessName ?? 'Portfolio'}: ${question.slice(0, 120)}`,
      }).catch(() => undefined);

      sendSuccess(res, {
        message: 'Master AI unified multi-agent analysis completed',
        data: {
          requestId,
          question,
          analysisType,
          financialYear,
          reportingPeriod: financialYear,
          businessId: targetBusinessId ?? null,
          businessName: targetBusinessName ?? null,
          provider: providerUsed,
          model: modelUsed,
          fallbackUsed,
          executiveSummary: aiInterpretation,
          keyFindings: verifiedFacts,
          financialInsights: calculatedMetrics.slice(0, 18),
          riskIndicators,
          recommendedActions: uniqueRecommendations,
          supportingDataReferences: evidenceReferences,
          chartData,
          agentExecutionTrace,
          verifiedFacts,
          calculatedMetrics: calculatedMetrics.slice(0, 18),
          conflictingFindings,
          aiInterpretation,
          riskProfile,
          recommendedNextActions: uniqueRecommendations,
          evidenceReferences,
          limitations: Array.from(limitations),
          generatedAt: new Date().toISOString(),
        },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/analytics/structured
   * Dedicated Structured AI Analytics contract for frontend dashboards (Lasya integration).
   * Returns verified executive summary, key findings, financial insights, risk indicators,
   * recommended actions, supporting data references, reporting period, business ID, and chart-ready data.
   */
  router.post(
    '/master/analytics/structured',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/),
          reportingPeriod: z.string().trim().min(3).max(40).default('FY2025-26'),
          focus: z
            .enum(['OVERVIEW', 'FINANCIAL', 'RISK', 'DEALS', 'DOCUMENTS'])
            .default('OVERVIEW'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          'STRUCTURED_ANALYTICS_VALIDATION_ERROR',
        );
      }

      const auth = req.auth!;
      const { businessId, reportingPeriod, focus } = parsed.data;
      const biz = await BusinessModel.findById(businessId).lean();
      if (!biz) {
        throw new BadRequestError('Selected business not found', 'BUSINESS_NOT_FOUND');
      }
      if (auth.role === 'BUSINESS_OWNER' && biz.ownerId !== auth.userId) {
        throw new ForbiddenError('Cannot access another owner’s private analytics', 'BUSINESS_ACCESS_DENIED');
      }
      if (
        auth.role === 'INVESTOR' &&
        (biz.verificationStatus !== 'approved' || !biz.investorDisclosure?.profileDiscoverable)
      ) {
        throw new ForbiddenError('Business is not approved for investor disclosure', 'INVESTOR_DISCLOSURE_DENIED');
      }
      if (auth.role === 'CUSTOMER') {
        throw new ForbiddenError('Structured business analytics are restricted to authorized owners, investors, and admins', 'FORBIDDEN_ROLE');
      }

      const requestId = req.requestId ?? `sa_${crypto.randomUUID()}`;
      const dbName = String((BusinessModel.db?.name ?? env.MONGODB_DB_NAME) || 'lbi_dev');
      const syntheticDataFlag = dbName === 'lbi_demo';

      const ctx = {
        requestId,
        conversationId: `structured_${auth.userId}`,
        authenticatedUserId: auth.userId,
        authenticatedRole: auth.role,
        authorizedBusinessId: businessId,
        authorizedBusinessName: biz.businessName,
        authorizedInvestorId: auth.role === 'INVESTOR' ? auth.userId : undefined,
        selectedDocumentIds: [] as string[],
        compareBusinessIds: [] as string[],
        analysisPeriod: { label: reportingPeriod, financialYear: reportingPeriod },
        financialYear: reportingPeriod,
        currency: 'INR' as const,
        dataEnvironment: (['lbi_dev', 'lbi_test', 'lbi_demo', 'lbi_prod'].includes(dbName)
          ? dbName
          : 'lbi_dev') as 'lbi_dev' | 'lbi_test' | 'lbi_demo' | 'lbi_prod',
        syntheticDataFlag,
        permissions: auth.permissions,
      };

      const [finOut, riskProfile, dealOut, docOut, chartData] = await Promise.all([
        financialAnalysisAgent.execute({
          requestId,
          intent: 'FINANCIAL_ANALYSIS',
          capability: 'specialist_financial_statement_analysis',
          query: `Structured financial analysis for ${biz.businessName} (${reportingPeriod})`,
          context: ctx,
          parameters: { focus },
        }),
        computeDetailedRiskBreakdown({
          businessId,
          financialYear: reportingPeriod,
          actorUserId: auth.userId,
          actorRole: auth.role,
        }),
        dealIntelligenceAgent.execute({
          requestId,
          intent: 'DEAL_ANALYSIS',
          capability: 'specialist_deal_intelligence',
          query: `Deal intelligence for ${biz.businessName}`,
          context: ctx,
          parameters: { focus },
        }),
        documentIntelligenceAgent.execute({
          requestId,
          intent: 'DOCUMENT_ANALYSIS',
          capability: 'document_analysis',
          query: `Document intelligence for ${biz.businessName}`,
          context: ctx,
          parameters: { focus },
        }),
        buildAuthorizedMonthlyChartData(businessId, reportingPeriod),
      ]);

      const keyFindings = [
        finOut.summary,
        `Risk Assessment: Overall ${riskProfile.overallRiskScore}/100 (${riskProfile.riskCategory}), Business Stability ${riskProfile.businessStabilityScore}/100.`,
        ...(dealOut.dataAvailable ? [dealOut.summary] : []),
        ...(docOut.dataAvailable ? [docOut.summary] : []),
      ];

      const financialInsights = finOut.metrics.map((m) => ({
        key: m.key,
        label: m.label,
        value: m.value,
        unit: m.unit ?? null,
        minorUnits: m.minorUnits ?? null,
        currency: m.currency ?? null,
      }));

      const riskIndicators = [
        { domain: 'overall', label: 'Overall Risk', score: riskProfile.overallRiskScore, level: riskProfile.riskCategory },
        { domain: 'financial', label: 'Financial Risk', score: riskProfile.financialRiskScore, level: riskProfile.financialRiskScore >= 55 ? 'HIGH' : riskProfile.financialRiskScore >= 30 ? 'MODERATE' : 'LOW' },
        { domain: 'operational', label: 'Operational Risk', score: riskProfile.operationalRiskScore, level: riskProfile.operationalRiskScore >= 55 ? 'HIGH' : riskProfile.operationalRiskScore >= 30 ? 'MODERATE' : 'LOW' },
        { domain: 'documentation', label: 'Documentation Risk', score: riskProfile.documentationRiskScore, level: riskProfile.documentationRiskScore >= 55 ? 'HIGH' : riskProfile.documentationRiskScore >= 30 ? 'MODERATE' : 'LOW' },
        { domain: 'stability', label: 'Business Stability', score: riskProfile.businessStabilityScore, level: riskProfile.businessStabilityScore >= 70 ? 'STRONG' : riskProfile.businessStabilityScore >= 45 ? 'MODERATE' : 'FRAGILE' },
      ];

      const recommendedActions = Array.from(
        new Set([
          ...finOut.recommendations.map((r) => r.action),
          ...riskProfile.suggestedDueDiligenceActions,
          ...dealOut.recommendations.map((r) => r.action),
        ]),
      ).slice(0, 6);

      const supportingDataReferences = [
        ...finOut.evidence,
        ...dealOut.evidence,
        ...docOut.evidence,
      ].map((ev) => ({
        collection: ev.sourceCollection,
        service: ev.serviceName,
        recordCount: ev.recordIds.length,
        reportingPeriod: ev.reportingPeriod ?? reportingPeriod,
        syntheticData: ev.syntheticData,
      }));

      let executiveSummary = `${biz.businessName} (${reportingPeriod}): ${finOut.summary} Overall Risk stands at ${riskProfile.overallRiskScore}/100 (${riskProfile.riskCategory}) with Business Stability ${riskProfile.businessStabilityScore}/100.`;
      let providerUsed: string = 'deterministic_fallback';
      let modelUsed: string | null = null;
      let fallbackUsed = true;
      const limitations: string[] = [...riskProfile.missingInformation];

      const synth = await orchestrator.providerService.completeStructured(
        {
          maxTokens: 450,
          temperature: 0.15,
          messages: [
            {
              role: 'system',
              content:
                'Return JSON {"executiveSummary":"..."} summarizing ONLY the verified metrics for this exact business and reporting period. Never fabricate financial figures.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                businessName: biz.businessName,
                reportingPeriod,
                focus,
                keyFindings,
                financialInsights,
                riskIndicators,
              }),
            },
          ],
        },
        workspaceSynthesisSchema,
      );

      if (synth.usedExternalProvider && synth.data?.executiveSummary) {
        executiveSummary = synth.data.executiveSummary;
        providerUsed = synth.provider;
        modelUsed = synth.model;
        fallbackUsed = synth.fallbackUsed;
      } else if (synth.fallbackReason) {
        limitations.push(synth.fallbackReason);
      }

      if (syntheticDataFlag) {
        limitations.push('SYNTHETIC DEMO DATA (lbi_demo): Never treat synthetic demo records as live audited financials.');
      }

      sendSuccess(res, {
        message: 'Structured Master AI analytics generated',
        data: {
          requestId,
          businessId,
          businessName: biz.businessName,
          reportingPeriod,
          focus,
          executiveSummary,
          keyFindings,
          financialInsights,
          riskIndicators,
          recommendedActions,
          supportingDataReferences,
          chartData: [...chartData, ...dealOut.chartData],
          provider: providerUsed,
          model: modelUsed,
          fallbackUsed,
          limitations: Array.from(new Set(limitations)),
          generatedAt: new Date().toISOString(),
        },
      });
    }),
  );

  /**
   * GET /api/v1/ai/master/workspace/history
   * Returns persisted Master AI workspace report history scoped strictly to the authenticated user.
   */
  router.get(
    '/master/workspace/history',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const items = await MasterAiExecutionModel.find({
        userId: auth.userId,
        conversationId: `workspace_${auth.userId}`,
      })
        .sort({ createdAt: -1 })
        .limit(15)
        .lean();

      sendSuccess(res, {
        message: 'Master AI report history retrieved',
        data: {
          reports: items.map((it) => ({
            requestId: it.requestId,
            intent: it.intent,
            selectedAgents: it.selectedAgents,
            providerUsed: it.providerUsed,
            modelUsed: it.modelUsed ?? null,
            durationMs: it.durationMs,
            summaryPreview: it.summaryPreview ?? '',
            createdAt: it.createdAt,
          })),
        },
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/deals/analyze
   * Complete Deal Intelligence AI analysis via Master AI (with rate limiting & provider fallback).
   */
  router.post(
    '/master/deals/analyze',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          dealId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid dealId required'),
          financialYear: z.string().trim().min(4).max(20).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DEAL_ANALYSIS_VALIDATION_ERROR',
        );
      }

      const data = await analyzeAuthorizedDeal({
        auth: req.auth!,
        dealId: parsed.data.dealId,
        financialYear: parsed.data.financialYear,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Master AI Deal Intelligence analysis completed',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/deals/opportunity-analysis
   * Investor Opportunity Deal Analysis (debt exposure, cash flow, projects, DD checklist, recommendation).
   */
  router.post(
    '/master/deals/opportunity-analysis',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          businessId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid businessId required'),
          financialYear: z.string().trim().min(4).max(20).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'OPPORTUNITY_ANALYSIS_VALIDATION_ERROR',
        );
      }

      const data = await analyzeInvestorOpportunity({
        auth: req.auth!,
        businessId: parsed.data.businessId,
        financialYear: parsed.data.financialYear,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Investor opportunity deal analysis completed',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/deals/compare
   * Multi-opportunity comparison (2-5 authorized opportunities) with structured rankings & charts.
   */
  router.post(
    '/master/deals/compare',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          businessIds: z
            .array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid businessId required'))
            .min(2)
            .max(5),
          financialYear: z.string().trim().min(4).max(20).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DEAL_COMPARE_VALIDATION_ERROR',
        );
      }

      const data = await compareAuthorizedOpportunities({
        auth: req.auth!,
        businessIds: parsed.data.businessIds,
        financialYear: parsed.data.financialYear,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Authorized investment opportunities compared',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/deals/term-sheet-intelligence
   * AI-assisted term-sheet version comparison & negotiation intelligence (draft-only).
   */
  router.post(
    '/master/deals/term-sheet-intelligence',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          dealId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid dealId required'),
          fromVersion: z.number().int().min(1).optional(),
          toVersion: z.number().int().min(1).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'TERM_SHEET_INTELLIGENCE_VALIDATION_ERROR',
        );
      }

      const data = await analyzeDealTermSheets({
        auth: req.auth!,
        dealId: parsed.data.dealId,
        fromVersion: parsed.data.fromVersion,
        toVersion: parsed.data.toVersion,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Term-sheet intelligence analysis completed',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/deals/milestone-intelligence
   * Deal Milestone Intelligence (overdue detection, dependency delays, tranche release conditions).
   */
  router.post(
    '/master/deals/milestone-intelligence',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          dealId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid dealId required'),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'MILESTONE_INTELLIGENCE_VALIDATION_ERROR',
        );
      }

      const data = await analyzeDealMilestones({
        auth: req.auth!,
        dealId: parsed.data.dealId,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Deal milestone intelligence analysis completed',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/documents/summarize
   * Master AI prompt-injection-safe Document Intelligence summarization with provider fallback.
   */
  router.post(
    '/master/documents/summarize',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          documentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid documentId required'),
          refresh: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_SUMMARY_VALIDATION_ERROR',
        );
      }

      const data = await getOrGenerateDocumentAiSummary({
        auth: req.auth!,
        documentId: parsed.data.documentId,
        refresh: parsed.data.refresh ?? true,
        providerService: orchestrator.providerService,
        storage: options.documentStorage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Master AI document summary generated',
        data,
      });
    }),
  );

  /**
   * POST /api/v1/ai/master/documents/compare-versions
   * Master AI Document Version Intelligence comparing financial, entity, and content changes across versions.
   */
  router.post(
    '/master/documents/compare-versions',
    aiRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = z
        .object({
          documentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid documentId required'),
          fromVersion: z.number().int().min(1).optional(),
          toVersion: z.number().int().min(1).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_COMPARE_VALIDATION_ERROR',
        );
      }

      const comparison = await compareAuthorizedDocumentVersions({
        auth: req.auth!,
        documentId: parsed.data.documentId,
        fromVersion: parsed.data.fromVersion,
        toVersion: parsed.data.toVersion,
        storage: options.documentStorage,
        providerService: orchestrator.providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Master AI document version comparison completed',
        data: { comparison },
      });
    }),
  );

  return router;
}
