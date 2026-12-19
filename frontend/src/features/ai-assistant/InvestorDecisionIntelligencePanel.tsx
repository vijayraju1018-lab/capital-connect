import { useState } from 'react';
import {
  masterAiApi,
  type InvestorComparisonDto,
  type InvestorResearchDossierDto,
} from '../../api/masterAiApi';
import { formatInrFromPaise } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface ResearchProps {
  token: string;
  businessId: string;
  financialYear?: string;
}

export function InvestorDecisionResearchPanel({
  token,
  businessId,
  financialYear = 'FY2026-27',
}: ResearchProps) {
  const [dossier, setDossier] = useState<InvestorResearchDossierDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runResearch = async () => {
    setLoading(true);
    setError(null);
    try {
      setDossier(await masterAiApi.runInvestorResearch(token, businessId, financialYear));
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to run Master AI Investor Decision Research.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="lbi-card" aria-label="Master AI Investor Decision Intelligence">
      <div className="lbi-status-row">
        <div>
          <h4>Master AI Investor Decision Research</h4>
          <p className="lbi-muted">
            Clearly separates verified factual disclosures, calculated risk/readiness metrics, and
            AI interpretations. Informational only — no buy/sell advice.
          </p>
        </div>
        <button
          type="button"
          className="lbi-btn"
          onClick={() => void runResearch()}
          disabled={loading}
        >
          {loading ? 'Generating Research...' : 'Run Decision Research'}
        </button>
      </div>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      )}

      {dossier && (
        <div className="lbi-stack" style={{ marginTop: '0.75rem' }}>
          <div className="lbi-grid">
            <article className="lbi-card">
              <p className="lbi-muted">Risk Band &amp; Score (Calculated)</p>
              <strong>
                {dossier.calculatedMetrics.riskBand} ({dossier.calculatedMetrics.riskScore}/100)
              </strong>
            </article>
            <article className="lbi-card">
              <p className="lbi-muted">Due Diligence Readiness</p>
              <strong>
                {dossier.calculatedMetrics.dueDiligenceReadiness.score}/100 (
                {dossier.calculatedMetrics.dueDiligenceReadiness.status})
              </strong>
            </article>
            <article className="lbi-card">
              <p className="lbi-muted">Growth Indicator (Disclosed History)</p>
              <strong>{dossier.calculatedMetrics.growthPotential.classification}</strong>
            </article>
          </div>

          <div
            className={
              dossier.aiInterpretation.available
                ? 'lbi-alert lbi-alert-success'
                : 'lbi-alert lbi-alert-warning'
            }
          >
            <strong>
              {dossier.aiInterpretation.available
                ? `AI Interpretation (${dossier.aiInterpretation.provider})`
                : 'Deterministic Disclosure Summary (AI Fallback)'}
              :
            </strong>{' '}
            {dossier.aiInterpretation.narrative}
          </div>

          <div className="lbi-grid">
            <article className="lbi-card">
              <h5>Factual Disclosures</h5>
              <ul>
                <li>Verification: {dossier.factualRecords.verificationStatus}</li>
                <li>
                  Disclosed Revenue:{' '}
                  {dossier.factualRecords.disclosedRevenuePaise !== null
                    ? formatInrFromPaise(dossier.factualRecords.disclosedRevenuePaise)
                    : 'Not disclosed'}
                </li>
                <li>
                  Disclosed Net Profit:{' '}
                  {dossier.factualRecords.disclosedNetProfitPaise !== null
                    ? formatInrFromPaise(dossier.factualRecords.disclosedNetProfitPaise)
                    : 'Not disclosed'}
                </li>
                <li>
                  Investor-Visible Documents: {dossier.factualRecords.investorVisibleDocumentsCount}
                </li>
              </ul>
            </article>

            <article className="lbi-card">
              <h5>Watchlist &amp; Due-Diligence Actions</h5>
              <p style={{ fontSize: '0.9rem' }}>
                {dossier.calculatedMetrics.watchlistChangeExplanation.explanation}
              </p>
              <ul>
                {dossier.explainability.recommendedDiligenceActions.map((a, idx) => (
                  <li key={idx}>{a}</li>
                ))}
              </ul>
            </article>
          </div>

          <p className="lbi-muted" style={{ fontSize: '0.85rem' }}>
            {dossier.disclaimer} | Source records: {dossier.sourceRecordIds.length}
          </p>
        </div>
      )}
    </section>
  );
}

interface CompareProps {
  token: string;
  businessIds: string[];
  financialYear?: string;
}

export function InvestorMasterComparePanel({
  token,
  businessIds,
  financialYear = 'FY2026-27',
}: CompareProps) {
  const [result, setResult] = useState<InvestorComparisonDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runCompare = async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await masterAiApi.compareBusinesses(token, businessIds, financialYear));
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to run Master AI business comparison.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="lbi-card" aria-label="Master AI Side-by-Side Business Comparison">
      <div className="lbi-status-row">
        <div>
          <h4>Master AI Decision Comparison</h4>
          <p className="lbi-muted">
            Compare risk bands, disclosed profitability, growth indicators, and due-diligence
            readiness across 2–5 verified businesses.
          </p>
        </div>
        <button
          type="button"
          className="lbi-btn"
          onClick={() => void runCompare()}
          disabled={loading || businessIds.length < 2}
        >
          {loading
            ? 'Comparing...'
            : `Run Decision Comparison (${businessIds.length} selected)`}
        </button>
      </div>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      )}

      {result && (
        <div className="lbi-stack" style={{ marginTop: '0.75rem' }}>
          <div className="lbi-alert lbi-alert-warning">
            <strong>Comparison Summary ({result.aiInterpretation.provider}):</strong>{' '}
            {result.aiInterpretation.summary}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Disclosed Revenue</th>
                  <th>Disclosed Profit</th>
                  <th>Risk Score</th>
                  <th>Growth Indicator</th>
                  <th>DD Readiness</th>
                </tr>
              </thead>
              <tbody>
                {result.comparisonMatrix.map((row) => (
                  <tr key={row.businessId}>
                    <td>
                      <strong>{row.businessName}</strong>
                      <div className="lbi-muted">{row.city}</div>
                    </td>
                    <td>
                      {row.disclosedRevenuePaise !== null
                        ? formatInrFromPaise(row.disclosedRevenuePaise)
                        : 'Not disclosed'}
                    </td>
                    <td>
                      {row.disclosedNetProfitPaise !== null
                        ? formatInrFromPaise(row.disclosedNetProfitPaise)
                        : 'Not disclosed'}
                    </td>
                    <td>
                      {row.riskScore}/100 ({row.riskBand})
                    </td>
                    <td>{row.growthClassification}</td>
                    <td>{row.dueDiligenceReadinessScore}/100</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lbi-muted" style={{ fontSize: '0.85rem' }}>
            {result.disclaimer}
          </p>
        </div>
      )}
    </section>
  );
}
