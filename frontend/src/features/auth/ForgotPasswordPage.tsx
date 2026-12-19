import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { ApiRequestError } from '../../types/auth';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword(email);
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="lbi-card lbi-auth-card">
      <h2>Forgot Password</h2>
      <p className="lbi-muted">
        Enter your email address. For your security, we do not disclose whether an email address is
        registered.
      </p>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="lbi-form">
        <label className="lbi-field">
          <span>Email Address</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.in"
          />
        </label>
        <button type="submit" className="lbi-btn" disabled={submitting}>
          {submitting ? 'Sending...' : 'Request Password Reset'}
        </button>
      </form>

      <div className="lbi-auth-links">
        <Link to="/reset-password" className="lbi-nav-link">
          Have a reset token? Reset password
        </Link>
        <Link to="/login" className="lbi-nav-link">
          Back to Sign In
        </Link>
      </div>
    </section>
  );
}
