import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { customerPublicApi, type PublicBusinessWebsite } from '../../api/customerPublicApi';

type WebsiteSection = 'HOME' | 'ABOUT' | 'SERVICES' | 'PRODUCTS' | 'GALLERY' | 'CONTACT';

export function PublicBusinessWebsitePage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [section, setSection] = useState<WebsiteSection>('HOME');
  const [website, setWebsite] = useState<PublicBusinessWebsite | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [enquiryType, setEnquiryType] = useState('GENERAL_ENQUIRY');
  const [preferredDate, setPreferredDate] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [enquiryStatus, setEnquiryStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    customerPublicApi
      .getPublicWebsite(slug, section)
      .then((res) => {
        if (!active) return;
        setWebsite(res.website);
        document.title = res.website.seo.title;
        let metaDesc = document.querySelector('meta[name="description"]');
        if (!metaDesc) {
          metaDesc = document.createElement('meta');
          metaDesc.setAttribute('name', 'description');
          document.head.appendChild(metaDesc);
        }
        metaDesc.setAttribute('content', res.website.seo.description);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Business website not available');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, section]);

  const handleEnquiry = async (e: FormEvent) => {
    e.preventDefault();
    setEnquiryStatus(null);
    try {
      const res = await customerPublicApi.submitPublicEnquiry(slug, {
        customerName,
        customerEmail,
        customerPhone: customerPhone || undefined,
        enquiryType,
        preferredDate: preferredDate || undefined,
        subject,
        message,
      });
      setEnquiryStatus(`Enquiry ${res.enquiry.enquiryCode} sent to the business owner.`);
      setSubject('');
      setMessage('');
    } catch (err) {
      setEnquiryStatus(err instanceof Error ? err.message : 'Unable to submit enquiry');
    }
  };

  if (loading) {
    return (
      <section className="lbi-card">
        <p className="lbi-muted">Loading business website...</p>
      </section>
    );
  }

  if (error || !website) {
    return (
      <section className="lbi-card">
        <h2>Business Website Unavailable</h2>
        <p className="lbi-muted">
          {error ?? 'This business website is unpublished, suspended, or does not exist.'}
        </p>
        <Link to="/directory" className="lbi-btn">
          Browse Public Directory
        </Link>
      </section>
    );
  }

  const whatsappDigits = (website.contact.whatsappNumber ?? '').replace(/\D/g, '');

  return (
    <div className="lbi-stack">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(website.schemaOrg) }}
      />

      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h2 style={{ margin: 0 }}>{website.displayName}</h2>
            <p className="lbi-muted" style={{ margin: '0.25rem 0 0' }}>
              {website.categoryName} | {website.contact.city}, {website.contact.district},{' '}
              {website.contact.state}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {website.isVerified && <span className="lbi-badge">Verified Business</span>}
            {website.contact.phone && (
              <a href={`tel:${website.contact.phone}`} className="lbi-btn lbi-btn-secondary">
                Call Now
              </a>
            )}
            {whatsappDigits && (
              <a
                href={`https://wa.me/${whatsappDigits}`}
                target="_blank"
                rel="noreferrer"
                className="lbi-btn"
              >
                WhatsApp
              </a>
            )}
          </div>
        </div>

        <nav className="lbi-tabs" aria-label="Business Website Pages" style={{ marginTop: '1rem' }}>
          {(['HOME', 'ABOUT', 'SERVICES', 'PRODUCTS', 'GALLERY', 'CONTACT'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className={`lbi-btn ${section === tab ? '' : 'lbi-btn-secondary'}`}
              onClick={() => setSection(tab)}
            >
              {tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </nav>
      </section>

      {section === 'HOME' && (
        <section className="lbi-card">
          <h3>{website.heroHeadline || website.displayName}</h3>
          <p>
            {website.heroSubheadline ||
              website.tagline ||
              'Welcome to our local business page on LBI.'}
          </p>
          {website.highlights.length > 0 && (
            <ul>
              {website.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {section === 'ABOUT' && (
        <section className="lbi-card">
          <h3>About {website.displayName}</h3>
          <p>{website.aboutText || 'No additional company overview provided yet.'}</p>
        </section>
      )}

      {section === 'SERVICES' && (
        <section className="lbi-card">
          <h3>Services</h3>
          {website.services.length === 0 ? (
            <p className="lbi-muted">No services listed yet.</p>
          ) : (
            <div className="lbi-grid">
              {website.services.map((s, i) => (
                <article key={i} className="lbi-kpi-box">
                  <h4 style={{ margin: 0 }}>{s.name}</h4>
                  {s.description && <p className="lbi-muted">{s.description}</p>}
                  {s.priceHint && (
                    <p>
                      <strong>{s.priceHint}</strong>
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {section === 'PRODUCTS' && (
        <section className="lbi-card">
          <h3>Products</h3>
          {website.products.length === 0 ? (
            <p className="lbi-muted">No products listed yet.</p>
          ) : (
            <div className="lbi-grid">
              {website.products.map((p, i) => (
                <article key={i} className="lbi-kpi-box">
                  <h4 style={{ margin: 0 }}>{p.name}</h4>
                  {p.description && <p className="lbi-muted">{p.description}</p>}
                  <p className="lbi-muted">
                    {p.unit ? `Unit: ${p.unit}` : ''} {p.priceHint ? `| ${p.priceHint}` : ''}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {section === 'GALLERY' && (
        <section className="lbi-card">
          <h3>Photos &amp; Videos</h3>
          {website.gallery.length === 0 ? (
            <p className="lbi-muted">No photos or videos published yet.</p>
          ) : (
            <div className="lbi-grid">
              {website.gallery.map((g, i) => (
                <article key={i} className="lbi-kpi-box">
                  <span className="lbi-badge">{g.mediaType}</span>
                  <p>{g.caption || g.url}</p>
                  <a href={g.url} target="_blank" rel="noreferrer" className="lbi-nav-link">
                    Open Media
                  </a>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {section === 'CONTACT' && (
        <div className="lbi-grid">
          <section className="lbi-card">
            <h3>Contact &amp; Business Hours</h3>
            <p>
              <strong>Address:</strong>{' '}
              {[
                website.contact.addressLine,
                website.contact.city,
                website.contact.district,
                website.contact.state,
                website.contact.pincode,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
            {website.contact.phone && (
              <p>
                <strong>Phone:</strong> {website.contact.phone}
              </p>
            )}
            {website.contact.email && (
              <p>
                <strong>Email:</strong> {website.contact.email}
              </p>
            )}
            {website.contact.mapUrl && (
              <p>
                <a
                  href={website.contact.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="lbi-nav-link"
                >
                  Open Map Location
                </a>
              </p>
            )}
            <h4>Opening Hours</h4>
            <ul>
              {website.openingHours.map((h) => (
                <li key={h.day}>
                  {h.day}: {h.closed ? 'Closed' : `${h.open} – ${h.close}`}
                </li>
              ))}
            </ul>
          </section>

          <section className="lbi-card">
            <h3>Send an Enquiry / Appointment Request</h3>
            {enquiryStatus && (
              <div className="lbi-alert lbi-alert-success" role="status">
                {enquiryStatus}
              </div>
            )}
            <form onSubmit={handleEnquiry} className="lbi-form">
              <label className="lbi-field">
                <span>Your Name</span>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
              <label className="lbi-field">
                <span>Email</span>
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                />
              </label>
              <label className="lbi-field">
                <span>Phone (Optional)</span>
                <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
              </label>
              <label className="lbi-field">
                <span>Request Type</span>
                <select value={enquiryType} onChange={(e) => setEnquiryType(e.target.value)}>
                  <option value="GENERAL_ENQUIRY">General Enquiry</option>
                  <option value="APPOINTMENT_REQUEST">Appointment Request</option>
                  <option value="QUOTE_REQUEST">Quote Request</option>
                </select>
              </label>
              {enquiryType === 'APPOINTMENT_REQUEST' && (
                <label className="lbi-field">
                  <span>Preferred Date</span>
                  <input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                  />
                </label>
              )}
              <label className="lbi-field">
                <span>Subject</span>
                <input required value={subject} onChange={(e) => setSubject(e.target.value)} />
              </label>
              <label className="lbi-field">
                <span>Message</span>
                <textarea
                  required
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
              <button type="submit" className="lbi-btn">
                Submit Enquiry
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
