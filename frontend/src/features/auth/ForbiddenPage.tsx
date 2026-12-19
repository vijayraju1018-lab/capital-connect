import { Link } from 'react-router-dom';
import { getDefaultPortalPath, useAuth } from '../../app/AuthProvider';

export function ForbiddenPage() {
  const auth = useAuth();
  const homePath = auth.user ? getDefaultPortalPath(auth.user.role) : '/';

  return (
    <section className="lbi-card lbi-auth-card" role="alert">
      <h2>403 — Access Forbidden</h2>
      <p className="lbi-muted">
        Your current role ({auth.user?.role ?? 'Guest'}) does not have permission to view this
        portal or resource. All permissions are independently enforced on the backend.
      </p>
      <Link to={homePath} className="lbi-btn">
        Return to Your Portal
      </Link>
    </section>
  );
}
