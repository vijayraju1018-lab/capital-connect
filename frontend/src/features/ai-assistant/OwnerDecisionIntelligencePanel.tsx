import { useState } from 'react';
import {
  masterAiApi,
  type BusinessHealthDto,
  type MasterRiskAnalysisDto,
  type RiskSeverity,
} from '../../api/masterAiApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
  financialYear: string;
}

function severityAlertClass(severity: RiskSeverity | 'UNKNOWN'): string {
  if (severity === 'CRITICAL' || severity === 'HIGH') return 'lbi-alert lbi-alert-error';
  if (severity === 'MODERATE') return 'lbi-alert lbi-alert-warning';
  return 'lbi-alert lbi-alert-success';
}

export function OwnerDecisionIntelligencePanel({ token, businessId, financialYear }: Props) {
  const [health, setHealth] = useState<BusinessHealthDto | null>(null);
  const [risks, setRisks] = useState<MasterRiskAnalysisDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runDecisionIntelligence = async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, r] = await Promise.all([
        masterAiApi.computeBusinessHealth(token, businessId, financialYear),
        masterAiApi.runRiskAnalysis(token, businessId, financialYear),
      ]);
      setHealth(h);
      setRisks(r);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load Master AI Decision Intelligence.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="lbi-card" aria-label="Master AI Decision Intelligence">
      <div className="lbi-status-row">
        <div>
          <h3>Master AI Decision Intelligence &amp; Risk Engine ({financialYear})</h3>
          <p className="lbi-muted">
            Computes your 0–100 Business Health Score and 10-domain Risk Intelligence strictly from
            authorized persisted database records.
          </p>
        </div>
        <button
          type="button"
          className="lbi-btn"
          onClick={() => void runDecisionIntelligence()}
          disabled={loading}
        >
          {loading ? 'Evaluating Health & Risks...' : 'Run Decision Intelligence'}
        </button>
      </div>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      )}

      {health && (
        <div className="lbi-stack" style={{ marginTop: '1rem' }}>
          {health.status === 'INSUFFICIENT_DATA' ? (
            <div className="lbi-alert lbi-alert-warning" role="status">
              <strong>Insufficient Data for Business Health Score:</strong>{' '}
              {health.explainability.whatDetected}
              {health.missingDataWarnings.length > 0 && (
                <ul>
                  {health.missingDataWarnings.slice(0, 5).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="lbi-card">
              <div className="lbi-status-row">
                <div>
                  <h4>Business Health Score</h4>
                  <p className="lbi-muted">
                    Data coverage: {health.dataCoveragePercent}% | Band: {health.band}
                    {health.historicalComparison.hasPreviousSnapshot &&
                      health.historicalComparison.scoreDelta !== null && (
                        <>
                          {' '}
                          | Trend: {health.historicalComparison.trend} (
                          {health.historicalComparison.scoreDelta >= 0 ? '+' : ''}
                          {health.historicalComparison.scoreDelta} vs prior{' '}
                          {health.historicalComparison.previousScore}/100)
                        </>
                      )}
                  </p>
                </div>
                <strong style={{ fontSize: '1.5rem' }}>{health.overallScore} / 100</strong>
              </div>

              <div className="lbi-grid" style={{ marginTop: '0.75rem' }}>
                {health.componentScores.map((comp) => (
                  <article key={comp.key} className="lbi-card">
                    <p className="lbi-muted">{comp.label}</p>
                    <strong>
                      {comp.available && comp.score !== null
                        ? `${comp.score} / 100`
                        : 'Missing (Excluded)'}
                    </strong>
                    <p className="lbi-muted" style={{ fontSize: '0.85rem' }}>
                      {comp.observedMetric}
                    </p>
                  </article>
                ))}
              </div>

              <div
                className={
                  health.aiInterpretation.available
                    ? 'lbi-alert lbi-alert-success'
                    : 'lbi-alert lbi-alert-warning'
                }
                style={{ marginTop: '0.75rem' }}
              >
                <strong>
                  {health.aiInterpretation.available
                    ? `AI Explanation (${health.aiInterpretation.provider})`
                    : 'Deterministic Health Explanation (AI Fallback)'}
                  :
                </strong>{' '}
                {health.aiInterpretation.narrative}
              </div>

              {health.explainability.recommendedActions.length > 0 && (
                <div style={{ marginTop: '0.75rem' }}>
                  <h5>Recommended Actions</h5>
                  <ul>
                    {health.explainability.recommendedActions.map((act, i) => (
                      <li key={i}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {risks && (
        <div className="lbi-stack" style={{ marginTop: '1rem' }}>
          <div className={severityAlertClass(risks.overallSeverity)}>
            <strong>
              Overall Risk Profile:{' '}
              {risks.overallRiskScore !== null
                ? `${risks.overallRiskScore}/100 (${risks.overallSeverity})`
                : 'INSUFFICIENT_DATA'}
            </strong>{' '}
            — {risks.aiInterpretation.summary}
          </div>

          <div className="lbi-grid">
            {risks.risks.map((item) => (
              <article key={item.category} className="lbi-card">
                <div className="lbi-status-row">
                  <strong>{item.title}</strong>
                  <span className="lbi-muted">
                    {item.status === 'EVALUATED' && item.riskScore !== null
                      ? `${item.riskScore}/100 (${item.severity})`
                      : 'INSUFFICIENT_DATA'}
                  </span>
                </div>
                <p style={{ fontSize: '0.9rem', marginTop: '0.4rem' }}>
                  {item.explanation.whatDetected}
                </p>
                {item.evidence.length > 0 && (
                  <ul style={{ fontSize: '0.85rem' }}>
                    {item.evidence.slice(0, 2).map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                )}
                {item.suggestedMitigation[0] && (
                  <p className="lbi-muted" style={{ fontSize: '0.85rem' }}>
                    <strong>Mitigation:</strong> {item.suggestedMitigation[0]}
                  </p>
                )}
                <p className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                  Confidence: {item.confidenceLevel} | Sources: {item.sourceRecordIds.length}{' '}
                  record(s)
                </p>
              </article>
            ))}
          </div>

          <div className="lbi-card">
            <h5>Multi-Agent Coordination &amp; Evidence</h5>
            <ul>
              {risks.agentCoordination.map((ag) => (
                <li key={ag.agentId}>
                  <strong>{ag.agentName}</strong> [{ag.status}]: {ag.note}
                </li>
              ))}
            </ul>
            <p className="lbi-muted" style={{ fontSize: '0.85rem' }}>
              {risks.aiInterpretation.note} Source records referenced:{' '}
              {risks.sourceRecordIds.length}.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
