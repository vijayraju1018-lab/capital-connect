import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  formatInrFromPaise,
  ownerApi,
  type BusinessOpportunityItem,
  type InvestorInterestItem,
} from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

export function OwnerInvestorSettingsSection({ token, businessId }: Props) {
  const [interests, setInterests] = useState<InvestorInterestItem[]>([]);
  const [opportunities, setOpportunities] = useState<BusinessOpportunityItem[]>([]);
  const [oppTitle, setOppTitle] = useState('');
  const [oppSummary, setOppSummary] = useState('');
  const [oppPurpose, setOppPurpose] = useState('');
  const [oppTargetRupees, setOppTargetRupees] = useState('500000');
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [tagline, setTagline] = useState('');
  const [subSector, setSubSector] = useState('FABRICATION');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [intRes, oppRes] = await Promise.all([
        ownerApi.listInvestorInterests(token, businessId),
        ownerApi.listOpportunities(token, businessId).catch(() => ({ opportunities: [] })),
      ]);
      setInterests(intRes.interests);
      setOpportunities(oppRes.opportunities);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load investor enquiries.');
    }
  }, [businessId, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmitOpportunity = async (e: FormEvent) => {
    e.preventDefault();
    if (!oppTitle.trim() || !oppSummary.trim() || !oppPurpose.trim()) return;
    setError(null);
    setStatusMsg(null);
    try {
      await ownerApi.submitOpportunity(token, businessId, {
        title: oppTitle.trim(),
        summary: oppSummary.trim(),
        fundingPurpose: oppPurpose.trim(),
        targetAmountPaise: Math.max(0, Math.round(Number(oppTargetRupees || 0) * 100)),
        businessStage: 'GROWTH',
      });
      setOppTitle('');
      setOppSummary('');
      setOppPurpose('');
      setStatusMsg('Investment opportunity submitted for administrative approval.');
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit opportunity.');
    }
  };

  const handleEnableDisclosure = async () => {
    setError(null);
    setStatusMsg(null);
    try {
      await ownerApi.updateInvestorDisclosure(token, businessId, {
        profileDiscoverable: true,
        financialSummaryEnabled: true,
      });
      setStatusMsg('Investor profile & financial summary disclosure enabled.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update disclosure.');
    }
  };

  const handleDecision = async (interestId: string, decision: 'ACCEPTED' | 'DECLINED') => {
    setError(null);
    try {
      const note =
        (replyText[interestId] ?? '').trim() ||
        (decision === 'ACCEPTED'
          ? 'Accepted for due-diligence discussion.'
          : 'Declined at this stage.');
      await ownerApi.respondToInterest(token, businessId, interestId, decision, note);
      setStatusMsg(`Investor interest marked ${decision}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update interest status.');
    }
  };

  const handleReply = async (interestId: string) => {
    const body = (replyText[interestId] ?? '').trim();
    if (!body) return;
    setError(null);
    try {
      await ownerApi.replyToInterest(token, businessId, interestId, body);
      setReplyText((prev) => ({ ...prev, [interestId]: '' }));
      setStatusMsg('Response sent to investor enquiry thread.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to send response.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      if (tagline.trim()) {
        await ownerApi.updateBusinessProfile(token, businessId, { tagline: tagline.trim() });
      }
      await ownerApi.upsertIndustrialProfile(token, businessId, { subSector });
      setStatusMsg('Business and industrial profile settings updated.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update settings.');
    }
  };

  return (
    <div className="lbi-stack">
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

      <section className="lbi-card">
        <div className="lbi-status-row">
          <h3>Investment Opportunities & Investor Disclosures</h3>
          <button
            type="button"
            className="lbi-btn lbi-btn-secondary"
            onClick={() => void handleEnableDisclosure()}
          >
            Enable Investor Financial Disclosure
          </button>
        </div>
        <p className="lbi-muted">
          Submit informational investment opportunities for administrative review. No real-money
          securities execution or custody is enabled.
        </p>
        <form onSubmit={handleSubmitOpportunity} className="lbi-form">
          <label className="lbi-field">
            <span>Opportunity Title</span>
            <input
              required
              value={oppTitle}
              onChange={(e) => setOppTitle(e.target.value)}
              placeholder="e.g. CNC Hydraulic Machining Expansion"
            />
          </label>
          <label className="lbi-field">
            <span>Summary</span>
            <input
              required
              value={oppSummary}
              onChange={(e) => setOppSummary(e.target.value)}
              placeholder="Expansion plan and verified industrial demand"
            />
          </label>
          <div className="lbi-grid">
            <label className="lbi-field">
              <span>Funding Purpose</span>
              <input
                required
                value={oppPurpose}
                onChange={(e) => setOppPurpose(e.target.value)}
                placeholder="Machinery acquisition / working capital"
              />
            </label>
            <label className="lbi-field">
              <span>Indicative Target (INR)</span>
              <input
                type="number"
                min="0"
                required
                value={oppTargetRupees}
                onChange={(e) => setOppTargetRupees(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="lbi-btn">
            Submit Opportunity for Admin Approval
          </button>
        </form>
        {opportunities.length > 0 && (
          <ul style={{ marginTop: '1rem' }}>
            {opportunities.map((o) => (
              <li key={o._id}>
                <strong>{o.title}</strong> — {formatInrFromPaise(o.targetAmountPaise)}{' '}
                <span className="lbi-badge">{o.publicationStatus}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lbi-card">
        <h3>Investor Enquiries & Expressions of Interest</h3>
        <p className="lbi-muted">
          Communication and due-diligence coordination only. No securities issuance or money
          transfers are enabled on LBI.
        </p>

        {interests.length === 0 ? (
          <p className="lbi-muted">No investor enquiries received for this business yet.</p>
        ) : (
          <div className="lbi-stack">
            {interests.map((item) => (
              <article key={item.id} className="lbi-card">
                <p>
                  <span className="lbi-badge">{item.interestType}</span>{' '}
                  <span className="lbi-badge">{item.status}</span>
                  {item.proposedAmountPaise !== undefined && (
                    <span> — Indicative: {formatInrFromPaise(item.proposedAmountPaise)}</span>
                  )}
                </p>
                {item.note && <p className="lbi-muted">{item.note}</p>}
                <div className="lbi-status-row">
                  <input
                    aria-label={`Reply to enquiry ${item.id}`}
                    value={replyText[item.id] ?? ''}
                    onChange={(e) =>
                      setReplyText((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder="Write a response..."
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="lbi-btn"
                    onClick={() => void handleReply(item.id)}
                  >
                    Send Reply
                  </button>
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void handleDecision(item.id, 'ACCEPTED')}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void handleDecision(item.id, 'DECLINED')}
                  >
                    Decline
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="lbi-card">
        <h3>Business & Industrial Settings</h3>
        <form onSubmit={handleSaveSettings} className="lbi-form">
          <label className="lbi-field">
            <span>Public Business Tagline</span>
            <input
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Precision fabrication & industrial piping in Andhra Pradesh"
            />
          </label>
          <label className="lbi-field">
            <span>Industrial Sub-Sector</span>
            <select value={subSector} onChange={(e) => setSubSector(e.target.value)}>
              <option value="FABRICATION">Fabrication</option>
              <option value="MACHINING">Machining</option>
              <option value="FOUNDRY">Foundry</option>
              <option value="BOILER_PLANT">Boiler & Plant</option>
              <option value="PIPING">Piping</option>
              <option value="ASSEMBLY">Assembly</option>
              <option value="MAINTENANCE">Maintenance</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <button type="submit" className="lbi-btn">
            Save Settings
          </button>
        </form>
      </section>
    </div>
  );
}
