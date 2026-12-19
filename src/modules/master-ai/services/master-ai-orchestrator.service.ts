import mongoose from 'mongoose';
import { ForbiddenError, NotFoundError } from '../../../core/errors';
import { logger } from '../../../core/utils';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { PERMISSIONS } from '../../auth/permissions';
import { ChartPayloadDto } from '../../business-owner/utils/chart-response.util';
import { createDefaultMasterAiRegistry } from '../agents';
import {
  AgentContext,
  AgentEvidence,
  AgentExecutionPlan,
  AgentExecutionResult,
  IntentClassificationResult,
  MasterAIDataQuality,
  MasterAiFinding,
  MasterAiMetric,
  MasterAiRecommendation,
  MasterAIRequest,
  MasterAIResponse,
  MasterAiRisk,
  MasterAiStatus,
} from '../contracts/master-ai.types';
import { llmSynthesisResponseSchema } from '../contracts/master-ai.validators';
import { MasterAiExecutionModel } from '../models/master-ai-execution.model';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { MasterAiAgentRegistry } from '../registry/agent-registry';
import { buildVerifiedAgentContext } from './context-builder.service';
import { IntentClassifierService } from './intent-classifier.service';
import { PlanExecutorService } from './plan-executor.service';
import { TaskPlannerService } from './task-planner.service';

export interface MasterAiOrchestratorOptions {
  registry?: MasterAiAgentRegistry;
  providerService?: MasterAiProviderService;
}

export interface OrchestratorChatOutcome {
  httpStatus: number;
  response: MasterAIResponse;
}

const SYNTHETIC_DATA_LABEL =
  'SYNTHETIC DEMO DATA: Metrics in this response are computed from synthetic demonstration records and must not be treated as live audited financial statements.';

export class MasterAiOrchestratorService {
  public readonly registry: MasterAiAgentRegistry;
  public readonly providerService: MasterAiProviderService;
  public readonly intentClassifier: IntentClassifierService;
  public readonly taskPlanner: TaskPlannerService;
  public readonly planExecutor: PlanExecutorService;

  constructor(options: MasterAiOrchestratorOptions = {}) {
    this.registry = options.registry ?? createDefaultMasterAiRegistry();
    this.providerService = options.providerService ?? new MasterAiProviderService();
    this.intentClassifier = new IntentClassifierService(this.providerService);
    this.taskPlanner = new TaskPlannerService(this.registry);
    this.planExecutor = new PlanExecutorService(this.registry);
  }

  public async generatePlan(params: {
    requestId: string;
    auth: SrinuAuthContext;
    request: MasterAIRequest;
  }): Promise<{
    classification: IntentClassificationResult;
    context: Omit<AgentContext, 'permissions'>;
    plan: AgentExecutionPlan;
  }> {
    const classification = await this.intentClassifier.classify({
      query: params.request.query,
      role: params.auth.role,
      request: params.request,
    });

    const context = await buildVerifiedAgentContext({
      requestId: params.requestId,
      auth: params.auth,
      request: params.request,
      classification,
    });

    const plan = await this.taskPlanner.buildPlan({
      requestId: params.requestId,
      classification,
      context,
      query: params.request.query,
    });

    const { permissions: _omitPerms, ...safeContext } = context;
    return {
      classification,
      context: safeContext,
      plan,
    };
  }

  public async handleChat(params: {
    requestId: string;
    auth: SrinuAuthContext;
    request: MasterAIRequest;
    signal?: AbortSignal;
  }): Promise<OrchestratorChatOutcome> {
    const startTime = new Date();
    const startedMs = startTime.getTime();

    const classification = await this.intentClassifier.classify({
      query: params.request.query,
      role: params.auth.role,
      request: params.request,
    });

    const context = await buildVerifiedAgentContext({
      requestId: params.requestId,
      auth: params.auth,
      request: params.request,
      classification,
    });

    // 1. Ambiguous / clarification required
    if (classification.clarificationRequired) {
      const response = await this.finalizeAndTrack({
        startTime,
        startedMs,
        context,
        classification,
        status: 'CLARIFICATION_REQUIRED',
        summary: 'Additional clarification is needed to route your request accurately.',
        answer:
          classification.clarificationQuestion ??
          'Please clarify what business, investor, platform, or discovery insight you need.',
        clarificationQuestion: classification.clarificationQuestion,
        provider: 'deterministic_fallback',
        model: null,
        agentNames: [],
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['Query was ambiguous; no agents were executed until clarified.'],
        results: [],
      });
      return { httpStatus: 200, response };
    }

    // 2. General assistance (role-aware capabilities)
    if (classification.primaryIntent === 'GENERAL_ASSISTANCE') {
      const allowedAgents = await this.registry.discoverForRole(
        context.authenticatedRole,
        context.permissions,
      );
      const summary = `LBI Master AI is ready for your ${context.authenticatedRole} workspace with ${allowedAgents.length} authorized specialized agent(s).`;
      const answer = allowedAgents
        .map(
          (a) =>
            `- ${a.agentName} (${a.availability.status}): ${a.description}`,
        )
        .join('\n');

      const response = await this.finalizeAndTrack({
        startTime,
        startedMs,
        context,
        classification,
        status: 'SUCCESS',
        summary,
        answer: answer || summary,
        provider: 'deterministic_fallback',
        model: null,
        agentNames: allowedAgents.map((a) => a.agentName),
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: [],
        results: [],
      });
      return { httpStatus: 200, response };
    }

    // 3. Unsupported or unknown requests (including restricted real-money trading / role-escalation prompts)
    if (classification.primaryIntent === 'UNKNOWN') {
      const response = await this.finalizeAndTrack({
        startTime,
        startedMs,
        context,
        classification,
        status: 'UNSUPPORTED',
        summary: 'This request is not supported by LBI Master AI.',
        answer:
          'LBI Master AI only executes authorized business intelligence, investor research, public discovery, and platform governance workflows. Real-money securities execution, withdrawals, and role overrides are strictly unsupported.',
        provider: 'deterministic_fallback',
        model: null,
        agentNames: [],
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: ['Unsupported or out-of-scope request.'],
        results: [],
      });
      return { httpStatus: 200, response };
    }

    // 4. Build authorized execution plan
    const plan = await this.taskPlanner.buildPlan({
      requestId: params.requestId,
      classification,
      context,
      query: params.request.query,
    });

    if (plan.blockedReasons.length > 0 && plan.steps.length === 0) {
      const response = await this.finalizeAndTrack({
        startTime,
        startedMs,
        context,
        classification,
        plan,
        status: 'UNAUTHORIZED',
        summary: 'You are not authorized to perform this AI operation with your current role.',
        answer: plan.blockedReasons.join(' '),
        provider: 'deterministic_fallback',
        model: null,
        agentNames: [],
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: [...plan.blockedReasons],
        results: [],
      });
      return { httpStatus: 403, response };
    }

    // 5. Execute authorized plan
    const results = await this.planExecutor.executePlan(
      plan,
      context,
      params.request.query,
      { signal: params.signal },
    );

    // 6. Aggregate & verify evidence
    const metrics: MasterAiMetric[] = [];
    const findings: MasterAiFinding[] = [];
    const risks: MasterAiRisk[] = [];
    const recommendations: MasterAiRecommendation[] = [];
    const chartData: ChartPayloadDto[] = [];
    const evidence: AgentEvidence[] = [];
    const sourceRecordIds = new Set<string>();
    const limitations = new Set<string>();
    const agentNames = new Set<string>();
    const summaryParts: string[] = [];

    for (const res of results) {
      agentNames.add(res.agentName);
      if (res.output) {
        if (res.output.summary) summaryParts.push(res.output.summary);
        metrics.push(...res.output.metrics);
        findings.push(...res.output.findings);
        risks.push(...res.output.risks);
        recommendations.push(...res.output.recommendations);
        chartData.push(...res.output.chartData);
        evidence.push(...res.output.evidence);
        for (const id of res.output.sourceRecordIds) sourceRecordIds.add(id);
        for (const lim of res.output.limitations) limitations.add(lim);
      } else if (res.error) {
        limitations.add(`${res.agentName} (${res.capability}): ${res.error.message}`);
      }
    }

    if (context.syntheticDataFlag) {
      limitations.add(SYNTHETIC_DATA_LABEL);
    }

    const status = this.resolveAggregateStatus(results);
    const deterministicSummary =
      summaryParts.length > 0
        ? summaryParts.join(' ')
        : `Completed Master AI workflow for ${classification.primaryIntent} with status ${status}.`;

    let finalSummary = deterministicSummary;
    let finalAnswer = this.buildDeterministicAnswer(
      deterministicSummary,
      findings,
      risks,
      recommendations,
      context.syntheticDataFlag,
    );
    let provider = 'deterministic_fallback';
    let model: string | null = null;
    let usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | undefined;

    // 7. Optional external AI narrative synthesis grounded strictly on verified agent outputs
    if (
      (status === 'SUCCESS' || status === 'PARTIAL_SUCCESS') &&
      this.providerService.isConfigured()
    ) {
      const synthesis = await this.providerService.completeStructured(
        {
          temperature: 0.1,
          maxTokens: 600,
          messages: [
            {
              role: 'system',
              content:
                'You are LBI Master AI. Summarize ONLY the verified metrics, findings, and risks supplied in JSON. Never invent numbers, valuations, or database IDs. Return strict JSON: {"summary":"...","answer":"..."}.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                intent: classification.primaryIntent,
                analysisPeriod: context.analysisPeriod.label,
                syntheticData: context.syntheticDataFlag,
                metrics: metrics.slice(0, 15),
                findings: findings.slice(0, 10),
                risks: risks.slice(0, 8),
                limitations: Array.from(limitations).slice(0, 5),
              }),
            },
          ],
        },
        llmSynthesisResponseSchema,
      );

      if (synthesis.usedExternalProvider && synthesis.data) {
        finalSummary = synthesis.data.summary;
        finalAnswer = synthesis.data.answer;
        provider = synthesis.provider;
        model = synthesis.model;
        usage = synthesis.usage;
      } else if (synthesis.fallbackReason) {
        limitations.add(synthesis.fallbackReason);
      }
    }

    const response = await this.finalizeAndTrack({
      startTime,
      startedMs,
      context,
      classification,
      plan,
      status,
      summary: finalSummary,
      answer: finalAnswer,
      provider,
      model,
      usage,
      agentNames: Array.from(agentNames),
      metrics,
      findings,
      risks,
      recommendations,
      chartData,
      evidence,
      sourceRecordIds: Array.from(sourceRecordIds),
      limitations: Array.from(limitations),
      results,
    });

    const httpStatus = status === 'UNAUTHORIZED' ? 403 : 200;
    return { httpStatus, response };
  }

  public async getExecutionById(params: { id: string; auth: SrinuAuthContext }) {
    const query = mongoose.Types.ObjectId.isValid(params.id)
      ? { $or: [{ _id: params.id }, { requestId: params.id }] }
      : { requestId: params.id };

    const record = await MasterAiExecutionModel.findOne(query).lean();
    if (!record) {
      throw new NotFoundError('Master AI execution record not found', 'EXECUTION_NOT_FOUND');
    }

    const isOwner = record.userId === params.auth.userId;
    const canAuditAll = params.auth.permissions.includes(PERMISSIONS.ADMIN_AUDIT_READ);
    if (!isOwner && !canAuditAll) {
      throw new ForbiddenError(
        'You do not have permission to view this Master AI execution record',
        'FORBIDDEN_EXECUTION_ACCESS',
      );
    }

    return record;
  }

  private resolveAggregateStatus(results: readonly AgentExecutionResult[]): MasterAiStatus {
    if (results.length === 0) return 'FAILED';

    const statuses = results.map((r) => r.status);
    const successCount = statuses.filter((s) => s === 'SUCCESS').length;
    const partialCount = statuses.filter((s) => s === 'PARTIAL_SUCCESS').length;
    const unavailableCount = statuses.filter((s) => s === 'UNAVAILABLE').length;
    const insufficientCount = statuses.filter((s) => s === 'INSUFFICIENT_DATA').length;
    const unauthorizedCount = statuses.filter((s) => s === 'UNAUTHORIZED').length;
    const failedCount = statuses.filter(
      (s) => s === 'FAILED' || s === 'TIMED_OUT' || s === 'CANCELLED',
    ).length;

    if (unauthorizedCount === results.length) return 'UNAUTHORIZED';
    if (unavailableCount === results.length) return 'AGENT_UNAVAILABLE';
    if (insufficientCount === results.length) return 'INSUFFICIENT_DATA';
    if (failedCount === results.length) return 'FAILED';
    if (successCount === results.length) return 'SUCCESS';
    if (successCount > 0 || partialCount > 0) return 'PARTIAL_SUCCESS';
    if (unavailableCount > 0) return 'AGENT_UNAVAILABLE';
    if (insufficientCount > 0) return 'INSUFFICIENT_DATA';
    return 'FAILED';
  }

  private buildDeterministicAnswer(
    summary: string,
    findings: readonly MasterAiFinding[],
    risks: readonly MasterAiRisk[],
    recommendations: readonly MasterAiRecommendation[],
    syntheticDataFlag: boolean,
  ): string {
    const lines: string[] = [];
    if (syntheticDataFlag) {
      lines.push(`[${SYNTHETIC_DATA_LABEL}]`);
    }
    lines.push(summary);
    if (findings.length > 0) {
      lines.push(
        `Key Findings: ${findings
          .slice(0, 4)
          .map((f) => `${f.title} — ${f.explanation}`)
          .join(' | ')}`,
      );
    }
    if (risks.length > 0) {
      lines.push(
        `Risks Identified: ${risks
          .slice(0, 3)
          .map((r) => `[${r.level}] ${r.title}: ${r.description}`)
          .join(' | ')}`,
      );
    }
    if (recommendations.length > 0) {
      lines.push(
        `Recommended Actions: ${recommendations
          .slice(0, 3)
          .map((r) => r.action)
          .join('; ')}.`,
      );
    }
    return lines.join('\n');
  }

  private buildDataQuality(
    context: AgentContext,
    status: MasterAiStatus,
    limitations: readonly string[],
    results: readonly AgentExecutionResult[],
  ): MasterAIDataQuality {
    const missingSources = results
      .filter((r) => r.status === 'INSUFFICIENT_DATA' || r.status === 'UNAVAILABLE')
      .map((r) => `${r.agentName}:${r.capability}`);

    let level: MasterAIDataQuality['level'] = 'HIGH';
    if (context.syntheticDataFlag) {
      level = 'SYNTHETIC_DEMO';
    } else if (status === 'INSUFFICIENT_DATA' || status === 'AGENT_UNAVAILABLE') {
      level = 'INSUFFICIENT';
    } else if (status === 'PARTIAL_SUCCESS' || missingSources.length > 0) {
      level = 'PARTIAL';
    }

    const notes: string[] = [];
    if (context.syntheticDataFlag) {
      notes.push(SYNTHETIC_DATA_LABEL);
    }
    if (limitations.length > 0) {
      notes.push(...limitations.slice(0, 3));
    }

    return {
      level,
      syntheticData: context.syntheticDataFlag,
      dataEnvironment: context.dataEnvironment,
      missingSources,
      notes,
    };
  }

  private async finalizeAndTrack(params: {
    startTime: Date;
    startedMs: number;
    context: AgentContext;
    classification: IntentClassificationResult;
    plan?: AgentExecutionPlan;
    status: MasterAiStatus;
    summary: string;
    answer: string;
    clarificationQuestion?: string;
    provider: string;
    model: string | null;
    usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
    agentNames: readonly string[];
    metrics: readonly MasterAiMetric[];
    findings: readonly MasterAiFinding[];
    risks: readonly MasterAiRisk[];
    recommendations: readonly MasterAiRecommendation[];
    chartData: readonly ChartPayloadDto[];
    evidence: readonly AgentEvidence[];
    sourceRecordIds: readonly string[];
    limitations: readonly string[];
    results: readonly AgentExecutionResult[];
  }): Promise<MasterAIResponse> {
    const endTime = new Date();
    const executionTimeMs = Math.max(0, endTime.getTime() - params.startedMs);
    const dataQuality = this.buildDataQuality(
      params.context,
      params.status,
      params.limitations,
      params.results,
    );

    let executionId: string | undefined;
    try {
      if (mongoose.connection.readyState === 1) {
        const doc = await MasterAiExecutionModel.create({
          requestId: params.context.requestId,
          conversationId: params.context.conversationId,
          userId: params.context.authenticatedUserId,
          userRole: params.context.authenticatedRole,
          authorizedBusinessId: params.context.authorizedBusinessId
            ? new mongoose.Types.ObjectId(params.context.authorizedBusinessId)
            : undefined,
          dataEnvironment: params.context.dataEnvironment,
          syntheticDataFlag: params.context.syntheticDataFlag,
          intent: params.classification.primaryIntent,
          secondaryIntents: [...params.classification.secondaryIntents],
          classificationMethod: params.classification.classificationMethod,
          selectedAgents: [...params.agentNames],
          executionSteps: params.results.map((r) => ({
            stepId: r.stepId,
            name:
              params.plan?.steps.find((s) => s.stepId === r.stepId)?.name ?? r.capability,
            agentId: r.agentId,
            capability: r.capability,
            status: r.status,
            attempts: r.attempts,
            startedAt: new Date(r.startedAt),
            endedAt: new Date(r.endedAt),
            durationMs: r.durationMs,
            errorCode: r.error?.code,
            errorMessage: r.error?.message?.slice(0, 480),
          })),
          startTime: params.startTime,
          endTime,
          durationMs: executionTimeMs,
          status: params.status,
          providerUsed: params.provider,
          modelUsed: params.model ?? undefined,
          usage: params.usage,
          executionErrors: params.results
            .filter((r) => Boolean(r.error))
            .map((r) => ({
              code: r.error!.code,
              message: r.error!.message.slice(0, 480),
              stepId: r.stepId,
            })),
          dataSourceRefs: params.evidence.map((ev) => ({
            sourceCollection: ev.sourceCollection,
            serviceName: ev.serviceName,
            recordCount: ev.recordIds.length,
            reportingPeriod: ev.reportingPeriod,
            syntheticData: ev.syntheticData,
          })),
          sourceRecordIds: params.sourceRecordIds.slice(0, 100),
          summaryPreview: params.summary.slice(0, 380),
        });
        executionId = doc._id.toString();
      }
    } catch (err) {
      logger.warn('Master AI execution tracking persistence skipped/failed', {
        requestId: params.context.requestId,
        reason: err instanceof Error ? err.message : 'Unknown tracking error',
      });
    }

    return {
      requestId: params.context.requestId,
      executionId,
      conversationId: params.context.conversationId,
      intent: params.classification.primaryIntent,
      secondaryIntents: params.classification.secondaryIntents,
      agentNames: params.agentNames,
      status: params.status,
      generatedAt: endTime.toISOString(),
      analysisPeriod: params.context.analysisPeriod,
      summary: params.summary,
      answer: params.answer,
      metrics: params.metrics,
      findings: params.findings,
      risks: params.risks,
      recommendations: params.recommendations,
      chartData: params.chartData,
      evidence: params.evidence,
      sourceRecordIds: params.sourceRecordIds,
      confidence: {
        intentScore: params.classification.confidence,
        calibrated: false,
        method: params.classification.classificationMethod,
        note: params.classification.confidenceNote,
      },
      dataQuality,
      provider: params.provider,
      model: params.model,
      limitations: params.limitations,
      clarificationQuestion: params.clarificationQuestion,
      executionPlan: params.plan
        ? {
            planId: params.plan.planId,
            steps: params.plan.steps.map((s) => ({
              stepId: s.stepId,
              name: s.name,
              agentId: s.agentId,
              capability: s.capability,
              status: s.status,
              durationMs: s.durationMs,
            })),
          }
        : undefined,
      executionTimeMs,
    };
  }
}
