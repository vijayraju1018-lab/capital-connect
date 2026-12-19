import { ADMIN_ROLES, PERMISSIONS } from '../../auth/permissions';
import {
  analyzeAuthorizedDocument,
  summarizeAuthorizedBusinessDocuments,
} from '../../documents/document-intelligence.service';
import {
  AgentCapability,
  AgentInput,
  AgentOutput,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import {
  agentInputValidationSchema,
  agentOutputValidationSchema,
} from '../contracts/master-ai.validators';

const DOCUMENT_CAPABILITIES: readonly AgentCapability[] = [
  'document_analysis',
  'document_invoice_analysis',
  'document_agreement_analysis',
  'document_financial_analysis',
  'document_summarization',
  'document_knowledge_retrieval',
  'document_source_attribution',
];

/**
 * Document Intelligence Agent (Absorbed & Implemented by Srinu).
 * Performs authorized PDF text extraction, classification, Indian entity extraction (GSTIN/PAN/CIN/Udyam),
 * financial amount extraction, completeness & consistency checks, SHA-256 duplicate detection,
 * and calibrated confidence scoring with mandatory human-review gating.
 */
export const documentIntelligenceAgent: RegisteredAgent = {
  agentId: 'document_intelligence_agent',
  agentName: 'Document Intelligence Agent',
  owner: 'Srinu',
  description:
    'Authorized PDF text extraction, document classification, GSTIN/PAN/CIN/date/amount extraction, completeness/consistency/duplicate detection, and human-review gated summaries.',
  version: '1.0.0-real-extraction',
  capabilities: DOCUMENT_CAPABILITIES,
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_DOCUMENT_MANAGE_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.ADMIN_DOCUMENT_REVIEW,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    unavailableCapabilities: [],
    reason: 'Document Intelligence engine active with deterministic PDF extraction, entity parsing, and human-review safeguards.',
  }),

  async execute(input: AgentInput): Promise<AgentOutput> {
    const selectedDocId = input.context.selectedDocumentIds[0];
    const businessId = input.context.authorizedBusinessId;

    // 1. If a specific authorized document ID was supplied, run full extraction & analysis on it
    if (selectedDocId && /^[0-9a-fA-F]{24}$/.test(selectedDocId)) {
      const analysis = await analyzeAuthorizedDocument({
        auth: {
          userId: input.context.authenticatedUserId,
          email: '',
          fullName: '',
          role: input.context.authenticatedRole,
          permissions: input.context.permissions,
          sessionId: 'master-ai-internal',
          tokenVersion: 0,
          jti: input.requestId,
        },
        documentId: selectedDocId,
        requestId: input.requestId,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'SUCCESS',
        summary: analysis.summary,
        metrics: [
          {
            key: 'confidence_score',
            label: 'Extraction Confidence',
            value: analysis.confidenceScore,
            unit: 'ratio',
          },
          {
            key: 'document_completeness_pct',
            label: 'Business Document Completeness',
            value: analysis.completenessCheck.completenessPercent,
            unit: '%',
          },
          {
            key: 'extracted_amounts_count',
            label: 'Extracted Financial Amounts',
            value: analysis.entities.financialAmountsInr.length,
            unit: 'count',
          },
        ],
        findings: [
          {
            category: 'document_classification',
            title: `Classified as ${analysis.classifiedCategory}`,
            severity: analysis.requiresHumanReview ? 'warning' : 'info',
            explanation: analysis.summary,
          },
          ...analysis.consistencyWarnings.map((w) => ({
            category: 'document_consistency',
            title: w.code,
            severity: (w.severity === 'HIGH' ? 'critical' : 'warning') as 'critical' | 'warning',
            explanation: w.message,
          })),
        ],
        risks: analysis.requiresHumanReview
          ? [
              {
                category: 'document_review_required',
                title: 'Human Review Required',
                level: 'MODERATE',
                description: analysis.humanReviewReasons.join(' '),
              },
            ]
          : [],
        recommendations: [
          ...(analysis.completenessCheck.missingDocumentTypes.length > 0
            ? [
                {
                  priority: 'HIGH' as const,
                  action: `Upload missing statutory documents: ${analysis.completenessCheck.missingDocumentTypes.join(', ')}`,
                  rationale: 'Complete statutory records improve verification readiness and reduce underwriting risk.',
                  targetDomain: 'document_intelligence',
                },
              ]
            : []),
          ...(analysis.requiresHumanReview
            ? [
                {
                  priority: 'MEDIUM' as const,
                  action: 'Route document to authorized Admin reviewer for manual verification',
                  rationale: 'AI never auto-approves verification or mutates financial records.',
                  targetDomain: 'admin_review',
                },
              ]
            : []),
        ],
        chartData: [],
        evidence: [
          {
            sourceCollection: 'business_documents',
            serviceName: 'document-intelligence.service',
            recordIds: [analysis.documentId, analysis.businessId],
            computedAt: analysis.analyzedAt,
            syntheticData: input.context.syntheticDataFlag,
          },
        ],
        sourceRecordIds: [analysis.documentId, analysis.businessId],
        limitations: [
          analysis.safeguards.note,
          ...(analysis.ocrRequired
            ? ['Scanned image OCR requires manual review or external OCR service; no text was invented.']
            : []),
        ],
        dataAvailable: true,
      };
    }

    // 2. Otherwise summarize authorized business document completeness & duplicate status
    if (businessId && /^[0-9a-fA-F]{24}$/.test(businessId)) {
      const portfolio = await summarizeAuthorizedBusinessDocuments({ businessId });
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: portfolio.totalActiveDocuments > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: `Business has ${portfolio.totalActiveDocuments} active document(s) (${portfolio.verifiedCount} verified, ${portfolio.pendingCount} pending). Core statutory completeness is ${portfolio.completenessPercent}%${portfolio.missingDocumentTypes.length > 0 ? `; missing: ${portfolio.missingDocumentTypes.join(', ')}` : ''}.`,
        metrics: [
          {
            key: 'active_documents',
            label: 'Active Documents',
            value: portfolio.totalActiveDocuments,
            unit: 'count',
          },
          {
            key: 'verified_documents',
            label: 'Verified Documents',
            value: portfolio.verifiedCount,
            unit: 'count',
          },
          {
            key: 'completeness_pct',
            label: 'Statutory Completeness',
            value: portfolio.completenessPercent,
            unit: '%',
          },
        ],
        findings:
          portfolio.duplicateGroups > 0
            ? [
                {
                  category: 'duplicate_documents',
                  title: 'Duplicate Document Checksums Detected',
                  severity: 'warning',
                  explanation: `${portfolio.duplicateGroups} duplicate SHA-256 document group(s) detected across active records.`,
                },
              ]
            : [],
        risks:
          portfolio.missingDocumentTypes.length > 0
            ? [
                {
                  category: 'document_completeness',
                  title: 'Incomplete Statutory Document Set',
                  level: 'MODERATE',
                  description: `Missing core documents: ${portfolio.missingDocumentTypes.join(', ')}`,
                },
              ]
            : [],
        recommendations:
          portfolio.missingDocumentTypes.length > 0
            ? [
                {
                  priority: 'HIGH',
                  action: `Submit missing documents: ${portfolio.missingDocumentTypes.join(', ')}`,
                  rationale: 'Required for manual admin business verification.',
                  targetDomain: 'document_intelligence',
                },
              ]
            : [],
        chartData: [],
        evidence: [
          {
            sourceCollection: 'business_documents',
            serviceName: 'document-intelligence.service',
            recordIds: [businessId, ...portfolio.sourceDocumentIds],
            computedAt: new Date().toISOString(),
            syntheticData: input.context.syntheticDataFlag,
          },
        ],
        sourceRecordIds: [businessId, ...portfolio.sourceDocumentIds],
        limitations: [
          'Provide a specific documentId in context to extract GSTIN/PAN/CIN, dates, and financial amounts from a file.',
          'AI Document Intelligence never auto-approves verification.',
        ],
        dataAvailable: portfolio.totalActiveDocuments > 0,
      };
    }

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability: input.capability,
      status: 'INSUFFICIENT_DATA',
      summary: 'Select an authorized business or document ID to run Document Intelligence analysis.',
      metrics: [],
      findings: [],
      risks: [],
      recommendations: [],
      chartData: [],
      evidence: [],
      sourceRecordIds: [],
      limitations: ['No businessId or documentId supplied in authorized request context.'],
      dataAvailable: false,
    };
  },
};
