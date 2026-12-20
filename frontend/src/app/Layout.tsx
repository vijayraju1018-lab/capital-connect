import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isAdminRole } from '../types/auth';
import { useAuth } from './AuthProvider';
import { useTheme } from './ThemeProvider';
import { useI18n, type Language } from './I18nProvider';

export function Layout({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useI18n();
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
            {t('Home')}
          </Link>
          <Link to="/directory" className="lbi-nav-link">
            {t('Directory')}
          </Link>

          {auth.status === 'authenticated' && auth.user ? (
            <>
              {auth.user.role === 'BUSINESS_OWNER' && (
                <Link to="/owner" className="lbi-nav-link">
                  {t('Owner Portal')}
                </Link>
              )}
              {auth.user.role === 'INVESTOR' && (
                <Link to="/investor" className="lbi-nav-link">
                  {t('Investor Portal')}
                </Link>
              )}
              {auth.user.role === 'CUSTOMER' && (
                <Link to="/customer" className="lbi-nav-link">
                  {t('Customer Portal')}
                </Link>
              )}
              {isAdminRole(auth.user.role) && (
                <Link to="/admin" className="lbi-nav-link">
                  {t('Admin Portal')}
                </Link>
              )}
              <Link to="/account/sessions" className="lbi-nav-link">
                {t('Sessions')}
              </Link>
              <span className="lbi-badge" data-testid="nav-role-badge">
                {auth.user.role}
              </span>
              <button type="button" className="lbi-btn lbi-btn-secondary" onClick={handleLogout}>
                {t('Sign Out')}
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="lbi-nav-link">
                {t('Sign In')}
              </Link>
              <Link to="/register" className="lbi-nav-link">
                {t('Register')}
              </Link>
            </>
          )}

          <label className="lbi-language-select">
            <span>{t('Language')}</span>
            <select
              aria-label={t('Language')}
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              <option value="en">English</option>
              <option value="te">తెలుగు</option>
              <option value="hi">हिंदी</option>
            </select>
          </label>

          <button type="button" className="lbi-btn lbi-btn-secondary" onClick={toggleTheme}>
            Theme: {theme === 'midnight-crisis' ? 'Midnight Crisis' : 'Barely Working'}
          </button>
        </nav>
      </header>

      {auth.status === 'authenticated' && auth.user?.email.endsWith('.lbi.demo') && (
        <div
          className="lbi-alert lbi-alert-warning"
          role="status"
          data-testid="synthetic-demo-banner"
          style={{ marginTop: '0.75rem', padding: '0.5rem 0.9rem', fontSize: '0.85rem' }}
        >
          <strong>SYNTHETIC DEMO DATA (lbi_demo):</strong> Signed in with local demo account{' '}
          <code>{auth.user.email}</code>. All businesses, financials, deals, and risk scores in this
          environment are synthetic demonstration records isolated from <code>lbi_dev</code> and{' '}
          <code>lbi_test</code>.
        </div>
      )}

      <main style={{ marginTop: '1.5rem' }}>{children}</main>
    </div>
  );
}
