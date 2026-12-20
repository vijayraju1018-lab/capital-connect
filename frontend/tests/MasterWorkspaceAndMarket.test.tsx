import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/app/AuthProvider';
import { MasterAiWorkspaceSection } from '../src/features/ai-assistant/MasterAiWorkspaceSection';
import { LoginPage } from '../src/features/auth/LoginPage';
import { InvestorVirtualMarketSection } from '../src/features/investor-portal/InvestorVirtualMarketSection';

describe('Master AI Workspace, Virtual Market & Auth Cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders clean LoginPage without any visible DEMO LOGIN section and shows honest email/OTP note', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider skipInitialRefresh>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /Sign In to LBI/i })).toBeInTheDocument();
    expect(screen.queryByTestId('demo-login-section')).toBeNull();
    expect(screen.queryByText(/DEMO LOGIN/i)).toBeNull();
    expect(screen.getByText(/never simulated on the client/i)).toBeInTheDocument();
  });

  it('runs multi-agent Master AI Workspace analysis and renders agent trace, risk breakdown, conflicts & history', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/ai/master/workspace/history')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              reports: [
                {
                  requestId: 'req_hist_1',
                  intent: 'BUSINESS_ANALYSIS',
                  selectedAgents: ['financial_analysis_agent', 'risk_assessment_agent'],
                  providerUsed: 'deterministic_fallback',
                  modelUsed: null,
                  durationMs: 42,
                  summaryPreview: '[COMPREHENSIVE] Vizag Precision Hydraulics: Financial health check',
                  createdAt: '2026-12-19T12:00:00.000Z',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/ai/master/workspace/analyze') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              requestId: 'req_ws_1',
              question: 'Analyze my business financial health',
              analysisType: 'COMPREHENSIVE',
              financialYear: '2025-26',
              businessId: '65f000000000000000000001',
              businessName: 'Vizag Precision Hydraulics Pvt Ltd',
              provider: 'deterministic_fallback',
              model: null,
              fallbackUsed: true,
              agentExecutionTrace: [
                {
                  agentId: 'financial_analysis_agent',
                  agentName: 'Financial Analysis Agent',
                  status: 'SUCCESS',
                  durationMs: 18,
                  confidence: 0.9,
                  summary: 'Verified 24m revenue and profit margins.',
                  metricsCount: 5,
                  findingsCount: 1,
                },
                {
                  agentId: 'risk_assessment_agent',
                  agentName: 'Risk Assessment Agent',
                  status: 'SUCCESS',
                  durationMs: 24,
                  confidence: 0.9,
                  summary: 'Overall Risk Score: 28/100 (LOW).',
                  metricsCount: 5,
                  findingsCount: 2,
                },
              ],
              verifiedFacts: ['[Financial Analysis Agent] Revenue ₹1.50 Cr across 24 months.'],
              calculatedMetrics: [{ label: 'Net Margin', value: '22.4 %', source: 'Financial Analysis Agent' }],
              conflictingFindings: [
                'Financial vs Operational conflict: Financial Risk is low while one project is delayed.',
              ],
              aiInterpretation: 'Consolidated multi-agent synthesis complete with deterministic verification.',
              riskProfile: {
                overallRiskScore: 28,
                riskCategory: 'LOW',
                financialRiskScore: 18,
                operationalRiskScore: 34,
                documentationRiskScore: 15,
                businessStabilityScore: 72,
                positiveIndicators: ['Strong operating net margin of 22.4%'],
                warningIndicators: ['1 project passed target completion date'],
                supportingFinancialEvidence: [],
                suggestedDueDiligenceActions: ['Verify milestone completion schedule'],
                dataCompletenessPercent: 95,
              },
              recommendedNextActions: ['Verify milestone completion schedule'],
              evidenceReferences: [
                { collection: 'revenue_records', recordCount: 24, service: 'FinancialAnalysisAgent' },
              ],
              limitations: ['External AI provider not configured; deterministic synthesis used.'],
              generatedAt: '2026-12-19T12:01:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    render(
      <MasterAiWorkspaceSection
        token="mock-jwt"
        portalRole="BUSINESS_OWNER"
        businesses={[{ id: '65f000000000000000000001', label: 'Vizag Precision Hydraulics Pvt Ltd' }]}
        defaultBusinessId="65f000000000000000000001"
      />,
    );

    expect(screen.getByText(/Why did profits drop this quarter\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Generate monthly owner executive report/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run Multi-Agent Analysis/i }));

    await waitFor(() => {
      expect(screen.getByText(/Specialist Agent Execution Trace \(2 Agents\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Cross-Agent Conflict\(s\) Detected \(1\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Business Stability Score/i)).toBeInTheDocument();
      expect(screen.getByText(/Deterministic Fallback Active/i)).toBeInTheDocument();
    });
  });

  it('renders Investor Virtual Market with PAPER TRADE banner, ₹10,00,000 wallet and executes simulated BUY order', async () => {
    const user = userEvent.setup();
    let buyCalled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/investor/market/wallet')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
              isRealMoney: false,
              disclaimer:
                'PAPER TRADE / VIRTUAL INVESTMENT — SIMULATED ONLY. No real-money settlement.',
              wallet: {
                currency: 'INR',
                initialBalancePaise: 100_000_000,
                cashBalancePaise: buyCalled ? 97_500_000 : 100_000_000,
                holdingsMarketValuePaise: buyCalled ? 2_500_000 : 0,
                holdingsCostBasisPaise: buyCalled ? 2_500_000 : 0,
                totalPortfolioValuePaise: 100_000_000,
                unrealizedPnlPaise: 0,
                realizedPnlPaise: 0,
                totalPnlPaise: 0,
                totalPnlPct: 0,
              },
              holdings: buyCalled
                ? [
                    {
                      holdingId: 'hold_1',
                      businessId: '65f000000000000000000001',
                      businessName: 'Vizag Precision Hydraulics Pvt Ltd',
                      tickerCode: 'LBI-VPH001',
                      sector: 'Manufacturing',
                      units: 25,
                      avgUnitCostPaise: 100_000,
                      currentUnitPricePaise: 100_000,
                      costBasisPaise: 2_500_000,
                      marketValuePaise: 2_500_000,
                      unrealizedPnlPaise: 0,
                      unrealizedPnlPct: 0,
                      simulationTag: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
                    },
                  ]
                : [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/investor/market/companies')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
              isRealMoney: false,
              disclaimer: 'PAPER TRADE ONLY',
              total: 1,
              companies: [
                {
                  businessId: '65f000000000000000000001',
                  businessName: 'Vizag Precision Hydraulics Pvt Ltd',
                  tickerCode: 'LBI-VPH001',
                  industry: 'Precision Hydraulics',
                  category: 'manufacturing_and_industrial',
                  city: 'Visakhapatnam',
                  state: 'Andhra Pradesh',
                  verificationStatus: 'approved',
                  revenue24mPaise: 150_000_000,
                  expenses24mPaise: 110_000_000,
                  netProfit24mPaise: 40_000_000,
                  profitMarginPct: 26.7,
                  recentMomentumPct: 6.2,
                  simulatedUnitPricePaise: 100_000,
                  simulatedBaselinePricePaise: 96_000,
                  simulatedChangePct: 4.2,
                  riskTier: 'LOW',
                  simulationTag: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
                  pricingBasis: 'Deterministic simulated benchmark',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/investor/market/orders') && init?.method === 'POST') {
        buyCalled = true;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
              isRealMoney: false,
              disclaimer: 'PAPER TRADE ONLY',
              order: {
                id: 'ord_1',
                businessId: '65f000000000000000000001',
                businessName: 'Vizag Precision Hydraulics Pvt Ltd',
                tickerCode: 'LBI-VPH001',
                side: 'BUY',
                units: 25,
                unitPricePaise: 100_000,
                totalAmountPaise: 2_500_000,
                status: 'EXECUTED_SIMULATED',
                simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
                createdAt: '2026-12-19T12:05:00.000Z',
              },
              cashBalancePaise: 97_500_000,
              realizedPnlPaise: 0,
              holdingUnitsRemaining: 25,
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/investor/market/orders')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              simulationMode: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
              isRealMoney: false,
              disclaimer: 'PAPER TRADE ONLY',
              orders: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    render(<InvestorVirtualMarketSection token="mock-inv-jwt" />);

    await waitFor(() => {
      expect(
        screen.getAllByText(/PAPER TRADE \/ VIRTUAL INVESTMENT — SIMULATED ONLY/i).length,
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Approved Companies in Virtual Market \(1\)/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Execute Simulated BUY Order/i }));

    await waitFor(() => {
      expect(screen.getByText(/Simulated BUY executed: 25 units/i)).toBeInTheDocument();
      expect(screen.getByText(/Simulated Paper Holdings \(1\)/i)).toBeInTheDocument();
    });
  });
});
