import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InvestorDecisionResearchPanel,
  InvestorMasterComparePanel,
} from '../src/features/ai-assistant/InvestorDecisionIntelligencePanel';
import { OwnerDecisionIntelligencePanel } from '../src/features/ai-assistant/OwnerDecisionIntelligencePanel';

describe('Phase 4 Master AI Decision Intelligence Frontend Panels', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Owner Business Health Score, 10-domain risk breakdown, and deterministic fallback cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/ai/master/business-health')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'SUCCESS',
              businessId: 'biz1',
              businessName: 'Deccan Industrial Engineering Pvt Ltd',
              financialYear: 'FY2026-27',
              currency: 'INR',
              computedAt: '2026-12-19T11:30:00.000Z',
              syntheticData: true,
              overallScore: 68,
              band: 'MODERATE',
              dataCoveragePercent: 72,
              componentScores: [
                {
                  key: 'revenue_growth',
                  label: 'Revenue Growth',
                  available: true,
                  score: 82,
                  baseWeight: 18,
                  effectiveWeight: 25,
                  observedMetric: '+22.5% across 4 months',
                  explanation: 'Upward monthly revenue trend.',
                },
                {
                  key: 'project_performance',
                  label: 'Project Performance',
                  available: false,
                  score: null,
                  baseWeight: 12,
                  effectiveWeight: 0,
                  observedMetric: 'Unavailable',
                  explanation: 'Excluded because no projects exist.',
                  missingReason: 'No project records exist.',
                },
              ],
              methodology: { version: '1.0.0', missingDataPolicy: 'Excluded', formula: 'Weighted sum' },
              missingDataWarnings: ['Project Performance: No project records exist.'],
              historicalComparison: {
                hasPreviousSnapshot: true,
                previousScore: 64,
                previousComputedAt: '2026-12-18T11:00:00.000Z',
                scoreDelta: 4,
                trend: 'IMPROVED',
              },
              keyFactors: { strengths: ['Revenue Growth: 82/100'], concerns: [] },
              explainability: {
                whatDetected: 'Score 68/100',
                whyDetected: 'Evaluated available components.',
                calculationsPerformed: 'Weighted sum',
                missingInformation: [],
                recommendedActions: ['Upload core GST and PAN compliance documents.'],
              },
              sourceRecordIds: ['biz1', 'rev1'],
              aiInterpretation: {
                available: false,
                provider: 'deterministic_fallback',
                model: null,
                summary: 'Health score 68/100',
                narrative: 'Deterministic health summary based on verified records.',
                note: 'Deterministic fallback.',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'PARTIAL_SUCCESS',
            businessId: 'biz1',
            businessName: 'Deccan Industrial Engineering Pvt Ltd',
            financialYear: 'FY2026-27',
            currency: 'INR',
            analyzedAt: '2026-12-19T11:30:00.000Z',
            syntheticData: true,
            overallRiskScore: 54,
            overallSeverity: 'MODERATE',
            scoringMethodology: { version: '1.0.0', description: 'Transparent rules' },
            risks: [
              {
                category: 'cost_escalation_risk',
                title: 'Cost & Material Price Escalation Risk',
                status: 'EVALUATED',
                severity: 'HIGH',
                riskScore: 72,
                evidence: ['MS Steel Plate 10mm rose +35% across POs.'],
                explanation: {
                  whatDetected: 'Cost escalation risk scored 72/100.',
                  whyDetected: 'Material PO escalation detected.',
                  calculationsPerformed: 'Base 12 + escalation 60',
                  missingInformation: [],
                },
                sourceRecordIds: ['po1', 'po2'],
                suggestedMitigation: ['Qualify secondary steel suppliers.'],
                confidenceLevel: 'HIGH',
                analyzedAt: '2026-12-19T11:30:00.000Z',
              },
            ],
            agentCoordination: [
              {
                agentId: 'document_intelligence_agent',
                agentName: 'Document Intelligence Agent (Sahithi)',
                status: 'UNAVAILABLE',
                note: 'Pending Sahithi module delivery.',
              },
            ],
            sourceRecordIds: ['biz1', 'po1', 'po2'],
            missingInformation: [],
            aiInterpretation: {
              available: false,
              provider: 'deterministic_fallback',
              model: null,
              summary: 'Overall Risk 54/100 (MODERATE).',
              narrative: 'Deterministic risk synthesis.',
              note: 'Deterministic fallback.',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const user = userEvent.setup();
    render(
      <OwnerDecisionIntelligencePanel
        token="mock-token"
        businessId="biz1"
        financialYear="FY2026-27"
      />,
    );

    await user.click(screen.getByRole('button', { name: /run decision intelligence/i }));

    await waitFor(() => {
      expect(screen.getByText('68 / 100')).toBeInTheDocument();
    });
    expect(screen.getByText(/Missing \(Excluded\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Cost & Material Price Escalation Risk/i)).toBeInTheDocument();
    expect(screen.getByText(/Qualify secondary steel suppliers/i)).toBeInTheDocument();
    expect(screen.getByText(/Document Intelligence Agent \(Sahithi\)/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders Investor Decision Research dossier and Side-by-Side Comparison matrix', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/ai/master/investor-research')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'SUCCESS',
              businessId: 'biz1',
              businessName: 'Deccan Industrial Engineering Pvt Ltd',
              industry: 'Mechanical Engineering',
              city: 'Vijayawada',
              state: 'Andhra Pradesh',
              financialYear: 'FY2026-27',
              analyzedAt: '2026-12-19T11:30:00.000Z',
              syntheticData: true,
              factualRecords: {
                verificationStatus: 'approved',
                financialSummaryDisclosed: true,
                disclosedRevenuePaise: 178000000,
                disclosedExpensesPaise: 137500000,
                disclosedNetProfitPaise: 40500000,
                disclosedProfitMarginBps: 2275,
                investorVisibleDocumentsCount: 2,
                isWatchlisted: true,
                personalDueDiligenceNotesCount: 1,
              },
              calculatedMetrics: {
                riskScore: 30,
                riskBand: 'LOW',
                riskFactors: [],
                dataGaps: [],
                historicalPerformance: {
                  disclosedMonthsCount: 4,
                  observedRevenueGrowthPercent: 22.5,
                },
                growthPotential: {
                  classification: 'OBSERVED_GROWTH',
                  rationale: 'Disclosed monthly revenue grew +22.5%.',
                },
                dueDiligenceReadiness: {
                  score: 85,
                  status: 'READY_FOR_REVIEW',
                  completedChecks: ['Approved'],
                  missingChecks: [],
                },
                watchlistChangeExplanation: {
                  inWatchlist: true,
                  explanation: 'Business is on your watchlist.',
                },
              },
              explainability: {
                whatDetected: 'Summary',
                missingInformation: [],
                recommendedDiligenceActions: ['Verify GST filings independently.'],
              },
              agentCoordination: [],
              sourceRecordIds: ['biz1'],
              aiInterpretation: {
                available: false,
                provider: 'deterministic_fallback',
                model: null,
                summary: 'Deterministic summary',
                narrative: 'Disclosed revenue expanded over 4 months.',
                note: 'Deterministic fallback.',
              },
              disclaimer: 'Informational only — no buy/sell advice.',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'SUCCESS',
            financialYear: 'FY2026-27',
            analyzedAt: '2026-12-19T11:30:00.000Z',
            comparedCount: 2,
            comparisonMatrix: [
              {
                businessId: 'biz1',
                businessName: 'Deccan Industrial Engineering Pvt Ltd',
                industry: 'Mechanical Engineering',
                city: 'Vijayawada',
                disclosedRevenuePaise: 178000000,
                disclosedNetProfitPaise: 40500000,
                disclosedProfitMarginPercent: '22.75',
                riskScore: 30,
                riskBand: 'LOW',
                growthClassification: 'OBSERVED_GROWTH',
                observedRevenueGrowthPercent: 22.5,
                dueDiligenceReadinessScore: 85,
                targetFundingPaise: null,
              },
              {
                businessId: 'biz2',
                businessName: 'Godavari Precision Valves Pvt Ltd',
                industry: 'Mechanical Engineering',
                city: 'Rajahmundry',
                disclosedRevenuePaise: 90000000,
                disclosedNetProfitPaise: 15000000,
                disclosedProfitMarginPercent: '16.67',
                riskScore: 45,
                riskBand: 'MODERATE',
                growthClassification: 'STABLE',
                observedRevenueGrowthPercent: 4.0,
                dueDiligenceReadinessScore: 70,
                targetFundingPaise: null,
              },
            ],
            factualHighlights: ['Lowest risk: Deccan Industrial Engineering Pvt Ltd.'],
            aiInterpretation: {
              available: false,
              provider: 'deterministic_fallback',
              model: null,
              summary: 'Side-by-side comparison of 2 businesses.',
              narrative: 'Comparison complete.',
              note: 'Deterministic fallback.',
            },
            disclaimer: 'Informational only — no buy/sell advice.',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const user = userEvent.setup();
    render(
      <>
        <InvestorDecisionResearchPanel token="mock-inv" businessId="biz1" />
        <InvestorMasterComparePanel token="mock-inv" businessIds={['biz1', 'biz2']} />
      </>,
    );

    await user.click(screen.getByRole('button', { name: /run decision research/i }));
    await waitFor(() => {
      expect(screen.getByText(/85\/100 \(READY_FOR_REVIEW\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/OBSERVED_GROWTH/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run decision comparison/i }));
    await waitFor(() => {
      expect(screen.getByText(/Godavari Precision Valves Pvt Ltd/i)).toBeInTheDocument();
    });
  });
});
