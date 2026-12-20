import crypto from 'crypto';
import { BadRequestError } from '../../../core/errors';
import { isAdminRole, Permission, PERMISSIONS, Role } from '../../auth/permissions';
import {
  AgentCapability,
  AgentContext,
  AgentExecutionPlan,
  AgentExecutionStep,
  IntentClassificationResult,
  MasterAiAgentId,
  MasterAiIntent,
} from '../contracts/master-ai.types';
import { MasterAiAgentRegistry } from '../registry/agent-registry';

export const MAX_PLAN_STEPS = 8;
export const MAX_PLAN_DURATION_MS = 30000;
const DEFAULT_STEP_TIMEOUT_MS = 8000;

interface BlueprintStep {
  stepId: string;
  name: string;
  agentId: MasterAiAgentId;
  capability: AgentCapability;
  dependencies: string[];
  requiredPermissions: Permission[];
  timeout?: number;
  retryLimit?: number;
}

const INTENT_ALLOWED_ROLES: Readonly<Record<MasterAiIntent, readonly Role[]>> = {
  BUSINESS_ANALYSIS: ['BUSINESS_OWNER'],
  FINANCIAL_ANALYSIS: ['BUSINESS_OWNER'],
  REVENUE_FORECAST: ['BUSINESS_OWNER'],
  PROFIT_FORECAST: ['BUSINESS_OWNER'],
  BUSINESS_RISK: ['BUSINESS_OWNER'],
  PROJECT_ANALYSIS: ['BUSINESS_OWNER'],
  INVENTORY_ANALYSIS: ['BUSINESS_OWNER'],
  SUPPLIER_ANALYSIS: ['BUSINESS_OWNER'],
  ROOT_CAUSE_ANALYSIS: ['BUSINESS_OWNER'],
  BUSINESS_RECOMMENDATION: ['BUSINESS_OWNER'],
  SCENARIO_SIMULATION: ['BUSINESS_OWNER'],
  REPORT_GENERATION: ['BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'SUPER_ADMIN'],
  INVESTOR_ANALYSIS: ['INVESTOR'],
  INVESTMENT_COMPARISON: ['INVESTOR'],
  OPPORTUNITY_DISCOVERY: ['INVESTOR'],
  PORTFOLIO_ANALYSIS: ['INVESTOR'],
  DUE_DILIGENCE: ['INVESTOR'],
  DEAL_ANALYSIS: ['BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'SUPER_ADMIN', 'COMPLIANCE_REVIEWER'],
  BUSINESS_VALUATION: ['INVESTOR'],
  INVESTMENT_RECOMMENDATION: ['INVESTOR'],
  DOCUMENT_ANALYSIS: ['BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'SUPER_ADMIN', 'COMPLIANCE_REVIEWER', 'BUSINESS_VERIFIER', 'INVESTOR_VERIFIER'],
  ADMIN_ANALYTICS: ['SUPER_ADMIN', 'ADMIN', 'COMPLIANCE_REVIEWER', 'BUSINESS_VERIFIER', 'INVESTOR_VERIFIER', 'SUPPORT_ADMIN'],
  CUSTOMER_ASSISTANCE: ['CUSTOMER', 'BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'SUPER_ADMIN'],
  BUSINESS_DISCOVERY: ['CUSTOMER', 'BUSINESS_OWNER', 'INVESTOR', 'ADMIN', 'SUPER_ADMIN'],
  GENERAL_ASSISTANCE: ['CUSTOMER', 'BUSINESS_OWNER', 'INVESTOR', 'SUPER_ADMIN', 'ADMIN', 'BUSINESS_VERIFIER', 'INVESTOR_VERIFIER', 'COMPLIANCE_REVIEWER', 'SUPPORT_ADMIN'],
  UNKNOWN: ['CUSTOMER', 'BUSINESS_OWNER', 'INVESTOR', 'SUPER_ADMIN', 'ADMIN', 'BUSINESS_VERIFIER', 'INVESTOR_VERIFIER', 'COMPLIANCE_REVIEWER', 'SUPPORT_ADMIN'],
};

/**
 * Validates a list of plan steps for missing dependencies, duplicate stepIds,
 * max step limits, and circular dependencies (Kahn's topological cycle detection).
 */
export function validateExecutionPlanDag(
  steps: readonly AgentExecutionStep[],
  maxSteps = MAX_PLAN_STEPS,
): void {
  if (steps.length > maxSteps) {
    throw new BadRequestError(
      `Execution plan exceeds maximum allowed steps (${maxSteps})`,
      'PLAN_MAX_STEPS_EXCEEDED',
    );
  }

  const stepMap = new Map<string, AgentExecutionStep>();
  for (const step of steps) {
    if (stepMap.has(step.stepId)) {
      throw new BadRequestError(
        `Duplicate stepId "${step.stepId}" detected in execution plan`,
        'PLAN_DUPLICATE_STEP',
      );
    }
    stepMap.set(step.stepId, step);
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const step of steps) {
    inDegree.set(step.stepId, step.dependencies.length);
    for (const dep of step.dependencies) {
      if (!stepMap.has(dep)) {
        throw new BadRequestError(
          `Step "${step.stepId}" depends on unknown step "${dep}"`,
          'PLAN_UNKNOWN_DEPENDENCY',
        );
      }
      if (dep === step.stepId) {
        throw new BadRequestError(
          `Circular self-dependency detected on step "${step.stepId}"`,
          'PLAN_CIRCULAR_DEPENDENCY',
        );
      }
      const list = dependents.get(dep) ?? [];
      list.push(step.stepId);
      dependents.set(dep, list);
    }
  }

  const queue: string[] = [];
  for (const [stepId, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(stepId);
  }

  let visited = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    visited += 1;
    for (const next of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (visited !== steps.length) {
    throw new BadRequestError(
      'Circular dependency detected in Master AI execution plan',
      'PLAN_CIRCULAR_DEPENDENCY',
    );
  }
}

export class TaskPlannerService {
  constructor(private readonly registry: MasterAiAgentRegistry) {}

  public isRoleAuthorizedForIntent(role: Role, intent: MasterAiIntent): boolean {
    const allowed = INTENT_ALLOWED_ROLES[intent];
    if (!allowed) return false;
    return allowed.includes(role);
  }

  public async buildPlan(params: {
    requestId: string;
    classification: IntentClassificationResult;
    context: AgentContext;
    query: string;
  }): Promise<AgentExecutionPlan> {
    const { requestId, classification, context, query } = params;
    const blockedReasons: string[] = [];
    const unavailableCapabilities: AgentCapability[] = [];

    if (!this.isRoleAuthorizedForIntent(context.authenticatedRole, classification.primaryIntent)) {
      blockedReasons.push(
        `Role "${context.authenticatedRole}" is not authorized for intent "${classification.primaryIntent}".`,
      );
      return {
        planId: `plan_${crypto.randomUUID()}`,
        requestId,
        intent: classification.primaryIntent,
        secondaryIntents: classification.secondaryIntents,
        createdAt: new Date().toISOString(),
        maxSteps: MAX_PLAN_STEPS,
        maxDurationMs: MAX_PLAN_DURATION_MS,
        steps: [],
        blockedReasons,
        unavailableCapabilities,
      };
    }

    const blueprint = this.getBlueprintSteps(classification.primaryIntent, context, query);
    const permSet = new Set<Permission>(context.permissions);
    const steps: AgentExecutionStep[] = [];

    for (const bp of blueprint) {
      const missingPerm = bp.requiredPermissions.find((p) => !permSet.has(p));
      if (missingPerm) {
        blockedReasons.push(
          `Missing required permission "${missingPerm}" for step "${bp.stepId}" (${bp.capability}).`,
        );
        continue;
      }

      const agent = this.registry.getAgent(bp.agentId);
      if (!agent) {
        unavailableCapabilities.push(bp.capability);
        continue;
      }

      const availability = await this.registry.checkAvailability(bp.agentId);
      if (
        !availability.available ||
        availability.unavailableCapabilities?.includes(bp.capability)
      ) {
        unavailableCapabilities.push(bp.capability);
      }

      steps.push({
        stepId: bp.stepId,
        name: bp.name,
        agentId: bp.agentId,
        capability: bp.capability,
        dependencies: bp.dependencies,
        input: {
          query,
          financialYear: context.financialYear,
          quarter: context.analysisPeriod.quarter,
          month: context.analysisPeriod.month,
          fromDate: context.analysisPeriod.fromDate,
          toDate: context.analysisPeriod.toDate,
          monthsWindow: context.analysisPeriod.monthsWindow,
          horizonMonths: classification.extractedEntities.horizonMonths,
          forecastMetric:
            classification.primaryIntent === 'PROFIT_FORECAST' ? 'profit' : 'revenue',
          businessId: context.authorizedBusinessId,
          projectId: context.selectedProjectId,
          documentIds: context.selectedDocumentIds,
          compareBusinessIds: context.compareBusinessIds,
          cityHint: classification.extractedEntities.cityHint,
        },
        status: 'PENDING',
        timeout: bp.timeout ?? DEFAULT_STEP_TIMEOUT_MS,
        retryLimit: bp.retryLimit ?? 1,
        requiredPermissions: bp.requiredPermissions,
      });
    }

    // Prune any dependencies referencing steps skipped due to missing permissions
    const presentIds = new Set(steps.map((s) => s.stepId));
    for (const step of steps) {
      step.dependencies = step.dependencies.filter((dep) => presentIds.has(dep));
    }

    validateExecutionPlanDag(steps, MAX_PLAN_STEPS);

    return {
      planId: `plan_${crypto.randomUUID()}`,
      requestId,
      intent: classification.primaryIntent,
      secondaryIntents: classification.secondaryIntents,
      createdAt: new Date().toISOString(),
      maxSteps: MAX_PLAN_STEPS,
      maxDurationMs: MAX_PLAN_DURATION_MS,
      steps,
      blockedReasons,
      unavailableCapabilities: Array.from(new Set(unavailableCapabilities)),
    };
  }

  private getBlueprintSteps(
    intent: MasterAiIntent,
    context: AgentContext,
    query: string,
  ): BlueprintStep[] {
    switch (intent) {
      case 'BUSINESS_ANALYSIS':
        return [
          {
            stepId: 'step_financial_overview',
            name: 'Retrieve financial performance and P&L metrics',
            agentId: 'business_intelligence_agent',
            capability: 'business_financial_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_project_performance',
            name: 'Analyze active projects and budget variance',
            agentId: 'business_intelligence_agent',
            capability: 'business_project_performance',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_inventory_supplier',
            name: 'Analyze inventory alerts and supplier material costs',
            agentId: 'business_intelligence_agent',
            capability: 'business_supplier_intelligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_root_cause_risks',
            name: 'Evaluate business risks and root causes',
            agentId: 'business_intelligence_agent',
            capability: 'business_root_cause_analysis',
            dependencies: ['step_financial_overview', 'step_project_performance', 'step_inventory_supplier'],
            requiredPermissions: [PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN],
          },
        ];

      case 'ROOT_CAUSE_ANALYSIS':
        return [
          {
            stepId: 'step_financial_performance',
            name: 'Retrieve financial performance and profit/expense shifts',
            agentId: 'business_intelligence_agent',
            capability: 'business_profit_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_expense_breakdown',
            name: 'Analyze expense drivers and anomalies',
            agentId: 'business_intelligence_agent',
            capability: 'business_expense_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_project_costs',
            name: 'Analyze project cost overruns and operational drag',
            agentId: 'business_intelligence_agent',
            capability: 'business_project_performance',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_identify_root_causes',
            name: 'Identify quantified root causes from verified rules',
            agentId: 'business_intelligence_agent',
            capability: 'business_root_cause_analysis',
            dependencies: ['step_financial_performance', 'step_expense_breakdown', 'step_project_costs'],
            requiredPermissions: [PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN],
          },
        ];

      case 'FINANCIAL_ANALYSIS':
        return [
          {
            stepId: 'step_financial_metrics',
            name: 'Retrieve financial analytics and P&L metrics',
            agentId: 'business_intelligence_agent',
            capability: 'business_financial_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_specialist_financial_statements',
            name: 'Verify double-entry revenue, expense, margin, and overdue bill totals',
            agentId: 'financial_analysis_agent',
            capability: 'specialist_financial_statement_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_revenue_analysis',
            name: 'Break down revenue streams',
            agentId: 'business_intelligence_agent',
            capability: 'business_revenue_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_expense_analysis',
            name: 'Break down expense categories',
            agentId: 'business_intelligence_agent',
            capability: 'business_expense_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'PROJECT_ANALYSIS':
        return [
          {
            stepId: 'step_project_analysis',
            name: 'Analyze project profitability, milestones, and cost variance',
            agentId: 'business_intelligence_agent',
            capability: 'business_project_performance',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'INVENTORY_ANALYSIS':
        return [
          {
            stepId: 'step_inventory_analysis',
            name: 'Analyze stock levels, valuation, and low-stock risks',
            agentId: 'business_intelligence_agent',
            capability: 'business_inventory_intelligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'SUPPLIER_ANALYSIS':
        return [
          {
            stepId: 'step_supplier_analysis',
            name: 'Analyze supplier spend, purchase orders, and material costs',
            agentId: 'business_intelligence_agent',
            capability: 'business_supplier_intelligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_inventory_material_context',
            name: 'Check inventory valuation and consumption impact',
            agentId: 'business_intelligence_agent',
            capability: 'business_inventory_intelligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'BUSINESS_RISK':
      case 'BUSINESS_RECOMMENDATION':
        return [
          {
            stepId: 'step_business_health',
            name: 'Evaluate cross-domain business health indicators',
            agentId: 'business_intelligence_agent',
            capability: 'business_health_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_specialist_risk_assessment',
            name: 'Compute explainable R2 Risk Score (0-100) and Business Stability sub-scores',
            agentId: 'risk_assessment_agent',
            capability: 'specialist_risk_assessment',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_business_risks',
            name: 'Evaluate deterministic risk rules and action priorities',
            agentId: 'business_intelligence_agent',
            capability: 'business_risk_analysis',
            dependencies: ['step_business_health'],
            requiredPermissions: [PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN],
          },
          {
            stepId: 'step_decision_synthesis',
            name: 'Synthesize multi-agent signals and flag cross-domain conflicts',
            agentId: 'decision_intelligence_agent',
            capability: 'specialist_decision_synthesis',
            dependencies: ['step_specialist_risk_assessment'],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'REVENUE_FORECAST':
      case 'PROFIT_FORECAST':
        return [
          {
            stepId: 'step_statistical_forecast',
            name:
              intent === 'PROFIT_FORECAST'
                ? 'Run explainable monthly profit forecast with chronological baseline evaluation'
                : 'Run explainable monthly revenue forecast with chronological baseline evaluation',
            agentId: 'business_intelligence_agent',
            capability: 'business_forecasting',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'SCENARIO_SIMULATION':
        return [
          {
            stepId: 'step_historical_baseline',
            name: 'Load verified historical financial baseline',
            agentId: 'business_intelligence_agent',
            capability: 'business_financial_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_forecast_capability',
            name: 'Compute explainable baseline statistical projection',
            agentId: 'business_intelligence_agent',
            capability: 'business_forecasting',
            dependencies: ['step_historical_baseline'],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'REPORT_GENERATION':
        if (context.authenticatedRole === 'INVESTOR') {
          return [
            {
              stepId: 'step_investor_report_data',
              name: 'Compile investor portfolio and research summary',
              agentId: 'investor_intelligence_agent',
              capability: 'investor_portfolio_analysis',
              dependencies: [],
              requiredPermissions: [PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN],
            },
          ];
        }
        if (isAdminRole(context.authenticatedRole)) {
          return [
            {
              stepId: 'step_admin_report_data',
              name: 'Compile platform governance analytics summary',
              agentId: 'admin_intelligence_agent',
              capability: 'admin_platform_analytics',
              dependencies: [],
              requiredPermissions: [PERMISSIONS.ADMIN_ANALYTICS_READ],
            },
          ];
        }
        return [
          {
            stepId: 'step_business_report_preview',
            name: 'Compile verified business report metrics and PDF generation instructions',
            agentId: 'business_intelligence_agent',
            capability: 'business_report_generation',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
          {
            stepId: 'step_financial_report_totals',
            name: 'Aggregate posted revenue, expense, and net margin totals for report verification',
            agentId: 'financial_analysis_agent',
            capability: 'specialist_financial_statement_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN],
          },
        ];

      case 'INVESTMENT_COMPARISON':
        return [
          {
            stepId: 'step_compare_businesses',
            name: 'Compare approved investor-discoverable businesses',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_business_comparison',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_DISCOVERY_READ],
          },
        ];

      case 'OPPORTUNITY_DISCOVERY':
      case 'INVESTMENT_RECOMMENDATION':
        return [
          {
            stepId: 'step_opportunity_matching',
            name: 'Match verified published opportunities against investor preferences',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_opportunity_matching',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_DISCOVERY_READ],
          },
          {
            stepId: 'step_specialist_opportunity_ranking',
            name: 'Score sector, location, and ticket-size fit across approved businesses',
            agentId: 'opportunity_matching_agent',
            capability: 'specialist_opportunity_matching',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_DISCOVERY_READ],
          },
        ];

      case 'PORTFOLIO_ANALYSIS':
        return [
          {
            stepId: 'step_portfolio_summary',
            name: 'Analyze investor portfolio, EOIs, and watchlist exposure',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_portfolio_analysis',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN],
          },
        ];

      case 'DUE_DILIGENCE':
        return [
          {
            stepId: 'step_investor_due_diligence',
            name: 'Compile due diligence notes, risk indicators, and data gaps',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_due_diligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN],
          },
          {
            stepId: 'step_due_diligence_deals',
            name: 'Audit authorized deal milestones and term-sheet readiness',
            agentId: 'deal_intelligence_agent',
            capability: 'specialist_deal_intelligence',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN],
          },
          ...(context.authorizedBusinessId || context.selectedDocumentIds.length > 0
            ? [
                {
                  stepId: 'step_due_diligence_documents',
                  name: 'Audit missing statutory and due-diligence documents via Document Intelligence',
                  agentId: 'document_intelligence_agent' as const,
                  capability: 'document_analysis' as const,
                  dependencies: [],
                  requiredPermissions: [PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN],
                },
              ]
            : []),
          ...(context.authorizedBusinessId
            ? [
                {
                  stepId: 'step_due_diligence_risk',
                  name: 'Run explainable R2 Risk & Stability breakdown for target business',
                  agentId: 'risk_assessment_agent' as const,
                  capability: 'specialist_risk_assessment' as const,
                  dependencies: [],
                  requiredPermissions: [PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN],
                },
              ]
            : []),
        ];

      case 'DEAL_ANALYSIS': {
        const dealPerm =
          context.authenticatedRole === 'BUSINESS_OWNER'
            ? PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN
            : context.authenticatedRole === 'INVESTOR'
              ? PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN
              : PERMISSIONS.ADMIN_ANALYTICS_READ;
        const riskPerm =
          context.authenticatedRole === 'BUSINESS_OWNER'
            ? PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN
            : context.authenticatedRole === 'INVESTOR'
              ? PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN
              : PERMISSIONS.ADMIN_ANALYTICS_READ;
        return [
          {
            stepId: 'step_deal_intelligence',
            name: 'Evaluate authorized deals, term-sheet gaps, and milestone slippage',
            agentId: 'deal_intelligence_agent',
            capability: 'specialist_deal_intelligence',
            dependencies: [],
            requiredPermissions: [dealPerm],
          },
          ...(context.authenticatedRole === 'INVESTOR'
            ? [
                {
                  stepId: 'step_deal_investor_context',
                  name: 'Collaborate with Investor Intelligence for portfolio and diligence context',
                  agentId: 'investor_intelligence_agent' as const,
                  capability: 'investor_portfolio_analysis' as const,
                  dependencies: [],
                  requiredPermissions: [PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN],
                },
              ]
            : []),
          ...(context.authorizedBusinessId
            ? [
                {
                  stepId: 'step_deal_financial_check',
                  name: 'Collaborate with Financial Analysis Agent to verify underlying revenue & margin',
                  agentId: 'financial_analysis_agent' as const,
                  capability: 'specialist_financial_statement_analysis' as const,
                  dependencies: [],
                  requiredPermissions: [riskPerm],
                },
                {
                  stepId: 'step_deal_business_risk',
                  name: 'Cross-check deal against underlying business risk & stability profile',
                  agentId: 'risk_assessment_agent' as const,
                  capability: 'specialist_risk_assessment' as const,
                  dependencies: ['step_deal_intelligence'],
                  requiredPermissions: [riskPerm],
                },
              ]
            : []),
        ];
      }

      case 'BUSINESS_VALUATION':
        return [
          {
            stepId: 'step_business_valuation',
            name: 'Check investor business valuation engine availability',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_business_valuation',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_AI_ANALYST_USE_OWN],
          },
        ];

      case 'INVESTOR_ANALYSIS':
        return [
          {
            stepId: 'step_investor_risk',
            name: 'Evaluate disclosed business investment risk and metrics',
            agentId: 'investor_intelligence_agent',
            capability: 'investor_investment_risk',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.INVESTOR_DISCOVERY_READ],
          },
          ...(context.authorizedBusinessId
            ? [
                {
                  stepId: 'step_investor_specialist_risk',
                  name: 'Run detailed Financial, Operational & Documentation risk breakdown',
                  agentId: 'risk_assessment_agent' as const,
                  capability: 'specialist_risk_assessment' as const,
                  dependencies: [],
                  requiredPermissions: [PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN],
                },
              ]
            : []),
        ];

      case 'DOCUMENT_ANALYSIS': {
        const docCap = /\bagreement|contract|nda|term\s*sheet\b/i.test(query)
          ? 'document_agreement_analysis'
          : /\binvoice\b/i.test(query)
            ? 'document_invoice_analysis'
            : /\bsummari[sz]e\b/i.test(query)
              ? 'document_summarization'
              : /\brevenue|profit|expense|financial|inconsistenc|balance\s*sheet|cash\s*flow\b/i.test(query)
                ? 'document_financial_analysis'
                : 'document_analysis';
        const finPerm =
          context.authenticatedRole === 'BUSINESS_OWNER'
            ? PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN
            : context.authenticatedRole === 'INVESTOR'
              ? PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN
              : PERMISSIONS.ADMIN_ANALYTICS_READ;
        const steps: BlueprintStep[] = [
          {
            stepId: 'step_document_intelligence',
            name: 'Run Document Intelligence OCR, financial extraction, summarization, or version diff',
            agentId: 'document_intelligence_agent',
            capability: docCap,
            dependencies: [],
            requiredPermissions: [],
          },
        ];
        if (context.authorizedBusinessId) {
          if (/\brevenue|profit|financial|inconsistenc|statement|risk\b/i.test(query)) {
            steps.push({
              stepId: 'step_doc_financial_crosscheck',
              name: 'Cross-check extracted document figures with Financial Analysis Agent',
              agentId: 'financial_analysis_agent',
              capability: 'specialist_financial_statement_analysis',
              dependencies: [],
              requiredPermissions: [finPerm],
            });
          }
          if (/\brisk|inconsistenc|due\s*diligence|missing\b/i.test(query)) {
            steps.push({
              stepId: 'step_doc_risk_check',
              name: 'Correlate document findings with Risk Assessment Agent',
              agentId: 'risk_assessment_agent',
              capability: 'specialist_risk_assessment',
              dependencies: ['step_document_intelligence'],
              requiredPermissions: [finPerm],
            });
          }
          if (
            context.authenticatedRole === 'BUSINESS_OWNER' &&
            /\binconsistenc|why|root\s*cause|loss|margin\b/i.test(query)
          ) {
            steps.push({
              stepId: 'step_doc_root_cause',
              name: 'Collaborate with Business Root Cause Analysis Agent',
              agentId: 'business_intelligence_agent',
              capability: 'business_root_cause_analysis',
              dependencies: ['step_document_intelligence'],
              requiredPermissions: [PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN],
            });
          }
          if (
            context.authenticatedRole === 'INVESTOR' &&
            /\bdue\s*diligence|missing|deal|term\s*sheet\b/i.test(query)
          ) {
            steps.push({
              stepId: 'step_doc_deal_check',
              name: 'Collaborate with Deal Intelligence Agent on diligence documents',
              agentId: 'deal_intelligence_agent',
              capability: 'specialist_deal_intelligence',
              dependencies: [],
              requiredPermissions: [PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN],
            });
          }
        }
        return steps;
      }

      case 'ADMIN_ANALYTICS':
        return [
          {
            stepId: 'step_admin_analytics',
            name: 'Aggregate PII-free platform registrations, verifications, and activity',
            agentId: 'admin_intelligence_agent',
            capability: /\bverif/i.test(query)
              ? 'admin_verification_summaries'
              : /\bregistrat/i.test(query)
                ? 'admin_registration_trends'
                : 'admin_platform_analytics',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.ADMIN_ANALYTICS_READ],
          },
        ];

      case 'BUSINESS_DISCOVERY':
      case 'CUSTOMER_ASSISTANCE':
        return [
          {
            stepId: 'step_public_business_discovery',
            name: 'Discover published local businesses and public service details',
            agentId: 'customer_intelligence_agent',
            capability:
              intent === 'CUSTOMER_ASSISTANCE'
                ? 'customer_business_information'
                : 'customer_public_business_discovery',
            dependencies: [],
            requiredPermissions: [PERMISSIONS.CUSTOMER_PUBLIC_BROWSE],
          },
        ];

      default:
        return [];
    }
  }
}
