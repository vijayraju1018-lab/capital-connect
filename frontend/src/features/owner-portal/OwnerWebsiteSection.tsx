import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  customerPublicApi,
  type CustomerEnquiryItem,
  type OwnerWebsiteAnalytics,
  type OwnerWebsiteConfig,
} from '../../api/customerPublicApi';

interface Props {
  accessToken: string;
  businessId: string;
  businessName: string;
}

export function OwnerWebsiteSection({ accessToken, businessId, businessName }: Props) {
  const [website, setWebsite] = useState<OwnerWebsiteConfig | null>(null);
  const [publicPath, setPublicPath] = useState('');
  const [analytics, setAnalytics] = useState<OwnerWebsiteAnalytics | null>(null);
  const [enquiries, setEnquiries] = useState<CustomerEnquiryItem[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(businessName);
  const [tagline, setTagline] = useState('');
  const [aboutText, setAboutText] = useState('');
  const [servicesText, setServicesText] = useState('');
  const [productsText, setProductsText] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [replyDraft, setReplyDraft] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [siteRes, analyticsRes, enqRes] = await Promise.all([
        customerPublicApi.getOwnerWebsite(accessToken, businessId),
        customerPublicApi.getOwnerWebsiteAnalytics(accessToken, businessId),
        customerPublicApi.listOwnerEnquiries(accessToken, businessId),
      ]);
      setWebsite(siteRes.website);
      setPublicPath(siteRes.publicPath);
      setAnalytics(analyticsRes);
      setEnquiries(enqRes.enquiries);
      if (siteRes.website) {
        setDisplayName(siteRes.website.displayName);
        setTagline(siteRes.website.tagline ?? '');
        setAboutText(siteRes.website.aboutText ?? '');
        setServicesText(siteRes.website.services.map((s) => s.name).join(', '));
        setProductsText(siteRes.website.products.map((p) => p.name).join(', '));
        setPhone(siteRes.website.phone ?? '');
        setWhatsappNumber(siteRes.website.whatsappNumber ?? '');
        setAddressLine(siteRes.website.addressLine ?? '');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load website management workspace');
    }
  }, [accessToken, businessId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const services = servicesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name }));
      const products = productsText
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((name) => ({ name }));

      const res = await customerPublicApi.saveOwnerWebsite(accessToken, businessId, {
        displayName,
        tagline,
        aboutText,
        services,
        products,
        phone: phone || undefined,
        whatsappNumber: whatsappNumber || undefined,
        addressLine: addressLine || undefined,
      });
      setWebsite(res.website);
      setPublicPath(res.publicPath);
      setFeedback('Public website draft saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save website');
    }
  };

  const handlePublish = async () => {
    setError(null);
    try {
      const res = await customerPublicApi.publishOwnerWebsite(accessToken, businessId);
      setWebsite(res.website);
      setFeedback(`Website published at ${res.publicPath}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish website');
    }
  };

  const handleUnpublish = async () => {
    setError(null);
    try {
      const res = await customerPublicApi.unpublishOwnerWebsite(accessToken, businessId);
      setWebsite(res.website);
      setFeedback('Website unpublished.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unpublish website');
    }
  };

  const handleRespond = async (enquiryId: string, status: 'RESPONDED' | 'SCHEDULED' | 'CLOSED') => {
    if (!replyDraft.trim()) return;
    try {
      await customerPublicApi.respondOwnerEnquiry(
        accessToken,
        businessId,
        enquiryId,
        replyDraft,
        status,
      );
      setReplyDraft('');
      setFeedback(`Enquiry updated to ${status} and customer notified.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to respond to enquiry');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h3 style={{ margin: 0 }}>Public Business Website &amp; Publishing</h3>
            <p className="lbi-muted">
              Status: <span className="lbi-badge">{website?.status ?? 'DRAFT'}</span> | Public URL:{' '}
              <code>{publicPath}</code>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {website?.status === 'PUBLISHED' && (
              <Link to={publicPath} className="lbi-btn lbi-btn-secondary">
                Preview Live Website
              </Link>
            )}
            <button type="button" className="lbi-btn" onClick={() => void handlePublish()}>
              Publish Website
            </button>
            {website?.status === 'PUBLISHED' && (
              <button
                type="button"
                className="lbi-btn lbi-btn-secondary"
                onClick={() => void handleUnpublish()}
              >
                Unpublish
              </button>
            )}
          </div>
        </div>

        {feedback && <div className="lbi-alert lbi-alert-success">{feedback}</div>}
        {error && <div className="lbi-alert lbi-alert-error">{error}</div>}

        {analytics && (
          <div className="lbi-kpi-grid" style={{ marginBottom: '1rem' }}>
            <div className="lbi-kpi-box">
              <p className="lbi-kpi-label">Total Real Visits</p>
              <p className="lbi-kpi-value">{analytics.visits.total}</p>
            </div>
            <div className="lbi-kpi-box">
              <p className="lbi-kpi-label">Visits (Last 30 Days)</p>
              <p className="lbi-kpi-value">{analytics.visits.last30Days}</p>
            </div>
            <div className="lbi-kpi-box">
              <p className="lbi-kpi-label">Total Customer Enquiries</p>
              <p className="lbi-kpi-value">{analytics.enquiries.total}</p>
            </div>
            <div className="lbi-kpi-box">
              <p className="lbi-kpi-label">New Enquiries</p>
              <p className="lbi-kpi-value">{analytics.enquiries.newCount}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="lbi-form">
          <div className="lbi-grid">
            <label className="lbi-field">
              <span>Public Display Name</span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>
            <label className="lbi-field">
              <span>Tagline</span>
              <input value={tagline} onChange={(e) => setTagline(e.target.value)} />
            </label>
            <label className="lbi-field">
              <span>Phone</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="lbi-field">
              <span>WhatsApp Number</span>
              <input value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} />
            </label>
          </div>
          <label className="lbi-field">
            <span>Public Address</span>
            <input value={addressLine} onChange={(e) => setAddressLine(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>About Business (Public Only — Never Private Financials)</span>
            <textarea rows={3} value={aboutText} onChange={(e) => setAboutText(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Services (comma-separated)</span>
            <input value={servicesText} onChange={(e) => setServicesText(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Products (comma-separated)</span>
            <input value={productsText} onChange={(e) => setProductsText(e.target.value)} />
          </label>
          <button type="submit" className="lbi-btn">
            Save Website Draft
          </button>
        </form>
      </section>

      <section className="lbi-card">
        <h3>Customer Enquiries Inbox</h3>
        <label className="lbi-field" style={{ marginBottom: '0.75rem' }}>
          <span>Owner Response Draft</span>
          <input
            value={replyDraft}
            onChange={(e) => setReplyDraft(e.target.value)}
            placeholder="Write a reply to the customer..."
          />
        </label>
        {enquiries.length === 0 ? (
          <p className="lbi-muted">No customer enquiries received yet.</p>
        ) : (
          enquiries.map((eq) => (
            <article key={eq._id} className="lbi-kpi-box" style={{ marginBottom: '0.75rem' }}>
              <div className="lbi-status-row">
                <strong>
                  {eq.enquiryCode} — {eq.subject} ({eq.customerName})
                </strong>
                <span className="lbi-badge">{eq.status}</span>
              </div>
              <p className="lbi-muted">{eq.message}</p>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="lbi-btn"
                  onClick={() => void handleRespond(eq._id, 'RESPONDED')}
                >
                  Send Reply
                </button>
                <button
                  type="button"
                  className="lbi-btn lbi-btn-secondary"
                  onClick={() => void handleRespond(eq._id, 'SCHEDULED')}
                >
                  Mark Scheduled
                </button>
              </div>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
