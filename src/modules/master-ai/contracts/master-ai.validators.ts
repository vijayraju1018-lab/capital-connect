import { z } from 'zod/v3';
import {
  AGENT_CAPABILITIES,
  AGENT_EXECUTION_STATUSES,
  MASTER_AI_INTENTS,
  MASTER_AI_STATUSES,
} from './master-ai.types';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const FY_REGEX = /^FY\d{4}-\d{2}$/;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export const masterAiChatRequestSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Query must be at least 2 characters long')
    .max(2000, 'Query cannot exceed 2000 characters'),
  conversationId: z.string().trim().min(1).max(100).optional(),
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId')
    .optional(),
  projectId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'projectId must be a valid 24-character ObjectId')
    .optional(),
  documentIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'documentId must be a valid ObjectId'))
    .max(10)
    .optional(),
  compareBusinessIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'compareBusinessId must be a valid ObjectId'))
    .max(5)
    .optional(),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
  quarter: z.enum(['Q1', 'Q2', 'Q3', 'Q4']).optional(),
  month: z
    .string()
    .trim()
    .regex(MONTH_REGEX, 'month must match format YYYY-MM')
    .optional(),
  fromDate: z.string().trim().datetime().optional(),
  toDate: z.string().trim().datetime().optional(),
  currency: z.enum(['INR']).default('INR').optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
});

export type MasterAiChatRequestInput = z.infer<typeof masterAiChatRequestSchema>;

export const masterAiPlanRequestSchema = masterAiChatRequestSchema;

export const executionIdParamSchema = z.object({
  id: z.string().trim().min(4).max(120),
});

export const masterRiskAnalysisRequestSchema = z.object({
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId'),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
  currency: z.enum(['INR']).default('INR').optional(),
});

export const masterBusinessHealthRequestSchema = masterRiskAnalysisRequestSchema;

export const masterInvestorResearchRequestSchema = z.object({
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId'),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
});

export const masterCompareBusinessesRequestSchema = z.object({
  businessIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'Each businessId must be a valid ObjectId'))
    .min(2, 'At least 2 businessIds are required for comparison')
    .max(5, 'At most 5 businessIds can be compared at once'),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
});

export const masterInsightsQuerySchema = z.object({
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId')
    .optional(),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
});

export const createConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId')
    .optional(),
  compareBusinessIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'Each businessId must be a valid ObjectId'))
    .max(5)
    .optional(),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
});

export const listConversationsQuerySchema = z.object({
  status: z.enum(['active', 'archived']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20).optional(),
});

export const updateConversationRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((v) => v.title !== undefined || v.status !== undefined, {
    message: 'Provide at least title or status to update',
  });

export const conversationMessageRequestSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Message must be at least 2 characters long')
    .max(2000, 'Message cannot exceed 2000 characters'),
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId')
    .optional(),
  compareBusinessIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'Each businessId must be a valid ObjectId'))
    .max(5)
    .optional(),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
});

export const submitFeedbackRequestSchema = z.object({
  conversationId: z.string().trim().min(4).max(120),
  messageId: z.string().trim().min(4).max(120),
  agentType: z.string().trim().min(2).max(120),
  rating: z.enum(['helpful', 'not_helpful']),
  comment: z.string().trim().max(1000).optional(),
});

export const exportMasterReportRequestSchema = z.object({
  reportType: z.enum([
    'business_health',
    'financial_performance',
    'risk_intelligence',
    'investor_research',
    'business_comparison',
    'monthly_business_analysis',
    'ai_forecast',
  ]),
  businessId: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, 'businessId must be a valid 24-character ObjectId')
    .optional(),
  compareBusinessIds: z
    .array(z.string().trim().regex(OBJECT_ID_REGEX, 'Each businessId must be a valid ObjectId'))
    .min(2)
    .max(5)
    .optional(),
  financialYear: z
    .string()
    .trim()
    .regex(FY_REGEX, 'financialYear must match format FY2025-26')
    .optional(),
  horizonMonths: z.coerce.number().int().min(1).max(12).optional(),
});

export const agentInputValidationSchema = z.object({
  requestId: z.string().min(1),
  intent: z.enum(MASTER_AI_INTENTS),
  capability: z.enum(AGENT_CAPABILITIES),
  query: z.string().min(1).max(2000),
  parameters: z.record(z.string(), z.unknown()),
});

export const agentEvidenceSchema = z.object({
  sourceCollection: z.string().min(1),
  serviceName: z.string().min(1),
  recordIds: z.array(z.string()),
  reportingPeriod: z.string().optional(),
  computedAt: z.string().min(1),
  syntheticData: z.boolean(),
});

export const agentOutputValidationSchema = z.object({
  agentId: z.string().min(1),
  agentName: z.string().min(1),
  capability: z.enum(AGENT_CAPABILITIES),
  status: z.enum(AGENT_EXECUTION_STATUSES),
  summary: z.string(),
  metrics: z.array(z.unknown()),
  findings: z.array(z.unknown()),
  risks: z.array(z.unknown()),
  recommendations: z.array(z.unknown()),
  chartData: z.array(z.unknown()),
  evidence: z.array(agentEvidenceSchema),
  sourceRecordIds: z.array(z.string()),
  limitations: z.array(z.string()),
  dataAvailable: z.boolean(),
});

export const llmIntentClassificationSchema = z.object({
  primaryIntent: z.enum(MASTER_AI_INTENTS),
  secondaryIntents: z.array(z.enum(MASTER_AI_INTENTS)).max(3).default([]),
  confidence: z.number().min(0).max(1),
  clarificationRequired: z.boolean().default(false),
  clarificationQuestion: z.string().max(300).optional(),
});

export const llmSynthesisResponseSchema = z.object({
  summary: z.string().min(1).max(600),
  answer: z.string().min(1).max(4000),
});

export const masterAiResponseStatusSchema = z.enum(MASTER_AI_STATUSES);
