import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownerApi, type ExecutiveDashboardOverview } from '../src/api/ownerApi';
import { masterAiApi, type R2RiskScoreDto } from '../src/api/masterAiApi';
import {
  intelligenceApi,
  type OwnerAiAnswer,
  type OwnerIntelligenceSuiteData,
} from '../src/api/intelligenceApi';
import { I18nProvider } from '../src/app/I18nProvider';
import type { BusinessSummary } from '../src/api/ownerApi';
import { OwnerOverviewDashboard } from '../src/features/owner-portal/OwnerOverviewDashboard';

const business: BusinessSummary = {
  id: 'biz-1',
  legalName: 'Godavari Precision Works',
  slug: 'godavari-precision',
  categoryName: 'Mechanical Fabrication',
  state: 'Andhra Pradesh',
  district: 'Visakhapatnam',
  city: 'Visakhapatnam',
  isIndustrial: true,
  status: 'ACTIVE',
  visibilityTier: 'OWNER_PRIVATE',
};

const overview: ExecutiveDashboardOverview = {
  kpis: {
    totalRevenue: '125000.00',
    totalExpenses: '85000.00',
    netProfit: '40000.00',
    netProfitMarginPercent: '32.00',
    revenueGrowthPercent: '12.50',
    netCashFlow: '22000.00',
    activeProjectsCount: 3,
  },
  financialPeriodComparison: {
    comparisonPeriod: 'Previous month',
    dataAvailability: {
      selectedPeriodComplete: true,
      selectedPeriodHasTransactions: true,
      comparisonPeriodComplete: true,
      comparisonPeriodHasTransactions: true,
    },
    revenue: { percentageChange: '12.5' },
    expenses: { percentageChange: '-3.2' },
    netProfit: { percentageChange: '20.0' },
    marginComparison: {
      netProfitMarginPercent: { current: '32.0', previous: '29.0' },
    },
  },
  dataAvailability: {
    hasFinancialData: true,
    financialTotalsComplete: true,
    hasOperationsData: true,
  },
};

const suite: OwnerIntelligenceSuiteData = {
  provenance: {
    database: 'lbi_test',
    syntheticDemoData: false,
    periodLabel: 'FY2026-27',
    monthsIncluded: 2,
  },
  businessId: 'biz-1',
  businessName: business.legalName,
  industry: 'Manufacturing',
  category: 'Industrial',
  city: business.city,
  district: business.district,
  state: business.state,
  verificationStatus: 'VERIFIED',
  kpis: {
    totalRevenuePaise: 12500000,
    totalExpensePaise: 8500000,
    grossProfitPaise: 5000000,
    ebitdaPaise: 4500000,
    netProfitPaise: 4000000,
    netMarginPct: 32,
    cashInflowPaise: 12000000,
    cashOutflowPaise: 9800000,
    netCashFlowPaise: 2200000,
    receivablesPaise: 0,
    payablesPaise: 0,
    workingCapitalPaise: 0,
    totalAssetsPaise: 0,
    totalLiabilitiesPaise: 0,
    debtToAssetPct: 0,
    inventoryValuePaise: 0,
    fundingRequirementPaise: 0,
    investorInterestsCount: 0,
    investorProposedPaise: 0,
    activeDealsCount: 0,
    activeDealCommitmentPaise: 0,
    activeProjectsCount: 3,
    delayedProjectsCount: 0,
    overBudgetProjectsCount: 0,
    pendingDocumentsCount: 0,
    lowStockItemsCount: 0,
    revenueGrowthPct: 12.5,
    financialHealthScore: 80,
  },
  charts: {
    monthlyRevenueTrend: [
      { month: '2026-04', valuePaise: 6000000 },
      { month: '2026-05', valuePaise: 6500000 },
    ],
    monthlyExpenseTrend: [
      { month: '2026-04', valuePaise: 4000000 },
      { month: '2026-05', valuePaise: 4500000 },
    ],
    grossProfitTrend: [],
    netProfitTrend: [
      { month: '2026-04', valuePaise: 2000000 },
      { month: '2026-05', valuePaise: 2000000 },
    ],
    ebitdaTrend: [],
    cashInflowVsOutflow: [
      { month: '2026-04', inflowPaise: 6000000, outflowPaise: 4500000, netPaise: 1500000 },
      { month: '2026-05', inflowPaise: 6000000, outflowPaise: 5300000, netPaise: 700000 },
    ],
    workingCapitalTrend: [],
    receivablesVsPayables: [],
    assetsVsLiabilities: [],
    revenueGrowthPct: [
      { month: '2026-04', growthPct: 5 },
      { month: '2026-05', growthPct: 12.5 },
    ],
    expenseCategoryDistribution: [{ category: 'raw_materials', totalPaise: 5000000, sharePct: 100 }],
    monthlyProfitabilityComparison: [
      { month: '2026-04', revenuePaise: 6000000, expensePaise: 4000000, netProfitPaise: 2000000, marginPct: 33.3 },
      { month: '2026-05', revenuePaise: 6500000, expensePaise: 4500000, netProfitPaise: 2000000, marginPct: 30.8 },
    ],
    inventoryStockBreakdown: [],
    projectBudgetVsActual: [
      {
        projectCode: 'PRJ-1',
        name: 'Factory Upgrade',
        status: 'active',
        budgetPaise: 10000000,
        actualPaise: 5000000,
        variancePaise: 5000000,
        overBudget: false,
        delayed: false,
      },
    ],
    purchaseOrderCostTrends: [],
    financialYearComparison: [],
    fundingVsInvestorInterest: [],
  },
  riskSummary: {
    score: 35,
    riskCategory: 'LOW',
    topThreeReasons: [
      { factor: 'Liquidity', impactScore: 12, explanation: 'Cash flow remains positive.' },
    ],
    detectedRedFlags: [],
    mitigationRecommendations: ['Continue monitoring receivables.'],
    missingDataSignals: [],
  },
};

const aiAnswer: OwnerAiAnswer = {
  question: 'Summarize verified business metrics.',
  businessName: business.legalName,
  reportingPeriod: 'FY2026-27',
  provider: 'deterministic_fallback',
  model: null,
  actualDataSummary: ['Revenue is ₹1,25,000.'],
  aiInterpretation: 'The available period shows positive net profit.',
  recommendedActions: ['Monitor operating costs.'],
  dataLimitations: [],
};

const riskAssessment: R2RiskScoreDto = {
  businessId: 'biz-1',
  businessName: business.legalName,
  verificationStatus: 'VERIFIED',
  financialYear: 'FY2026-27',
  analyzedAt: '2026-07-14T00:00:00.000Z',
  score: 35,
  riskCategory: 'LOW',
  topThreeReasons: [
    {
      factorKey: 'liquidity',
      label: 'Liquidity',
      weight: 20,
      factorRiskScore: 30,
      weightedContribution: 6,
      observedValue: 'Positive',
      explanation: 'Cash flow remains positive.',
    },
  ],
  detectedRedFlags: [],
  mitigationRecommendations: ['Continue monitoring receivables.'],
  missingDataSignals: [],
  methodology: { modelVersion: 'R2', approach: 'Weighted evidence factors' },
};

function renderDashboard() {
  return render(
    <I18nProvider>
      <OwnerOverviewDashboard
        token="owner-token"
        business={business}
        onSubmitVerification={vi.fn()}
      />
    </I18nProvider>,
  );
}

describe('Business owner overview dashboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.removeItem('lbi_language');
  });

  it('renders only backend-backed metrics and applies the selected period to both APIs', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(ownerApi, 'getExecutiveDashboardOverview').mockResolvedValue(overview);
    const getSuite = vi.spyOn(intelligenceApi, 'getOwnerSuite').mockResolvedValue(suite);
    vi.spyOn(masterAiApi, 'getR2RiskScore').mockResolvedValue(riskAssessment);

    renderDashboard();

    expect(await screen.findByText('Total Revenue')).toBeVisible();
    expect(screen.getByText('₹1,25,000.00')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Revenue vs Expenses' })).toBeVisible();
    expect(screen.getByText('Factory Upgrade')).toBeVisible();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Reporting period' }), 'last-month');
    await waitFor(() => {
      const currentMonth = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date());
      const [yearText, monthText] = currentMonth.split('-');
      const previousMonthDate = new Date(Date.UTC(Number(yearText), Number(monthText) - 2, 1));
      const previousMonth = `${previousMonthDate.getUTCFullYear()}-${String(previousMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
      expect(getOverview).toHaveBeenLastCalledWith('owner-token', 'biz-1', { month: previousMonth });
      expect(getSuite).toHaveBeenLastCalledWith('owner-token', 'biz-1', {
        fy: 'ALL',
        from: previousMonth,
        to: previousMonth,
      });
    });
  });

  it('sends a custom month range as date boundaries and filters historical charts to the same months', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(ownerApi, 'getExecutiveDashboardOverview').mockResolvedValue(overview);
    const getSuite = vi.spyOn(intelligenceApi, 'getOwnerSuite').mockResolvedValue(suite);
    vi.spyOn(masterAiApi, 'getR2RiskScore').mockResolvedValue(riskAssessment);
    renderDashboard();

    await screen.findByText('Total Revenue');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Reporting period' }), 'custom');
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Start month'), { target: { value: '2020-04' } });
      fireEvent.change(screen.getByLabelText('End month'), { target: { value: '2020-06' } });
    });

    await waitFor(() => {
      expect(getOverview).toHaveBeenLastCalledWith('owner-token', 'biz-1', {
        fromDate: '2020-04-01T00:00:00.000Z',
        toDate: '2020-06-30T23:59:59.999Z',
      });
      expect(getSuite).toHaveBeenLastCalledWith('owner-token', 'biz-1', {
        fy: 'ALL',
        from: '2020-04',
        to: '2020-06',
      });
    });
  });

  it('switches dashboard copy to Telugu and sends the selected language to the insights API', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('lbi_language', 'te');
    vi.spyOn(ownerApi, 'getExecutiveDashboardOverview').mockResolvedValue(overview);
    vi.spyOn(intelligenceApi, 'getOwnerSuite').mockResolvedValue(suite);
    vi.spyOn(masterAiApi, 'getR2RiskScore').mockResolvedValue(riskAssessment);
    const askOwnerAi = vi.spyOn(intelligenceApi, 'askOwnerAi').mockResolvedValue(aiAnswer);

    renderDashboard();

    expect(await screen.findByText('మొత్తం ఆదాయం')).toBeVisible();
    expect(screen.getByText('క్రియాశీల ప్రాజెక్టులు')).toBeVisible();
    expect(screen.getByText('ముడి పదార్థాలు')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'అంతర్దృష్టులను రూపొందించండి' }));
    await waitFor(() => {
      expect(askOwnerAi).toHaveBeenCalledWith(
        'owner-token',
        'biz-1',
        expect.objectContaining({ language: 'te', from: expect.any(String), to: expect.any(String) }),
      );
    });
    expect(await screen.findByText('ధృవీకరించిన డేటా')).toBeVisible();
  });

  it('hides financial KPIs and charts when the API reports no posted financial records', async () => {
    const emptyOverview: ExecutiveDashboardOverview = {
      ...overview,
      dataAvailability: { ...overview.dataAvailability, hasFinancialData: false },
    };
    vi.spyOn(ownerApi, 'getExecutiveDashboardOverview').mockResolvedValue(emptyOverview);
    vi.spyOn(intelligenceApi, 'getOwnerSuite').mockResolvedValue(suite);
    vi.spyOn(masterAiApi, 'getR2RiskScore').mockResolvedValue(riskAssessment);

    renderDashboard();

    expect(await screen.findByText(/No financial records found for this period/)).toBeVisible();
    expect(screen.queryByText('Total Revenue')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Revenue vs Expenses' })).toBeNull();
    expect(screen.getByText('3')).toBeVisible();
  });

  it('forwards the selected locale as a request header without changing the owner AI request body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: aiAnswer }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await intelligenceApi.askOwnerAi('owner-token', 'biz-1', {
      question: 'Summarize verified data.',
      fy: 'FY2026-27',
      language: 'hi',
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect((init?.headers as Headers).get('Accept-Language')).toBe('hi');
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('language');
  });
});
