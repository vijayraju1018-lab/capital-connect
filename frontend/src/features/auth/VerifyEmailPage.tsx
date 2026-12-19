import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { ApiRequestError } from '../../types/auth';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [resendEmail, setResendEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await authApi.verifyEmail(token);
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await authApi.resendVerification(resendEmail);
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to resend verification.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="lbi-card lbi-auth-card">
      <h2>Verify Your Email Address</h2>
      <p className="lbi-muted">
        Paste your verification token below to activate your account before signing in.
      </p>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {message}{' '}
          <Link to="/login" className="lbi-nav-link">
            Sign In
          </Link>
        </div>
      )}

      <form onSubmit={handleVerify} className="lbi-form">
        <label className="lbi-field">
          <span>Verification Token</span>
          <input
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste verification token"
          />
        </label>
        <button type="submit" className="lbi-btn" disabled={submitting}>
          {submitting ? 'Verifying...' : 'Verify Email'}
        </button>
      </form>

      <hr className="lbi-divider" />

      <form onSubmit={handleResend} className="lbi-form">
        <label className="lbi-field">
          <span>Need a new verification link?</span>
          <input
            type="email"
            required
            value={resendEmail}
            onChange={(e) => setResendEmail(e.target.value)}
            placeholder="Enter your registered email"
          />
        </label>
        <button type="submit" className="lbi-btn lbi-btn-secondary" disabled={submitting}>
          Resend Verification
        </button>
      </form>
    </section>
  );
}
