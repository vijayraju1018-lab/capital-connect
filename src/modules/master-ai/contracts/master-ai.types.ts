import type { ZodTypeAny } from 'zod/v3';
import type { CurrencyCode } from '../../../core/types';
import type { Permission, Role } from '../../auth/permissions';
import type { ChartPayloadDto } from '../../business-owner/utils/chart-response.util';
import type { FinancialYearQuarter } from '../../business-owner/utils/financial-year.util';

export const MASTER_AI_INTENTS = [
  'BUSINESS_ANALYSIS',
  'FINANCIAL_ANALYSIS',
  'REVENUE_FORECAST',
  'PROFIT_FORECAST',
  'BUSINESS_RISK',
  'PROJECT_ANALYSIS',
  'INVENTORY_ANALYSIS',
  'SUPPLIER_ANALYSIS',
  'ROOT_CAUSE_ANALYSIS',
  'INVESTOR_ANALYSIS',
  'INVESTMENT_COMPARISON',
  'OPPORTUNITY_DISCOVERY',
  'PORTFOLIO_ANALYSIS',
  'DUE_DILIGENCE',
  'DEAL_ANALYSIS',
  'BUSINESS_VALUATION',
  'DOCUMENT_ANALYSIS',
  'REPORT_GENERATION',
  'SCENARIO_SIMULATION',
  'BUSINESS_RECOMMENDATION',
  'INVESTMENT_RECOMMENDATION',
  'ADMIN_ANALYTICS',
  'CUSTOMER_ASSISTANCE',
  'BUSINESS_DISCOVERY',
  'GENERAL_ASSISTANCE',
  'UNKNOWN',
] as const;

export type MasterAiIntent = (typeof MASTER_AI_INTENTS)[number];

export const MASTER_AI_STATUSES = [
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'CLARIFICATION_REQUIRED',
  'INSUFFICIENT_DATA',
  'UNAUTHORIZED',
  'UNSUPPORTED',
  'PROVIDER_UNAVAILABLE',
  'AGENT_UNAVAILABLE',
  'FAILED',
] as const;

export type MasterAiStatus = (typeof MASTER_AI_STATUSES)[number];

export const AGENT_EXECUTION_STATUSES = [
  'PENDING',
  'RUNNING',
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'INSUFFICIENT_DATA',
  'UNAUTHORIZED',
  'UNAVAILABLE',
  'TIMED_OUT',
  'CANCELLED',
  'FAILED',
] as const;

export type AgentExecutionStatus = (typeof AGENT_EXECUTION_STATUSES)[number];

export const AGENT_CAPABILITIES = [
  // Business Intelligence (Lasya)
  'business_financial_analysis',
  'business_revenue_analysis',
  'business_expense_analysis',
  'business_profit_analysis',
  'business_health_analysis',
  'business_risk_analysis',
  'business_project_performance',
  'business_inventory_intelligence',
  'business_supplier_intelligence',
  'business_root_cause_analysis',
  'business_forecasting',
  'business_report_generation',
  // Investor Intelligence (Vijay + Srinu foundation)
  'investor_analysis',
  'investor_business_comparison',
  'investor_opportunity_matching',
  'investor_investment_risk',
  'investor_portfolio_analysis',
  'investor_due_diligence',
  'investor_business_valuation',
  'investor_watchlist_analysis',
  'investor_paper_trading_analysis',
  // Document Intelligence (Sahithi - external dependency)
  'document_analysis',
  'document_invoice_analysis',
  'document_agreement_analysis',
  'document_financial_analysis',
  'document_summarization',
  'document_knowledge_retrieval',
  'document_source_attribution',
  // Admin Intelligence (Srinu)
  'admin_platform_analytics',
  'admin_registration_trends',
  'admin_verification_summaries',
  'admin_platform_activity',
  'admin_operational_statistics',
  // Customer Intelligence (Srinu public-website)
  'customer_public_business_discovery',
  'customer_service_discovery',
  'customer_business_information',
  'customer_public_business_comparison',
  'customer_general_assistance',
  // Unified Specialist Agents (Financial, Risk, Opportunity Matching, Decision, Deal Intelligence)
  'specialist_financial_statement_analysis',
  'specialist_risk_assessment',
  'specialist_opportunity_matching',
  'specialist_decision_synthesis',
  'specialist_deal_intelligence',
] as const;

export type AgentCapability = (typeof AGENT_CAPABILITIES)[number];

export type MasterAiAgentId =
  | 'business_intelligence_agent'
  | 'investor_intelligence_agent'
  | 'financial_analysis_agent'
  | 'risk_assessment_agent'
  | 'document_intelligence_agent'
  | 'opportunity_matching_agent'
  | 'decision_intelligence_agent'
  | 'deal_intelligence_agent'
  | 'admin_intelligence_agent'
  | 'customer_intelligence_agent';

export type DataEnvironment = 'lbi_dev' | 'lbi_test' | 'lbi_demo' | 'lbi_prod';

export interface AnalysisPeriod {
  label: string;
  financialYear?: string;
  quarter?: FinancialYearQuarter;
  month?: string;
  fromDate?: string;
  toDate?: string;
  monthsWindow?: number;
}

export interface AgentContext {
  requestId: string;
  conversationId: string;
  authenticatedUserId: string;
  authenticatedRole: Role;
  authorizedBusinessId?: string;
  authorizedBusinessName?: string;
  authorizedInvestorId?: string;
  selectedProjectId?: string;
  selectedDocumentIds: readonly string[];
  compareBusinessIds: readonly string[];
  analysisPeriod: AnalysisPeriod;
  financialYear: string;
  currency: CurrencyCode;
  dataEnvironment: DataEnvironment;
  syntheticDataFlag: boolean;
  permissions: readonly Permission[];
}

export interface AgentAvailability {
  available: boolean;
  status: 'AVAILABLE' | 'PARTIALLY_AVAILABLE' | 'UNAVAILABLE';
  reason?: string;
  unavailableCapabilities?: readonly AgentCapability[];
  missingDependency?: string;
}

export interface AgentEvidence {
  sourceCollection: string;
  serviceName: string;
  recordIds: readonly string[];
  reportingPeriod?: string;
  computedAt: string;
  syntheticData: boolean;
}

export interface AgentExecutionError {
  code: string;
  message: string;
  retryable: boolean;
  details?: Record<string, unknown>;
}

export interface MasterAiMetric {
  key: string;
  label: string;
  value: string | number | null;
  unit?: string;
  minorUnits?: number;
  currency?: CurrencyCode;
  period?: string;
  source?: string;
}

export interface MasterAiFinding {
  category: string;
  title: string;
  severity: 'info' | 'warning' | 'critical';
  explanation: string;
  observedValue?: string;
  comparisonBaseline?: string;
  methodOrRule?: string;
  affectedPeriod?: string;
  isProvenRootCause?: boolean;
  metrics?: Record<string, string | number | null>;
  evidenceRefs?: readonly string[];
}

export interface MasterAiRisk {
  category: string;
  title: string;
  level: 'LOW' | 'MODERATE' | 'HIGH';
  description: string;
  mitigation?: string;
}

export interface MasterAiRecommendation {
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  action: string;
  rationale: string;
  targetDomain?: string;
}

export interface AgentInput {
  requestId: string;
  intent: MasterAiIntent;
  capability: AgentCapability;
  query: string;
  context: AgentContext;
  parameters: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface AgentOutput {
  agentId: MasterAiAgentId;
  agentName: string;
  capability: AgentCapability;
  status: AgentExecutionStatus;
  summary: string;
  metrics: readonly MasterAiMetric[];
  findings: readonly MasterAiFinding[];
  risks: readonly MasterAiRisk[];
  recommendations: readonly MasterAiRecommendation[];
  chartData: readonly ChartPayloadDto[];
  evidence: readonly AgentEvidence[];
  sourceRecordIds: readonly string[];
  limitations: readonly string[];
  dataAvailable: boolean;
  error?: AgentExecutionError;
}

export interface AgentExecutionStep {
  stepId: string;
  name: string;
  agentId: MasterAiAgentId;
  capability: AgentCapability;
  dependencies: readonly string[];
  input: Record<string, unknown>;
  status: AgentExecutionStatus;
  timeout: number;
  retryLimit: number;
  requiredPermissions: readonly Permission[];
  attempts?: number;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  error?: AgentExecutionError;
}

export interface AgentExecutionPlan {
  planId: string;
  requestId: string;
  intent: MasterAiIntent;
  secondaryIntents: readonly MasterAiIntent[];
  createdAt: string;
  maxSteps: number;
  maxDurationMs: number;
  steps: AgentExecutionStep[];
  blockedReasons: readonly string[];
  unavailableCapabilities: readonly AgentCapability[];
}

export interface AgentExecutionResult {
  stepId: string;
  agentId: MasterAiAgentId;
  agentName: string;
  capability: AgentCapability;
  status: AgentExecutionStatus;
  attempts: number;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  output?: AgentOutput;
  error?: AgentExecutionError;
}

export interface RegisteredAgent {
  readonly agentId: MasterAiAgentId;
  readonly agentName: string;
  readonly owner: string;
  readonly description: string;
  readonly version: string;
  readonly capabilities: readonly AgentCapability[];
  readonly supportedRoles: readonly Role[];
  readonly requiredPermissions: readonly Permission[];
  readonly inputSchema: ZodTypeAny;
  readonly outputSchema: ZodTypeAny;
  readonly availability: () => Promise<AgentAvailability> | AgentAvailability;
  execute(input: AgentInput): Promise<AgentOutput>;
}

export interface AgentDescriptor {
  agentId: MasterAiAgentId;
  agentName: string;
  owner: string;
  description: string;
  version: string;
  capabilities: readonly AgentCapability[];
  supportedRoles: readonly Role[];
  requiredPermissions: readonly Permission[];
  availability: AgentAvailability;
}

export interface AgentRegistry {
  register(agent: RegisteredAgent): void;
  getAgent(agentId: MasterAiAgentId): RegisteredAgent | undefined;
  listAgents(): readonly RegisteredAgent[];
  findByCapability(capability: AgentCapability): readonly RegisteredAgent[];
  discoverForRole(
    role: Role,
    permissions: readonly Permission[],
  ): Promise<readonly AgentDescriptor[]>;
  checkAvailability(agentId: MasterAiAgentId): Promise<AgentAvailability>;
}

export type ClassificationMethod =
  | 'DETERMINISTIC'
  | 'LLM_ASSISTED'
  | 'LLM_FALLBACK_DETERMINISTIC';

export interface IntentClassificationResult {
  primaryIntent: MasterAiIntent;
  secondaryIntents: readonly MasterAiIntent[];
  confidence: number;
  confidenceNote: string;
  requiredCapabilities: readonly AgentCapability[];
  requiredContext: readonly string[];
  missingContext: readonly string[];
  clarificationRequired: boolean;
  clarificationQuestion?: string;
  classificationMethod: ClassificationMethod;
  extractedEntities: {
    businessNameHint?: string;
    financialYear?: string;
    quarter?: FinancialYearQuarter;
    month?: string;
    monthsWindow?: number;
    horizonMonths?: number;
    cityHint?: string;
    categoryHint?: string;
  };
}

export interface MasterAIRequest {
  query: string;
  conversationId?: string;
  businessId?: string;
  projectId?: string;
  documentIds?: readonly string[];
  compareBusinessIds?: readonly string[];
  financialYear?: string;
  quarter?: FinancialYearQuarter;
  month?: string;
  fromDate?: string;
  toDate?: string;
  currency?: CurrencyCode;
  filters?: Record<string, unknown>;
}

export interface MasterAIDataQuality {
  level: 'HIGH' | 'PARTIAL' | 'INSUFFICIENT' | 'SYNTHETIC_DEMO';
  syntheticData: boolean;
  dataEnvironment: DataEnvironment;
  missingSources: readonly string[];
  notes: readonly string[];
}

export interface MasterAIResponse {
  requestId: string;
  executionId?: string;
  conversationId: string;
  intent: MasterAiIntent;
  secondaryIntents: readonly MasterAiIntent[];
  agentNames: readonly string[];
  status: MasterAiStatus;
  generatedAt: string;
  analysisPeriod: AnalysisPeriod;
  summary: string;
  answer: string;
  metrics: readonly MasterAiMetric[];
  findings: readonly MasterAiFinding[];
  risks: readonly MasterAiRisk[];
  recommendations: readonly MasterAiRecommendation[];
  chartData: readonly ChartPayloadDto[];
  evidence: readonly AgentEvidence[];
  sourceRecordIds: readonly string[];
  confidence: {
    intentScore: number;
    calibrated: false;
    method: ClassificationMethod;
    note: string;
  };
  dataQuality: MasterAIDataQuality;
  provider: string;
  model: string | null;
  limitations: readonly string[];
  clarificationQuestion?: string;
  executionPlan?: {
    planId: string;
    steps: readonly Pick<
      AgentExecutionStep,
      'stepId' | 'name' | 'agentId' | 'capability' | 'status' | 'durationMs'
    >[];
  };
  executionTimeMs: number;
}
