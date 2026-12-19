import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatInrFromPaise, ownerApi, type InvestorInterestItem } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

export function OwnerInvestorSettingsSection({ token, businessId }: Props) {
  const [interests, setInterests] = useState<InvestorInterestItem[]>([]);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [tagline, setTagline] = useState('');
  const [subSector, setSubSector] = useState('FABRICATION');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await ownerApi.listInvestorInterests(token, businessId);
      setInterests(res.interests);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load investor enquiries.');
    }
  }, [businessId, token]);

  useEffect(() => {
    void load();
  }, [load]);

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
