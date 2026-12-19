import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '../types/auth';
import { useAuth } from './AuthProvider';

export interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: readonly Role[];
  requiredPermissions?: readonly string[];
}

/**
 * UX-layer route guard ONLY.
 * All security authorization is enforced independently by the LBI Express backend.
 */
export function ProtectedRoute({
  children,
  allowedRoles,
  requiredPermissions,
}: ProtectedRouteProps) {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') {
    return (
      <section className="lbi-card" aria-busy="true">
        <p className="lbi-muted">Verifying active session...</p>
      </section>
    );
  }

  if (auth.status === 'session_expired') {
    return <Navigate to="/login?expired=1" state={{ from: location.pathname }} replace />;
  }

  if (auth.status !== 'authenticated' || !auth.user) {
    return <Navigate to="/unauthorized" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && !auth.hasRole(allowedRoles)) {
    return <Navigate to="/forbidden" state={{ from: location.pathname }} replace />;
  }

  if (
    requiredPermissions &&
    requiredPermissions.some((permission) => !auth.hasPermission(permission))
  ) {
    return <Navigate to="/forbidden" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
