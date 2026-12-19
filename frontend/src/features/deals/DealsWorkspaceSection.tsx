import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  dealsApi,
  type DealNotificationRecord,
  type DealRecord,
} from '../../api/dealsApi';
import { formatInrFromPaise } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface DealsWorkspaceProps {
  token: string;
  portalRole: 'INVESTOR' | 'BUSINESS_OWNER';
  defaultBusinessId?: string;
  availableBusinesses?: Array<{ id: string; name: string }>;
}

export function DealsWorkspaceSection({
  token,
  portalRole,
  defaultBusinessId = '',
  availableBusinesses = [],
}: DealsWorkspaceProps) {
  const [deals, setDeals] = useState<DealRecord[]>([]);
  const [notifications, setNotifications] = useState<DealNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedDealId, setSelectedDealId] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New deal form state (3 dated milestones by default)
  const [businessId, setBusinessId] = useState(defaultBusinessId);
  const [title, setTitle] = useState('');
  const [instrumentType, setInstrumentType] = useState<
    'EQUITY' | 'REVENUE_SHARE' | 'CONVERTIBLE_NOTE' | 'TERM_DEBT'
  >('EQUITY');
  const [amountRupees, setAmountRupees] = useState('500000');
  const [ms1Title, setMs1Title] = useState('Statutory & Financial Due Diligence Sign-off');
  const [ms1Date, setMs1Date] = useState('2026-07-15');
  const [ms2Title, setMs2Title] = useState('Machinery Procurement & Installation');
  const [ms2Date, setMs2Date] = useState('2026-09-15');
  const [ms3Title, setMs3Title] = useState('Commercial Production & Revenue Audit');
  const [ms3Date, setMs3Date] = useState('2026-12-15');

  // Deal document version upload state
  const [docKey, setDocKey] = useState('sha_agreement');
  const [docTitle, setDocTitle] = useState('Shareholders Agreement');
  const [docSummary, setDocSummary] = useState('');
  const [docContent, setDocContent] = useState('');

  useEffect(() => {
    if (defaultBusinessId && !businessId) {
      setBusinessId(defaultBusinessId);
    }
  }, [defaultBusinessId, businessId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dealsRes, notifRes] = await Promise.all([
        dealsApi.listDeals(token),
        dealsApi.listNotifications(token),
      ]);
      setDeals(dealsRes.deals);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      if (dealsRes.deals.length > 0 && !selectedDealId) {
        setSelectedDealId(dealsRes.deals[0]!._id);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load deals workspace.');
    } finally {
      setLoading(false);
    }
  }, [token, selectedDealId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeDeal = deals.find((d) => d._id === selectedDealId) ?? deals[0] ?? null;

  const handleCreateDeal = async (e: FormEvent) => {
    e.preventDefault();
    if (!businessId) {
      setError('Select a verified business first.');
      return;
    }
    setError(null);
    setStatusMsg(null);
    const totalPaise = Math.max(100, Math.round(Number(amountRupees || 0) * 100));
    const t1 = Math.round(totalPaise * 0.3);
    const t2 = Math.round(totalPaise * 0.4);
    const t3 = totalPaise - t1 - t2;

    try {
      const res = await dealsApi.createDeal(token, {
        businessId,
        title: title.trim() || 'Growth Capital Investment Deal',
        instrumentType,
        investmentAmountPaise: totalPaise,
        milestones: [
          { title: ms1Title, dueDate: ms1Date, trancheAmountPaise: t1 },
          { title: ms2Title, dueDate: ms2Date, trancheAmountPaise: t2 },
          { title: ms3Title, dueDate: ms3Date, trancheAmountPaise: t3 },
        ],
      });
      setStatusMsg(`Deal ${res.deal.dealCode} created with 3 dated milestones.`);
      setTitle('');
      setSelectedDealId(res.deal._id);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to create deal.');
    }
  };

  const handleGenerateTermSheet = async () => {
    if (!activeDeal) return;
    setError(null);
    setStatusMsg(null);
    try {
      const res = await dealsApi.generateTermSheet(token, activeDeal._id);
      setStatusMsg(`Generated Term Sheet v${res.termSheet.version} (SHA-256 recorded).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to generate term sheet.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeDeal) return;
    setError(null);
    try {
      await dealsApi.downloadTermSheetPdf(token, activeDeal._id);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to download term sheet PDF.');
    }
  };

  const handleMilestoneUpdate = async (milestoneId: string, status: string) => {
    if (!activeDeal) return;
    setError(null);
    setStatusMsg(null);
    try {
      await dealsApi.updateMilestone(token, activeDeal._id, milestoneId, {
        status,
        evidenceNote: `Updated to ${status} via ${portalRole} workspace`,
      });
      setStatusMsg(`Milestone updated to ${status} and counterparty notified.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update milestone.');
    }
  };

  const handleUploadDocumentVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeDeal) return;
    setError(null);
    setStatusMsg(null);
    try {
      const res = await dealsApi.uploadDealDocument(token, activeDeal._id, {
        documentKey: docKey.trim() || 'deal_doc',
        documentType: 'SHA',
        title: docTitle.trim() || 'Deal Agreement',
        fileName: `${docKey.trim() || 'deal_doc'}.pdf`,
        contentText: docContent.trim() || `Document revision: ${docSummary}`,
        changeSummary: docSummary.trim() || 'Uploaded revised version',
      });
      setStatusMsg(`Uploaded ${res.document.title} v${res.document.version}.`);
      setDocSummary('');
      setDocContent('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to upload document version.');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h3>Deals, Term Sheets, Milestones & Document Versions (R3)</h3>
            <p className="lbi-muted">
              Track structured deals, versioned term sheets with PDF export, dated milestones,
              counterparty notifications, and full document version history.
            </p>
          </div>
          <span className="lbi-badge">
            Notifications: {unreadCount} unread ({notifications.length} total)
          </span>
        </div>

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

        {portalRole === 'INVESTOR' && (
          <form onSubmit={handleCreateDeal} className="lbi-form" style={{ marginTop: '1rem' }}>
            <h4>Create New Deal (Minimum 3 Dated Milestones)</h4>
            <div className="lbi-grid-2">
              <label className="lbi-field">
                <span>Verified Business</span>
                {availableBusinesses.length > 0 ? (
                  <select value={businessId} onChange={(e) => setBusinessId(e.target.value)} required>
                    <option value="">Select verified business</option>
                    {availableBusinesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={businessId}
                    onChange={(e) => setBusinessId(e.target.value)}
                    placeholder="Verified Business ObjectId"
                  />
                )}
              </label>
              <label className="lbi-field">
                <span>Deal Title</span>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Series Seed CNC Expansion Tranche"
                />
              </label>
              <label className="lbi-field">
                <span>Instrument</span>
                <select
                  value={instrumentType}
                  onChange={(e) =>
                    setInstrumentType(
                      e.target.value as 'EQUITY' | 'REVENUE_SHARE' | 'CONVERTIBLE_NOTE' | 'TERM_DEBT',
                    )
                  }
                >
                  <option value="EQUITY">Equity</option>
                  <option value="REVENUE_SHARE">Revenue Share</option>
                  <option value="CONVERTIBLE_NOTE">Convertible Note</option>
                  <option value="TERM_DEBT">Term Debt</option>
                </select>
              </label>
              <label className="lbi-field">
                <span>Proposed Amount (INR)</span>
                <input
                  type="number"
                  min={1000}
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                />
              </label>
            </div>

            <div className="lbi-grid-3">
              <label className="lbi-field">
                <span>Milestone 1 Title & Due Date</span>
                <input required value={ms1Title} onChange={(e) => setMs1Title(e.target.value)} />
                <input type="date" required value={ms1Date} onChange={(e) => setMs1Date(e.target.value)} />
              </label>
              <label className="lbi-field">
                <span>Milestone 2 Title & Due Date</span>
                <input required value={ms2Title} onChange={(e) => setMs2Title(e.target.value)} />
                <input type="date" required value={ms2Date} onChange={(e) => setMs2Date(e.target.value)} />
              </label>
              <label className="lbi-field">
                <span>Milestone 3 Title & Due Date</span>
                <input required value={ms3Title} onChange={(e) => setMs3Title(e.target.value)} />
                <input type="date" required value={ms3Date} onChange={(e) => setMs3Date(e.target.value)} />
              </label>
            </div>

            <button type="submit" className="lbi-btn">
              Create Deal with 3 Milestones
            </button>
          </form>
        )}
      </section>

      <section className="lbi-card">
        <h4>Active Deals ({deals.length})</h4>
        {loading ? (
          <p className="lbi-muted">Loading deals...</p>
        ) : deals.length === 0 ? (
          <p className="lbi-muted">No deals yet. Create a deal on a verified business to begin.</p>
        ) : (
          <>
            <div className="lbi-tabs" style={{ marginBottom: '1rem' }}>
              {deals.map((d) => (
                <button
                  key={d._id}
                  type="button"
                  className={`lbi-tab ${activeDeal?._id === d._id ? 'lbi-tab-active' : ''}`}
                  onClick={() => setSelectedDealId(d._id)}
                >
                  {d.dealCode} · {d.businessName} ({d.status})
                </button>
              ))}
            </div>

            {activeDeal && (
              <div className="lbi-stack">
                <div className="lbi-status-row">
                  <div>
                    <strong>{activeDeal.title}</strong> — {formatInrFromPaise(activeDeal.investmentAmountPaise)}{' '}
                    ({activeDeal.instrumentType})
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="lbi-btn" onClick={handleGenerateTermSheet}>
                      Generate Term Sheet (v{activeDeal.termSheets.length + 1})
                    </button>
                    {activeDeal.termSheets.length > 0 && (
                      <button type="button" className="lbi-btn lbi-btn-secondary" onClick={handleDownloadPdf}>
                        Download Term Sheet PDF
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <h5>Dated Milestones ({activeDeal.milestones.length})</h5>
                  <ul className="lbi-list">
                    {activeDeal.milestones.map((m) => (
                      <li key={m.milestoneId} className="lbi-status-row">
                        <div>
                          <strong>
                            #{m.sequence} {m.title}
                          </strong>{' '}
                          · Due: {m.dueDate.slice(0, 10)} · {formatInrFromPaise(m.trancheAmountPaise)} ·{' '}
                          <span className="lbi-badge">{m.status}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            className="lbi-btn lbi-btn-secondary"
                            onClick={() => handleMilestoneUpdate(m.milestoneId, 'IN_PROGRESS')}
                          >
                            In Progress
                          </button>
                          <button
                            type="button"
                            className="lbi-btn"
                            onClick={() => handleMilestoneUpdate(m.milestoneId, 'COMPLETED')}
                          >
                            Complete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h5>Document Version History ({activeDeal.documents.length} versions)</h5>
                  <ul className="lbi-list">
                    {[...activeDeal.documents]
                      .sort((a, b) => b.version - a.version)
                      .map((doc) => (
                        <li key={doc.documentId}>
                          <strong>
                            {doc.title} ({doc.documentKey}) — v{doc.version}
                          </strong>{' '}
                          {doc.isLatest && <span className="lbi-badge">LATEST</span>} · {doc.fileName} ·{' '}
                          {doc.changeSummary} · SHA256: <code>{doc.sha256Checksum.slice(0, 12)}…</code>
                        </li>
                      ))}
                  </ul>

                  <form onSubmit={handleUploadDocumentVersion} className="lbi-form" style={{ marginTop: '0.75rem' }}>
                    <div className="lbi-grid-3">
                      <label className="lbi-field">
                        <span>Document Key</span>
                        <input value={docKey} onChange={(e) => setDocKey(e.target.value)} required />
                      </label>
                      <label className="lbi-field">
                        <span>Title</span>
                        <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} required />
                      </label>
                      <label className="lbi-field">
                        <span>Change Summary</span>
                        <input
                          value={docSummary}
                          onChange={(e) => setDocSummary(e.target.value)}
                          placeholder="Added tranche audit clause"
                          required
                        />
                      </label>
                    </div>
                    <label className="lbi-field">
                      <span>Revision Notes / Excerpt</span>
                      <input
                        value={docContent}
                        onChange={(e) => setDocContent(e.target.value)}
                        placeholder="Key revision content for SHA-256 checksum"
                      />
                    </label>
                    <button type="submit" className="lbi-btn lbi-btn-secondary">
                      Upload New Document Version
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {notifications.length > 0 && (
        <section className="lbi-card">
          <h4>Recent Deal & Milestone Notifications</h4>
          <ul className="lbi-list">
            {notifications.slice(0, 10).map((n) => (
              <li key={n._id}>
                <strong>{n.title}</strong> ({n.eventType}) — {n.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
