import { useCallback, useEffect, useState } from 'react';
import {
  formatInrFromPaise,
  ownerApi,
  type BusinessSummary,
  type FinancialSummaryResponse,
  type OperationsAnalyticsResponse,
} from '../../api/ownerApi';
import { useAuth } from '../../app/AuthProvider';
import { ApiRequestError } from '../../types/auth';
import { MasterAIAssistantDrawer } from '../ai-assistant/MasterAIAssistantDrawer';
import { R2RiskScorePanel } from '../ai-assistant/R2RiskScorePanel';
import { DealsWorkspaceSection } from '../deals/DealsWorkspaceSection';
import { DocumentIntelligenceSection } from '../documents/DocumentIntelligenceSection';
import { BusinessOnboardingWizard } from './BusinessOnboardingWizard';
import { OwnerAnalyticsAiSection } from './OwnerAnalyticsAiSection';
import { OwnerFinanceSection } from './OwnerFinanceSection';
import { OwnerIndustrialSection } from './OwnerIndustrialSection';
import { OwnerInvestorSettingsSection } from './OwnerInvestorSettingsSection';
import { OwnerWebsiteSection } from './OwnerWebsiteSection';

type OwnerTab =
  | 'overview'
  | 'onboarding'
  | 'documents'
  | 'finance'
  | 'industrial'
  | 'analytics'
  | 'deals'
  | 'investor'
  | 'website';

const TABS: Array<{ id: OwnerTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'onboarding', label: 'Register Business' },
  { id: 'documents', label: 'Documents & AI' },
  { id: 'finance', label: 'Financials' },
  { id: 'industrial', label: 'Inventory & Industrial' },
  { id: 'analytics', label: 'BI Analytics & AI' },
  { id: 'deals', label: 'Deals & Term Sheets' },
  { id: 'investor', label: 'Investor & Settings' },
  { id: 'website', label: 'Public Website' },
];

export function OwnerPortalPage() {
  const { user, accessToken } = useAuth();
  const [tab, setTab] = useState<OwnerTab>('overview');
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [finOverview, setFinOverview] = useState<FinancialSummaryResponse | null>(null);
  const [opsOverview, setOpsOverview] = useState<OperationsAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBusinesses = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ownerApi.listBusinesses(accessToken);
      setBusinesses(res.businesses);
      if (res.businesses.length > 0 && !selectedId) {
        setSelectedId(res.businesses[0]!.id);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load businesses.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, selectedId]);

  useEffect(() => {
    void loadBusinesses();
  }, [loadBusinesses]);

  useEffect(() => {
    if (!accessToken || !selectedId) {
      setFinOverview(null);
      setOpsOverview(null);
      return;
    }
    Promise.all([
      ownerApi.getFinancialSummary(accessToken, selectedId),
      ownerApi.getOperationsAnalytics(accessToken, selectedId),
    ])
      .then(([fin, ops]) => {
        setFinOverview(fin);
        setOpsOverview(ops);
      })
      .catch(() => {
        setFinOverview(null);
        setOpsOverview(null);
      });
  }, [accessToken, selectedId]);

  const activeBiz = businesses.find((b) => b.id === selectedId) ?? null;

  const handleSubmitVerification = async () => {
    if (!accessToken || !activeBiz) return;
    setError(null);
    try {
      await ownerApi.submitVerification(accessToken, activeBiz.id);
      await loadBusinesses();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit for verification.');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <div className="lbi-status-row">
          <div>
            <h2>Business Owner Portal</h2>
            <p className="lbi-muted">
              Signed in as <strong>{user?.fullName}</strong> ({user?.email})
            </p>
          </div>
          {businesses.length > 0 && (
            <label className="lbi-field">
              <span>Active Business</span>
              <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.legalName} ({b.status})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="lbi-tabs" role="tablist" aria-label="Owner Portal Sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`lbi-tab ${tab === t.id ? 'lbi-tab-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {tab === 'onboarding' && accessToken && (
        <BusinessOnboardingWizard
          token={accessToken}
          onCreated={(biz) => {
            setBusinesses((prev) => [biz, ...prev]);
            setSelectedId(biz.id);
            setTab('overview');
          }}
        />
      )}

      {tab === 'overview' && (
        <section className="lbi-card">
          {loading ? (
            <p className="lbi-muted">Loading business overview...</p>
          ) : !activeBiz ? (
            <div>
              <h3>No Business Registered Yet</h3>
              <p className="lbi-muted">
                Register your local business to start tracking financials, inventory, projects, and
                investor readiness.
              </p>
              <button type="button" className="lbi-btn" onClick={() => setTab('onboarding')}>
                Start Business Onboarding
              </button>
            </div>
          ) : (
            <div className="lbi-stack">
              <div className="lbi-status-row">
                <div>
                  <h3>{activeBiz.legalName}</h3>
                  <p className="lbi-muted">
                    {activeBiz.categoryName} — {activeBiz.city}, {activeBiz.district},{' '}
                    {activeBiz.state}
                  </p>
                </div>
                <div>
                  <span className="lbi-badge">Status: {activeBiz.status}</span>{' '}
                  <span className="lbi-badge">Visibility: {activeBiz.visibilityTier}</span>
                  {activeBiz.status === 'DRAFT' && (
                    <button
                      type="button"
                      className="lbi-btn"
                      style={{ marginLeft: '0.5rem' }}
                      onClick={() => void handleSubmitVerification()}
                    >
                      Submit for Verification
                    </button>
                  )}
                </div>
              </div>

              {finOverview && (
                <div className="lbi-grid">
                  <article className="lbi-card">
                    <p className="lbi-muted">Revenue ({finOverview.period})</p>
                    <strong>{formatInrFromPaise(finOverview.totals.revenuePaise)}</strong>
                  </article>
                  <article className="lbi-card">
                    <p className="lbi-muted">Net Profit</p>
                    <strong>{formatInrFromPaise(finOverview.totals.netProfitPaise)}</strong>
                  </article>
                  <article className="lbi-card">
                    <p className="lbi-muted">Net Cash Flow</p>
                    <strong>{formatInrFromPaise(finOverview.totals.netCashFlowPaise)}</strong>
                  </article>
                  <article className="lbi-card">
                    <p className="lbi-muted">Receivables / Payables</p>
                    <strong>
                      {formatInrFromPaise(finOverview.receivablesPaise)} /{' '}
                      {formatInrFromPaise(finOverview.payablesPaise)}
                    </strong>
                  </article>
                </div>
              )}

              {opsOverview && (
                <p className="lbi-muted">
                  Low-stock alerts: <strong>{opsOverview.lowStock.length}</strong> | Active
                  projects: <strong>{opsOverview.projectVariance.length}</strong> | Delayed
                  milestones: <strong>{opsOverview.delayedMilestones.length}</strong>
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'documents' && accessToken && activeBiz && (
        <DocumentIntelligenceSection token={accessToken} businessId={activeBiz.id} />
      )}
      {tab === 'finance' && accessToken && activeBiz && (
        <OwnerFinanceSection token={accessToken} businessId={activeBiz.id} />
      )}
      {tab === 'industrial' && accessToken && activeBiz && (
        <OwnerIndustrialSection token={accessToken} businessId={activeBiz.id} />
      )}
      {tab === 'analytics' && accessToken && activeBiz && (
        <div className="lbi-stack">
          <R2RiskScorePanel token={accessToken} businessId={activeBiz.id} />
          <OwnerAnalyticsAiSection token={accessToken} businessId={activeBiz.id} />
        </div>
      )}
      {tab === 'deals' && accessToken && (
        <DealsWorkspaceSection
          token={accessToken}
          portalRole="BUSINESS_OWNER"
          defaultBusinessId={activeBiz?.id}
        />
      )}
      {tab === 'investor' && accessToken && activeBiz && (
        <OwnerInvestorSettingsSection token={accessToken} businessId={activeBiz.id} />
      )}
      {tab === 'website' && accessToken && activeBiz && (
        <OwnerWebsiteSection
          accessToken={accessToken}
          businessId={activeBiz.id}
          businessName={activeBiz.legalName}
        />
      )}

      {accessToken && (
        <MasterAIAssistantDrawer
          token={accessToken}
          portalType="BUSINESS_OWNER"
          businessId={activeBiz?.id}
        />
      )}
    </div>
  );
}
