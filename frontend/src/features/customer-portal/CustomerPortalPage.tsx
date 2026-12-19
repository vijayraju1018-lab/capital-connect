import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  customerPublicApi,
  type CustomerEnquiryItem,
  type CustomerProfileBundle,
  type DirectoryBusinessCard,
  type SupportTicketSummary,
} from '../../api/customerPublicApi';
import { useAuth } from '../../app/AuthProvider';
import { MasterAIAssistantDrawer } from '../ai-assistant/MasterAIAssistantDrawer';

type CustomerTab = 'discover' | 'saved' | 'enquiries' | 'profile' | 'support';

export function CustomerPortalPage() {
  const { user, accessToken } = useAuth();
  const token = accessToken ?? '';

  const [tab, setTab] = useState<CustomerTab>('discover');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [directory, setDirectory] = useState<DirectoryBusinessCard[]>([]);

  const [bundle, setBundle] = useState<CustomerProfileBundle | null>(null);
  const [enquiries, setEnquiries] = useState<CustomerEnquiryItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);

  const [enquiryBizId, setEnquiryBizId] = useState('');
  const [enquiryType, setEnquiryType] = useState('GENERAL_ENQUIRY');
  const [enquirySubject, setEnquirySubject] = useState('');
  const [enquiryMessage, setEnquiryMessage] = useState('');
  const [replyDraft, setReplyDraft] = useState('');

  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');

  const [phone, setPhone] = useState('');
  const [preferredCity, setPreferredCity] = useState('');

  const loadDirectory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (city.trim()) params.set('city', city.trim());
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await customerPublicApi.searchDirectory(params.toString());
      setDirectory(res.businesses);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load directory');
    }
  }, [query, city, verifiedOnly]);

  const loadProfile = useCallback(async () => {
    if (!token) return;
    try {
      const res = await customerPublicApi.getCustomerProfile(token);
      setBundle(res);
      setPhone(res.profile.phone);
      setPreferredCity(res.profile.preferredCity);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load customer profile');
    }
  }, [token]);

  const loadEnquiries = useCallback(async () => {
    if (!token) return;
    try {
      const res = await customerPublicApi.listCustomerEnquiries(token);
      setEnquiries(res.enquiries);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load enquiries');
    }
  }, [token]);

  const loadTickets = useCallback(async () => {
    if (!token) return;
    try {
      const res = await customerPublicApi.listSupportTickets(token);
      setTickets(res.tickets);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load support tickets');
    }
  }, [token]);

  useEffect(() => {
    void loadDirectory();
    void loadProfile();
  }, [loadDirectory, loadProfile]);

  useEffect(() => {
    if (tab === 'enquiries') void loadEnquiries();
    if (tab === 'support') void loadTickets();
  }, [tab, loadEnquiries, loadTickets]);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    await loadDirectory();
    if (token && query.trim()) {
      await customerPublicApi
        .recordSearch(token, { query: query.trim(), city: city.trim() || undefined })
        .catch(() => undefined);
      await loadProfile();
    }
  };

  const handleSave = async (businessId: string) => {
    if (!token) return;
    try {
      await customerPublicApi.saveBusiness(token, businessId);
      setFeedback('Business saved to your list.');
      await loadProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save business');
    }
  };

  const handleUnsave = async (businessId: string) => {
    if (!token) return;
    try {
      await customerPublicApi.unsaveBusiness(token, businessId);
      setFeedback('Business removed from saved list.');
      await loadProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove business');
    }
  };

  const handleSendEnquiry = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !enquiryBizId) return;
    try {
      await customerPublicApi.submitCustomerEnquiry(token, {
        businessId: enquiryBizId,
        enquiryType,
        subject: enquirySubject,
        message: enquiryMessage,
      });
      setEnquirySubject('');
      setEnquiryMessage('');
      setFeedback('Enquiry sent to the business owner.');
      await loadEnquiries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit enquiry');
    }
  };

  const handleReplyEnquiry = async (enquiryId: string) => {
    if (!token || !replyDraft.trim()) return;
    try {
      await customerPublicApi.replyCustomerEnquiry(token, enquiryId, replyDraft);
      setReplyDraft('');
      setFeedback('Reply sent.');
      await loadEnquiries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply failed');
    }
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      await customerPublicApi.createSupportTicket(token, {
        category: 'OTHER',
        subject: ticketSubject,
        description: ticketDesc,
        priority: 'MEDIUM',
      });
      setTicketSubject('');
      setTicketDesc('');
      setFeedback('Support ticket submitted.');
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create support ticket');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      await customerPublicApi.updateCustomerProfile(token, { phone, preferredCity });
      setFeedback('Customer profile updated.');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h2 style={{ margin: 0 }}>Customer Portal</h2>
            <p className="lbi-muted" style={{ margin: '0.25rem 0 0' }}>
              Signed in as <strong>{user?.fullName}</strong> ({user?.email}) —{' '}
              <span className="lbi-badge">{user?.role}</span>
            </p>
          </div>
          <Link to="/directory" className="lbi-btn lbi-btn-secondary">
            Public Directory
          </Link>
        </div>

        <div className="lbi-tabs" style={{ marginTop: '1rem' }}>
          {(
            [
              ['discover', 'Discover Businesses'],
              ['saved', 'Saved & Recent Searches'],
              ['enquiries', 'My Enquiries & Appointments'],
              ['profile', 'Notifications & Profile'],
              ['support', 'Support Tickets'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`lbi-btn ${tab === id ? '' : 'lbi-btn-secondary'}`}
              onClick={() => {
                setError(null);
                setFeedback(null);
                setTab(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {feedback && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {feedback}
        </div>
      )}
      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {tab === 'discover' && (
        <section className="lbi-card">
          <h3>Local Business Discovery</h3>
          <form onSubmit={handleSearch} className="lbi-form" style={{ marginBottom: '1rem' }}>
            <div className="lbi-grid">
              <label className="lbi-field">
                <span>Search Name / Service</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Machining, Fabrication..."
                />
              </label>
              <label className="lbi-field">
                <span>City</span>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Visakhapatnam"
                />
              </label>
            </div>
            <div className="lbi-status-row">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <input
                  type="checkbox"
                  checked={verifiedOnly}
                  onChange={(e) => setVerifiedOnly(e.target.checked)}
                />
                <span>Verified only</span>
              </label>
              <button type="submit" className="lbi-btn">
                Search
              </button>
            </div>
          </form>

          {directory.length === 0 ? (
            <p className="lbi-muted">No published businesses found.</p>
          ) : (
            <div className="lbi-grid">
              {directory.map((b) => (
                <article key={b.businessId} className="lbi-kpi-box">
                  <div className="lbi-status-row">
                    <h4 style={{ margin: 0 }}>{b.displayName}</h4>
                    {b.isVerified && <span className="lbi-badge">Verified</span>}
                  </div>
                  <p className="lbi-muted">
                    {b.categoryName} — {b.city}, {b.district}
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <Link to={`/b/${b.slug}`} className="lbi-btn">
                      Open Website
                    </Link>
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => void handleSave(b.businessId)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => {
                        setEnquiryBizId(b.businessId);
                        setTab('enquiries');
                      }}
                    >
                      Enquire
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'saved' && (
        <div className="lbi-grid">
          <section className="lbi-card">
            <h3>Saved Businesses</h3>
            {!bundle || bundle.savedBusinesses.length === 0 ? (
              <p className="lbi-muted">No saved businesses yet.</p>
            ) : (
              <ul>
                {bundle.savedBusinesses.map((s) => (
                  <li key={s.businessId} style={{ marginBottom: '0.5rem' }}>
                    <Link to={`/b/${s.slug}`} className="lbi-nav-link">
                      {s.displayName}
                    </Link>{' '}
                    ({s.city}){' '}
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => void handleUnsave(s.businessId)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="lbi-card">
            <h3>Recent Searches</h3>
            {!bundle || bundle.recentSearches.length === 0 ? (
              <p className="lbi-muted">No recent searches recorded.</p>
            ) : (
              <ul>
                {bundle.recentSearches.map((rs, idx) => (
                  <li key={idx}>
                    <strong>{rs.query}</strong> {rs.city ? `in ${rs.city}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'enquiries' && (
        <section className="lbi-card">
          <h3>My Enquiries &amp; Appointment Requests</h3>
          {enquiryBizId && (
            <form
              onSubmit={handleSendEnquiry}
              className="lbi-form"
              style={{ marginBottom: '1rem' }}
            >
              <label className="lbi-field">
                <span>Type</span>
                <select value={enquiryType} onChange={(e) => setEnquiryType(e.target.value)}>
                  <option value="GENERAL_ENQUIRY">General Enquiry</option>
                  <option value="APPOINTMENT_REQUEST">Appointment Request</option>
                  <option value="QUOTE_REQUEST">Quote Request</option>
                </select>
              </label>
              <label className="lbi-field">
                <span>Subject</span>
                <input
                  required
                  value={enquirySubject}
                  onChange={(e) => setEnquirySubject(e.target.value)}
                />
              </label>
              <label className="lbi-field">
                <span>Message</span>
                <textarea
                  required
                  rows={3}
                  value={enquiryMessage}
                  onChange={(e) => setEnquiryMessage(e.target.value)}
                />
              </label>
              <button type="submit" className="lbi-btn">
                Send Enquiry
              </button>
            </form>
          )}

          {enquiries.length === 0 ? (
            <p className="lbi-muted">No enquiries submitted yet.</p>
          ) : (
            enquiries.map((eq) => (
              <article key={eq._id} className="lbi-kpi-box" style={{ marginBottom: '0.75rem' }}>
                <div className="lbi-status-row">
                  <strong>
                    {eq.enquiryCode}: {eq.subject}
                  </strong>
                  <span className="lbi-badge">{eq.status}</span>
                </div>
                <ul>
                  {eq.messages.map((m, idx) => (
                    <li key={idx}>
                      <strong>{m.senderRole}:</strong> {m.body}
                    </li>
                  ))}
                </ul>
                <div className="lbi-status-row">
                  <input
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Write a follow-up message..."
                  />
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void handleReplyEnquiry(eq._id)}
                  >
                    Reply
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      )}

      {tab === 'profile' && (
        <div className="lbi-grid">
          <section className="lbi-card">
            <h3>Customer Profile</h3>
            <form onSubmit={handleSaveProfile} className="lbi-form">
              <label className="lbi-field">
                <span>Phone</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="lbi-field">
                <span>Preferred City</span>
                <input value={preferredCity} onChange={(e) => setPreferredCity(e.target.value)} />
              </label>
              <button type="submit" className="lbi-btn">
                Save Profile
              </button>
            </form>
          </section>
          <section className="lbi-card">
            <h3>Notifications</h3>
            {!bundle || bundle.notifications.length === 0 ? (
              <p className="lbi-muted">No notifications yet.</p>
            ) : (
              <ul>
                {bundle.notifications.map((n) => (
                  <li key={n.id}>
                    <strong>{n.title}:</strong> {n.message}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'support' && (
        <section className="lbi-card">
          <h3>Customer Support Tickets</h3>
          <form onSubmit={handleCreateTicket} className="lbi-form" style={{ marginBottom: '1rem' }}>
            <label className="lbi-field">
              <span>Subject</span>
              <input
                required
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
              />
            </label>
            <label className="lbi-field">
              <span>Description</span>
              <textarea
                required
                rows={3}
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
              />
            </label>
            <button type="submit" className="lbi-btn">
              Submit Support Ticket
            </button>
          </form>
          {tickets.length === 0 ? (
            <p className="lbi-muted">No support tickets yet.</p>
          ) : (
            <ul>
              {tickets.map((t) => (
                <li key={t.id}>
                  <strong>{t.ticketCode}</strong> — {t.subject} ({t.status})
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {token && <MasterAIAssistantDrawer token={token} portalType="CUSTOMER" />}
    </div>
  );
}
