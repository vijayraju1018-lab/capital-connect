import crypto from 'crypto';
import { BadRequestError, ForbiddenError } from '../../../core/errors';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { PERMISSIONS } from '../../auth/permissions';
import { BusinessModel } from '../../business-owner/models';
import {
  getExecutiveDashboardOverview,
  getFinancialAnalytics,
} from '../../business-owner/services/bi-financial-analytics.service';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  PdfSection,
  renderStructuredReportPdf,
  StructuredPdfDocument,
} from '../../business-owner/utils/pdf-renderer.util';
import { MasterAiProviderService } from '../providers/master-ai-provider.service';
import { computeAuthorizedBusinessHealth } from './business-health.service';
import { formatMinorUnits, generateAuthorizedBusinessForecast } from './forecasting.service';
import {
  compareBusinessesForInvestor,
  generateInvestorDecisionResearch,
} from './investor-decision.service';
import { runMasterRiskAnalysis } from './risk-intelligence.service';

export const MASTER_AI_EXPORT_REPORT_TYPES = [
  'business_health',
  'financial_performance',
  'risk_intelligence',
  'investor_research',
  'business_comparison',
  'monthly_business_analysis',
  'ai_forecast',
] as const;

export type MasterAiExportReportType = (typeof MASTER_AI_EXPORT_REPORT_TYPES)[number];

export interface ExportedMasterAiPdf {
  fileName: string;
  mimeType: 'application/pdf';
  reportType: MasterAiExportReportType;
  pageCount: number;
  sizeBytes: number;
  sha256Checksum: string;
  buffer: Buffer;
}

const OWNER_REPORT_TYPES: readonly MasterAiExportReportType[] = [
  'business_health',
  'financial_performance',
  'risk_intelligence',
  'monthly_business_analysis',
  'ai_forecast',
];

const INVESTOR_REPORT_TYPES: readonly MasterAiExportReportType[] = [
  'investor_research',
  'business_comparison',
];

/**
 * Generates downloadable, checksummed LBI-branded PDF reports strictly from authorized backend data.
 * Reuses `renderStructuredReportPdf` from `src/modules/business-owner/utils/pdf-renderer.util.ts`.
 */
export async function exportMasterAiPdfReport(params: {
  auth: SrinuAuthContext;
  reportType: MasterAiExportReportType;
  businessId?: string;
  compareBusinessIds?: readonly string[];
  financialYear?: string;
  horizonMonths?: number;
  providerService?: MasterAiProviderService;
}): Promise<ExportedMasterAiPdf> {
  const { auth, reportType, providerService } = params;
  const financialYear = params.financialYear ?? getFinancialYearForDate(new Date());
  const generatedAt = new Date().toISOString();

  if (OWNER_REPORT_TYPES.includes(reportType)) {
    if (
      auth.role !== 'BUSINESS_OWNER' ||
      !auth.permissions.includes(PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN)
    ) {
      throw new ForbiddenError(
        `Role "${auth.role}" is not authorized to export "${reportType}" report`,
        'FORBIDDEN_REPORT_EXPORT',
      );
    }
    if (!params.businessId) {
      throw new BadRequestError(
        `businessId is required for reportType "${reportType}"`,
        'MISSING_BUSINESS_ID',
      );
    }
  } else if (INVESTOR_REPORT_TYPES.includes(reportType)) {
    if (
      auth.role !== 'INVESTOR' ||
      !auth.permissions.includes(PERMISSIONS.INVESTOR_DISCOVERY_READ)
    ) {
      throw new ForbiddenError(
        `Role "${auth.role}" is not authorized to export "${reportType}" report`,
        'FORBIDDEN_REPORT_EXPORT',
      );
    }
  }

  let pdfDoc: StructuredPdfDocument;
  const dateStamp = generatedAt.slice(0, 10);

  if (reportType === 'business_health') {
    const health = await computeAuthorizedBusinessHealth({
      businessId: params.businessId!,
      ownerId: auth.userId,
      financialYear,
      providerService,
      persistSnapshot: false,
    });
    pdfDoc = {
      title: 'LBI - Business Health Report',
      subtitle: 'One Platform. Every Local Business. More Opportunities.',
      businessName: health.businessName,
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: health.currency,
      sections: [
        {
          heading: 'Executive Summary',
          keyValues: [
            { label: 'Status', value: health.status },
            {
              label: 'Overall Health Score',
              value: health.overallScore !== null ? `${health.overallScore} / 100 (${health.band})` : 'INSUFFICIENT_DATA',
            },
            { label: 'Data Coverage', value: `${health.dataCoveragePercent}%` },
            { label: 'Historical Trend', value: health.historicalComparison.trend },
            { label: 'AI Provider Mode', value: health.aiInterpretation.provider },
          ],
          paragraphs: [health.aiInterpretation.narrative],
        },
        {
          heading: 'Component Breakdown (Actual Calculated Metrics)',
          table: {
            headers: ['Component', 'Status', 'Score', 'Effective Weight', 'Observed Metric'],
            rows: health.componentScores.map((c) => [
              c.label,
              c.available ? 'Available' : 'Missing',
              c.score !== null ? `${c.score}/100` : 'Excluded',
              `${c.effectiveWeight}%`,
              c.observedMetric,
            ]),
          },
        },
        {
          heading: 'Recommended Actions & Evidence',
          paragraphs: [
            ...health.explainability.recommendedActions,
            `Source record references (${health.sourceRecordIds.length}): ${health.sourceRecordIds.slice(0, 12).join(', ')}`,
          ],
        },
      ],
      notesAndDisclaimers: [
        health.methodology.missingDataPolicy,
        health.aiInterpretation.note,
        ...(health.syntheticData ? ['SYNTHETIC DEMO DATA: Generated from demo records, not live financials.'] : []),
      ],
    };
  } else if (reportType === 'risk_intelligence') {
    const risk = await runMasterRiskAnalysis({
      businessId: params.businessId!,
      ownerId: auth.userId,
      financialYear,
      providerService,
    });
    pdfDoc = {
      title: 'LBI - Master Risk Intelligence Report',
      subtitle: 'One Platform. Every Local Business. More Opportunities.',
      businessName: risk.businessName,
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: risk.currency,
      sections: [
        {
          heading: 'Executive Summary',
          keyValues: [
            { label: 'Status', value: risk.status },
            {
              label: 'Overall Risk Score',
              value:
                risk.overallRiskScore !== null
                  ? `${risk.overallRiskScore} / 100 (${risk.overallSeverity})`
                  : 'INSUFFICIENT_DATA',
            },
            {
              label: 'Evaluated Categories',
              value: `${risk.calculatedMetrics.evaluatedCategoriesCount} / 10`,
            },
            { label: 'AI Provider Mode', value: risk.aiInterpretation.provider },
          ],
          paragraphs: [risk.aiInterpretation.narrative],
        },
        {
          heading: '10-Domain Risk Findings',
          table: {
            headers: ['Category', 'Status', 'Score', 'Severity', 'Confidence'],
            rows: risk.risks.map((r) => [
              r.title,
              r.status,
              r.riskScore !== null ? `${r.riskScore}/100` : 'N/A',
              r.severity,
              r.confidenceLevel,
            ]),
          },
        },
        {
          heading: 'Mitigation Actions & Agent Coordination',
          paragraphs: [
            ...risk.risks.flatMap((r) =>
              r.suggestedMitigation[0] ? [`${r.title}: ${r.suggestedMitigation[0]}`] : [],
            ),
            ...risk.agentCoordination.map((a) => `Agent [${a.status}] ${a.agentName}: ${a.note}`),
          ],
        },
      ],
      notesAndDisclaimers: [
        risk.scoringMethodology.description,
        risk.aiInterpretation.note,
        `Source record references: ${risk.sourceRecordIds.length} record(s).`,
      ],
    };
  } else if (reportType === 'financial_performance') {
    const owned = await BusinessModel.findOne({
      _id: params.businessId!,
      ownerId: auth.userId,
      isActive: true,
    })
      .select('_id businessName')
      .lean();
    if (!owned) {
      throw new ForbiddenError('Business not owned by authenticated user', 'FORBIDDEN_BUSINESS_OWNERSHIP');
    }
    const biQuery = { financialYear, currency: 'INR' as const, page: 1, limit: 20, upcomingDays: 30 };
    const [overview, fin] = await Promise.all([
      getExecutiveDashboardOverview(params.businessId!, biQuery),
      getFinancialAnalytics(params.businessId!, biQuery),
    ]);
    pdfDoc = {
      title: 'LBI - Financial Performance Report',
      subtitle: 'One Platform. Every Local Business. More Opportunities.',
      businessName: owned.businessName,
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: 'INR',
      sections: [
        {
          heading: 'Verified Double-Entry Financial Metrics',
          keyValues: [
            { label: 'Total Revenue', value: `INR ${overview.kpis.totalRevenue}` },
            { label: 'Total Expenses', value: `INR ${overview.kpis.totalExpenses}` },
            { label: 'Net Profit', value: `INR ${overview.kpis.netProfit}` },
            { label: 'Net Cash Flow', value: `INR ${overview.kpis.netCashFlow}` },
            {
              label: 'Net Profit Margin',
              value: fin.healthIndicators.netProfitMarginPercent
                ? `${fin.healthIndicators.netProfitMarginPercent}%`
                : 'N/A',
            },
            { label: 'Reconciliation Status', value: fin.healthIndicators.reconciliationStatus },
          ],
        },
      ],
      notesAndDisclaimers: [
        'Generated strictly from persisted canonical ledger, revenue, and expense records.',
        ...fin.healthIndicators.unavailableMetrics,
      ],
    };
  } else if (reportType === 'ai_forecast') {
    const owned = await BusinessModel.findOne({
      _id: params.businessId!,
      ownerId: auth.userId,
      isActive: true,
    })
      .select('_id businessName')
      .lean();
    if (!owned) {
      throw new ForbiddenError('Business not owned by authenticated user', 'FORBIDDEN_BUSINESS_OWNERSHIP');
    }
    const horizon = params.horizonMonths ?? 3;
    const [revFcst, profFcst] = await Promise.all([
      generateAuthorizedBusinessForecast({
        businessId: params.businessId!,
        ownerId: auth.userId,
        metric: 'revenue',
        horizonMonths: horizon,
      }),
      generateAuthorizedBusinessForecast({
        businessId: params.businessId!,
        ownerId: auth.userId,
        metric: 'profit',
        horizonMonths: horizon,
      }),
    ]);

    const sections: PdfSection[] = [
      {
        heading: `Revenue Statistical Forecast (${horizon} Months)`,
        keyValues: [
          { label: 'Status', value: revFcst.status },
          { label: 'Method', value: `${revFcst.method} (${revFcst.version})` },
          {
            label: 'Projected Total Revenue',
            value: revFcst.totalForecastFormatted ? `INR ${revFcst.totalForecastFormatted}` : 'INSUFFICIENT_DATA',
          },
          {
            label: 'Walk-Forward RMSE (Selected vs Naive)',
            value:
              revFcst.evaluation.selectedModel && revFcst.evaluation.baseline
                ? `INR ${revFcst.evaluation.selectedModel.rmseFormatted} vs INR ${revFcst.evaluation.baseline.rmseFormatted}`
                : 'N/A',
          },
        ],
        table:
          revFcst.forecasts.length > 0
            ? {
                headers: ['Month', 'FY', 'Predicted Revenue', '80% Lower', '80% Upper'],
                rows: revFcst.forecasts.map((f) => [
                  f.month,
                  f.financialYear,
                  `INR ${f.predictedFormatted}`,
                  f.lower80MinorUnits !== null ? `INR ${formatMinorUnits(f.lower80MinorUnits)}` : 'N/A',
                  f.upper80MinorUnits !== null ? `INR ${formatMinorUnits(f.upper80MinorUnits)}` : 'N/A',
                ]),
              }
            : undefined,
      },
      {
        heading: `Net Profit Statistical Forecast (${horizon} Months)`,
        keyValues: [
          { label: 'Status', value: profFcst.status },
          { label: 'Method', value: `${profFcst.method} (${profFcst.version})` },
          {
            label: 'Projected Total Profit',
            value: profFcst.totalForecastFormatted ? `INR ${profFcst.totalForecastFormatted}` : 'INSUFFICIENT_DATA',
          },
        ],
        paragraphs: [...revFcst.limitations, ...profFcst.limitations],
      },
    ];

    pdfDoc = {
      title: 'LBI - Explainable Statistical Forecast Report',
      subtitle: 'One Platform. Every Local Business. More Opportunities.',
      businessName: owned.businessName,
      generatedAt,
      reportingPeriodLabel: `${financialYear} (+${horizon} months horizon)`,
      currency: 'INR',
      sections,
      notesAndDisclaimers: [
        'Forecasts use explainable statistical estimators evaluated chronologically via walk-forward MAE/RMSE; they are not trained deep-learning models and do not guarantee future performance.',
      ],
    };
  } else if (reportType === 'monthly_business_analysis') {
    const [health, risk] = await Promise.all([
      computeAuthorizedBusinessHealth({
        businessId: params.businessId!,
        ownerId: auth.userId,
        financialYear,
        providerService,
        persistSnapshot: false,
      }),
      runMasterRiskAnalysis({
        businessId: params.businessId!,
        ownerId: auth.userId,
        financialYear,
        providerService,
      }),
    ]);

    pdfDoc = {
      title: 'LBI - Monthly Business Analysis Report',
      subtitle: 'One Platform. Every Local Business. More Opportunities.',
      businessName: health.businessName,
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: health.currency,
      sections: [
        {
          heading: 'Executive Health & Risk Snapshot',
          keyValues: [
            {
              label: 'Business Health Score',
              value: health.overallScore !== null ? `${health.overallScore}/100 (${health.band})` : 'INSUFFICIENT_DATA',
            },
            {
              label: 'Overall Risk Score',
              value: risk.overallRiskScore !== null ? `${risk.overallRiskScore}/100 (${risk.overallSeverity})` : 'INSUFFICIENT_DATA',
            },
            { label: 'Revenue (FY)', value: `INR ${formatMinorUnits(risk.factualRecords.revenueMinorUnits)}` },
            { label: 'Expenses (FY)', value: `INR ${formatMinorUnits(risk.factualRecords.expensesMinorUnits)}` },
            { label: 'Net Profit (FY)', value: `INR ${formatMinorUnits(risk.factualRecords.netProfitMinorUnits)}` },
          ],
          paragraphs: [health.aiInterpretation.summary, risk.aiInterpretation.summary],
        },
        {
          heading: 'Priority Recommendations',
          paragraphs: [
            ...health.explainability.recommendedActions.slice(0, 5),
            ...risk.risks
              .filter((r) => r.severity === 'HIGH' || r.severity === 'CRITICAL')
              .map((r) => `[${r.severity}] ${r.title}: ${r.suggestedMitigation[0] ?? r.explanation.whatDetected}`),
          ],
        },
      ],
      notesAndDisclaimers: [
        health.aiInterpretation.note,
        risk.aiInterpretation.note,
      ],
    };
  } else if (reportType === 'investor_research') {
    if (!params.businessId) {
      throw new BadRequestError('businessId is required for investor_research report', 'MISSING_BUSINESS_ID');
    }
    const dossier = await generateInvestorDecisionResearch({
      businessId: params.businessId,
      investorUserId: auth.userId,
      financialYear,
      providerService,
    });
    pdfDoc = {
      title: 'LBI - Investor Research Report',
      subtitle: 'Evidence-Based Disclosure Analysis (Non-Advisory)',
      businessName: dossier.businessName,
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: 'INR',
      sections: [
        {
          heading: 'Factual Verified Disclosures',
          keyValues: [
            { label: 'Industry & Location', value: `${dossier.industry} - ${dossier.city}, ${dossier.state}` },
            { label: 'Verification Status', value: dossier.factualRecords.verificationStatus },
            {
              label: 'Disclosed Revenue',
              value:
                dossier.factualRecords.disclosedRevenuePaise !== null
                  ? `INR ${formatMinorUnits(dossier.factualRecords.disclosedRevenuePaise)}`
                  : 'Not disclosed',
            },
            {
              label: 'Disclosed Net Profit',
              value:
                dossier.factualRecords.disclosedNetProfitPaise !== null
                  ? `INR ${formatMinorUnits(dossier.factualRecords.disclosedNetProfitPaise)}`
                  : 'Not disclosed',
            },
            { label: 'Risk Band & Score', value: `${dossier.calculatedMetrics.riskBand} (${dossier.calculatedMetrics.riskScore}/100)` },
            {
              label: 'Due Diligence Readiness',
              value: `${dossier.calculatedMetrics.dueDiligenceReadiness.score}/100 (${dossier.calculatedMetrics.dueDiligenceReadiness.status})`,
            },
          ],
          paragraphs: [dossier.aiInterpretation.narrative],
        },
        {
          heading: 'Due Diligence Checklist & Next Steps',
          paragraphs: [
            ...dossier.calculatedMetrics.dueDiligenceReadiness.completedChecks.map((c) => `[DONE] ${c}`),
            ...dossier.calculatedMetrics.dueDiligenceReadiness.missingChecks.map((m) => `[MISSING] ${m}`),
            ...dossier.explainability.recommendedDiligenceActions,
          ],
        },
      ],
      notesAndDisclaimers: [
        dossier.disclaimer,
        ...dossier.explainability.missingInformation,
      ],
    };
  } else {
    // business_comparison
    if (!params.compareBusinessIds || params.compareBusinessIds.length < 2) {
      throw new BadRequestError(
        'compareBusinessIds (2 to 5 approved business IDs) is required for business_comparison report',
        'MISSING_COMPARISON_IDS',
      );
    }
    const cmp = await compareBusinessesForInvestor({
      businessIds: params.compareBusinessIds,
      investorUserId: auth.userId,
      financialYear,
      providerService,
    });
    pdfDoc = {
      title: 'LBI - Investor Business Comparison Report',
      subtitle: 'Side-by-Side Verified Disclosure Comparison (Non-Advisory)',
      businessName: cmp.comparisonMatrix.map((c) => c.businessName).join(' vs '),
      generatedAt,
      reportingPeriodLabel: financialYear,
      currency: 'INR',
      sections: [
        {
          heading: 'Side-by-Side Comparison Matrix',
          table: {
            headers: ['Business', 'City', 'Disclosed Revenue', 'Risk', 'Growth', 'DD Readiness'],
            rows: cmp.comparisonMatrix.map((row) => [
              row.businessName,
              row.city,
              row.disclosedRevenuePaise !== null ? `INR ${formatMinorUnits(row.disclosedRevenuePaise)}` : 'N/A',
              `${row.riskScore}/100 (${row.riskBand})`,
              row.growthClassification,
              `${row.dueDiligenceReadinessScore}/100`,
            ]),
          },
          paragraphs: [cmp.aiInterpretation.narrative, ...cmp.factualHighlights],
        },
      ],
      notesAndDisclaimers: [cmp.disclaimer, cmp.aiInterpretation.note],
    };
  }

  const rendered = renderStructuredReportPdf(pdfDoc);
  const sha256Checksum = crypto.createHash('sha256').update(rendered.buffer).digest('hex');

  return {
    fileName: `lbi-${reportType}-${dateStamp}.pdf`,
    mimeType: 'application/pdf',
    reportType,
    pageCount: rendered.pageCount,
    sizeBytes: rendered.buffer.length,
    sha256Checksum,
    buffer: rendered.buffer,
  };
}
