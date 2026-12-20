import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  investorApi,
  type InvestorAiResearchResponse,
  type InvestorPortfolioResponse,
  type OpportunityDossier,
  type OpportunitySummary,
} from '../../api/investorApi';
import { formatInrFromPaise } from '../../api/ownerApi';
import { useAuth } from '../../app/AuthProvider';
import { ApiRequestError } from '../../types/auth';
import {
  InvestorDecisionResearchPanel,
  InvestorMasterComparePanel,
} from '../ai-assistant/InvestorDecisionIntelligencePanel';
import { MasterAIAssistantDrawer } from '../ai-assistant/MasterAIAssistantDrawer';
import { MasterAiWorkspaceSection } from '../ai-assistant/MasterAiWorkspaceSection';
import { R2RiskScorePanel } from '../ai-assistant/R2RiskScorePanel';
import { DealsWorkspaceSection } from '../deals/DealsWorkspaceSection';
import { InvestorIntelligenceGraphsSection } from './InvestorIntelligenceGraphsSection';
import { InvestorVirtualMarketSection } from './InvestorVirtualMarketSection';

type InvestorTab =
  | 'dashboard'
  | 'graphs'
  | 'master-ai'
  | 'virtual-market'
  | 'discover'
  | 'research'
  | 'deals'
  | 'watchlist'
  | 'onboarding';

const TABS: Array<{ id: InvestorTab; label: string }> = [
  { id: 'dashboard', label: 'Portfolio & Dashboard' },
  { id: 'graphs', label: 'Analytics & 20 Graphs' },
  { id: 'master-ai', label: 'Master AI Workspace' },
  { id: 'virtual-market', label: 'Virtual Market (Paper Trade)' },
  { id: 'discover', label: 'Discover Opportunities' },
  { id: 'research', label: 'Research & AI Analyst' },
  { id: 'deals', label: 'Deals & Milestones' },
  { id: 'watchlist', label: 'Watchlists & Compare' },
  { id: 'onboarding', label: 'Profile & KYC' },
];

export function InvestorPortalPage() {
  const { user, accessToken } = useAuth();
  const [tab, setTab] = useState<InvestorTab>('dashboard');
  const [portfolio, setPortfolio] = useState<InvestorPortfolioResponse | null>(null);
  const [onboarding, setOnboarding] = useState<{
    steps: Record<string, boolean | string | number>;
    verificationNotice: string;
  } | null>(null);
  const [opportunities, setOpportunities] = useState<OpportunitySummary[]>([]);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [selectedBizId, setSelectedBizId] = useState<string>('');
  const [dossier, setDossier] = useState<OpportunityDossier | null>(null);
  const [aiResearch, setAiResearch] = useState<InvestorAiResearchResponse | null>(null);
  const [watchlist, setWatchlist] = useState<
    Array<{
      id: string;
      businessId: string;
      businessName?: string;
      folderName: string;
      privateNotes?: string;
    }>
  >([]);
  const [comparisons, setComparisons] = useState<
    Array<{
      _id: string;
      name: string;
      financialYear: string;
      snapshot: Array<{
        businessId: string;
        legalName: string;
        categoryName: string;
        district: string;
        revenuePaise: number;
        netProfitPaise: number;
        lowStockAlerts: number;
      }>;
    }>
  >([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [eoiAmountRupees, setEoiAmountRupees] = useState('500000');
  const [eoiNote, setEoiNote] = useState('');
  const [panInput, setPanInput] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [investorType, setInvestorType] = useState('INDIVIDUAL');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!accessToken) return;
    setError(null);
    try {
      const [port, onb, wl, comps] = await Promise.all([
        investorApi.getPortfolio(accessToken),
        investorApi.getOnboardingStatus(accessToken),
        investorApi.listWatchlist(accessToken),
        investorApi.listComparisons(accessToken),
      ]);
      setPortfolio(port);
      setOnboarding(onb);
      setWatchlist(wl.watchlist);
      setComparisons(comps.comparisons);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load investor dashboard.');
    }
  }, [accessToken]);

  const loadOpportunities = useCallback(async () => {
    if (!accessToken) return;
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (stateFilter.trim()) params.set('state', stateFilter.trim());
    const q = params.toString() ? `?${params.toString()}` : '';
    try {
      const res = await investorApi.discoverOpportunities(accessToken, q);
      setOpportunities(res.opportunities);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load opportunities.');
    }
  }, [accessToken, search, stateFilter]);

  useEffect(() => {
    void loadDashboard();
    void loadOpportunities();
  }, [loadDashboard, loadOpportunities]);

  const openResearch = async (businessId: string) => {
    if (!accessToken) return;
    setSelectedBizId(businessId);
    setAiResearch(null);
    setTab('research');
    setError(null);
    try {
      setDossier(await investorApi.getOpportunityDossier(accessToken, businessId));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load business dossier.');
    }
  };

  const handleRunAi = async () => {
    if (!accessToken || !selectedBizId) return;
    setError(null);
    try {
      setAiResearch(await investorApi.runAiResearch(accessToken, selectedBizId));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to run AI research.');
    }
  };

  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedBizId) return;
    setError(null);
    try {
      await investorApi.addDueDiligenceNote(accessToken, {
        businessId: selectedBizId,
        title: noteTitle,
        content: noteContent,
      });
      setNoteTitle('');
      setNoteContent('');
      await openResearch(selectedBizId);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to save note.');
    }
  };

  const handleAddWatchlist = async (businessId: string) => {
    if (!accessToken) return;
    setError(null);
    try {
      await investorApi.addWatchlist(accessToken, { businessId, folderName: 'Shortlist' });
      setStatusMsg('Added business to Shortlist watchlist.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update watchlist.');
    }
  };

  const handleCompare = async () => {
    if (!accessToken || compareIds.length < 2) return;
    setError(null);
    try {
      await investorApi.createComparison(accessToken, {
        name: `Comparison (${new Date().toISOString().slice(0, 10)})`,
        businessIds: compareIds,
      });
      setStatusMsg('Side-by-side comparison saved.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to save comparison.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    try {
      await investorApi.upsertProfile(accessToken, { displayName, investorType });
      setStatusMsg('Investor profile updated.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update investor profile.');
    }
  };

  const handleSubmitKyc = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !panInput.trim()) return;
    setError(null);
    try {
      await investorApi.submitKyc(accessToken, {
        pan: panInput.trim().toUpperCase(),
        documentStorageKeys: ['private/kyc/pan-card.pdf'],
      });
      setStatusMsg('Investor KYC submitted for manual administrative review.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit KYC.');
    }
  };

  const handleSubmitInterest = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedBizId) return;
    setError(null);
    try {
      await investorApi.submitInterest(accessToken, {
        businessId: selectedBizId,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: Math.max(0, Math.round(Number(eoiAmountRupees || 0) * 100)),
        note: eoiNote.trim() || 'Non-binding expression of interest submitted via Investor Portal.',
      });
      setEoiNote('');
      setStatusMsg('Non-binding expression of interest submitted to business owner.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit interest.');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <h2>Investor Portal</h2>
        <p className="lbi-muted">
          Signed in as <strong>{user?.fullName}</strong> ({user?.email}) — Verified business
          discovery, due diligence, and non-binding expressions of interest.
        </p>

        <div className="lbi-tabs" role="tablist" aria-label="Investor Portal Sections">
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
      {statusMsg && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {statusMsg}
        </div>
      )}

      {tab === 'dashboard' && portfolio && (
        <div className="lbi-stack">
          <section className="lbi-card">
            <h3>Portfolio & Commitments Overview</h3>
            <p className="lbi-muted">{portfolio.legalNotice}</p>
            <div className="lbi-grid">
              <article className="lbi-card">
                <p className="lbi-muted">Indicative Commitments (Estimate Only)</p>
                <strong>
                  {formatInrFromPaise(portfolio.summary.totalIndicativeCommitmentPaise)}
                </strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Accepted Indicative Interests</p>
                <strong>
                  {formatInrFromPaise(portfolio.summary.acceptedIndicativeCommitmentPaise)}
                </strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Watchlist Businesses</p>
                <strong>{portfolio.summary.watchlistCount}</strong>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Open Due-Diligence Tasks</p>
                <strong>{portfolio.summary.openDueDiligenceTasks}</strong>
              </article>
            </div>
          </section>

          {onboarding && (
            <section className="lbi-card">
              <h3>Investor Onboarding Checklist</h3>
              <p className="lbi-muted">{onboarding.verificationNotice}</p>
              <ul>
                <li>Profile completed: {onboarding.steps.profileCompleted ? 'Yes' : 'Pending'}</li>
                <li>
                  Preferences configured:{' '}
                  {onboarding.steps.preferencesCompleted ? 'Yes' : 'Pending'}
                </li>
                <li>
                  Financial suitability declared:{' '}
                  {onboarding.steps.financialSuitabilityDeclared ? 'Yes' : 'Pending'}
                </li>
                <li>KYC status: {String(onboarding.steps.kycStatus)}</li>
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === 'discover' && (
        <section className="lbi-card">
          <h3>Discover Verified Business Opportunities</h3>
          <div className="lbi-form lbi-form-grid">
            <label className="lbi-field">
              <span>Search Business</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by business name"
              />
            </label>
            <label className="lbi-field">
              <span>State</span>
              <input
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                placeholder="Andhra Pradesh"
              />
            </label>
            <div>
              <button type="button" className="lbi-btn" onClick={() => void loadOpportunities()}>
                Filter Opportunities
              </button>
            </div>
          </div>

          {opportunities.length === 0 ? (
            <p className="lbi-muted" style={{ marginTop: '1rem' }}>
              No verified disclosed businesses match the current filter.
            </p>
          ) : (
            <div className="lbi-grid">
              {opportunities.map((op) => (
                <article key={op.id} className="lbi-card">
                  <h4>{op.legalName}</h4>
                  <p className="lbi-muted">
                    {op.categoryName} — {op.city}, {op.district}, {op.state}
                  </p>
                  <div className="lbi-status-row">
                    <button
                      type="button"
                      className="lbi-btn"
                      onClick={() => void openResearch(op.id)}
                    >
                      Research Dossier
                    </button>
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => void handleAddWatchlist(op.id)}
                    >
                      Watchlist
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'research' && (
        <section className="lbi-card">
          <h3>Business Research & AI Investor Analyst</h3>
          {!dossier ? (
            <p className="lbi-muted">
              Select a verified business from Discover Opportunities to open its due-diligence
              dossier.
            </p>
          ) : (
            <div className="lbi-stack">
              <div className="lbi-status-row">
                <div>
                  <h4>{dossier.business.legalName}</h4>
                  <p className="lbi-muted">
                    {dossier.business.categoryName} | Verification:{' '}
                    {dossier.business.verificationStatus} | Period:{' '}
                    {dossier.financialPerformance.financialYear}
                  </p>
                </div>
                <button type="button" className="lbi-btn" onClick={() => void handleRunAi()}>
                  Run AI Research Summary
                </button>
              </div>

              <div className="lbi-grid">
                <article className="lbi-card">
                  <p className="lbi-muted">Disclosed Revenue</p>
                  <strong>
                    {formatInrFromPaise(dossier.financialPerformance.totals.revenuePaise)}
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Disclosed Net Profit</p>
                  <strong>
                    {formatInrFromPaise(dossier.financialPerformance.totals.netProfitPaise)}
                  </strong>
                </article>
                <article className="lbi-card">
                  <p className="lbi-muted">Low-Stock / Over-Budget Signals</p>
                  <strong>
                    {dossier.operationalIndicators.lowStockAlerts} /{' '}
                    {dossier.operationalIndicators.overBudgetProjects}
                  </strong>
                </article>
              </div>

              {aiResearch && (
                <div className="lbi-card">
                  {aiResearch.ai.available ? (
                    <div className="lbi-alert lbi-alert-success">
                      <strong>AI Research ({aiResearch.ai.provider}):</strong>{' '}
                      {aiResearch.ai.narrative}
                    </div>
                  ) : (
                    <div className="lbi-alert lbi-alert-warning" role="status">
                      <strong>AI Unavailable:</strong> {aiResearch.ai.reason}
                    </div>
                  )}
                  <p className="lbi-muted">{aiResearch.disclaimer}</p>
                </div>
              )}

              {accessToken && selectedBizId && (
                <>
                  <R2RiskScorePanel token={accessToken} businessId={selectedBizId} />
                  <InvestorDecisionResearchPanel
                    token={accessToken}
                    businessId={selectedBizId}
                    financialYear={dossier.financialPerformance.financialYear}
                  />
                </>
              )}

              <form onSubmit={handleSubmitInterest} className="lbi-form">
                <h4>Submit Non-Binding Expression of Interest</h4>
                <p className="lbi-muted">
                  Informational expression only. No real-money securities trading or withdrawals.
                </p>
                <div className="lbi-grid">
                  <label className="lbi-field">
                    <span>Indicative Amount (INR)</span>
                    <input
                      type="number"
                      min="0"
                      value={eoiAmountRupees}
                      onChange={(e) => setEoiAmountRupees(e.target.value)}
                    />
                  </label>
                  <label className="lbi-field">
                    <span>Message to Business Owner</span>
                    <input
                      value={eoiNote}
                      onChange={(e) => setEoiNote(e.target.value)}
                      placeholder="Request financial statements or site visit"
                    />
                  </label>
                </div>
                <button type="submit" className="lbi-btn">
                  Submit Non-Binding Interest
                </button>
              </form>

              <form onSubmit={handleSaveNote} className="lbi-form">
                <h4>Private Due-Diligence Note (Visible Only to You)</h4>
                <label className="lbi-field">
                  <span>Title</span>
                  <input
                    required
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                  />
                </label>
                <label className="lbi-field">
                  <span>Notes / Questions</span>
                  <input
                    required
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                  />
                </label>
                <button type="submit" className="lbi-btn">
                  Save Private Note
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {tab === 'watchlist' && (
        <section className="lbi-card">
          <h3>Watchlists ({watchlist.length}) & Side-by-Side Comparison</h3>
          {watchlist.length === 0 ? (
            <p className="lbi-muted">No saved businesses in your watchlist yet.</p>
          ) : (
            <div className="lbi-stack">
              {watchlist.map((w) => (
                <label key={w.id} className="lbi-inline-check">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(w.businessId)}
                    onChange={(e) =>
                      setCompareIds((prev) =>
                        e.target.checked
                          ? [...prev, w.businessId]
                          : prev.filter((id) => id !== w.businessId),
                      )
                    }
                  />
                  <span>
                    [{w.folderName}] {w.businessName ?? `Business ${w.businessId}`}
                  </span>
                </label>
              ))}
              <button
                type="button"
                className="lbi-btn"
                disabled={compareIds.length < 2}
                onClick={() => void handleCompare()}
              >
                Compare Selected ({compareIds.length})
              </button>
            </div>
          )}

          {accessToken && (
            <div style={{ marginTop: '1rem' }}>
              <InvestorMasterComparePanel token={accessToken} businessIds={compareIds} />
            </div>
          )}

          {comparisons.length > 0 && (
            <div className="lbi-stack" style={{ marginTop: '1rem' }}>
              <h4>Saved Comparison History</h4>
              {comparisons.map((c) => (
                <article key={c._id} className="lbi-card">
                  <strong>
                    {c.name} ({c.financialYear})
                  </strong>
                  <div className="lbi-table-wrap">
                    <table className="lbi-table">
                      <thead>
                        <tr>
                          <th>Business</th>
                          <th>District</th>
                          <th>Revenue</th>
                          <th>Net Profit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.snapshot.map((s) => (
                          <tr key={s.businessId}>
                            <td>{s.legalName}</td>
                            <td>{s.district}</td>
                            <td>{formatInrFromPaise(s.revenuePaise)}</td>
                            <td>{formatInrFromPaise(s.netProfitPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'graphs' && accessToken && (
        <InvestorIntelligenceGraphsSection token={accessToken} />
      )}

      {tab === 'deals' && accessToken && (
        <DealsWorkspaceSection
          token={accessToken}
          portalRole="INVESTOR"
          defaultBusinessId={selectedBizId || opportunities[0]?.id || ''}
          availableBusinesses={opportunities.map((o) => ({ id: o.id, name: o.legalName }))}
        />
      )}

      {tab === 'onboarding' && (
        <section className="lbi-card">
          <h3>Investor Profile & Onboarding</h3>
          <form onSubmit={handleSaveProfile} className="lbi-form">
            <label className="lbi-field">
              <span>Display / Organization Name</span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Individual or Family Office name"
              />
            </label>
            <label className="lbi-field">
              <span>Investor Type</span>
              <select value={investorType} onChange={(e) => setInvestorType(e.target.value)}>
                <option value="INDIVIDUAL">Individual</option>
                <option value="ANGEL">Angel</option>
                <option value="FAMILY_OFFICE">Family Office</option>
                <option value="INSTITUTIONAL">Institutional / Organization</option>
              </select>
            </label>
            <button type="submit" className="lbi-btn">
              Save Investor Profile
            </button>
          </form>

          <hr className="lbi-divider" />
          <h4>Submit KYC Verification (Manual Admin Review)</h4>
          <form onSubmit={handleSubmitKyc} className="lbi-form">
            <label className="lbi-field">
              <span>Indian PAN Number (stored hashed + masked)</span>
              <input
                required
                value={panInput}
                onChange={(e) => setPanInput(e.target.value)}
                placeholder="ABCDE1234F"
              />
            </label>
            <button type="submit" className="lbi-btn">
              Submit KYC for Verification
            </button>
          </form>
        </section>
      )}

      {tab === 'master-ai' && accessToken && (
        <MasterAiWorkspaceSection
          token={accessToken}
          portalRole="INVESTOR"
          businesses={opportunities.map((o) => ({
            id: o.id,
            label: `${o.legalName} (${o.district})`,
          }))}
          defaultBusinessId={selectedBizId || opportunities[0]?.id}
        />
      )}

      {tab === 'virtual-market' && accessToken && (
        <InvestorVirtualMarketSection token={accessToken} />
      )}

      {accessToken && (
        <MasterAIAssistantDrawer
          token={accessToken}
          portalType="INVESTOR"
          businessId={selectedBizId || undefined}
          compareBusinessIds={compareIds}
        />
      )}
    </div>
  );
}
