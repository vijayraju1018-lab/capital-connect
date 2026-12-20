import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  masterWorkspaceApi,
  type WorkspaceAnalysisType,
  type WorkspaceAnalyzeResponse,
  type WorkspaceHistoryReportItem,
} from '../../api/masterWorkspaceApi';
import { ApiRequestError } from '../../types/auth';
import { useI18n } from '../../app/I18nProvider';

export interface WorkspaceBusinessOption {
  id: string;
  label: string;
}

interface Props {
  token: string;
  portalRole: 'BUSINESS_OWNER' | 'INVESTOR';
  businesses: WorkspaceBusinessOption[];
  defaultBusinessId?: string;
}

const ANALYSIS_TYPES: Array<{ id: WorkspaceAnalysisType; label: string }> = [
  { id: 'COMPREHENSIVE', label: 'Comprehensive Multi-Agent (All Specialist Agents)' },
  { id: 'FINANCIAL_HEALTH', label: 'Financial Health & Anomalies' },
  { id: 'RISK_ASSESSMENT', label: 'Detailed Risk Assessment' },
  { id: 'DOCUMENT_INTELLIGENCE', label: 'Document Intelligence & Completeness' },
  { id: 'OPPORTUNITY_MATCHING', label: 'Opportunity Matching & Fit' },
  { id: 'MONTHLY_REPORT', label: 'Monthly Executive Report' },
];

const EXAMPLE_PROMPTS: Array<{ prompt: string; analysisType: WorkspaceAnalysisType }> = [
  { prompt: 'Analyze my business financial health', analysisType: 'FINANCIAL_HEALTH' },
  { prompt: 'Why did profits drop this quarter?', analysisType: 'COMPREHENSIVE' },
  { prompt: 'Which businesses match my risk profile?', analysisType: 'OPPORTUNITY_MATCHING' },
  { prompt: 'Generate an investment risk report for this business', analysisType: 'RISK_ASSESSMENT' },
  { prompt: 'Summarize uploaded business documents', analysisType: 'DOCUMENT_INTELLIGENCE' },
  { prompt: 'Detect financial anomalies and missing documents', analysisType: 'COMPREHENSIVE' },
  { prompt: 'Generate monthly owner executive report', analysisType: 'MONTHLY_REPORT' },
];

export function MasterAiWorkspaceSection({
  token,
  portalRole,
  businesses,
  defaultBusinessId,
}: Props) {
  const { language } = useI18n();
  const [selectedBusinessId, setSelectedBusinessId] = useState(
    defaultBusinessId ?? businesses[0]?.id ?? '',
  );
  const [analysisType, setAnalysisType] = useState<WorkspaceAnalysisType>('COMPREHENSIVE');
  const [question, setQuestion] = useState(
    portalRole === 'INVESTOR'
      ? 'Generate an investment risk report for this business'
      : 'Analyze my business financial health',
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<WorkspaceAnalyzeResponse | null>(null);
  const [history, setHistory] = useState<WorkspaceHistoryReportItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultBusinessId) {
      setSelectedBusinessId(defaultBusinessId);
    } else if (!selectedBusinessId && businesses[0]?.id) {
      setSelectedBusinessId(businesses[0].id);
    }
  }, [defaultBusinessId, businesses, selectedBusinessId]);

  const loadHistory = useCallback(async () => {
    try {
      const data = await masterWorkspaceApi.getHistory(token);
      setHistory(data.reports);
    } catch {
      // Non-fatal on initial load
    }
  }, [token]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runAnalysis = async (promptText: string, mode: WorkspaceAnalysisType) => {
    if (!promptText.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const response = await masterWorkspaceApi.analyze(token, {
        question: promptText.trim(),
        businessId: selectedBusinessId || undefined,
        analysisType: mode,
        language,
      });
      setResult(response);
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to complete multi-agent Master AI analysis.',
      );
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runAnalysis(question, analysisType);
  };

  return (
    <div className="lbi-stack" data-testid="master-ai-workspace-section">
      {/* Command Header */}
      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <span className="lbi-badge">UNIFIED MULTI-AGENT MASTER AI WORKSPACE</span>
            <h3 style={{ marginTop: '0.45rem', marginBottom: '0.2rem' }}>
              LBI Master AI Intelligence Orchestrator
            </h3>
            <p className="lbi-muted" style={{ margin: 0 }}>
              Coordinates Business, Investor, Financial, Risk, Document, Opportunity Matching &amp;
              Decision Intelligence agents using authorized database records — with conflict
              detection, evidence citations, and deterministic fallback transparency.
            </p>
          </div>
          <span className="lbi-badge">
            Portal: {portalRole === 'INVESTOR' ? 'Investor Intelligence' : 'Business Owner Intelligence'}
          </span>
        </div>

        {/* Configuration Form */}
        <form onSubmit={handleSubmit} className="lbi-form">
          <div className="lbi-form-grid" style={{ gap: '0.85rem' }}>
            <label className="lbi-field">
              <span>Business Context</span>
              <select
                value={selectedBusinessId}
                onChange={(e) => setSelectedBusinessId(e.target.value)}
              >
                <option value="">Auto-select / Portfolio Scope</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="lbi-field">
              <span>Analysis Type</span>
              <select
                value={analysisType}
                onChange={(e) => setAnalysisType(e.target.value as WorkspaceAnalysisType)}
              >
                {ANALYSIS_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="lbi-field">
            <span>Ask the Master AI Coordinator</span>
            <input
              type="text"
              minLength={3}
              maxLength={1000}
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about financial health, profit drivers, investment risk, documents, or matches..."
            />
          </label>

          {/* Example Prompts (All 7 Section-12 Prompts) */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {EXAMPLE_PROMPTS.map((item) => (
              <button
                key={item.prompt}
                type="button"
                className="lbi-tab"
                style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
                disabled={running}
                onClick={() => {
                  setQuestion(item.prompt);
                  setAnalysisType(item.analysisType);
                  void runAnalysis(item.prompt, item.analysisType);
                }}
              >
                {item.prompt}
              </button>
            ))}
          </div>

          <div className="lbi-status-row">
            <span className="lbi-muted" style={{ fontSize: '0.8rem' }}>
              All outputs strictly separate verified ledger/document facts from AI synthesis. Never
              guarantees investment returns or auto-approves compliance.
            </span>
            <button type="submit" className="lbi-btn" disabled={running}>
              {running ? 'Coordinating Specialist Agents...' : 'Run Multi-Agent Analysis'}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {/* Results View */}
      {result && (
        <>
          {/* Provider & Synthesis Summary */}
          <section className="lbi-card">
            <div className="lbi-status-row">
              <div>
                <h3 style={{ marginBottom: '0.2rem' }}>
                  AI Executive Synthesis {result.businessName ? `— ${result.businessName}` : ''}
                </h3>
                <p className="lbi-muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                  Question: &ldquo;{result.question}&rdquo; | FY: {result.financialYear} | Mode:{' '}
                  {result.analysisType}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span className="lbi-badge">
                  Provider: {result.provider}
                  {result.model ? ` (${result.model})` : ''}
                </span>
                {result.fallbackUsed && (
                  <span className="lbi-badge" style={{ borderColor: 'var(--lbi-warning)' }}>
                    Deterministic Fallback Active
                  </span>
                )}
              </div>
            </div>

            <p style={{ marginTop: '0.85rem', lineHeight: 1.55 }}>{result.aiInterpretation}</p>

            {/* Cross-Agent Conflict Detection Alert */}
            {result.conflictingFindings.length > 0 && (
              <div className="lbi-alert lbi-alert-warning" role="alert">
                <strong>Cross-Agent Conflict(s) Detected ({result.conflictingFindings.length}):</strong>
                <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.25rem' }}>
                  {result.conflictingFindings.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Specialist Agent Execution Trace */}
          <section className="lbi-card">
            <h3>Specialist Agent Execution Trace ({result.agentExecutionTrace.length} Agents)</h3>
            <div className="lbi-grid" style={{ marginTop: '0.75rem' }}>
              {result.agentExecutionTrace.map((trace) => (
                <article
                  key={`${trace.agentId}-${trace.agentName}`}
                  className="lbi-card"
                  style={{ padding: '0.9rem' }}
                >
                  <div className="lbi-status-row" style={{ gap: '0.4rem' }}>
                    <strong style={{ fontSize: '0.9rem' }}>{trace.agentName}</strong>
                    <span className="lbi-badge">{trace.status}</span>
                  </div>
                  <p className="lbi-muted" style={{ fontSize: '0.8rem', margin: '0.45rem 0' }}>
                    {trace.summary}
                  </p>
                  <div className="lbi-muted lbi-mono" style={{ fontSize: '0.75rem' }}>
                    Confidence: {Math.round(trace.confidence * 100)}% • {trace.durationMs}ms •{' '}
                    {trace.metricsCount} metrics
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Detailed Risk & Business Stability Breakdown */}
          {result.riskProfile && (
            <section className="lbi-card">
              <div className="lbi-status-row">
                <h3>Explainable Risk &amp; Stability Assessment</h3>
                <span className="lbi-badge">
                  Category: {result.riskProfile.riskCategory} ({result.riskProfile.overallRiskScore}
                  /100)
                </span>
              </div>

              <div className="lbi-grid" style={{ marginTop: '0.75rem' }}>
                <article className="lbi-card">
                  <p className="lbi-muted">Overall Risk Score</p>
                  <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                    {result.riskProfile.overallRiskScore} / 100
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Financial Risk</p>
                  <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                    {result.riskProfile.financialRiskScore} / 100
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Operational Risk</p>
                  <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                    {result.riskProfile.operationalRiskScore} / 100
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Documentation Risk</p>
                  <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                    {result.riskProfile.documentationRiskScore} / 100
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Business Stability Score</p>
                  <strong
                    className="lbi-kpi-value"
                    style={{ fontSize: '1.25rem', color: 'var(--lbi-success)' }}
                  >
                    {result.riskProfile.businessStabilityScore} / 100
                  </strong>
                </article>
              </div>

              <div className="lbi-grid" style={{ marginTop: '0.85rem' }}>
                <div>
                  <h4>Positive Indicators</h4>
                  {result.riskProfile.positiveIndicators.length === 0 ? (
                    <p className="lbi-muted">None recorded yet.</p>
                  ) : (
                    <ul>
                      {result.riskProfile.positiveIndicators.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4>Warning Indicators</h4>
                  {result.riskProfile.warningIndicators.length === 0 ? (
                    <p className="lbi-muted">No major risk warnings detected.</p>
                  ) : (
                    <ul>
                      {result.riskProfile.warningIndicators.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4>Suggested Due Diligence Actions</h4>
                  <ul>
                    {result.riskProfile.suggestedDueDiligenceActions.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* Calculated Metrics + Verified Facts + Next Actions */}
          <section className="lbi-card">
            <h3>Verified Facts, Calculated Metrics &amp; Next Actions</h3>

            {result.calculatedMetrics.length > 0 && (
              <div className="lbi-ai-metrics-grid" style={{ marginBottom: '1rem' }}>
                {result.calculatedMetrics.map((m, idx) => (
                  <div key={idx} className="lbi-ai-metric-card">
                    <span className="lbi-muted" style={{ fontSize: '0.74rem' }}>
                      {m.label}
                    </span>
                    <strong className="lbi-mono">{m.value}</strong>
                    <span className="lbi-muted" style={{ fontSize: '0.7rem' }}>
                      {m.source}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="lbi-grid">
              <div>
                <h4>Verified Agent Facts</h4>
                <ul>
                  {result.verifiedFacts.map((f, idx) => (
                    <li key={idx} style={{ fontSize: '0.88rem', marginBottom: '0.3rem' }}>
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Recommended Next Actions</h4>
                <ul>
                  {result.recommendedNextActions.map((a, idx) => (
                    <li key={idx} style={{ fontSize: '0.88rem', marginBottom: '0.3rem' }}>
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {result.evidenceReferences.length > 0 && (
              <p className="lbi-muted" style={{ fontSize: '0.78rem', marginTop: '0.75rem' }}>
                <strong>Database Evidence Sources:</strong>{' '}
                {result.evidenceReferences
                  .map((e) => `${e.collection} (${e.recordCount} recs via ${e.service})`)
                  .join(' • ')}
              </p>
            )}

            {result.limitations.length > 0 && (
              <div className="lbi-muted" style={{ fontSize: '0.78rem', marginTop: '0.5rem' }}>
                <strong>Limitations &amp; Transparency Notices:</strong>{' '}
                {result.limitations.join(' | ')}
              </div>
            )}
          </section>
        </>
      )}

      {/* Persisted Report History */}
      <section className="lbi-card">
        <h3>Persisted Master AI Report History ({history.length})</h3>
        {history.length === 0 ? (
          <p className="lbi-muted">
            Run an analysis above to persist your first multi-agent Master AI report to MongoDB.
          </p>
        ) : (
          <div className="lbi-table-wrap">
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Summary</th>
                  <th>Agents Coordinated</th>
                  <th>Provider</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.requestId}>
                    <td className="lbi-mono" style={{ fontSize: '0.8rem' }}>
                      {new Date(h.createdAt).toLocaleString()}
                    </td>
                    <td>{h.summaryPreview}</td>
                    <td>{h.selectedAgents.length} agent(s)</td>
                    <td>
                      <span className="lbi-badge">
                        {h.providerUsed}
                        {h.modelUsed ? ` (${h.modelUsed})` : ''}
                      </span>
                    </td>
                    <td className="lbi-mono">{h.durationMs}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
