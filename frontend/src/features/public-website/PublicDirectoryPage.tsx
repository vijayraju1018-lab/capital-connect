import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { customerPublicApi, type DirectoryBusinessCard } from '../../api/customerPublicApi';

export function PublicDirectoryPage() {
  const [businesses, setBusinesses] = useState<DirectoryBusinessCard[]>([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [service, setService] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (category.trim()) params.set('category', category.trim());
      if (city.trim()) params.set('city', city.trim());
      if (district.trim()) params.set('district', district.trim());
      if (service.trim()) params.set('service', service.trim());
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      const res = await customerPublicApi.searchDirectory(params.toString());
      setBusinesses(res.businesses);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load public directory');
    } finally {
      setLoading(false);
    }
  }, [q, category, city, district, service, verifiedOnly]);

  useEffect(() => {
    document.title = 'Local Business Directory | LBI';
    void loadDirectory();
  }, [loadDirectory]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadDirectory();
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <h2>Public Local Business Directory</h2>
        <p className="lbi-muted">
          Discover published local businesses across Andhra Pradesh and India. Only active,
          owner-published public profiles appear here.
        </p>

        <form onSubmit={handleSubmit} className="lbi-form" style={{ marginTop: '0.75rem' }}>
          <div className="lbi-grid">
            <label className="lbi-field">
              <span>Search Business / Product</span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="e.g., CNC, Fabrication"
              />
            </label>
            <label className="lbi-field">
              <span>Category</span>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Mechanical"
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
            <label className="lbi-field">
              <span>District</span>
              <input
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="NTR / Guntur"
              />
            </label>
            <label className="lbi-field">
              <span>Service</span>
              <input
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder="Welding, Machining"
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
              <span>Verified businesses only</span>
            </label>
            <button type="submit" className="lbi-btn">
              Search Directory
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <section className="lbi-card">
          <p className="lbi-muted">Loading published businesses...</p>
        </section>
      ) : businesses.length === 0 ? (
        <section className="lbi-card">
          <p className="lbi-muted">No published businesses match your search criteria.</p>
        </section>
      ) : (
        <section className="lbi-grid" aria-label="Published Local Businesses">
          {businesses.map((b) => (
            <article key={b.businessId} className="lbi-card">
              <div className="lbi-status-row">
                <h3 style={{ margin: 0 }}>{b.displayName}</h3>
                {b.isVerified && <span className="lbi-badge">Verified</span>}
              </div>
              <p className="lbi-muted">
                {b.categoryName} — {b.city}, {b.district}, {b.state}
              </p>
              {b.tagline && <p>{b.tagline}</p>}
              {b.servicesPreview.length > 0 && (
                <p className="lbi-muted">Services: {b.servicesPreview.join(', ')}</p>
              )}
              <Link to={`/b/${b.slug}`} className="lbi-btn">
                Visit Business Website
              </Link>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
