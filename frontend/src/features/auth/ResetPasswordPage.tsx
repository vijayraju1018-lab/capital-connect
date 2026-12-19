import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { ApiRequestError } from '../../types/auth';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await authApi.resetPassword({ token, newPassword });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="lbi-card lbi-auth-card">
      <h2>Reset Password</h2>
      <p className="lbi-muted">
        Completing a password reset immediately revokes all existing active sessions.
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

      <form onSubmit={handleSubmit} className="lbi-form">
        <label className="lbi-field">
          <span>Reset Token</span>
          <input
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste reset token"
          />
        </label>

        <label className="lbi-field">
          <span>New Password</span>
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min 10 chars (upper, lower, digit, symbol)"
          />
        </label>

        <button type="submit" className="lbi-btn" disabled={submitting}>
          {submitting ? 'Updating...' : 'Reset Password'}
        </button>
      </form>
    </section>
  );
}
