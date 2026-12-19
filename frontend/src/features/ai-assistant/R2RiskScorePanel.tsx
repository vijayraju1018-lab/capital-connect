import { useState } from 'react';
import {
  masterAiApi,
  type R2RiskScoreDto,
  type R2RiskValidationDto,
} from '../../api/masterAiApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

export function R2RiskScorePanel({ token, businessId }: Props) {
  const [risk, setRisk] = useState<R2RiskScoreDto | null>(null);
  const [validation, setValidation] = useState<R2RiskValidationDto | null>(null);
  const [loadingRisk, setLoadingRisk] = useState(false);
  const [loadingVal, setLoadingVal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleComputeRisk = async () => {
    setError(null);
    setLoadingRisk(true);
    try {
      setRisk(await masterAiApi.getR2RiskScore(token, { businessId }));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to compute R2 risk score.');
    } finally {
      setLoadingRisk(false);
    }
  };

  const handleRunValidation = async () => {
    setError(null);
    setLoadingVal(true);
    try {
      setValidation(await masterAiApi.getR2RiskValidation(token));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to run validation benchmark.');
    } finally {
      setLoadingVal(false);
    }
  };

  return (
    <section className="lbi-card">
      <div className="lbi-status-row">
        <div>
          <h4>R2 Explainable Business Risk Engine & Validation</h4>
          <p className="lbi-muted">
            Deterministic 9-factor risk score (0–100) with top 3 contributing reasons, red flags,
            mitigations, and 100-business synthetic ROC-AUC validation.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="lbi-btn"
            disabled={loadingRisk}
            onClick={handleComputeRisk}
          >
            {loadingRisk ? 'Scoring...' : 'Compute R2 Risk Score'}
          </button>
          <button
            type="button"
            className="lbi-btn lbi-btn-secondary"
            disabled={loadingVal}
            onClick={handleRunValidation}
          >
            {loadingVal ? 'Validating...' : 'Run 100-Business ROC-AUC Validation'}
          </button>
        </div>
      </div>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {risk && (
        <div className="lbi-stack" style={{ marginTop: '1rem' }}>
          <div className="lbi-kpi-grid">
            <div className="lbi-kpi">
              <span>Risk Score (0–100)</span>
              <strong>{risk.score}</strong>
            </div>
            <div className="lbi-kpi">
              <span>Risk Category</span>
              <strong>{risk.riskCategory}</strong>
            </div>
            <div className="lbi-kpi">
              <span>Red Flags</span>
              <strong>{risk.detectedRedFlags.length}</strong>
            </div>
            <div className="lbi-kpi">
              <span>Model Version</span>
              <strong>{risk.methodology.modelVersion}</strong>
            </div>
          </div>

          <div>
            <h5>Top 3 Contributing Reasons</h5>
            <ol className="lbi-list">
              {risk.topThreeReasons.map((r) => (
                <li key={r.factorKey}>
                  <strong>{r.label}</strong> ({r.observedValue}) — +{r.weightedContribution} pts:{' '}
                  {r.explanation}
                </li>
              ))}
            </ol>
          </div>

          {risk.detectedRedFlags.length > 0 && (
            <div>
              <h5>Detected Red Flags</h5>
              <ul className="lbi-list">
                {risk.detectedRedFlags.map((f) => (
                  <li key={f.code}>
                    <span className="lbi-badge">{f.severity}</span> <strong>{f.title}</strong>:{' '}
                    {f.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h5>Mitigation Recommendations</h5>
            <ul className="lbi-list">
              {risk.mitigationRecommendations.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {validation && (
        <div className="lbi-stack" style={{ marginTop: '1rem' }}>
          <h5>
            {validation.datasetName} (Threshold ≥ {validation.decisionThreshold})
          </h5>
          <div className="lbi-kpi-grid">
            <div className="lbi-kpi">
              <span>ROC-AUC (Target ≥ {validation.rocAucTarget})</span>
              <strong>
                {validation.rocAuc} ({validation.meetsRocAucTarget ? 'PASS' : 'BELOW TARGET'})
              </strong>
            </div>
            <div className="lbi-kpi">
              <span>Precision</span>
              <strong>{(validation.precision * 100).toFixed(1)}%</strong>
            </div>
            <div className="lbi-kpi">
              <span>Recall</span>
              <strong>{(validation.recall * 100).toFixed(1)}%</strong>
            </div>
            <div className="lbi-kpi">
              <span>Confusion Matrix (TP/FP/TN/FN)</span>
              <strong>
                {validation.confusionMatrix.tp} / {validation.confusionMatrix.fp} /{' '}
                {validation.confusionMatrix.tn} / {validation.confusionMatrix.fn}
              </strong>
            </div>
          </div>
          <p className="lbi-muted">{validation.mlStatus}</p>
        </div>
      )}
    </section>
  );
}
