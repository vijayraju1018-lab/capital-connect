import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getDefaultPortalPath, useAuth } from '../../app/AuthProvider';
import { ApiRequestError } from '../../types/auth';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isExpired = searchParams.get('expired') === '1' || auth.status === 'session_expired';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await auth.login({
        email,
        password,
        deviceName: 'Web Browser',
      });
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from ?? getDefaultPortalPath(user.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <section className="lbi-card lbi-auth-card">
        <h2>Sign In to LBI</h2>
        <p className="lbi-muted">
          Shared authentication across Business Owner, Investor, Customer, and Admin portals.
        </p>

        {isExpired && (
          <div className="lbi-alert lbi-alert-warning" role="alert">
            Your session expired or was revoked. Please sign in again to continue.
          </div>
        )}

        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="lbi-form" noValidate>
          <label className="lbi-field">
            <span>Email Address</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.in"
            />
          </label>

          <label className="lbi-field">
            <span>Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </label>

          <button type="submit" className="lbi-btn" disabled={submitting}>
            {submitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <p className="lbi-muted" style={{ fontSize: '0.8rem', marginTop: '1rem', marginBottom: 0 }}>
          Sign in with your registered email and password. Email / OTP delivery, if enabled by
          the backend, is never simulated on the client.
        </p>

        <div className="lbi-auth-links">
          <Link to="/forgot-password" className="lbi-nav-link">
            Forgot password?
          </Link>
          <Link to="/register" className="lbi-nav-link">
            Create an account
          </Link>
        </div>
      </section>
    </div>
  );
}
