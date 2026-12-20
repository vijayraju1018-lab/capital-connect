import { ADMIN_ROLES, PERMISSIONS } from '../../auth/permissions';
import {
  analyzeAuthorizedDocument,
  compareAuthorizedDocumentVersions,
  summarizeAuthorizedBusinessDocuments,
} from '../../documents/document-intelligence.service';
import { FINANCIAL_METRIC_KEYS } from '../../documents/financial-extraction.service';
import { getOcrRuntimeStatus } from '../../documents/ocr-extraction.service';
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
 * Document Intelligence Agent (Phase 4 — Real OCR, 14-Category Classification,
 * 13-Field Financial Extraction, AI Summarization, and Version Comparison).
 */
export const documentIntelligenceAgent: RegisteredAgent = {
  agentId: 'document_intelligence_agent',
  agentName: 'Document Intelligence Agent',
  owner: 'Srinu',
  description:
    'Authorized native PDF & Tesseract OCR extraction, 14-category classification, 13-field financial extraction, prompt-injection-safe AI summarization, version diffing, and human-review gated due-diligence checks.',
  version: '2.0.0-phase4-ocr-financial',
  capabilities: DOCUMENT_CAPABILITIES,
  supportedRoles: ['BUSINESS_OWNER', 'INVESTOR', ...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.BUSINESS_DOCUMENT_MANAGE_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.ADMIN_DOCUMENT_REVIEW,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => {
    const ocrStatus = getOcrRuntimeStatus();
    return {
      available: true,
      status: 'AVAILABLE',
      unavailableCapabilities: [],
      reason: ocrStatus.available
        ? 'Document Intelligence engine active with native PDF extraction, Tesseract.js OCR, 14-category classification, 13-field financial extraction, version comparison, and human-review safeguards.'
        : 'Document Intelligence active for native PDF extraction and classification; Tesseract OCR language data unavailable.',
    };
  },

  async execute(input: AgentInput): Promise<AgentOutput> {
    const selectedDocId = input.context.selectedDocumentIds[0];
    const businessId = input.context.authorizedBusinessId;
    const queryLower = input.query.toLowerCase();

    const syntheticAuth = {
      userId: input.context.authenticatedUserId,
      email: '',
      fullName: '',
      role: input.context.authenticatedRole,
      permissions: input.context.permissions,
      sessionId: 'master-ai-internal',
      tokenVersion: 0,
      jti: input.requestId,
    };

    // 1. If a specific authorized document ID was supplied
    if (selectedDocId && /^[0-9a-fA-F]{24}$/.test(selectedDocId)) {
      const wantsVersionComparison =
        /\b(compare|diff|previous\s+version|older\s+version|version\s+history|what\s+changed)\b/i.test(
          queryLower,
        );

      if (wantsVersionComparison) {
        try {
          const diff = await compareAuthorizedDocumentVersions({
            auth: syntheticAuth,
            documentId: selectedDocId,
            requestId: input.requestId,
          });

          return {
            agentId: this.agentId,
            agentName: this.agentName,
            capability: input.capability,
            status: 'SUCCESS',
            summary: diff.summary,
            metrics: [
              {
                key: 'compared_from_version',
                label: 'Previous Version',
                value: diff.fromVersion.version,
                unit: 'version',
              },
              {
                key: 'compared_to_version',
                label: 'Latest Version',
                value: diff.toVersion.version,
                unit: 'version',
              },
              {
                key: 'changed_financial_values_count',
                label: 'Changed Financial Values',
                value: diff.changedFinancialValues.length,
                unit: 'count',
              },
            ],
            findings: [
              ...diff.changedFinancialValues.map((chg) => ({
                category: 'version_financial_change',
                title: `${chg.label} (${chg.changeType})`,
                severity: (chg.changeType === 'REMOVED' ? 'warning' : 'info') as 'warning' | 'info',
                explanation: `${chg.label} changed from ${chg.previousRaw ?? 'N/A'} to ${chg.currentRaw ?? 'N/A'}${chg.deltaPct !== null ? ` (${chg.deltaPct > 0 ? '+' : ''}${chg.deltaPct}%)` : ''}.`,
              })),
              ...(diff.addedInformation.length > 0
                ? [
                    {
                      category: 'version_added_info',
                      title: `${diff.addedInformation.length} Added Line(s)`,
                      severity: 'info' as const,
                      explanation: diff.addedInformation.slice(0, 3).join(' | '),
                    },
                  ]
                : []),
              ...(diff.removedInformation.length > 0
                ? [
                    {
                      category: 'version_removed_info',
                      title: `${diff.removedInformation.length} Removed Line(s)`,
                      severity: 'warning' as const,
                      explanation: diff.removedInformation.slice(0, 3).join(' | '),
                    },
                  ]
                : []),
            ],
            risks: diff.extractionDifferences.categoryChanged
              ? [
                  {
                    category: 'document_category_changed',
                    title: 'Document Category Changed Between Versions',
                    level: 'MODERATE',
                    description: `Category changed from ${diff.fromVersion.documentCategory} to ${diff.toVersion.documentCategory}.`,
                  },
                ]
              : [],
            recommendations: [
              {
                priority: 'MEDIUM',
                action: 'Review version differences before approving the latest document version',
                rationale: diff.safeguards.note,
                targetDomain: 'document_intelligence',
              },
            ],
            chartData: [],
            evidence: [
              {
                sourceCollection: 'business_documents',
                serviceName: 'document-intelligence.service',
                recordIds: [diff.fromVersion.documentId, diff.toVersion.documentId, diff.businessId],
                computedAt: diff.comparedAt,
                syntheticData: input.context.syntheticDataFlag,
              },
            ],
            sourceRecordIds: [diff.fromVersion.documentId, diff.toVersion.documentId, diff.businessId],
            limitations: [diff.safeguards.note],
            dataAvailable: true,
          };
        } catch {
          // Fall through to single-document analysis if only 1 version exists
        }
      }

      const analysis = await analyzeAuthorizedDocument({
        auth: syntheticAuth,
        documentId: selectedDocId,
        requestId: input.requestId,
      });

      const extractedMetricsList: Array<AgentOutput['metrics'][number]> = [
        {
          key: 'confidence_score',
          label: 'Extraction Confidence',
          value: analysis.confidenceScore,
          unit: 'ratio',
        },
        {
          key: 'page_count',
          label: 'Pages Processed',
          value: analysis.pageCount,
          unit: 'pages',
        },
        {
          key: 'document_completeness_pct',
          label: 'Business Document Completeness',
          value: analysis.completenessCheck.completenessPercent,
          unit: '%',
        },
        {
          key: 'extracted_financial_metrics_count',
          label: 'Structured Financial Metrics Extracted',
          value: analysis.financialExtraction.extractedMetricCount,
          unit: 'count',
        },
      ];

      for (const metricKey of FINANCIAL_METRIC_KEYS) {
        const m = analysis.financialExtraction.metrics[metricKey];
        if (m) {
          extractedMetricsList.push({
            key: `extracted_${metricKey}_paise`,
            label: `${m.label} (Extracted, Pending Review)`,
            value: m.numericValue,
            unit: m.currency,
          });
        }
      }

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: 'SUCCESS',
        summary: analysis.aiSummary.executiveSummary,
        metrics: extractedMetricsList,
        findings: [
          {
            category: 'document_classification',
            title: `Classified as ${analysis.documentCategory} (confidence ${analysis.classificationConfidence})`,
            severity: analysis.requiresHumanReview ? 'warning' : 'info',
            explanation: `${analysis.aiSummary.executiveSummary} Method: ${analysis.extractionMethod}, Pages: ${analysis.pageCount}.`,
          },
          ...analysis.aiSummary.financialHighlights.slice(0, 6).map((hl) => ({
            category: 'extracted_financial_highlight',
            title: 'Extracted Financial Metric (Pending Review)',
            severity: 'info' as const,
            explanation: hl,
          })),
          ...analysis.consistencyWarnings.map((w) => ({
            category: 'document_consistency',
            title: w.code,
            severity: (w.severity === 'HIGH' ? 'critical' : 'warning') as 'critical' | 'warning',
            explanation: w.message,
          })),
        ],
        risks: [
          ...analysis.aiSummary.riskIndicators.map((r) => ({
            category: r.code.toLowerCase(),
            title: r.code,
            level: (r.severity === 'HIGH' ? 'HIGH' : r.severity === 'MODERATE' ? 'MODERATE' : 'LOW') as
              | 'HIGH'
              | 'MODERATE'
              | 'LOW',
            description: r.message,
          })),
          ...(analysis.requiresHumanReview
            ? [
                {
                  category: 'document_review_required',
                  title: 'Human Review Required',
                  level: 'MODERATE' as const,
                  description: analysis.humanReviewReasons.join(' '),
                },
              ]
            : []),
        ],
        recommendations: [
          ...analysis.aiSummary.recommendedReviewActions.slice(0, 3).map((act) => ({
            priority: 'MEDIUM' as const,
            action: act,
            rationale: analysis.safeguards.note,
            targetDomain: 'document_intelligence',
          })),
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
          analysis.aiSummary.providerStatusNote,
          ...(analysis.ocrRequired
            ? ['Document was unreadable by native PDF extraction and OCR; no text was invented.']
            : []),
        ],
        dataAvailable: true,
      };
    }

    // 2. Otherwise summarize authorized business document portfolio, due-diligence gaps & extracted financials
    if (businessId && /^[0-9a-fA-F]{24}$/.test(businessId)) {
      const portfolio = await summarizeAuthorizedBusinessDocuments({ businessId });
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability: input.capability,
        status: portfolio.totalActiveDocuments > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: `Business has ${portfolio.totalActiveDocuments} active document(s) (${portfolio.verifiedCount} verified, ${portfolio.pendingCount} pending, ${portfolio.rejectedCount} rejected). Statutory completeness is ${portfolio.completenessPercent}%${portfolio.missingDocumentTypes.length > 0 ? `; missing statutory docs: ${portfolio.missingDocumentTypes.join(', ')}` : ''}${portfolio.missingDueDiligenceCategories.length > 0 ? `; missing due-diligence categories: ${portfolio.missingDueDiligenceCategories.join(', ')}` : ''}.`,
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
          {
            key: 'document_inconsistencies_count',
            label: 'Document Inconsistencies Flagged',
            value: portfolio.inconsistencyCount,
            unit: 'count',
          },
        ],
        findings: [
          ...(portfolio.duplicateGroups > 0
            ? [
                {
                  category: 'duplicate_documents',
                  title: 'Duplicate Document Checksums Detected',
                  severity: 'warning' as const,
                  explanation: `${portfolio.duplicateGroups} duplicate SHA-256 document group(s) detected across active records.`,
                },
              ]
            : []),
          ...(portfolio.missingDueDiligenceCategories.length > 0
            ? [
                {
                  category: 'due_diligence_gaps',
                  title: 'Missing Due Diligence Document Categories',
                  severity: 'warning' as const,
                  explanation: `Missing recommended due-diligence categories: ${portfolio.missingDueDiligenceCategories.join(', ')}.`,
                },
              ]
            : []),
          ...portfolio.extractedFinancialHighlights.slice(0, 4).map((hl) => ({
            category: 'extracted_document_financials',
            title: `${hl.fileName} (v${hl.version} — ${hl.documentCategory})`,
            severity: (hl.inconsistencyCount > 0 ? 'warning' : 'info') as 'warning' | 'info',
            explanation: `Period: ${hl.reportingPeriod ?? 'unspecified'}, Revenue: ${hl.revenuePaise !== null ? `₹${(hl.revenuePaise / 100).toLocaleString('en-IN')}` : 'N/A'}, Net Profit: ${hl.netProfitPaise !== null ? `₹${(hl.netProfitPaise / 100).toLocaleString('en-IN')}` : 'N/A'}, Inconsistencies: ${hl.inconsistencyCount}.`,
          })),
        ],
        risks: [
          ...(portfolio.missingDocumentTypes.length > 0
            ? [
                {
                  category: 'document_completeness',
                  title: 'Incomplete Statutory Document Set',
                  level: 'MODERATE' as const,
                  description: `Missing core documents: ${portfolio.missingDocumentTypes.join(', ')}`,
                },
              ]
            : []),
          ...(portfolio.inconsistencyCount > 0
            ? [
                {
                  category: 'document_inconsistencies',
                  title: 'Financial/Statutory Document Inconsistencies Detected',
                  level: 'HIGH' as const,
                  description: `${portfolio.inconsistencyCount} consistency warning(s) flagged across analyzed business documents.`,
                },
              ]
            : []),
        ],
        recommendations: [
          ...(portfolio.missingDocumentTypes.length > 0
            ? [
                {
                  priority: 'HIGH' as const,
                  action: `Submit missing statutory documents: ${portfolio.missingDocumentTypes.join(', ')}`,
                  rationale: 'Required for manual admin business verification.',
                  targetDomain: 'document_intelligence',
                },
              ]
            : []),
          ...(portfolio.missingDueDiligenceCategories.length > 0
            ? [
                {
                  priority: 'MEDIUM' as const,
                  action: `Upload missing due-diligence documents: ${portfolio.missingDueDiligenceCategories.join(', ')}`,
                  rationale: 'Improves investor diligence readiness and financial transparency.',
                  targetDomain: 'due_diligence',
                },
              ]
            : []),
        ],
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
          'Provide a specific documentId in context to run per-document OCR, 13-field financial extraction, or version comparison.',
          'AI Document Intelligence never auto-approves verification or overwrites verified financial ledger records.',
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
