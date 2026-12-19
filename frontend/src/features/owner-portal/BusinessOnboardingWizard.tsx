import { useState, type FormEvent } from 'react';
import { ownerApi, type BusinessSummary } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  onCreated: (biz: BusinessSummary) => void;
}

const ENTITY_TYPES = [
  'PROPRIETORSHIP',
  'PARTNERSHIP',
  'LLP',
  'PRIVATE_LIMITED',
  'PUBLIC_LIMITED',
  'OPC',
] as const;

export function BusinessOnboardingWizard({ token, onCreated }: Props) {
  const [step, setStep] = useState(1);
  const [legalName, setLegalName] = useState('');
  const [slug, setSlug] = useState('');
  const [categoryName, setCategoryName] = useState('Mechanical Fabrication');
  const [entityType, setEntityType] = useState<(typeof ENTITY_TYPES)[number]>('PRIVATE_LIMITED');
  const [state, setState] = useState('Andhra Pradesh');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const [isIndustrial, setIsIndustrial] = useState(true);
  const [gstRegistered, setGstRegistered] = useState(true);
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [cinOrLlpin, setCinOrLlpin] = useState('');
  const [udyamNumber, setUdyamNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const needsCin =
    entityType === 'PRIVATE_LIMITED' ||
    entityType === 'PUBLIC_LIMITED' ||
    entityType === 'OPC' ||
    entityType === 'LLP';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        legalName,
        slug:
          slug ||
          legalName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, ''),
        categoryName,
        entityType,
        state,
        district,
        city,
        isIndustrial,
      };
      if (gstRegistered && gstin.trim()) payload.gstin = gstin.trim().toUpperCase();
      if (pan.trim()) payload.pan = pan.trim().toUpperCase();
      if (needsCin && cinOrLlpin.trim()) payload.cinOrLlpin = cinOrLlpin.trim().toUpperCase();
      if (udyamNumber.trim()) payload.udyamNumber = udyamNumber.trim().toUpperCase();

      const created = await ownerApi.registerBusiness(token, payload);
      setSuccess(
        `Business "${created.legalName}" created in DRAFT status. Upload documents and submit for Admin review. Note: LBI records registration identifiers for manual review and does not claim live government registry verification.`,
      );
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to register business.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="lbi-card">
      <h3>Business Registration & Onboarding Wizard (Step {step} of 3)</h3>
      <p className="lbi-muted">
        Indian registration fields adapt to your business entity type. Government registry
        verification is not claimed automatically.
      </p>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="lbi-form">
        {step === 1 && (
          <>
            <label className="lbi-field">
              <span>Legal Business Name</span>
              <input
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="e.g. Godavari Precision Works Pvt Ltd"
              />
            </label>
            <label className="lbi-field">
              <span>URL Slug</span>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="godavari-precision-works"
              />
            </label>
            <label className="lbi-field">
              <span>Category</span>
              <input
                required
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
              />
            </label>
            <label className="lbi-field">
              <span>Entity Type</span>
              <select
                value={entityType}
                onChange={(e) => setEntityType(e.target.value as (typeof ENTITY_TYPES)[number])}
              >
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="lbi-inline-check">
              <input
                type="checkbox"
                checked={isIndustrial}
                onChange={(e) => setIsIndustrial(e.target.checked)}
              />
              <span>Mechanical / Industrial Manufacturing Business</span>
            </label>
            <button type="button" className="lbi-btn" onClick={() => setStep(2)}>
              Next: Location & Indian Registration
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <label className="lbi-field">
              <span>State</span>
              <input required value={state} onChange={(e) => setState(e.target.value)} />
            </label>
            <label className="lbi-field">
              <span>District</span>
              <input
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="e.g. Visakhapatnam"
              />
            </label>
            <label className="lbi-field">
              <span>City</span>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Visakhapatnam"
              />
            </label>
            <label className="lbi-inline-check">
              <input
                type="checkbox"
                checked={gstRegistered}
                onChange={(e) => setGstRegistered(e.target.checked)}
              />
              <span>GST Registered</span>
            </label>
            {gstRegistered && (
              <label className="lbi-field">
                <span>GSTIN (stored hashed + masked)</span>
                <input
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="37ABCDE1234F1Z5"
                />
              </label>
            )}
            <label className="lbi-field">
              <span>Business PAN (optional, stored hashed + masked)</span>
              <input
                value={pan}
                onChange={(e) => setPan(e.target.value)}
                placeholder="ABCDE1234F"
              />
            </label>
            {needsCin && (
              <label className="lbi-field">
                <span>CIN / LLPIN (applicable for {entityType})</span>
                <input
                  value={cinOrLlpin}
                  onChange={(e) => setCinOrLlpin(e.target.value)}
                  placeholder="U28999AP2024PTC123456"
                />
              </label>
            )}
            <label className="lbi-field">
              <span>Udyam MSME Registration (optional)</span>
              <input
                value={udyamNumber}
                onChange={(e) => setUdyamNumber(e.target.value)}
                placeholder="UDYAM-AP-01-0012345"
              />
            </label>
            <div className="lbi-status-row">
              <button
                type="button"
                className="lbi-btn lbi-btn-secondary"
                onClick={() => setStep(1)}
              >
                Back
              </button>
              <button type="button" className="lbi-btn" onClick={() => setStep(3)}>
                Next: Review & Submit
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <p className="lbi-muted">
              <strong>Legal Name:</strong> {legalName || '—'} | <strong>Entity:</strong>{' '}
              {entityType} | <strong>Location:</strong> {city}, {district}, {state}
            </p>
            <div className="lbi-status-row">
              <button
                type="button"
                className="lbi-btn lbi-btn-secondary"
                onClick={() => setStep(2)}
              >
                Back
              </button>
              <button type="submit" className="lbi-btn" disabled={submitting}>
                {submitting ? 'Registering...' : 'Register Business'}
              </button>
            </div>
          </>
        )}
      </form>
    </section>
  );
}
