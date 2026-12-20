import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  intelligenceApi,
  type OwnerAiAnswer,
  type OwnerIntelligenceSuiteData,
} from '../../api/intelligenceApi';
import { formatInrFromPaise } from '../../api/ownerApi';
import {
  CHART_PALETTE,
  formatCompactInr,
  InteractiveBarChart,
  InteractiveDonutChart,
  InteractiveLineChart,
} from '../../components/charts/InteractiveCharts';
import { ApiRequestError } from '../../types/auth';

const OWNER_GUIDED_QUESTIONS = [
  'How is my business performing?',
  'Why did my expenses increase?',
  'Which months had the lowest profitability?',
  'Is my cash flow improving?',
  'What are my biggest financial risks?',
  'How can I improve working capital?',
  'Which projects are exceeding their budgets?',
  'What is my current financial position?',
  'What should I improve before approaching investors?',
] as const;

type ChartGroup = 'all' | 'profitability' | 'balance' | 'operations';

export function OwnerIntelligenceGraphsSection({
  token,
  businessId,
}: {
  token: string;
  businessId: string;
}) {
  const [fy, setFy] = useState('ALL');
  const [fromMonth, setFromMonth] = useState('');
  const [toMonth, setToMonth] = useState('');
  const [group, setGroup] = useState<ChartGroup>('all');
  const [suite, setSuite] = useState<OwnerIntelligenceSuiteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<OwnerAiAnswer | null>(null);

  const loadSuite = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await intelligenceApi.getOwnerSuite(token, businessId, {
        fy,
        from: fromMonth || undefined,
        to: toMonth || undefined,
      });
      setSuite(data);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load two-year Business Owner analytics suite.',
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, fromMonth, fy, toMonth, token]);

  useEffect(() => {
    void loadSuite();
  }, [loadSuite]);

  const askAi = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setQuestion(clean);
    setAiLoading(true);
    setError(null);
    try {
      const res = await intelligenceApi.askOwnerAi(token, businessId, {
        question: clean,
        fy,
        from: fromMonth || undefined,
        to: toMonth || undefined,
      });
      setAiAnswer(res);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to run AI analysis.');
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
        <h3>Two-Year Business Intelligence Suite (17 Interactive Graphs)</h3>
        <p className="lbi-muted">Computing 24-month financial, operational, and risk analytics from MongoDB...</p>
      </section>
    );
  }

  if (!suite) {
    return (
      <section className="lbi-card">
        <h3>Two-Year Business Intelligence Suite</h3>
        {error ? (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        ) : (
          <p className="lbi-muted">Select a business to inspect two-year interactive graphs.</p>
        )}
      </section>
    );
  }

  const k = suite.kpis;
  const c = suite.charts;
  const months = c.monthlyRevenueTrend.map((m) => m.month);
  const showProfit = group === 'all' || group === 'profitability';
  const showBalance = group === 'all' || group === 'balance';
  const showOps = group === 'all' || group === 'operations';

  return (
    <div className="lbi-stack" data-testid="owner-intelligence-suite">
      {/* Header & Interactive Filters */}
      <section className="lbi-card">
        <div className="lbi-status-row" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0 }}>
              {suite.businessName} — Complete BI Dashboard &amp; 17 Interactive Graphs
            </h3>
            <p className="lbi-muted" style={{ margin: '0.25rem 0 0' }}>
              {suite.industry} | {suite.city}, {suite.state} | Verification:{' '}
              <strong>{suite.verificationStatus.toUpperCase()}</strong> | Window:{' '}
              <strong>{suite.provenance.periodLabel}</strong> ({suite.provenance.monthsIncluded}{' '}
              months)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {suite.provenance.syntheticDemoData && (
              <span className="lbi-badge">SYNTHETIC DEMO DATA (lbi_demo)</span>
            )}
            <span className="lbi-badge">
              R2 Risk: {suite.riskSummary.score}/100 ({suite.riskSummary.riskCategory})
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '0.75rem',
            flexWrap: 'wrap',
            alignItems: 'end',
            marginTop: '0.9rem',
          }}
        >
          <label className="lbi-field">
            <span>Financial Year</span>
            <select aria-label="Owner Suite Financial Year" value={fy} onChange={(e) => setFy(e.target.value)}>
              <option value="ALL">All 24 Months (Dec 2024 – Nov 2026)</option>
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
          <div className="lbi-tabs" role="tablist" aria-label="Owner Chart Groups">
            {(
              [
                ['all', 'All 17 Charts'],
                ['profitability', 'Profitability (7)'],
                ['balance', 'Cash & Balance (4)'],
                ['operations', 'Ops & Funding (6)'],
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
              setFy('ALL');
              setFromMonth('');
              setToMonth('');
            }}
          >
            Reset Filters
          </button>
        </div>

        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {error}
          </div>
        )}
      </section>

      {/* Complete Business Owner KPI Grid */}
      <section className="lbi-grid" aria-label="Business Owner KPIs">
        <article className="lbi-card">
          <p className="lbi-muted">Total Revenue</p>
          <strong>{formatInrFromPaise(k.totalRevenuePaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
            H2 vs H1 Growth: {k.revenueGrowthPct >= 0 ? '+' : ''}
            {k.revenueGrowthPct}%
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Total Expenses</p>
          <strong>{formatInrFromPaise(k.totalExpensePaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
            Pending Docs: {k.pendingDocumentsCount}
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Gross Profit</p>
          <strong>{formatInrFromPaise(k.grossProfitPaise)}</strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">EBITDA (Est.)</p>
          <strong>{formatInrFromPaise(k.ebitdaPaise)}</strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Net Profit &amp; Margin</p>
          <strong>{formatInrFromPaise(k.netProfitPaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>Net Margin: {k.netMarginPct}%</div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Net Cash Flow</p>
          <strong>{formatInrFromPaise(k.netCashFlowPaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
            In {formatCompactInr(k.cashInflowPaise)} / Out {formatCompactInr(k.cashOutflowPaise)}
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Working Capital</p>
          <strong>{formatInrFromPaise(k.workingCapitalPaise)}</strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Assets vs Liabilities</p>
          <strong>
            {formatCompactInr(k.totalAssetsPaise)} / {formatCompactInr(k.totalLiabilitiesPaise)}
          </strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>Debt/Asset: {k.debtToAssetPct}%</div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Receivables vs Payables</p>
          <strong>
            {formatCompactInr(k.receivablesPaise)} / {formatCompactInr(k.payablesPaise)}
          </strong>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Inventory Value</p>
          <strong>{formatInrFromPaise(k.inventoryValuePaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>Low-Stock Alerts: {k.lowStockItemsCount}</div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Funding &amp; Investor Interest</p>
          <strong>{formatInrFromPaise(k.fundingRequirementPaise)}</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
            {k.investorInterestsCount} EOI(s) | {k.activeDealsCount} Active Deal(s)
          </div>
        </article>
        <article className="lbi-card">
          <p className="lbi-muted">Projects &amp; Health Score</p>
          <strong>{k.financialHealthScore}/100 Health</strong>
          <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
            Active: {k.activeProjectsCount} | Over-Budget: {k.overBudgetProjectsCount} | Delayed:{' '}
            {k.delayedProjectsCount}
          </div>
        </article>
      </section>

      {/* Guided Business Owner AI Analyst */}
      <section className="lbi-card" data-testid="owner-guided-ai">
        <h3>Business Owner AI Analyst (Grounded in Verified DB Aggregates)</h3>
        <p className="lbi-muted">
          Click any question or ask your own. Actual ledger figures are always separated from AI
          interpretation.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
          {OWNER_GUIDED_QUESTIONS.map((q) => (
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
            placeholder="Ask about revenue, expenses, cash flow, working capital, projects, or investor readiness..."
            style={{ flex: 1, minWidth: 260 }}
          />
          <button type="submit" className="lbi-btn" disabled={aiLoading || question.trim().length < 3}>
            {aiLoading ? 'Analyzing...' : 'Ask AI Analyst'}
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
              <strong style={{ fontSize: '0.85rem' }}>Verified Actual Financial Data:</strong>
              <ul style={{ margin: '0.3rem 0 0.6rem' }}>
                {aiAnswer.actualDataSummary.map((fact) => (
                  <li key={fact} style={{ fontSize: '0.85rem' }}>
                    {fact}
                  </li>
                ))}
              </ul>
            </div>
            <div style={{ marginTop: '0.4rem' }}>
              <strong style={{ fontSize: '0.85rem' }}>AI Analytical Interpretation:</strong>
              <p style={{ margin: '0.25rem 0 0.5rem' }}>{aiAnswer.aiInterpretation}</p>
            </div>
            {aiAnswer.recommendedActions.length > 0 && (
              <div>
                <strong style={{ fontSize: '0.85rem' }}>Recommended Actions:</strong>
                <ul style={{ margin: '0.25rem 0' }}>
                  {aiAnswer.recommendedActions.map((act) => (
                    <li key={act} style={{ fontSize: '0.84rem' }}>
                      {act}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="lbi-muted" style={{ fontSize: '0.75rem', marginBottom: 0 }}>
              {aiAnswer.dataLimitations.join(' | ')}
            </p>
          </div>
        )}
      </section>

      {/* ALL 17 INTERACTIVE GRAPHS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: '1rem',
        }}
      >
        {showProfit && (
          <>
            <InteractiveLineChart
              title="1. Monthly Revenue Trend"
              subtitle="Posted double-entry operating revenue across selected window"
              labels={months}
              series={[{ name: 'Revenue', values: c.monthlyRevenueTrend.map((d) => d.valuePaise), color: CHART_PALETTE[0] }]}
            />
            <InteractiveLineChart
              title="2. Monthly Expense Trend"
              subtitle="All posted operating & material expenses"
              labels={months}
              series={[{ name: 'Expenses', values: c.monthlyExpenseTrend.map((d) => d.valuePaise), color: CHART_PALETTE[3] }]}
            />
            <InteractiveLineChart
              title="3. Gross Profit Trend"
              subtitle="Revenue minus direct raw materials / COGS"
              labels={months}
              series={[{ name: 'Gross Profit', values: c.grossProfitTrend.map((d) => d.valuePaise), color: CHART_PALETTE[1] }]}
            />
            <InteractiveLineChart
              title="4. Net Profit Trend"
              subtitle="Monthly net operating surplus / deficit"
              labels={months}
              series={[{ name: 'Net Profit', values: c.netProfitTrend.map((d) => d.valuePaise), color: CHART_PALETTE[5] }]}
            />
            <InteractiveLineChart
              title="5. EBITDA Trend"
              subtitle="Operating earnings before depreciation & financing proxy"
              labels={months}
              series={[{ name: 'EBITDA', values: c.ebitdaTrend.map((d) => d.valuePaise), color: CHART_PALETTE[4] }]}
            />
            <InteractiveBarChart
              title="10. Revenue Growth Percentage (MoM)"
              subtitle="Month-over-month percentage revenue growth"
              labels={c.revenueGrowthPct.map((d) => d.month)}
              series={[{ name: 'Growth %', values: c.revenueGrowthPct.map((d) => d.growthPct), color: CHART_PALETTE[0] }]}
              valueFormatter={(v) => `${v.toFixed(1)}%`}
            />
            <InteractiveBarChart
              title="12. Monthly Profitability Comparison"
              subtitle="Revenue vs Expense vs Net Profit side-by-side"
              labels={c.monthlyProfitabilityComparison.map((d) => d.month)}
              series={[
                { name: 'Revenue', values: c.monthlyProfitabilityComparison.map((d) => d.revenuePaise), color: CHART_PALETTE[0] },
                { name: 'Expense', values: c.monthlyProfitabilityComparison.map((d) => d.expensePaise), color: CHART_PALETTE[3] },
                { name: 'Net Profit', values: c.monthlyProfitabilityComparison.map((d) => d.netProfitPaise), color: CHART_PALETTE[1] },
              ]}
            />
          </>
        )}

        {showBalance && (
          <>
            <InteractiveBarChart
              title="6. Cash Inflow vs Cash Outflow"
              subtitle="Realized collections vs paid disbursements"
              labels={c.cashInflowVsOutflow.map((d) => d.month)}
              series={[
                { name: 'Cash Inflow', values: c.cashInflowVsOutflow.map((d) => d.inflowPaise), color: CHART_PALETTE[1] },
                { name: 'Cash Outflow', values: c.cashInflowVsOutflow.map((d) => d.outflowPaise), color: CHART_PALETTE[3] },
              ]}
            />
            <InteractiveLineChart
              title="7. Working Capital Trend"
              subtitle="Current assets (cash + receivables + inventory) minus payables"
              labels={c.workingCapitalTrend.map((d) => d.month)}
              series={[{ name: 'Working Capital', values: c.workingCapitalTrend.map((d) => d.workingCapitalPaise), color: CHART_PALETTE[2] }]}
            />
            <InteractiveBarChart
              title="8. Accounts Receivable vs Payable"
              subtitle="Monthly receivables vs unpaid/overdue vendor payables"
              labels={c.receivablesVsPayables.map((d) => d.month)}
              series={[
                { name: 'Receivables', values: c.receivablesVsPayables.map((d) => d.receivablesPaise), color: CHART_PALETTE[0] },
                { name: 'Payables', values: c.receivablesVsPayables.map((d) => d.payablesPaise), color: CHART_PALETTE[3] },
              ]}
            />
            <InteractiveLineChart
              title="9. Assets vs Liabilities"
              subtitle="Cumulative balance sheet trajectory"
              labels={c.assetsVsLiabilities.map((d) => d.month)}
              series={[
                { name: 'Total Assets', values: c.assetsVsLiabilities.map((d) => d.assetsPaise), color: CHART_PALETTE[1] },
                { name: 'Total Liabilities', values: c.assetsVsLiabilities.map((d) => d.liabilitiesPaise), color: CHART_PALETTE[3] },
              ]}
            />
          </>
        )}

        {showOps && (
          <>
            <InteractiveDonutChart
              title="11. Expense Category Distribution"
              subtitle="Share of operating spend across posted ledger categories"
              slices={c.expenseCategoryDistribution.map((e, i) => ({
                label: e.category,
                value: e.totalPaise,
                color: CHART_PALETTE[i % CHART_PALETTE.length],
              }))}
            />
            <InteractiveBarChart
              title="13. Inventory & Stock Value Breakdown"
              subtitle="Current stock valuation per active inventory item"
              labels={c.inventoryStockBreakdown.map((it) => it.itemCode)}
              series={[{ name: 'Stock Value', values: c.inventoryStockBreakdown.map((it) => it.valuePaise), color: CHART_PALETTE[5] }]}
            />
            <InteractiveBarChart
              title="14. Project Budget vs Actual Spending"
              subtitle="Comparing project budget against recorded work-order spend"
              labels={c.projectBudgetVsActual.map((p) => p.projectCode)}
              series={[
                { name: 'Budget', values: c.projectBudgetVsActual.map((p) => p.budgetPaise), color: CHART_PALETTE[0] },
                { name: 'Actual Spend', values: c.projectBudgetVsActual.map((p) => p.actualPaise), color: CHART_PALETTE[2] },
              ]}
            />
            <InteractiveBarChart
              title="15. Purchase Order Cost Trends"
              subtitle="Quarterly procurement cost vs paid vs outstanding payable"
              labels={c.purchaseOrderCostTrends.map((po) => `${po.poNumber} (${po.orderMonth})`)}
              series={[
                { name: 'PO Total', values: c.purchaseOrderCostTrends.map((po) => po.totalPaise), color: CHART_PALETTE[4] },
                { name: 'Paid', values: c.purchaseOrderCostTrends.map((po) => po.paidPaise), color: CHART_PALETTE[1] },
              ]}
            />
            <InteractiveBarChart
              title="16. Financial Year Comparison"
              subtitle="Revenue, Expense, EBITDA & Net Profit across Indian Financial Years"
              labels={c.financialYearComparison.map((f) => f.financialYear)}
              series={[
                { name: 'Revenue', values: c.financialYearComparison.map((f) => f.revenuePaise), color: CHART_PALETTE[0] },
                { name: 'EBITDA', values: c.financialYearComparison.map((f) => f.ebitdaPaise), color: CHART_PALETTE[4] },
                { name: 'Net Profit', values: c.financialYearComparison.map((f) => f.netProfitPaise), color: CHART_PALETTE[1] },
              ]}
            />
            <InteractiveBarChart
              title="17. Funding Requirement vs Investor Interest"
              subtitle="Capital ask compared against EOIs and active deal commitments"
              labels={c.fundingVsInvestorInterest.map((f) => f.label)}
              series={[{ name: 'Amount (INR)', values: c.fundingVsInvestorInterest.map((f) => f.amountPaise), color: CHART_PALETTE[2] }]}
            />
          </>
        )}
      </div>
    </div>
  );
}
