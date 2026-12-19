import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  documentsApi,
  type CentralDocumentRecord,
  type DocumentIntelligenceAnalysis,
} from '../../api/documentsApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

const DOC_TYPES = [
  'business_registration_certificate',
  'gst_certificate',
  'pan_card',
  'cin_certificate',
  'udyam_certificate',
  'owner_identity_proof',
  'address_proof',
  'supporting_document',
] as const;

export function DocumentIntelligenceSection({ token, businessId }: Props) {
  const [docs, setDocs] = useState<CentralDocumentRecord[]>([]);
  const [versions, setVersions] = useState<CentralDocumentRecord[]>([]);
  const [analysis, setAnalysis] = useState<DocumentIntelligenceAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [docType, setDocType] = useState<(typeof DOC_TYPES)[number]>('gst_certificate');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await documentsApi.list(token, `?businessId=${encodeURIComponent(businessId)}`);
      setDocs(res.items);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load documents.');
    } finally {
      setLoading(false);
    }
  }, [token, businessId]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Select a PDF or image file to upload.');
      return;
    }
    setError(null);
    setStatusMsg(null);
    try {
      const res = await documentsApi.upload(token, {
        businessId,
        scope: 'BUSINESS',
        documentType: docType,
        title: title.trim() || file.name,
        file,
      });
      setStatusMsg(
        `Uploaded "${res.document.title}" (v${res.document.version}, SHA-256 ${res.document.sha256Checksum.slice(0, 12)}…).`,
      );
      setTitle('');
      setFile(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Document upload failed.');
    }
  };

  const handleAnalyze = async (documentId: string) => {
    setError(null);
    setAnalyzingId(documentId);
    try {
      const res = await documentsApi.analyze(token, documentId);
      setAnalysis(res.analysis);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Document analysis failed.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleLoadVersions = async (documentId: string) => {
    setError(null);
    try {
      const res = await documentsApi.listVersions(token, documentId);
      setVersions(res.versions);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load version history.');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <h3>Secure Documents, Version History & AI Document Intelligence</h3>
        <p className="lbi-muted">
          Private SHA-256 verified storage with automated classification, GSTIN/PAN/CIN/INR
          extraction, completeness & duplicate checks, and mandatory human-review safeguards.
        </p>

        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="lbi-alert lbi-alert-success" role="status">
            {statusMsg}
          </div>
        )}

        <form onSubmit={handleUpload} className="lbi-form" style={{ marginTop: '0.75rem' }}>
          <div className="lbi-grid-3">
            <label className="lbi-field">
              <span>Document Category</span>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as (typeof DOC_TYPES)[number])}
              >
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="lbi-field">
              <span>Document Title</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="GST Registration Certificate"
              />
            </label>
            <label className="lbi-field">
              <span>File (PDF / PNG / JPG / WEBP)</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          <button type="submit" className="lbi-btn">
            Upload Private Document
          </button>
        </form>
      </section>

      <section className="lbi-card">
        <h4>Active Business Documents ({docs.length})</h4>
        {loading ? (
          <p className="lbi-muted">Loading documents...</p>
        ) : docs.length === 0 ? (
          <p className="lbi-muted">No documents uploaded yet.</p>
        ) : (
          <ul className="lbi-list">
            {docs.map((d) => (
              <li key={d.id} className="lbi-status-row">
                <div>
                  <strong>{d.title}</strong> ({d.documentType}) · v{d.version} ·{' '}
                  <span className="lbi-badge">{d.verificationStatus}</span> · SHA256:{' '}
                  <code>{d.sha256Checksum.slice(0, 12)}…</code>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="lbi-btn"
                    disabled={analyzingId === d.id}
                    onClick={() => void handleAnalyze(d.id)}
                  >
                    {analyzingId === d.id ? 'Analyzing...' : 'Analyze with AI'}
                  </button>
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void handleLoadVersions(d.id)}
                  >
                    Version History
                  </button>
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void documentsApi.downloadBlob(token, d.id, d.originalFileName)}
                  >
                    Download
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {versions.length > 0 && (
        <section className="lbi-card">
          <h4>Document Version History ({versions.length} versions)</h4>
          <ul className="lbi-list">
            {versions.map((v) => (
              <li key={v.id}>
                <strong>v{v.version}</strong> {v.isCurrentVersion && <span className="lbi-badge">CURRENT</span>} ·{' '}
                {v.originalFileName} · {v.changeSummary ?? 'Uploaded'} · SHA256:{' '}
                <code>{v.sha256Checksum.slice(0, 12)}…</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis && (
        <section className="lbi-card">
          <h4>AI Document Intelligence Result — {analysis.originalFileName}</h4>
          <div className="lbi-kpi-grid">
            <div className="lbi-kpi">
              <span>Classification</span>
              <strong>{analysis.classifiedCategory}</strong>
            </div>
            <div className="lbi-kpi">
              <span>Confidence</span>
              <strong>{(analysis.confidenceScore * 100).toFixed(0)}%</strong>
            </div>
            <div className="lbi-kpi">
              <span>Statutory Completeness</span>
              <strong>{analysis.completenessCheck.completenessPercent}%</strong>
            </div>
            <div className="lbi-kpi">
              <span>Human Review Required</span>
              <strong>{analysis.requiresHumanReview ? 'YES' : 'NO'}</strong>
            </div>
          </div>
          <p>{analysis.summary}</p>
          {analysis.entities.gstins.length > 0 && (
            <p className="lbi-muted">GSTIN: {analysis.entities.gstins.join(', ')}</p>
          )}
          {analysis.entities.cins.length > 0 && (
            <p className="lbi-muted">CIN: {analysis.entities.cins.join(', ')}</p>
          )}
          {analysis.duplicateCheck.duplicateDetected && (
            <div className="lbi-alert lbi-alert-warning" role="status">
              Duplicate SHA-256 document detected ({analysis.duplicateCheck.matchingDocumentIds.length} match).
            </div>
          )}
          {analysis.requiresHumanReview && (
            <div className="lbi-alert lbi-alert-warning" role="status">
              Human Review Gate: {analysis.humanReviewReasons.join(' | ')}
            </div>
          )}
          <p className="lbi-muted">{analysis.safeguards.note}</p>
        </section>
      )}
    </div>
  );
}
