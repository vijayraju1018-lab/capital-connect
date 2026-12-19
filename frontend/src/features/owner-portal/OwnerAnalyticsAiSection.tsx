import { useCallback, useEffect, useState } from 'react';
import {
  formatInrFromPaise,
  ownerApi,
  type AiAnalysisResponse,
  type FinancialSummaryResponse,
  type OperationsAnalyticsResponse,
} from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';
import { OwnerDecisionIntelligencePanel } from '../ai-assistant/OwnerDecisionIntelligencePanel';

interface Props {
  token: string;
  businessId: string;
}

export function OwnerAnalyticsAiSection({ token, businessId }: Props) {
  const [fy, setFy] = useState('FY2026-27');
  const [summary, setSummary] = useState<FinancialSummaryResponse | null>(null);
  const [ops, setOps] = useState<OperationsAnalyticsResponse | null>(null);
  const [aiReport, setAiReport] = useState<AiAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fin, op] = await Promise.all([
        ownerApi.getFinancialSummary(token, businessId, fy),
        ownerApi.getOperationsAnalytics(token, businessId),
      ]);
      setSummary(fin);
      setOps(op);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [businessId, fy, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAi = async () => {
    setAiLoading(true);
    setError(null);
    try {
      setAiReport(await ownerApi.runAiAnalysis(token, businessId, fy));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to run AI analysis.');
    } finally {
      setAiLoading(false);
    }
  };

  const maxVal = Math.max(
    1,
    ...(summary?.months.flatMap((m) => [m.revenuePaise, m.cogsPaise + m.expensePaise]) ?? [1]),
  );

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <div className="lbi-status-row">
          <h3>Business Intelligence Analytics ({fy})</h3>
          <select aria-label="Financial Year" value={fy} onChange={(e) => setFy(e.target.value)}>
            <option value="FY2025-26">FY2025-26 (Apr 2025 – Mar 2026)</option>
            <option value="FY2026-27">FY2026-27 (Apr 2026 – Mar 2027)</option>
          </select>
        </div>

        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        )}

        {loading || !summary ? (
          <p className="lbi-muted">Loading database-backed analytics...</p>
        ) : (
          <>
            <div className="lbi-grid">
              <article className="lbi-card">
                <p className="lbi-muted">Revenue</p>
                <strong>{formatInrFromPaise(summary.totals.revenuePaise)}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Gross Profit</p>
                <strong>{formatInrFromPaise(summary.totals.grossProfitPaise)}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Net Profit</p>
                <strong>{formatInrFromPaise(summary.totals.netProfitPaise)}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Net Cash Flow</p>
                <strong>{formatInrFromPaise(summary.totals.netCashFlowPaise)}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Receivables</p>
                <strong>{formatInrFromPaise(summary.receivablesPaise)}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Payables</p>
                <strong>{formatInrFromPaise(summary.payablesPaise)}</strong>
              </article>
            </div>

            {summary.months.length === 0 ? (
              <p className="lbi-muted" style={{ marginTop: '1rem' }}>
                No monthly financial records exist for {fy}. Record transactions to generate charts.
              </p>
            ) : (
              <div style={{ marginTop: '1.25rem' }}>
                <h4>Monthly Revenue vs Costs (Persisted Records)</h4>
                <svg
                  role="img"
                  aria-label="Monthly revenue versus costs bar chart"
                  viewBox={`0 0 ${Math.max(360, summary.months.length * 90)} 180`}
                  style={{ width: '100%', maxHeight: 200 }}
                >
                  {summary.months.map((m, idx) => {
                    const x = idx * 85 + 20;
                    const revH = Math.round((m.revenuePaise / maxVal) * 120);
                    const costH = Math.round(((m.cogsPaise + m.expensePaise) / maxVal) * 120);
                    return (
                      <g key={m.month}>
                        <rect
                          x={x}
                          y={140 - revH}
                          width={24}
                          height={revH}
                          fill="var(--lbi-accent-primary)"
                        />
                        <rect
                          x={x + 28}
                          y={140 - costH}
                          width={24}
                          height={costH}
                          fill="var(--lbi-accent-soft)"
                        />
                        <text
                          x={x + 26}
                          y={162}
                          textAnchor="middle"
                          fontSize="11"
                          fill="var(--lbi-text-secondary)"
                        >
                          {m.month}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {ops && (
              <p className="lbi-muted" style={{ marginTop: '0.75rem' }}>
                Low-stock materials: <strong>{ops.lowStock.length}</strong> | Over-budget projects:{' '}
                <strong>{ops.projectVariance.filter((p) => p.overBudget).length}</strong> | Delayed
                milestones: <strong>{ops.delayedMilestones.length}</strong> | Production orders:{' '}
                <strong>{ops.production.total}</strong>
              </p>
            )}
          </>
        )}
      </section>

      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h3>AI Business Analyst</h3>
            <p className="lbi-muted">
              Uses only your authorized business aggregates. Falls back cleanly to deterministic
              analysis when no AI provider is configured.
            </p>
          </div>
          <button
            type="button"
            className="lbi-btn"
            onClick={() => void runAi()}
            disabled={aiLoading}
          >
            {aiLoading ? 'Analyzing...' : 'Run Business Analysis'}
          </button>
        </div>

        {aiReport && (
          <div style={{ marginTop: '1rem' }}>
            {aiReport.ai.available ? (
              <div className="lbi-alert lbi-alert-success">
                <strong>
                  AI Narrative ({aiReport.ai.provider} / {aiReport.ai.model}):
                </strong>
                <p>{aiReport.ai.narrative}</p>
              </div>
            ) : (
              <div className="lbi-alert lbi-alert-warning" role="status">
                <strong>AI Unavailable:</strong> {aiReport.ai.reason}
              </div>
            )}

            <h4>Deterministic Findings</h4>
            {aiReport.deterministic.facts.findings.length === 0 ? (
              <p className="lbi-muted">
                No risk alerts flagged for {aiReport.deterministic.facts.periodLabel}.
              </p>
            ) : (
              <ul>
                {aiReport.deterministic.facts.findings.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            )}

            {aiReport.deterministic.facts.dataGaps.length > 0 && (
              <>
                <h4>Data Gaps & Limitations</h4>
                <ul>
                  {aiReport.deterministic.facts.dataGaps.map((g, i) => (
                    <li key={i} className="lbi-muted">
                      {g}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="lbi-muted">{aiReport.disclaimer}</p>
          </div>
        )}
      </section>

      <OwnerDecisionIntelligencePanel
        token={token}
        businessId={businessId}
        financialYear={fy}
      />
    </div>
  );
}
