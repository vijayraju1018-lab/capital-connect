import { Link, useLocation } from 'react-router-dom';

export function UnauthorizedPage() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  return (
    <section className="lbi-card lbi-auth-card" role="alert">
      <h2>401 — Authentication Required</h2>
      <p className="lbi-muted">
        You must sign in with a verified LBI account to access this area
        {from ? ` (${from})` : ''}.
      </p>
      <Link to="/login" state={{ from }} className="lbi-btn">
        Go to Sign In
      </Link>
    </section>
  );
}
