import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ownerApi,
  type BusinessSummary,
  type ExecutiveDashboardFilters,
  type ExecutiveDashboardOverview,
} from '../../api/ownerApi';
import {
  intelligenceApi,
  type OwnerAiAnswer,
  type OwnerIntelligenceSuiteData,
} from '../../api/intelligenceApi';
import { masterAiApi, type R2RiskScoreDto } from '../../api/masterAiApi';
import { useI18n } from '../../app/I18nProvider';
import {
  formatCompactInr,
  InteractiveBarChart,
  InteractiveDonutChart,
  InteractiveLineChart,
} from '../../components/charts/InteractiveCharts';
import { ApiRequestError } from '../../types/auth';
import './OwnerOverviewDashboard.css';

const EXPENSE_PALETTE = ['#d4af37', '#e6c76a', '#a88b3b', '#8b7b50', '#6c654d', '#4b4638'];

type PeriodKey = 'this-month' | 'last-month' | 'this-quarter' | 'this-fy' | 'previous-fy' | 'custom';

interface PeriodRequest {
  executive: ExecutiveDashboardFilters;
  suite: { fy: string; from: string; to: string };
  label: string;
}

interface Props {
  token: string;
  business: BusinessSummary;
  onSubmitVerification: () => void;
}

function currentIndiaMonth(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '2026';
  const month = parts.find((part) => part.type === 'month')?.value ?? '04';
  return `${year}-${month}`;
}

function shiftMonth(monthKey: string, offset: number): string {
  const [yearText, monthText] = monthKey.split('-');
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function financialYearForMonth(monthKey: string): string {
  const [yearText, monthText] = monthKey.split('-');
  const year = Number(yearText) - (Number(monthText) < 4 ? 1 : 0);
  return `FY${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

function monthNumber(monthKey: string): number {
  return Number(monthKey.slice(5, 7));
}

function monthDateRange(from: string, to: string): { fromDate: string; toDate: string } {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  return {
    fromDate: new Date(Date.UTC(fromYear, fromMonth - 1, 1)).toISOString(),
    toDate: new Date(Date.UTC(toYear, toMonth, 0, 23, 59, 59, 999)).toISOString(),
  };
}

function createPeriodRequest(
  period: PeriodKey,
  customFrom: string,
  customTo: string,
  currentMonth: string,
): PeriodRequest | null {
  const currentFy = financialYearForMonth(currentMonth);
  let from = currentMonth;
  let to = currentMonth;
  let executive: ExecutiveDashboardFilters = {};

  if (period === 'last-month') {
    from = shiftMonth(currentMonth, -1);
    to = from;
    executive = { month: from };
  } else if (period === 'this-quarter') {
    const month = monthNumber(currentMonth);
    const quarterIndex = month >= 4 ? Math.floor((month - 4) / 3) : 3;
    const startMonth = quarterIndex === 3 ? 1 : 4 + quarterIndex * 3;
    const startYear = Number(currentMonth.slice(0, 4));
    from = `${startYear}-${String(startMonth).padStart(2, '0')}`;
    to = shiftMonth(from, 2);
    executive = {
      financialYear: currentFy,
      quarter: `Q${quarterIndex + 1}` as ExecutiveDashboardFilters['quarter'],
    };
  } else if (period === 'this-fy' || period === 'previous-fy') {
    const fyYear = Number(currentFy.slice(2, 6)) - (period === 'previous-fy' ? 1 : 0);
    const fy = `FY${fyYear}-${String((fyYear + 1) % 100).padStart(2, '0')}`;
    from = `${fyYear}-04`;
    to = `${fyYear + 1}-03`;
    executive = { financialYear: fy };
  } else if (period === 'custom') {
    if (!customFrom || !customTo || customFrom > customTo) return null;
    from = customFrom;
    to = customTo;
    executive = monthDateRange(from, to);
  } else {
    executive = { month: currentMonth };
  }

  return {
    executive,
    suite: { fy: 'ALL', from, to },
    label: from === to ? from : `${from} — ${to}`,
  };
}

function hasDashboardData(value: ExecutiveDashboardOverview | null): value is ExecutiveDashboardOverview {
  return Boolean(value?.kpis && value.dataAvailability && value.financialPeriodComparison);
}

function hasSuiteData(value: OwnerIntelligenceSuiteData | null): value is OwnerIntelligenceSuiteData {
  return Boolean(value?.kpis && value.charts && value.riskSummary && value.provenance);
}

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatRupees(value: string | number | null | undefined): string {
  const amount = toNumber(value);
  return amount === null
    ? '—'
    : new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
      }).format(amount);
}

function formatPercentage(value: string | number | null | undefined): string | null {
  const amount = toNumber(value);
  return amount === null ? null : `${amount > 0 ? '+' : ''}${amount.toFixed(1)}%`;
}

function formatMarginDifference(
  current: string | null | undefined,
  previous: string | null | undefined,
): string | null {
  const currentValue = toNumber(current);
  const previousValue = toNumber(previous);
  if (currentValue === null || previousValue === null) return null;
  const difference = currentValue - previousValue;
  return `${difference > 0 ? '+' : ''}${difference.toFixed(1)} pp`;
}

function Sparkline({ values }: { values: number[] }) {
  const validValues = values.filter(Number.isFinite);
  if (validValues.length < 2) return null;
  const min = Math.min(...validValues);
  const range = Math.max(1, Math.max(...validValues) - min);
  const points = validValues
    .map((value, index) => {
      const x = (index / (validValues.length - 1)) * 100;
      const y = 28 - ((value - min) / range) * 24;
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg className="owner-kpi-sparkline" viewBox="0 0 100 32" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function KpiIcon({ kind }: { kind: string }) {
  const paths: Record<string, string> = {
    revenue: 'M4 17 10 11l4 4 6-8M14 7h6v6',
    expenses: 'M5 6h14M5 12h10M5 18h7',
    profit: 'M4 19V5m0 14h16M7 15l4-4 3 2 5-6',
    margin: 'M7 17 17 7M7 7h.01M17 17h.01',
    growth: 'M4 16 9 11l4 3 7-8M15 6h5v5',
    cash: 'M4 7h16v12H4zM4 10h16m-4 5h1',
    projects: 'M4 7h16v13H4zM8 7V4h8v3m-8 5h8',
    risk: 'M12 3 21 19H3L12 3Zm0 6v5m0 3h.01',
  };
  return (
    <span className="owner-kpi-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={paths[kind] ?? paths.revenue} />
      </svg>
    </span>
  );
}

function RevenueGrowthArea({
  title,
  labels,
  values,
}: {
  title: string;
  labels: string[];
  values: number[];
}) {
  const { t } = useI18n();
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const range = Math.max(1, maximum - minimum);
  const yAt = (value: number) => 132 - ((value - minimum) / range) * 104;
  const points = values.map((value, index) => ({
    x: labels.length <= 1 ? 280 : 24 + (index / (labels.length - 1)) * 512,
    y: yAt(value),
    label: labels[index] ?? '',
    value,
  }));
  if (points.length === 0) {
    return (
      <article className="lbi-card owner-chart-card">
        <h4>{title}</h4>
        <p className="lbi-muted">{t('No historical data available for this period.')}</p>
      </article>
    );
  }
  const line = points.map((point) => `${point.x},${point.y}`).join(' ');
  const baseline = yAt(0);
  const area = `${points[0]!.x},${baseline} ${line} ${points[points.length - 1]!.x},${baseline}`;
  const areaColor = values.length > 0 && values.every((value) => value < 0)
    ? 'var(--lbi-error)'
    : 'var(--lbi-accent-primary)';
  return (
    <article className="lbi-card owner-chart-card">
      <h4>{title}</h4>
      <p className="lbi-muted">{t('Month-over-month revenue change')}</p>
      <svg role="img" aria-label={title} viewBox="0 0 560 160" className="owner-area-chart">
        <defs>
          <linearGradient id="owner-growth-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={areaColor} stopOpacity=".34" />
            <stop offset="100%" stopColor={areaColor} stopOpacity=".02" />
          </linearGradient>
        </defs>
        <line x1="18" y1={baseline} x2="542" y2={baseline} stroke="currentColor" strokeOpacity=".2" />
        <polygon points={area} fill="url(#owner-growth-fill)" />
        <polyline points={line} fill="none" stroke={areaColor} strokeWidth="2.5" />
        {points.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle cx={point.x} cy={point.y} r="4" fill={areaColor}>
              <title>{`${point.label}: ${point.value.toFixed(1)}%`}</title>
            </circle>
            {(index === 0 || index === points.length - 1 || index % Math.ceil(points.length / 5) === 0) && (
              <text x={point.x} y="154" textAnchor="middle" fontSize="9" fill="currentColor" opacity=".75">
                {point.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </article>
  );
}

function SkeletonDashboard() {
  const { t } = useI18n();
  return (
    <div className="owner-dashboard-skeleton" aria-label={t('Loading business intelligence')}>
      <div className="owner-skeleton-header" />
      <div className="owner-skeleton-kpis">
        {Array.from({ length: 8 }, (_, index) => <div key={index} className="owner-skeleton-card" />)}
      </div>
      <div className="owner-skeleton-charts">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="owner-skeleton-card" />)}
      </div>
    </div>
  );
}

export function OwnerOverviewDashboard({ token, business, onSubmitVerification }: Props) {
  const { id: businessId, legalName: businessName } = business;
  const { language, t } = useI18n();
  const [period, setPeriod] = useState<PeriodKey>('this-fy');
  const [customFrom, setCustomFrom] = useState(currentIndiaMonth);
  const [customTo, setCustomTo] = useState(currentIndiaMonth);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [overview, setOverview] = useState<ExecutiveDashboardOverview | null>(null);
  const [suite, setSuite] = useState<OwnerIntelligenceSuiteData | null>(null);
  const [riskAssessment, setRiskAssessment] = useState<R2RiskScoreDto | null>(null);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [insights, setInsights] = useState<OwnerAiAnswer | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);

  const currentMonth = currentIndiaMonth();
  const request = useMemo(
    () => createPeriodRequest(period, customFrom, customTo, currentMonth),
    [period, customFrom, customTo, currentMonth],
  );

  const loadDashboard = useCallback(async () => {
    if (!request) return;
    setLoading(true);
    setError(null);
    setRiskAssessment(null);
    setRiskError(null);
    setInsights(null);
    setInsightError(null);
    try {
      const [dashboardData, suiteData] = await Promise.all([
        ownerApi.getExecutiveDashboardOverview(token, businessId, request.executive),
        intelligenceApi.getOwnerSuite(token, businessId, request.suite),
      ]);
      if (!hasDashboardData(dashboardData) || !hasSuiteData(suiteData)) {
        throw new Error('The dashboard API returned an incomplete response.');
      }
      setOverview(dashboardData);
      setSuite(suiteData);
      try {
        setRiskAssessment(
          await masterAiApi.getR2RiskScore(token, {
            businessId,
            financialYear: financialYearForMonth(request.suite.from),
          }),
        );
      } catch (riskErr) {
        setRiskAssessment(null);
        setRiskError(
          riskErr instanceof ApiRequestError
            ? riskErr.message
            : 'Unable to load risk assessment.',
        );
      }
    } catch (err) {
      setOverview(null);
      setSuite(null);
      setRiskAssessment(null);
      setError(
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to load business intelligence.',
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, request, token]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshVersion]);

  const generateInsights = async () => {
    if (!request || !suite || (period !== 'this-fy' && period !== 'previous-fy')) return;
    setInsightLoading(true);
    setInsightError(null);
    try {
      const answer = await intelligenceApi.askOwnerAi(token, businessId, {
        question:
          'Summarize the verified revenue changes, expense drivers, profitability, cash flow and financial risks for this selected period. Cite only the supplied business data and include evidence-based actions.',
        fy: financialYearForMonth(request.suite.from),
        from: request.suite.from,
        to: request.suite.to,
        language,
      });
      setInsights(answer);
    } catch (err) {
      setInsightError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to generate business insights.',
      );
    } finally {
      setInsightLoading(false);
    }
  };

  const comparisonAvailable =
    overview?.financialPeriodComparison.dataAvailability.selectedPeriodComplete &&
    overview.financialPeriodComparison.dataAvailability.comparisonPeriodComplete &&
    overview.financialPeriodComparison.dataAvailability.comparisonPeriodHasTransactions;
  const financialDataAvailable = overview?.dataAvailability.hasFinancialData ?? false;
  const charts = suite?.charts;
  const kpis = overview?.kpis;
  const metricCards = [
    {
      id: 'revenue',
      title: t('Total Revenue'),
      value: formatRupees(kpis?.totalRevenue),
      change: comparisonAvailable ? formatPercentage(overview?.financialPeriodComparison.revenue.percentageChange) : null,
      spark: charts?.monthlyRevenueTrend.map((item) => item.valuePaise) ?? [],
      kind: 'revenue',
      financial: true,
    },
    {
      id: 'expenses',
      title: t('Total Expenses'),
      value: formatRupees(kpis?.totalExpenses),
      change: comparisonAvailable ? formatPercentage(overview?.financialPeriodComparison.expenses.percentageChange) : null,
      spark: charts?.monthlyExpenseTrend.map((item) => item.valuePaise) ?? [],
      kind: 'expenses',
      financial: true,
    },
    {
      id: 'profit',
      title: t('Net Profit'),
      value: formatRupees(kpis?.netProfit),
      change: comparisonAvailable ? formatPercentage(overview?.financialPeriodComparison.netProfit.percentageChange) : null,
      spark: charts?.netProfitTrend.map((item) => item.valuePaise) ?? [],
      kind: 'profit',
      financial: true,
    },
    {
      id: 'margin',
      title: t('Profit Margin'),
      value: formatPercentage(kpis?.netProfitMarginPercent) ?? '—',
      change: comparisonAvailable
        ? formatMarginDifference(
            overview?.financialPeriodComparison.marginComparison.netProfitMarginPercent.current,
            overview?.financialPeriodComparison.marginComparison.netProfitMarginPercent.previous,
          )
        : null,
      spark: charts?.monthlyProfitabilityComparison.map((item) => item.marginPct) ?? [],
      kind: 'margin',
      financial: true,
    },
    {
      id: 'growth',
      title: t('Business Growth'),
      value: formatPercentage(kpis?.revenueGrowthPercent) ?? '—',
      change: null,
      hint: t('Revenue change vs previous period'),
      spark: charts?.revenueGrowthPct.map((item) => item.growthPct) ?? [],
      kind: 'growth',
      financial: true,
    },
    {
      id: 'cash',
      title: t('Net Cash Flow'),
      value: formatRupees(kpis?.netCashFlow),
      change: null,
      spark: charts?.cashInflowVsOutflow.map((item) => item.netPaise) ?? [],
      kind: 'cash',
      financial: true,
    },
    {
      id: 'projects',
      title: t('Active Projects'),
      value: String(kpis?.activeProjectsCount ?? '—'),
      change: null,
      spark: [],
      kind: 'projects',
      financial: false,
    },
    {
      id: 'risk',
      title: t('Financial Risk Score'),
      value: riskAssessment ? `${riskAssessment.score}/100` : '—',
      change: null,
      spark: [],
      kind: 'risk',
      financial: false,
    },
  ];

  const periodOptions: Array<{ value: PeriodKey; label: string }> = [
    { value: 'this-month', label: t('This Month') },
    { value: 'last-month', label: t('Last Month') },
    { value: 'this-quarter', label: t('This Quarter') },
    { value: 'this-fy', label: t('This Financial Year') },
    { value: 'previous-fy', label: t('Previous Financial Year') },
    { value: 'custom', label: t('Custom Date Range') },
  ];

  if (loading && !overview && !suite) return <SkeletonDashboard />;

  if (!request) {
    return (
      <section className="lbi-card owner-dashboard-error" role="status">
        <h3>{t('Select a valid custom date range')}</h3>
        <p className="lbi-muted">{t('The start month must be on or before the end month.')}</p>
      </section>
    );
  }

  if (error || !overview || !suite) {
    return (
      <div className="owner-dashboard">
        <section className="lbi-card owner-dashboard-header">
          <div className="owner-dashboard-heading">
            <span className="owner-dashboard-eyebrow">{t('Business intelligence overview')}</span>
            <h2>{businessName}</h2>
            <p className="lbi-muted">
              {business.categoryName} — {business.city}, {business.district}, {business.state}
            </p>
          </div>
        </section>
        <section className="lbi-card owner-dashboard-error" role="alert">
          <h3>{t('Business overview unavailable')}</h3>
          <p className="lbi-muted">{error ?? t('Unable to load business intelligence.')}</p>
          <button type="button" className="lbi-btn" onClick={() => setRefreshVersion((value) => value + 1)}>
            {t('Retry')}
          </button>
        </section>
      </div>
    );
  }

  const profitMonths = charts?.monthlyProfitabilityComparison ?? [];
  const riskTone =
    (riskAssessment?.score ?? 0) >= 75
      ? 'high'
      : (riskAssessment?.score ?? 0) >= 50
        ? 'moderate'
        : 'low';
  const riskScore = Math.max(0, Math.min(100, riskAssessment?.score ?? 0));
  const insightsPeriodSupported = period === 'this-fy' || period === 'previous-fy';

  return (
    <div className="owner-dashboard" data-testid="owner-overview-dashboard">
      <section className="lbi-card owner-dashboard-header">
        <div className="owner-dashboard-heading">
          <span className="owner-dashboard-eyebrow">{t('Business intelligence overview')}</span>
          <h2>{businessName}</h2>
          <p className="lbi-muted">
            {business.categoryName} — {business.city}, {business.district}, {business.state}
          </p>
          <div className="owner-business-status">
            <span className="lbi-badge">
              {t('Status')}: {t(business.status === 'DRAFT' ? 'Draft' : business.status === 'ACTIVE' ? 'Active' : business.status)}
            </span>
            <span className="lbi-badge">
              {t('Visibility')}: {t(business.visibilityTier === 'OWNER_PRIVATE' ? 'Owner private' : business.visibilityTier)}
            </span>
            {business.status === 'DRAFT' && (
              <button type="button" className="lbi-btn lbi-btn-secondary" onClick={onSubmitVerification}>
                {t('Submit for Verification')}
              </button>
            )}
          </div>
          {suite.provenance.syntheticDemoData && (
            <span className="lbi-badge">{t('Synthetic demo data source')}</span>
          )}
        </div>
        <div className="owner-dashboard-controls">
          {loading && <span className="owner-dashboard-loading" role="status">{t('Updating dashboard...')}</span>}
          <label className="lbi-field">
            <span>{t('Reporting period')}</span>
            <select
              aria-label={t('Reporting period')}
              value={period}
              onChange={(event) => setPeriod(event.target.value as PeriodKey)}
            >
              {periodOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="lbi-btn lbi-btn-secondary"
            onClick={() => setRefreshVersion((value) => value + 1)}
          >
            {t('Refresh dashboard')}
          </button>
        </div>
        {period === 'custom' && (
          <div className="owner-custom-range">
            <label className="lbi-field">
              <span>{t('Start month')}</span>
              <input aria-label={t('Start month')} type="month" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
            </label>
            <label className="lbi-field">
              <span>{t('End month')}</span>
              <input aria-label={t('End month')} type="month" value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
            </label>
          </div>
        )}
      </section>

      {!financialDataAvailable && (
        <section className="lbi-alert lbi-alert-warning owner-dashboard-notice" role="status">
          {t('No financial records found for this period. Financial cards and charts are hidden until posted records are available.')}
        </section>
      )}

      {suite.provenance.syntheticDemoData && (
        <section className="lbi-alert lbi-alert-warning owner-dashboard-notice" role="status">
          {t('This backend response is marked as synthetic demo data. Do not treat it as production financial data.')}
        </section>
      )}

      <section className="owner-kpi-grid" aria-label={t('Business overview metrics')}>
        {metricCards
          .filter((card) =>
            (card.id !== 'risk' || riskAssessment !== null) &&
            (!card.financial || financialDataAvailable),
          )
          .map((card) => {
            const positiveIsGood = card.id !== 'expenses' && card.id !== 'risk';
            const changeValue = card.change ? Number.parseFloat(card.change) : null;
            const isPositive = changeValue !== null && (positiveIsGood ? changeValue >= 0 : changeValue <= 0);
            return (
              <article className="lbi-card owner-kpi-card" key={card.id}>
                <div className="owner-kpi-topline">
                  <span className="owner-kpi-label">{card.title}</span>
                  <KpiIcon kind={card.kind} />
                </div>
                <strong className="owner-kpi-value">{card.value}</strong>
                {card.change && (
                  <span className={`owner-kpi-change ${isPositive ? 'is-positive' : 'is-negative'}`}>
                    {card.change} {t('vs')} {overview.financialPeriodComparison.comparisonPeriod}
                  </span>
                )}
                {'hint' in card && card.hint && (
                  <span className="owner-kpi-change">{card.hint}</span>
                )}
                {card.id === 'risk' && (
                  <span className={`owner-kpi-risk-label is-${riskTone}`}>
                    {t(riskAssessment?.riskCategory ?? suite.riskSummary.riskCategory)}
                  </span>
                )}
                <Sparkline values={card.spark} />
              </article>
            );
          })}
      </section>

      {financialDataAvailable && (
        <>
          <section className="owner-dashboard-chart-grid owner-dashboard-chart-row">
            <InteractiveBarChart
              title={t('Revenue vs Expenses')}
              subtitle={t('Monthly comparison in Indian rupees')}
              labels={profitMonths.map((month) => month.month)}
              series={[
                { name: t('Revenue'), values: profitMonths.map((month) => month.revenuePaise), color: 'var(--lbi-accent-primary)' },
                { name: t('Expenses'), values: profitMonths.map((month) => month.expensePaise), color: '#b5655d' },
              ]}
              valueFormatter={formatCompactInr}
            />
            <InteractiveDonutChart
              title={t('Expense Distribution')}
              subtitle={t('Share of posted operating spend')}
              slices={charts?.expenseCategoryDistribution.map((item, index) => ({
                label: t(item.category.replace(/_/g, ' ').toLowerCase()),
                value: item.totalPaise,
                color: EXPENSE_PALETTE[index % EXPENSE_PALETTE.length],
              })) ?? []}
            />
          </section>

          <section className="owner-dashboard-chart-grid">
            <InteractiveLineChart
              title={t('Profit and Loss Trend')}
              subtitle={t('Monthly net profit and loss')}
              labels={charts?.netProfitTrend.map((item) => item.month) ?? []}
              series={[{
                name: t('Net Profit'),
                values: charts?.netProfitTrend.map((item) => item.valuePaise) ?? [],
                color: (charts?.netProfitTrend.some((item) => item.valuePaise < 0)
                  ? 'var(--lbi-error)'
                  : 'var(--lbi-accent-primary)'),
              }]}
              smooth
            />
            <InteractiveBarChart
              title={t('Cash Flow')}
              subtitle={t('Realized inflow, outflow and net movement')}
              labels={charts?.cashInflowVsOutflow.map((item) => item.month) ?? []}
              series={[
                { name: t('Inflow'), values: charts?.cashInflowVsOutflow.map((item) => item.inflowPaise) ?? [], color: '#3a9b72' },
                { name: t('Outflow'), values: charts?.cashInflowVsOutflow.map((item) => item.outflowPaise) ?? [], color: '#b5655d' },
                { name: t('Net Cash Flow'), values: charts?.cashInflowVsOutflow.map((item) => item.netPaise) ?? [], color: 'var(--lbi-accent-primary)' },
              ]}
            />
            <RevenueGrowthArea
              title={t('Revenue Growth Trend')}
              labels={charts?.revenueGrowthPct.map((item) => item.month) ?? []}
              values={charts?.revenueGrowthPct.map((item) => item.growthPct) ?? []}
            />
          </section>
        </>
      )}

      <section className="owner-dashboard-chart-grid owner-dashboard-lower-grid">
        <article className="lbi-card owner-chart-card owner-project-card">
          <h3>{t('Project Performance')}</h3>
          <p className="lbi-muted">{t('Project budget utilization based on recorded actual costs')}</p>
          {charts?.projectBudgetVsActual.length ? (
            <div className="owner-project-list">
              {charts.projectBudgetVsActual.map((project) => {
                const utilization =
                  project.budgetPaise > 0
                    ? Math.min(100, Math.max(0, (project.actualPaise / project.budgetPaise) * 100))
                    : null;
                return (
                  <div className="owner-project-row" key={`${project.projectCode}-${project.name}`}>
                    <div className="owner-project-info">
                      <strong>{project.name}</strong>
                      <span className="lbi-muted">{project.projectCode} · {t(project.status)}</span>
                    </div>
                    <div className="owner-project-cost">
                      {formatCompactInr(project.actualPaise)} / {formatCompactInr(project.budgetPaise)}
                    </div>
                    {utilization !== null && (
                      <div
                        className="owner-project-progress"
                        role="progressbar"
                        aria-label={`${project.name} ${t('budget used')}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(utilization)}
                      >
                        <span
                          className={project.overBudget ? 'is-over-budget' : ''}
                          style={{ width: `${utilization}%` }}
                        />
                      </div>
                    )}
                    <span className={`owner-project-status ${project.overBudget ? 'is-over-budget' : ''}`}>
                      {project.overBudget ? t('Over budget') : project.delayed ? t('Delayed') : t('On track')}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="lbi-muted">{t('No project performance records are available for this period.')}</p>
          )}
          <p className="owner-backend-gap">{t('Project revenue and profit are not included in the current project analytics response.')}</p>
        </article>

        <article className="lbi-card owner-chart-card owner-risk-card">
          <h3>{t('Financial Risk')}</h3>
          {riskAssessment ? (
            <>
              <p className="lbi-muted">{t('Assessment period')}: {riskAssessment.financialYear}</p>
              <div className={`owner-risk-gauge is-${riskTone}`}>
                <svg viewBox="0 0 180 110" role="img" aria-label={`${t('Risk score')} ${riskScore} / 100`}>
                  <path d="M22 92 A68 68 0 0 1 158 92" fill="none" stroke="var(--lbi-border)" strokeWidth="13" strokeLinecap="round" />
                  <path
                    d="M22 92 A68 68 0 0 1 158 92"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="13"
                    strokeLinecap="round"
                    pathLength="100"
                    strokeDasharray={`${riskScore} 100`}
                  />
                  <text x="90" y="77" textAnchor="middle" className="owner-risk-number">{riskScore}</text>
                  <text x="90" y="98" textAnchor="middle" className="owner-risk-caption">/ 100</text>
                </svg>
                <strong>{t(riskAssessment.riskCategory)}</strong>
              </div>
              {!!riskAssessment.topThreeReasons.length && (
                <div className="owner-risk-evidence">
                  <h4>{t('Evidence and risk drivers')}</h4>
                  <ul>
                    {riskAssessment.topThreeReasons.map((reason) => (
                      <li key={reason.factorKey}>
                        <strong>{t(reason.label)}</strong>
                        <span>{reason.explanation}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!!riskAssessment.detectedRedFlags.length && (
                <div className="owner-risk-evidence">
                  <h4>{t('Detected red flags')}</h4>
                  <ul>
                    {riskAssessment.detectedRedFlags.map((flag) => (
                      <li key={flag.code}>
                        <strong>{t(flag.title)} · {t(flag.severity.toUpperCase())}</strong>
                        <span>{flag.detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!!riskAssessment.mitigationRecommendations.length && (
                <div className="owner-risk-evidence">
                  <h4>{t('Recommended actions')}</h4>
                  <ul>
                    {riskAssessment.mitigationRecommendations.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              )}
              {!!riskAssessment.missingDataSignals.length && (
                <p className="lbi-muted">{t('Risk assessment data limitations')}: {riskAssessment.missingDataSignals.join('; ')}</p>
              )}
            </>
          ) : (
            <p className="lbi-muted" role="status">{riskError ?? t('Risk assessment is unavailable for this period.')}</p>
          )}
        </article>
      </section>

      <section className="owner-dashboard-chart-grid owner-dashboard-insights-grid">
        <article className="lbi-card owner-chart-card">
          <div className="owner-section-heading">
            <div>
              <h3>{t('AI Business Insights')}</h3>
              <p className="lbi-muted">{t('Insights use verified business aggregates and available risk evidence.')}</p>
            </div>
            <button
              type="button"
              className="lbi-btn"
              onClick={() => void generateInsights()}
              disabled={insightLoading || !insightsPeriodSupported}
            >
              {insightLoading ? t('Analyzing...') : insights ? t('Refresh insights') : t('Generate insights')}
            </button>
          </div>
          {insightError && <p className="lbi-alert lbi-alert-error" role="alert">{insightError}</p>}
          {insights ? (
            <div className="owner-ai-answer">
              <span className="lbi-badge">
                {t('Provider')}: {insights.provider === 'deterministic_fallback' ? t('Deterministic fallback') : insights.provider}
                {insights.model ? ` · ${insights.model}` : ''}
              </span>
              <h4>{t('Verified data')}</h4>
              <ul>{insights.actualDataSummary.map((fact) => <li key={fact}>{fact}</li>)}</ul>
              <h4>{t('Analysis')}</h4>
              <p>{insights.aiInterpretation}</p>
              {insights.recommendedActions.length > 0 && (
                <>
                  <h4>{t('Recommended actions')}</h4>
                  <ul>{insights.recommendedActions.map((action) => <li key={action}>{action}</li>)}</ul>
                </>
              )}
              {insights.dataLimitations.length > 0 && (
                <p className="lbi-muted">{insights.dataLimitations.join(' · ')}</p>
              )}
            </div>
          ) : !insightError ? (
            <p className="lbi-muted">
              {insightsPeriodSupported
                ? t('Generate an insight report from the current period data.')
                : t('The backend currently labels AI findings only by financial year; use a financial-year filter for an accurately scoped report.')}
            </p>
          ) : null}
          {insights?.provider === 'deterministic_fallback' && (
            <p className="lbi-alert lbi-alert-warning" role="status">
              {t('AI provider is unavailable. Showing deterministic findings only.')}
            </p>
          )}
          <p className="owner-backend-gap">{t('The backend currently does not consume the selected language for generated insights.')}</p>
        </article>

        <article className="lbi-card owner-chart-card owner-activity-card">
          <h3>{t('Recent Activities')}</h3>
          <p className="lbi-muted">{t('Activity feed is unavailable because the current owner dashboard APIs do not expose recent business events.')}</p>
        </article>
      </section>
    </div>
  );
}
