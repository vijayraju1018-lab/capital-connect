import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isAdminRole } from '../types/auth';
import { useAuth } from './AuthProvider';
import { useTheme } from './ThemeProvider';

export function Layout({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const auth = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    navigate('/login', { replace: true });
    await auth.logout();
  };

  return (
    <div className="lbi-shell">
      <header className="lbi-header">
        <div className="lbi-brand-wrap">
          <div className="lbi-monogram" aria-hidden="true">
            LBI
          </div>
          <div>
            <Link to="/" className="lbi-brand-link">
              <h1 className="lbi-title">LBI — Local Business Investor</h1>
            </Link>
            <p className="lbi-tagline">One Platform. Every Local Business. More Opportunities.</p>
          </div>
        </div>

        <nav className="lbi-nav" aria-label="Primary navigation">
          <Link to="/" className="lbi-nav-link">
            Home
          </Link>
          <Link to="/directory" className="lbi-nav-link">
            Directory
          </Link>

          {auth.status === 'authenticated' && auth.user ? (
            <>
              {auth.user.role === 'BUSINESS_OWNER' && (
                <Link to="/owner" className="lbi-nav-link">
                  Owner Portal
                </Link>
              )}
              {auth.user.role === 'INVESTOR' && (
                <Link to="/investor" className="lbi-nav-link">
                  Investor Portal
                </Link>
              )}
              {auth.user.role === 'CUSTOMER' && (
                <Link to="/customer" className="lbi-nav-link">
                  Customer Portal
                </Link>
              )}
              {isAdminRole(auth.user.role) && (
                <Link to="/admin" className="lbi-nav-link">
                  Admin Portal
                </Link>
              )}
              <Link to="/account/sessions" className="lbi-nav-link">
                Sessions
              </Link>
              <span className="lbi-badge" data-testid="nav-role-badge">
                {auth.user.role}
              </span>
              <button type="button" className="lbi-btn lbi-btn-secondary" onClick={handleLogout}>
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="lbi-nav-link">
                Sign In
              </Link>
              <Link to="/register" className="lbi-nav-link">
                Register
              </Link>
            </>
          )}

          <button type="button" className="lbi-btn" onClick={toggleTheme}>
            Theme: {theme === 'midnight-crisis' ? 'Midnight Crisis' : 'Barely Working'}
          </button>
        </nav>
      </header>

      <main style={{ marginTop: '1.5rem' }}>{children}</main>
    </div>
  );
}
