import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  intelligenceApi,
  type InvestorAiAnswer,
  type InvestorIntelligenceSuiteData,
} from '../../api/intelligenceApi';
import { formatInrFromPaise } from '../../api/ownerApi';
import {
  CHART_PALETTE,
  formatCompactInr,
  InteractiveBarChart,
  InteractiveDonutChart,
  InteractiveLineChart,
  InteractiveScatterChart,
} from '../../components/charts/InteractiveCharts';
import { ApiRequestError } from '../../types/auth';

const INVESTOR_GUIDED_QUESTIONS = [
  'Which businesses have the strongest revenue growth?',
  'Which businesses have declining profitability?',
  'Which businesses have high debt exposure?',
  'Which companies need additional due diligence?',
  'Compare the selected businesses across revenue, EBITDA, and risk.',
  'Explain risk scores and the top three risk factors.',
  'Which businesses have delayed projects?',
  'Which sectors have higher risk concentration?',
  'Summarize my watchlist.',
  'Summarize my deal pipeline.',
  'Explain financial trends using the actual graphs.',
] as const;

const RISK_COLORS: Record<string, string> = {
  LOW: '#22c55e',
  MODERATE: '#f59e0b',
  HIGH: '#f97316',
  CRITICAL: '#ef4444',
};

type InvestorChartGroup = 'all' | 'financials' | 'risk' | 'portfolio';

export function InvestorIntelligenceGraphsSection({ token }: { token: string }) {
  const [sector, setSector] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [riskCategory, setRiskCategory] = useState('ALL');
  const [fy, setFy] = useState('ALL');
  const [fromMonth, setFromMonth] = useState('');
  const [toMonth, setToMonth] = useState('');
  const [minFundingLakhs, setMinFundingLakhs] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [group, setGroup] = useState<InvestorChartGroup>('all');

  const [suite, setSuite] = useState<InvestorIntelligenceSuiteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<InvestorAiAnswer | null>(null);

  const loadSuite = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const minPaise = minFundingLakhs ? Math.round(Number(minFundingLakhs) * 100000 * 100) : undefined;
      const data = await intelligenceApi.getInvestorSuite(token, {
        sector,
        state: stateFilter,
        riskCategory,
        fy,
        from: fromMonth || undefined,
        to: toMonth || undefined,
        minFundingPaise: minPaise && Number.isFinite(minPaise) ? minPaise : undefined,
        businessIds: selectedIds.length > 0 ? selectedIds : undefined,
      });
      setSuite(data);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load Investor Intelligence & 20-Graph Suite.',
      );
    } finally {
      setLoading(false);
    }
  }, [fromMonth, fy, minFundingLakhs, riskCategory, sector, selectedIds, stateFilter, toMonth, token]);

  useEffect(() => {
    void loadSuite();
  }, [loadSuite]);

  const toggleBusinessSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev,
    );
  };

  const askAi = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setQuestion(clean);
    setAiLoading(true);
    setError(null);
    try {
      const res = await intelligenceApi.askInvestorAi(token, {
        question: clean,
        businessIds: selectedIds.length > 0 ? selectedIds : undefined,
        sector: sector !== 'ALL' ? sector : undefined,
        fy,
      });
      setAiAnswer(res);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to run Investor AI Analyst.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmitQuestion = async (e: FormEvent) => {
    e.preventDefault();
    await askAi(question);
  };

  if (loading && !suite) {
    return (
      <section className="lbi-card">
        <h3>Investor Intelligence Dashboard (20 Interactive Graphs)</h3>
        <p className="lbi-muted">Aggregating authorized two-year business disclosures, R2 risk scores, and deal pipeline...</p>
      </section>
    );
  }

  if (!suite) {
    return (
      <section className="lbi-card">
        <h3>Investor Intelligence Dashboard</h3>
        {error ? (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        ) : (
          <p className="lbi-muted">No authorized businesses available.</p>
        )}
      </section>
    );
  }

  const d = suite.dashboard;
  const c = suite.charts;
  const showFin = group === 'all' || group === 'financials';
  const showRisk = group === 'all' || group === 'risk';
  const showPort = group === 'all' || group === 'portfolio';

  return (
    <div className="lbi-stack" data-testid="investor-intelligence-suite">
      {/* Header & Interactive Filters */}
      <section className="lbi-card">
        <div className="lbi-status-row" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0 }}>
              {d.displayName} — Investor Intelligence &amp; 20 Interactive Graphs
            </h3>
            <p className="lbi-muted" style={{ margin: '0.25rem 0 0' }}>
              KYC: <strong>{d.kycStatus}</strong> | Type: <strong>{d.investorType}</strong> |
              Authorized Universe: <strong>{suite.provenance.authorizedBusinessesCount}</strong>{' '}
              approved businesses | Window: <strong>{suite.provenance.periodLabel}</strong>
            </p>
          </div>
          {suite.provenance.syntheticDemoData && (
            <span className="lbi-badge">SYNTHETIC DEMO DATA (lbi_demo)</span>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
            gap: '0.6rem',
            marginTop: '0.9rem',
          }}
        >
          <label className="lbi-field">
            <span>Sector</span>
            <select aria-label="Investor Sector Filter" value={sector} onChange={(e) => setSector(e.target.value)}>
              <option value="ALL">All Sectors</option>
              {suite.provenance.availableSectors.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="lbi-field">
            <span>Location (State)</span>
            <select aria-label="Investor State Filter" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
              <option value="ALL">All Locations</option>
              {suite.provenance.availableStates.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
          <label className="lbi-field">
            <span>Risk Category</span>
            <select aria-label="Investor Risk Filter" value={riskCategory} onChange={(e) => setRiskCategory(e.target.value)}>
              <option value="ALL">All Risk Bands</option>
              <option value="LOW">LOW</option>
              <option value="MODERATE">MODERATE</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
          </label>
          <label className="lbi-field">
            <span>Financial Year</span>
            <select aria-label="Investor FY Filter" value={fy} onChange={(e) => setFy(e.target.value)}>
              <option value="ALL">All 24 Months</option>
              <option value="FY2024-25">FY2024-25</option>
              <option value="FY2025-26">FY2025-26</option>
              <option value="FY2026-27">FY2026-27</option>
            </select>
          </label>
          <label className="lbi-field">
            <span>From Month</span>
            <input type="month" value={fromMonth} onChange={(e) => setFromMonth(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>To Month</span>
            <input type="month" value={toMonth} onChange={(e) => setToMonth(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Min Funding (₹ Lakhs)</span>
            <input
              type="number"
              min="0"
              placeholder="e.g. 50"
              value={minFundingLakhs}
              onChange={(e) => setMinFundingLakhs(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.75rem' }}>
          <div className="lbi-tabs" role="tablist" aria-label="Investor Chart Groups">
            {(
              [
                ['all', 'All 20 Charts'],
                ['financials', 'Financials (8)'],
                ['risk', 'Risk & Ranking (5)'],
                ['portfolio', 'Deals, Watchlist & Geo (7)'],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                className={`lbi-tab ${group === id ? 'lbi-tab-active' : ''}`}
                onClick={() => setGroup(id)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="lbi-btn lbi-btn-secondary"
            onClick={() => {
              setSector('ALL');
              setStateFilter('ALL');
              setRiskCategory('ALL');
              setFy('ALL');
              setFromMonth('');
              setToMonth('');
              setMinFundingLakhs('');
              setSelectedIds([]);
            }}
          >
            Reset Filters
          </button>
        </div>

        {/* Multi-Business Selector for Trends & Side-by-Side Comparison */}
        {suite.businesses.length > 0 && (
          <div style={{ marginTop: '0.75rem' }}>
            <span className="lbi-muted" style={{ fontSize: '0.8rem' }}>
              Select up to 5 businesses for 2-Year Trend &amp; Financial Comparison:
            </span>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
              {suite.businesses.map((b) => {
                const active = selectedIds.includes(b.businessId);
                return (
                  <button
                    key={b.businessId}
                    type="button"
                    className={`lbi-tab ${active ? 'lbi-tab-active' : ''}`}
                    style={{ fontSize: '0.78rem', padding: '0.25rem 0.55rem' }}
                    onClick={() => toggleBusinessSelection(b.businessId)}
                  >
                    {active ? '✓ ' : ''}
                    {b.businessName} ({b.riskCategory})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {error}
          </div>
        )}
      </section>

      {/* Investor Dashboard KPI Cards */}
      <section className="lbi-grid" aria-label="Investor Dashboard KPIs">
        <article className="lbi-card">
          <p className="lbi-muted">Indicative Budget Capacity</p>
          <strong>{formatInrFromPaise(d.indicativeBudgetPaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.72rem' }}>
            Self-declared capacity (non-custodial)
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Watchlist / Consideration</p>
          <strong>
            {d.watchlistCount} Watchlisted / {d.businessesUnderConsideration} Active
          </strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Interests &amp; Due Diligence</p>
          <strong>
            {d.interestsCount} EOI(s) / {d.dueDiligenceCount} DD Notes
          </strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Active Deals &amp; Term Sheets</p>
          <strong>
            {d.activeDealsCount} Active / {d.pendingTermSheetsCount} Pending TS
          </strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Deal Milestones</p>
          <strong>
            {d.completedMilestonesCount}/{d.totalMilestonesCount} Done
          </strong>
          <div className="lbi-muted" style={{ fontSize: '0.76rem' }}>
            Delayed: {d.delayedMilestonesCount}
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Risk Exposure &amp; Alerts</p>
          <strong>Avg Risk {d.averagePortfolioRiskScore}/100</strong>
          <div className="lbi-muted" style={{ fontSize: '0.76rem' }}>
            Unread Notifications: {d.unreadNotificationsCount}
          </div>
        </article>
      </section>

      {/* Guided Investor AI Analyst */}
      <section className="lbi-card" data-testid="investor-guided-ai">
        <h3>Investor AI Analyst (Grounded in Authorized Business &amp; Portfolio Analytics)</h3>
        <p className="lbi-muted">
          Ask portfolio, risk, comparison, or deal-pipeline questions. All numbers come directly
          from verified backend MongoDB aggregations.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
          {INVESTOR_GUIDED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="lbi-btn lbi-btn-secondary"
              style={{ fontSize: '0.8rem', padding: '0.35rem 0.65rem' }}
              disabled={aiLoading}
              onClick={() => void askAi(q)}
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmitQuestion} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about growth leaders, risk factors, debt exposure, watchlist, or deal pipeline..."
            style={{ flex: 1, minWidth: 260 }}
          />
          <button type="submit" className="lbi-btn" disabled={aiLoading || question.trim().length < 3}>
            {aiLoading ? 'Analyzing...' : 'Ask Investor AI'}
          </button>
        </form>

        {aiAnswer && (
          <div
            style={{
              marginTop: '0.9rem',
              padding: '0.9rem',
              border: '1px solid var(--lbi-border)',
              borderRadius: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <strong>Q: {aiAnswer.question}</strong>
              <span className="lbi-badge">
                Provider: {aiAnswer.provider}
                {aiAnswer.model ? ` (${aiAnswer.model})` : ''} | {aiAnswer.reportingPeriod}
              </span>
            </div>
            <div style={{ marginTop: '0.6rem' }}>
              <strong style={{ fontSize: '0.85rem' }}>Verified Backend Metrics:</strong>
              <ul style={{ margin: '0.3rem 0 0.6rem' }}>
                {aiAnswer.actualDataSummary.map((fact) => (
                  <li key={fact} style={{ fontSize: '0.85rem' }}>
                    {fact}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <strong style={{ fontSize: '0.85rem' }}>AI Analytical Explanation:</strong>
              <p style={{ margin: '0.25rem 0 0.5rem' }}>{aiAnswer.aiInterpretation}</p>
            </div>
            <p className="lbi-muted" style={{ fontSize: '0.75rem', marginBottom: 0 }}>
              Analyzed ({aiAnswer.businessesAnalyzed.length}): {aiAnswer.businessesAnalyzed.slice(0, 6).join(', ')}
              {aiAnswer.businessesAnalyzed.length > 6 ? '…' : ''} | {aiAnswer.dataLimitations.join(' ')}
            </p>
          </div>
        )}
      </section>

      {/* ALL 20 INTERACTIVE INVESTOR GRAPHS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: '1rem',
        }}
      >
        {showFin && (
          <>
            <InteractiveLineChart
              title="1. Two-Year Revenue Trends (Selected Businesses)"
              subtitle="24-month monthly operating revenue across selected authorized businesses"
              labels={c.twoYearRevenueTrends.months}
              series={c.twoYearRevenueTrends.series.map((s, idx) => ({
                name: s.businessName.split(' ').slice(0, 2).join(' '),
                values: s.valuesPaise,
                color: CHART_PALETTE[idx % CHART_PALETTE.length],
              }))}
            />
            <InteractiveBarChart
              title="2. Business Revenue Comparison"
              subtitle="Cumulative authorized operating revenue by business"
              labels={c.businessRevenueComparison.map((b) => b.businessName)}
              series={[{ name: 'Revenue', values: c.businessRevenueComparison.map((b) => b.revenuePaise), color: CHART_PALETTE[0] }]}
            />
            <InteractiveBarChart
              title="3. Profitability Comparison (Net Profit)"
              subtitle="Net operating surplus across filtered approved businesses"
              labels={c.profitabilityComparison.map((b) => b.businessName)}
              series={[{ name: 'Net Profit', values: c.profitabilityComparison.map((b) => b.netProfitPaise), color: CHART_PALETTE[1] }]}
            />
            <InteractiveBarChart
              title="4. EBITDA Comparison"
              subtitle="Operating EBITDA across approved businesses"
              labels={c.ebitdaComparison.map((b) => b.businessName)}
              series={[{ name: 'EBITDA', values: c.ebitdaComparison.map((b) => b.ebitdaPaise), color: CHART_PALETTE[4] }]}
            />
            <InteractiveBarChart
              title="5. Cash-Flow Analysis"
              subtitle="Cash inflow vs outflow vs net cash flow per business"
              labels={c.cashFlowAnalysis.map((b) => b.businessName)}
              series={[
                { name: 'Inflow', values: c.cashFlowAnalysis.map((b) => b.inflowPaise), color: CHART_PALETTE[1] },
                { name: 'Outflow', values: c.cashFlowAnalysis.map((b) => b.outflowPaise), color: CHART_PALETTE[3] },
              ]}
            />
            <InteractiveBarChart
              title="6. Debt & Leverage Comparison (Debt-to-Asset %)"
              subtitle="Total liabilities as percentage of total assets"
              labels={c.debtAndLeverageComparison.map((b) => b.businessName)}
              series={[{ name: 'Debt/Asset %', values: c.debtAndLeverageComparison.map((b) => b.debtToAssetPct), color: CHART_PALETTE[3] }]}
              valueFormatter={(v) => `${v.toFixed(1)}%`}
            />
            <InteractiveBarChart
              title="7. Working-Capital Comparison"
              subtitle="Current net working capital across approved businesses"
              labels={c.workingCapitalComparison.map((b) => b.businessName)}
              series={[{ name: 'Working Capital', values: c.workingCapitalComparison.map((b) => b.workingCapitalPaise), color: CHART_PALETTE[2] }]}
            />
            <InteractiveBarChart
              title="20. Selected-Business Financial Comparison"
              subtitle="Revenue vs EBITDA vs Net Profit for selected comparison set"
              labels={c.selectedBusinessComparison.map((b) => b.businessName)}
              series={[
                { name: 'Revenue', values: c.selectedBusinessComparison.map((b) => b.revenuePaise), color: CHART_PALETTE[0] },
                { name: 'EBITDA', values: c.selectedBusinessComparison.map((b) => b.ebitdaPaise), color: CHART_PALETTE[4] },
                { name: 'Net Profit', values: c.selectedBusinessComparison.map((b) => b.netProfitPaise), color: CHART_PALETTE[1] },
              ]}
            />
          </>
        )}

        {showRisk && (
          <>
            <InteractiveDonutChart
              title="8. Risk-Score Distribution"
              subtitle="Authorized businesses grouped by R2 risk band"
              slices={c.riskScoreDistribution.map((r) => ({
                label: r.category,
                value: r.count,
                color: RISK_COLORS[r.category] ?? CHART_PALETTE[0],
              }))}
              valueFormatter={(v) => `${Math.round(v)} biz`}
            />
            <InteractiveBarChart
              title="9. Sector-Wise Risk Analysis"
              subtitle="Average R2 risk score (0–100, lower is safer) per sector"
              labels={c.sectorWiseRiskAnalysis.map((s) => s.sector)}
              series={[{ name: 'Avg Risk Score', values: c.sectorWiseRiskAnalysis.map((s) => s.avgRiskScore), color: CHART_PALETTE[2] }]}
              valueFormatter={(v) => `${v.toFixed(1)}/100`}
            />
            <InteractiveBarChart
              title="10. Financial Health Comparison"
              subtitle="Composite health score (100 - R2 risk score)"
              labels={c.financialHealthComparison.map((b) => b.businessName)}
              series={[{ name: 'Health Score', values: c.financialHealthComparison.map((b) => b.healthScore), color: CHART_PALETTE[1] }]}
              valueFormatter={(v) => `${Math.round(v)}/100`}
            />
            <InteractiveBarChart
              title="11. Business Growth Ranking (H2 vs H1 %)"
              subtitle="Ranked by half-over-half operating revenue growth"
              labels={c.businessGrowthRanking.map((b) => `#${b.rank} ${b.businessName}`)}
              series={[{ name: 'Growth %', values: c.businessGrowthRanking.map((b) => b.growthPct), color: CHART_PALETTE[0] }]}
              valueFormatter={(v) => `${v.toFixed(1)}%`}
            />
            <InteractiveScatterChart
              title="19. Risk vs Revenue-Growth Comparison"
              subtitle="Lower-right (low risk, high growth) highlights strongest risk-adjusted profiles"
              xLabel="R2 Risk Score (0–100, lower = safer)"
              yLabel="Revenue Growth %"
              points={c.riskVsRevenueGrowth.map((p) => ({
                id: p.businessId,
                label: p.businessName,
                subtitle: p.sector,
                x: p.riskScore,
                y: p.growthPct,
                color: RISK_COLORS[p.riskCategory] ?? CHART_PALETTE[0],
                extra: `Rev ${formatCompactInr(p.revenuePaise)}`,
              }))}
            />
          </>
        )}

        {showPort && (
          <>
            <InteractiveBarChart
              title="12. Funding Requirement vs Investor Interest"
              subtitle="Target capital ask vs submitted non-binding EOI amounts"
              labels={c.fundingVsInvestorInterest.map((b) => b.businessName)}
              series={[
                { name: 'Funding Ask', values: c.fundingVsInvestorInterest.map((b) => b.fundingRequirementPaise), color: CHART_PALETTE[0] },
                { name: 'Investor Interest', values: c.fundingVsInvestorInterest.map((b) => b.investorInterestPaise), color: CHART_PALETTE[1] },
              ]}
            />
            <InteractiveBarChart
              title="13. Deal Pipeline by Lifecycle Stage"
              subtitle="Your authorized deals grouped by current stage"
              labels={c.dealPipelineByStage.map((s) => s.stage)}
              series={[{ name: 'Deal Value', values: c.dealPipelineByStage.map((s) => s.totalAmountPaise), color: CHART_PALETTE[4] }]}
            />
            <InteractiveBarChart
              title="14. Deal Milestone Completion (%)"
              subtitle="Percentage of dated milestones completed/verified per deal"
              labels={c.dealMilestoneCompletion.map((dm) => `${dm.dealCode}`)}
              series={[{ name: 'Completion %', values: c.dealMilestoneCompletion.map((dm) => dm.completionPct), color: CHART_PALETTE[1] }]}
              valueFormatter={(v) => `${v.toFixed(0)}%`}
            />
            <InteractiveBarChart
              title="15. Delayed & Pending Milestone Tranches"
              subtitle="Unfinished milestone tranche amounts requiring monitoring"
              labels={c.delayedMilestoneAnalysis.slice(0, 8).map((m) => `${m.dealCode} (${m.dueDate})`)}
              series={[
                {
                  name: 'Tranche Exposure',
                  values: c.delayedMilestoneAnalysis.slice(0, 8).map((m) => m.trancheAmountPaise),
                  color: CHART_PALETTE[2],
                },
              ]}
            />
            <InteractiveBarChart
              title="16. Investor Watchlist Analytics"
              subtitle="Revenue & Funding ask of businesses in your personal watchlist"
              labels={c.watchlistAnalytics.map((w) => w.businessName)}
              series={[
                { name: '2Y Revenue', values: c.watchlistAnalytics.map((w) => w.revenuePaise), color: CHART_PALETTE[0] },
                { name: 'Funding Ask', values: c.watchlistAnalytics.map((w) => w.fundingRequirementPaise), color: CHART_PALETTE[5] },
              ]}
            />
            <InteractiveDonutChart
              title="17. Sector Exposure (Funding Target)"
              subtitle="Capital demand distribution by industry sector"
              slices={c.sectorExposure.map((s, idx) => ({
                label: s.sector,
                value: s.fundingTargetPaise,
                color: CHART_PALETTE[idx % CHART_PALETTE.length],
              }))}
            />
            <InteractiveBarChart
              title="18. Business Location Distribution"
              subtitle="Authorized businesses by city & state"
              labels={c.locationDistribution.map((l) => `${l.city}, ${l.state}`)}
              series={[{ name: 'Businesses', values: c.locationDistribution.map((l) => l.count), color: CHART_PALETTE[5] }]}
              valueFormatter={(v) => `${Math.round(v)} biz`}
            />
          </>
        )}
      </div>

      {/* Selected Business Side-by-Side Detail & Top-3 Risk Factors Table */}
      {c.selectedBusinessComparison.length > 0 && (
        <section className="lbi-card">
          <h4>Selected Businesses — Financial &amp; Explainable R2 Risk Comparison</h4>
          <div style={{ overflowX: 'auto' }}>
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Sector / City</th>
                  <th>2Y Revenue</th>
                  <th>EBITDA</th>
                  <th>Growth</th>
                  <th>Debt/Asset</th>
                  <th>R2 Risk</th>
                  <th>Top Risk Drivers</th>
                </tr>
              </thead>
              <tbody>
                {c.selectedBusinessComparison.map((row) => (
                  <tr key={row.businessId}>
                    <td><strong>{row.businessName}</strong></td>
                    <td>{row.sector} ({row.city})</td>
                    <td>{formatCompactInr(row.revenuePaise)}</td>
                    <td>{formatCompactInr(row.ebitdaPaise)}</td>
                    <td>{row.growthPct >= 0 ? '+' : ''}{row.growthPct}%</td>
                    <td>{row.debtToAssetPct}%</td>
                    <td>
                      <span className="lbi-badge">
                        {row.riskScore}/100 ({row.riskCategory})
                      </span>
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>
                      {row.topThreeReasons.map((r) => r.factor).join('; ') || 'Balanced indicators'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
