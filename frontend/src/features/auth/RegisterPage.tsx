import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { ApiRequestError, type SelfRegisterRole } from '../../types/auth';

export function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<SelfRegisterRole>('BUSINESS_OWNER');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await authApi.register({ fullName, email, password, role });
      setSuccess(res.message);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to complete registration. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="lbi-card lbi-auth-card">
      <h2>Create Your LBI Account</h2>
      <p className="lbi-muted">
        Register as a Business Owner, Investor, or Customer. Administrative accounts cannot be
        self-registered.
      </p>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {success}{' '}
          <Link to="/verify-email" className="lbi-nav-link">
            Proceed to email verification
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="lbi-form">
        <label className="lbi-field">
          <span>Full Name</span>
          <input
            type="text"
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Thirumala Srinivas"
          />
        </label>

        <label className="lbi-field">
          <span>Email Address</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@business.in"
          />
        </label>

        <label className="lbi-field">
          <span>Portal Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as SelfRegisterRole)}>
            <option value="BUSINESS_OWNER">Business Owner</option>
            <option value="INVESTOR">Investor</option>
            <option value="CUSTOMER">Customer</option>
          </select>
        </label>

        <label className="lbi-field">
          <span>Password</span>
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Min 10 chars (upper, lower, digit, symbol)"
          />
        </label>

        <button type="submit" className="lbi-btn" disabled={submitting}>
          {submitting ? 'Creating Account...' : 'Create Account'}
        </button>
      </form>

      <div className="lbi-auth-links">
        <Link to="/login" className="lbi-nav-link">
          Already registered? Sign In
        </Link>
      </div>
    </section>
  );
}
