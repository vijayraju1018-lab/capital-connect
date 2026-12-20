import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { ADMIN_ROLES } from './types/auth';
import { type BackendHealthPayload, fetchBackendHealth } from './api/healthApi';
import { Layout } from './app/Layout';
import { useI18n } from './app/I18nProvider';
import { ProtectedRoute } from './app/ProtectedRoute';
import { AdminPortalPage } from './features/admin-portal/AdminPortalPage';
import { ForbiddenPage } from './features/auth/ForbiddenPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { SessionsPage } from './features/auth/SessionsPage';
import { UnauthorizedPage } from './features/auth/UnauthorizedPage';
import { CustomerPortalPage } from './features/customer-portal/CustomerPortalPage';
import { InvestorPortalPage } from './features/investor-portal/InvestorPortalPage';
import { OwnerPortalPage } from './features/owner-portal/OwnerPortalPage';
import { PublicBusinessWebsitePage } from './features/public-website/PublicBusinessWebsitePage';
import { PublicDirectoryPage } from './features/public-website/PublicDirectoryPage';

const IntroAnimation = lazy(() =>
  import('./features/intro/IntroAnimation').then((module) => ({
    default: module.IntroAnimation,
  })),
);

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: BackendHealthPayload }
  | { kind: 'error'; message: string };

function shouldShowIntro(): boolean {
  try {
    return window.sessionStorage.getItem('lbi_intro_seen') !== 'true';
  } catch {
    return false;
  }
}

const PORTAL_CARDS = [
  {
    name: 'Business Owner Portal',
    path: '/owner',
    icon: 'storefront',
    summary:
      'Business onboarding, Indian financial records, industrial operations, BI analytics, AI analyst & public website publishing.',
  },
  {
    name: 'Investor Portal',
    path: '/investor',
    icon: 'trending_up',
    summary:
      'Investor KYC onboarding, verified business discovery, due diligence, watchlists, comparisons, portfolio & AI research.',
  },
  {
    name: 'Admin Portal',
    path: '/admin',
    icon: 'admin_panel_settings',
    summary:
      'Role-scoped governance, business & investor verification queues, opportunity review, compliance, support & immutable audits.',
  },
  {
    name: 'Customer Portal',
    path: '/customer',
    icon: 'group',
    summary:
      'Local business discovery, public business websites, saved listings, enquiry & appointment threads, notifications & support.',
  },
] as const;

function HomePage() {
  const { t } = useI18n();
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });
  const [introVisible, setIntroVisible] = useState(shouldShowIntro);
  const replayIntroButtonRef = useRef<HTMLButtonElement>(null);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    setHealth({ kind: 'loading' });
    try {
      const data = await fetchBackendHealth(signal);
      setHealth({ kind: 'ready', data });
    } catch (err) {
      if (signal?.aborted) return;
      const message = err instanceof Error ? err.message : 'Unable to reach backend API';
      setHealth({ kind: 'error', message });
    }
  }, []);

  const closeIntro = useCallback(() => {
    setIntroVisible(false);
    window.setTimeout(() => replayIntroButtonRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    return () => controller.abort();
  }, [checkHealth]);

  return (
    <>
      {introVisible && (
        <Suspense fallback={null}>
          <IntroAnimation onClose={closeIntro} />
        </Suspense>
      )}

      <section className="lbi-card lbi-intro-launch">
        <div>
          <h2>{t('One Platform. Every Local Business. More Opportunities.')}</h2>
          <p className="lbi-muted">
            {t('Universal Local Business Management, Discovery & Investment Platform.')}
          </p>
        </div>
        <button
          ref={replayIntroButtonRef}
          type="button"
          className="lbi-btn"
          onClick={() => setIntroVisible(true)}
        >
          {t('Replay Introduction')}
        </button>
      </section>

      <section className="lbi-card" aria-live="polite">
        <div className="lbi-status-row">
          <h2>Backend Health Status</h2>
          <button type="button" className="lbi-btn" onClick={() => void checkHealth()}>
            Recheck Health
          </button>
        </div>

        {health.kind === 'loading' && (
          <p className="lbi-muted">Checking backend health endpoint (/api/v1/health)...</p>
        )}

        {health.kind === 'ready' && (
          <div>
            <p>
              <span className="lbi-badge">API Reachable ({health.data.status.toUpperCase()})</span>
            </p>
            <p className="lbi-muted">
              Service: <strong>{health.data.service}</strong> | Phase:{' '}
              <strong>{health.data.phase}</strong> | Environment:{' '}
              <strong>{health.data.environment}</strong> | Target DB:{' '}
              <strong>{health.data.targetDatabase}</strong> | DB State:{' '}
              <strong>{health.data.databaseConnection}</strong>
            </p>
          </div>
        )}

        {health.kind === 'error' && (
          <div>
            <p>
              <span className="lbi-badge">Backend Unreachable</span>
            </p>
            <p className="lbi-muted">
              {health.message}. Check the configured backend API endpoint or try again later.
            </p>
          </div>
        )}
      </section>

      <section aria-label="LBI Portals" className="lbi-grid">
        {PORTAL_CARDS.map((portal) => (
          <article key={portal.name} className="lbi-card">
            <div className="lbi-portal-icon" aria-hidden="true">
              <span className="material-symbols-outlined">{portal.icon}</span>
            </div>
            <h3>{portal.name}</h3>
            <p className="lbi-muted">{portal.summary}</p>
            <Link to={portal.path} className="lbi-nav-link">
              Open {portal.name}
            </Link>
          </article>
        ))}
      </section>
    </>
  );
}

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/directory" element={<PublicDirectoryPage />} />
        <Route path="/b/:slug" element={<PublicBusinessWebsitePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="/forbidden" element={<ForbiddenPage />} />

        <Route
          path="/owner"
          element={
            <ProtectedRoute allowedRoles={['BUSINESS_OWNER']}>
              <OwnerPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/investor"
          element={
            <ProtectedRoute allowedRoles={['INVESTOR']}>
              <InvestorPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customer"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']}>
              <CustomerPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute
              allowedRoles={[...ADMIN_ROLES]}
              requiredPermissions={['admin:dashboard:read']}
            >
              <AdminPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/account/sessions"
          element={
            <ProtectedRoute>
              <SessionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="*"
          element={
            <section className="lbi-card" role="status">
              <h2>404 — Page Not Found</h2>
              <p className="lbi-muted">
                The requested LBI route does not exist or is not accessible.
              </p>
              <Link to="/" className="lbi-btn">
                Return to Home
              </Link>
            </section>
          }
        />
      </Routes>
    </Layout>
  );
}
