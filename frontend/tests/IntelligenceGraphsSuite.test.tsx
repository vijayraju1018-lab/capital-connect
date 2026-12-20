import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvestorIntelligenceGraphsSection } from '../src/features/investor-portal/InvestorIntelligenceGraphsSection';
import { OwnerIntelligenceGraphsSection } from '../src/features/owner-portal/OwnerIntelligenceGraphsSection';

const MOCK_OWNER_SUITE = {
  success: true,
  data: {
    provenance: {
      database: 'lbi_demo',
      syntheticDemoData: true,
      periodLabel: '24-Month Full Window (Dec 2024 – Nov 2026)',
      monthsIncluded: 2,
    },
    businessId: '65f000000000000000000001',
    businessName: 'Vizag Precision Hydraulics Pvt Ltd',
    industry: 'Precision Hydraulics',
    category: 'manufacturing_and_industrial',
    city: 'Visakhapatnam',
    district: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    verificationStatus: 'approved',
    kpis: {
      totalRevenuePaise: 150000000,
      totalExpensePaise: 99000000,
      grossProfitPaise: 85000000,
      ebitdaPaise: 54000000,
      netProfitPaise: 51000000,
      netMarginPct: 34,
      cashInflowPaise: 138000000,
      cashOutflowPaise: 99000000,
      netCashFlowPaise: 39000000,
      receivablesPaise: 12000000,
      payablesPaise: 3000000,
      workingCapitalPaise: 62000000,
      totalAssetsPaise: 120000000,
      totalLiabilitiesPaise: 18000000,
      debtToAssetPct: 15,
      inventoryValuePaise: 58900000,
      fundingRequirementPaise: 750000000,
      investorInterestsCount: 2,
      investorProposedPaise: 450000000,
      activeDealsCount: 1,
      activeDealCommitmentPaise: 500000000,
      activeProjectsCount: 1,
      delayedProjectsCount: 0,
      overBudgetProjectsCount: 0,
      pendingDocumentsCount: 0,
      lowStockItemsCount: 0,
      revenueGrowthPct: 24.5,
      financialHealthScore: 78,
    },
    charts: {
      monthlyRevenueTrend: [
        { month: '2024-12', valuePaise: 70000000 },
        { month: '2025-01', valuePaise: 80000000 },
      ],
      monthlyExpenseTrend: [
        { month: '2024-12', valuePaise: 46000000 },
        { month: '2025-01', valuePaise: 53000000 },
      ],
      grossProfitTrend: [
        { month: '2024-12', valuePaise: 40000000 },
        { month: '2025-01', valuePaise: 45000000 },
      ],
      netProfitTrend: [
        { month: '2024-12', valuePaise: 24000000 },
        { month: '2025-01', valuePaise: 27000000 },
      ],
      ebitdaTrend: [
        { month: '2024-12', valuePaise: 25500000 },
        { month: '2025-01', valuePaise: 28500000 },
      ],
      cashInflowVsOutflow: [
        { month: '2024-12', inflowPaise: 64400000, outflowPaise: 46000000, netPaise: 18400000 },
        { month: '2025-01', inflowPaise: 73600000, outflowPaise: 53000000, netPaise: 20600000 },
      ],
      workingCapitalTrend: [
        { month: '2024-12', workingCapitalPaise: 52000000 },
        { month: '2025-01', workingCapitalPaise: 62000000 },
      ],
      receivablesVsPayables: [
        { month: '2024-12', receivablesPaise: 5600000, payablesPaise: 1500000 },
        { month: '2025-01', receivablesPaise: 6400000, payablesPaise: 1500000 },
      ],
      assetsVsLiabilities: [
        { month: '2024-12', assetsPaise: 110000000, liabilitiesPaise: 18000000 },
        { month: '2025-01', assetsPaise: 120000000, liabilitiesPaise: 18000000 },
      ],
      revenueGrowthPct: [
        { month: '2024-12', growthPct: 0 },
        { month: '2025-01', growthPct: 14.3 },
      ],
      expenseCategoryDistribution: [
        { category: 'raw materials', totalPaise: 61000000, sharePct: 61.6 },
        { category: 'salaries and wages', totalPaise: 38000000, sharePct: 38.4 },
      ],
      monthlyProfitabilityComparison: [
        { month: '2024-12', revenuePaise: 70000000, expensePaise: 46000000, netProfitPaise: 24000000, marginPct: 34.3 },
        { month: '2025-01', revenuePaise: 80000000, expensePaise: 53000000, netProfitPaise: 27000000, marginPct: 33.8 },
      ],
      inventoryStockBreakdown: [
        { itemCode: 'MFG01-MAT-01', name: 'Core Stock', availableQty: 420, minimumQty: 150, valuePaise: 35700000, lowStock: false },
      ],
      projectBudgetVsActual: [
        { projectCode: 'PRJ-MFG01-01', name: 'Phase 1', status: 'completed', budgetPaise: 135000000, actualPaise: 122850000, variancePaise: -12150000, overBudget: false, delayed: false },
      ],
      purchaseOrderCostTrends: [
        { poNumber: 'PO-MFG01-Q1', orderMonth: '2025-03', totalPaise: 20000000, paidPaise: 20000000, outstandingPaise: 0 },
      ],
      financialYearComparison: [
        { financialYear: 'FY2025-26', revenuePaise: 150000000, expensePaise: 99000000, netProfitPaise: 51000000, ebitdaPaise: 54000000, marginPct: 34 },
      ],
      fundingVsInvestorInterest: [
        { label: 'Funding Requirement', amountPaise: 750000000 },
        { label: 'Investor EOI Interest', amountPaise: 450000000 },
      ],
    },
    riskSummary: {
      score: 22.1,
      riskCategory: 'LOW',
      topThreeReasons: [{ factor: 'Strong Growth', impactScore: 4, explanation: 'Steady 24m expansion' }],
      detectedRedFlags: [],
      mitigationRecommendations: ['Maintain GST v2 compliance'],
      missingDataSignals: [],
    },
  },
};

const MOCK_INVESTOR_SUITE = {
  success: true,
  data: {
    provenance: {
      database: 'lbi_demo',
      syntheticDemoData: true,
      periodLabel: '24-Month Full Window (Dec 2024 – Nov 2026)',
      authorizedBusinessesCount: 2,
      availableSectors: ['manufacturing_and_industrial', 'agriculture_and_agritech'],
      availableStates: ['Andhra Pradesh'],
    },
    dashboard: {
      displayName: 'Rajeshwar Capital Partners',
      investorType: 'INSTITUTIONAL',
      kycStatus: 'VERIFIED',
      preferredSectors: ['manufacturing_and_industrial'],
      preferredStates: ['Andhra Pradesh'],
      indicativeBudgetPaise: 5000000000,
      indicativeBudgetNotice: 'Indicative only',
      watchlistCount: 3,
      businessesUnderConsideration: 3,
      interestsCount: 1,
      dueDiligenceCount: 1,
      activeDealsCount: 2,
      totalDealsCount: 3,
      pendingTermSheetsCount: 1,
      totalMilestonesCount: 9,
      completedMilestonesCount: 3,
      delayedMilestonesCount: 0,
      unreadNotificationsCount: 1,
      averagePortfolioRiskScore: 25.2,
    },
    businesses: [
      {
        businessId: '65f000000000000000000001',
        businessName: 'Vizag Precision Hydraulics Pvt Ltd',
        industry: 'Hydraulics',
        category: 'manufacturing_and_industrial',
        city: 'Visakhapatnam',
        state: 'Andhra Pradesh',
        revenuePaise: 150000000,
        netProfitPaise: 51000000,
        netMarginPct: 34,
        ebitdaPaise: 54000000,
        debtToAssetPct: 15,
        workingCapitalPaise: 62000000,
        fundingRequirementPaise: 750000000,
        revenueGrowthPct: 24.5,
        financialHealthScore: 78,
        delayedProjectsCount: 0,
        riskScore: 22.1,
        riskCategory: 'LOW',
        topThreeReasons: [{ factor: 'Healthy Margins', impactScore: 4, explanation: '34% margin' }],
        detectedRedFlags: [],
      },
    ],
    charts: {
      twoYearRevenueTrends: {
        months: ['2024-12', '2025-01'],
        series: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision Hydraulics', valuesPaise: [70000000, 80000000] }],
      },
      businessRevenueComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', revenuePaise: 150000000 }],
      profitabilityComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', netProfitPaise: 51000000, netMarginPct: 34 }],
      ebitdaComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', ebitdaPaise: 54000000 }],
      cashFlowAnalysis: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', inflowPaise: 138000000, outflowPaise: 99000000, netCashFlowPaise: 39000000 }],
      debtAndLeverageComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', assetsPaise: 120000000, liabilitiesPaise: 18000000, debtToAssetPct: 15 }],
      workingCapitalComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', workingCapitalPaise: 62000000 }],
      riskScoreDistribution: [{ category: 'LOW', count: 1 }],
      sectorWiseRiskAnalysis: [{ sector: 'manufacturing and industrial', sectorKey: 'manufacturing_and_industrial', businessCount: 1, avgRiskScore: 22.1 }],
      financialHealthComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', healthScore: 78, riskScore: 22.1 }],
      businessGrowthRanking: [{ rank: 1, businessId: '65f000000000000000000001', businessName: 'Vizag Precision', sector: 'manufacturing', growthPct: 24.5, netMarginPct: 34 }],
      fundingVsInvestorInterest: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', fundingRequirementPaise: 750000000, investorInterestPaise: 450000000, interestCount: 1 }],
      dealPipelineByStage: [{ stage: 'ACTIVE', count: 1, totalAmountPaise: 500000000 }],
      dealMilestoneCompletion: [{ dealCode: 'DEAL-2026-IND-01', businessName: 'Vizag Precision', status: 'ACTIVE', totalMilestones: 3, completedMilestones: 1, inProgressMilestones: 1, delayedMilestones: 0, completionPct: 33.3 }],
      delayedMilestoneAnalysis: [{ dealCode: 'DEAL-2026-IND-01', businessName: 'Vizag Precision', milestoneTitle: 'CNC Delivery', dueDate: '2026-09-30', status: 'IN_PROGRESS', trancheAmountPaise: 175000000, isPastDue: false }],
      watchlistAnalytics: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', folderName: 'Shortlist', revenuePaise: 150000000, riskScore: 22.1, riskCategory: 'LOW', fundingRequirementPaise: 750000000 }],
      sectorExposure: [{ sector: 'manufacturing and industrial', businessCount: 1, fundingTargetPaise: 750000000, combinedRevenuePaise: 150000000 }],
      locationDistribution: [{ city: 'Visakhapatnam', state: 'Andhra Pradesh', count: 1, totalFundingPaise: 750000000 }],
      riskVsRevenueGrowth: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', sector: 'manufacturing', riskScore: 22.1, riskCategory: 'LOW', growthPct: 24.5, revenuePaise: 150000000 }],
      selectedBusinessComparison: [{ businessId: '65f000000000000000000001', businessName: 'Vizag Precision', sector: 'manufacturing', city: 'Visakhapatnam', revenuePaise: 150000000, netProfitPaise: 51000000, ebitdaPaise: 54000000, netCashFlowPaise: 39000000, workingCapitalPaise: 62000000, debtToAssetPct: 15, riskScore: 22.1, riskCategory: 'LOW', growthPct: 24.5, delayedProjectsCount: 0, topThreeReasons: [{ factor: 'Healthy Margins', impactScore: 4, explanation: '34%' }] }],
    },
    notifications: [],
  },
};

describe('Two-Year Interactive Graphs & AI Suites (Owner 17-Chart + Investor 20-Chart)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders all 17 Business Owner interactive charts and executes guided AI analysis', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_OWNER_SUITE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              question: 'How is my business performing?',
              businessName: 'Vizag Precision Hydraulics Pvt Ltd',
              reportingPeriod: 'Dec 2024 – Nov 2026 (24 Months)',
              provider: 'deterministic_fallback',
              model: null,
              actualDataSummary: ['Revenue ₹15,00,000 with 34% net margin.'],
              aiInterpretation: 'Steady operating growth with low risk.',
              recommendedActions: ['Maintain GST v2 compliance.'],
              dataLimitations: ['SYNTHETIC DEMO DATA (lbi_demo)'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(
      <OwnerIntelligenceGraphsSection
        token="test-owner-jwt"
        businessId="65f000000000000000000001"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/17 Interactive Graphs/i)).toBeVisible();
    });

    const charts = document.querySelectorAll('[data-chart-title]');
    expect(charts.length).toBe(17);

    await user.click(screen.getByRole('button', { name: 'How is my business performing?' }));
    await waitFor(() => {
      expect(screen.getByText(/Steady operating growth with low risk/i)).toBeVisible();
    });
  });

  it('renders all 20 Investor interactive charts and executes guided Investor AI analysis', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_INVESTOR_SUITE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              question: 'Which businesses have the strongest revenue growth?',
              reportingPeriod: '24-Month Full Window (Dec 2024 – Nov 2026)',
              businessesAnalyzed: ['Vizag Precision Hydraulics Pvt Ltd'],
              provider: 'deterministic_fallback',
              model: null,
              actualDataSummary: ['Strongest Revenue Growth: Vizag Precision (+24.5%).'],
              aiInterpretation: 'Vizag Precision Hydraulics leads authorized growth.',
              dataLimitations: ['Informational research only.'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(<InvestorIntelligenceGraphsSection token="test-investor-jwt" />);

    await waitFor(() => {
      expect(screen.getByText(/20 Interactive Graphs/i)).toBeVisible();
    });

    const charts = document.querySelectorAll('[data-chart-title]');
    expect(charts.length).toBe(20);

    await user.click(
      screen.getByRole('button', { name: 'Which businesses have the strongest revenue growth?' }),
    );
    await waitFor(() => {
      expect(screen.getByText(/Vizag Precision Hydraulics leads authorized growth/i)).toBeVisible();
    });
  });
});
