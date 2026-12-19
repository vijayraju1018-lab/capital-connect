import { useCallback, useEffect, useState } from 'react';
import {
  adminApi,
  type AdminBusinessRow,
  type AdminDashboardData,
  type AdminInvestorRow,
} from '../../api/adminApi';
import { useAuth } from '../../app/AuthProvider';
import { ADMIN_ROLES, type SafeUser } from '../../types/auth';
import { MasterAIAssistantDrawer } from '../ai-assistant/MasterAIAssistantDrawer';
import {
  AdminAiAnalystSection,
  AdminAnalyticsSection,
  AdminAuditLogsSection,
  AdminComplianceSection,
  AdminDocumentsSection,
  AdminOpportunitiesSection,
  AdminSettingsSection,
  AdminSupportSection,
} from './AdminGovernanceSections';

type AdminTab =
  | 'dashboard'
  | 'businesses'
  | 'investors'
  | 'users'
  | 'opportunities'
  | 'documents'
  | 'compliance'
  | 'support'
  | 'analytics'
  | 'ai'
  | 'settings'
  | 'audit';

interface NavItem {
  id: AdminTab;
  label: string;
  requiredPermission: string;
}

const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', requiredPermission: 'admin:dashboard:read' },
  {
    id: 'businesses',
    label: 'Businesses & Verification',
    requiredPermission: 'admin:business:read',
  },
  { id: 'investors', label: 'Investors & KYC', requiredPermission: 'admin:investor:read' },
  { id: 'users', label: 'Users & RBAC', requiredPermission: 'admin:users:read' },
  {
    id: 'opportunities',
    label: 'Opportunity Governance',
    requiredPermission: 'admin:opportunity:review',
  },
  { id: 'documents', label: 'Document Review', requiredPermission: 'admin:document:review' },
  {
    id: 'compliance',
    label: 'Compliance Workspace',
    requiredPermission: 'admin:compliance:manage',
  },
  { id: 'support', label: 'Support Tickets', requiredPermission: 'admin:support:manage' },
  { id: 'analytics', label: 'BI Analytics', requiredPermission: 'admin:analytics:read' },
  { id: 'ai', label: 'Admin AI Analyst', requiredPermission: 'admin:ai:use' },
  { id: 'settings', label: 'Platform Settings', requiredPermission: 'admin:config:manage' },
  { id: 'audit', label: 'Audit Logs', requiredPermission: 'admin:audit:read' },
];

export function AdminPortalPage() {
  const { user, accessToken, hasPermission } = useAuth();
  const visibleNav = ADMIN_NAV_ITEMS.filter((item) => hasPermission(item.requiredPermission));

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [businesses, setBusinesses] = useState<AdminBusinessRow[]>([]);
  const [bizSearch, setBizSearch] = useState('');
  const [bizVerifFilter, setBizVerifFilter] = useState('');
  const [bizReason, setBizReason] = useState('Manual administrative verification completed.');

  const [investors, setInvestors] = useState<AdminInvestorRow[]>([]);
  const [invKycFilter, setInvKycFilter] = useState('');
  const [invReason, setInvReason] = useState('Investor KYC documents reviewed manually.');

  const [users, setUsers] = useState<SafeUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userActionReason, setUserActionReason] = useState('Governance action recorded by admin.');

  const token = accessToken ?? '';

  const reportError = useCallback((msg: string) => {
    setFeedback(null);
    setError(msg);
  }, []);

  const reportFeedback = useCallback((msg: string) => {
    setError(null);
    setFeedback(msg);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    try {
      const data = await adminApi.getDashboard(token);
      setDashboard(data);
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Failed to load admin dashboard');
    }
  }, [token, reportError]);

  const loadBusinesses = useCallback(async () => {
    if (!token || !hasPermission('admin:business:read')) return;
    try {
      const params = new URLSearchParams();
      if (bizSearch.trim()) params.set('q', bizSearch.trim());
      if (bizVerifFilter) params.set('verificationStatus', bizVerifFilter);
      const res = await adminApi.listBusinesses(token, params.toString());
      setBusinesses(res.businesses);
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Failed to load businesses');
    }
  }, [token, bizSearch, bizVerifFilter, hasPermission, reportError]);

  const loadInvestors = useCallback(async () => {
    if (!token || !hasPermission('admin:investor:read')) return;
    try {
      const params = new URLSearchParams();
      if (invKycFilter) params.set('kycStatus', invKycFilter);
      const res = await adminApi.listInvestors(token, params.toString());
      setInvestors(res.investors);
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Failed to load investors');
    }
  }, [token, invKycFilter, hasPermission, reportError]);

  const loadUsers = useCallback(async () => {
    if (!token || !hasPermission('admin:users:read')) return;
    try {
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set('q', userSearch.trim());
      const res = await adminApi.listUsers(token, params.toString());
      setUsers(res.users);
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Failed to load users');
    }
  }, [token, userSearch, hasPermission, reportError]);

  useEffect(() => {
    if (activeTab === 'dashboard') void loadDashboard();
    if (activeTab === 'businesses') void loadBusinesses();
    if (activeTab === 'investors') void loadInvestors();
    if (activeTab === 'users') void loadUsers();
  }, [activeTab, loadDashboard, loadBusinesses, loadInvestors, loadUsers]);

  const handleBusinessDecision = async (
    businessId: string,
    decision: 'VERIFIED' | 'REJECTED' | 'ACTION_REQUIRED',
  ) => {
    try {
      await adminApi.reviewBusinessVerification(
        token,
        businessId,
        decision,
        bizReason,
        decision === 'VERIFIED' ? 'INVESTOR_DISCLOSED' : 'OWNER_PRIVATE',
      );
      reportFeedback(`Business verification updated to ${decision}.`);
      await loadBusinesses();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Business review failed');
    }
  };

  const handleInvestorDecision = async (
    userId: string,
    decision: 'VERIFIED' | 'REJECTED' | 'ACTION_REQUIRED',
  ) => {
    try {
      await adminApi.reviewInvestorKyc(token, userId, decision, invReason);
      reportFeedback(`Investor KYC updated to ${decision}.`);
      await loadInvestors();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Investor KYC review failed');
    }
  };

  const handleSuspendUser = async (userId: string) => {
    try {
      await adminApi.suspendUser(token, userId, userActionReason);
      reportFeedback('User account suspended and active sessions revoked.');
      await loadUsers();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to suspend user');
    }
  };

  const handleReactivateUser = async (userId: string) => {
    try {
      await adminApi.reactivateUser(token, userId);
      reportFeedback('User account reactivated.');
      await loadUsers();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to reactivate user');
    }
  };

  const handleAssignRole = async (userId: string, role: string) => {
    try {
      await adminApi.assignUserRole(token, userId, role);
      reportFeedback(`Assigned role ${role}.`);
      await loadUsers();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to assign role');
    }
  };

  const handleRevokeUserSessions = async (userId: string) => {
    try {
      const res = await adminApi.revokeUserSessions(token, userId, userActionReason);
      reportFeedback(`Revoked ${res.revokedSessions} active session(s).`);
      await loadUsers();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to revoke user sessions');
    }
  };

  const handleSuspendBusiness = async (businessId: string) => {
    try {
      await adminApi.suspendBusiness(token, businessId, bizReason);
      reportFeedback('Business suspended and hidden from public/investor discovery.');
      await loadBusinesses();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to suspend business');
    }
  };

  const handleReactivateBusiness = async (businessId: string) => {
    try {
      await adminApi.reactivateBusiness(token, businessId, bizReason);
      reportFeedback('Business reactivated.');
      await loadBusinesses();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to reactivate business');
    }
  };

  const handleFlagInvestorCompliance = async (userId: string) => {
    try {
      await adminApi.addInvestorComplianceFlag(
        token,
        userId,
        'MANUAL_GOVERNANCE_REVIEW',
        'MEDIUM',
        invReason,
      );
      reportFeedback('Compliance flag recorded on investor account.');
      await loadInvestors();
    } catch (e) {
      reportError(e instanceof Error ? e.message : 'Unable to flag investor');
    }
  };

  return (
    <div>
      <section className="lbi-card" style={{ marginBottom: '1rem' }}>
        <div className="lbi-status-row">
          <div>
            <h2 style={{ margin: 0 }}>Admin Governance Portal</h2>
            <p className="lbi-muted" style={{ margin: '0.25rem 0 0' }}>
              Signed in as <strong>{user?.fullName}</strong> ({user?.email}) —{' '}
              <span className="lbi-badge">{user?.role}</span>
            </p>
          </div>
          <span className="lbi-badge">Backend RBAC Enforced</span>
        </div>
      </section>

      {feedback && (
        <div className="lbi-alert lbi-alert-success" role="status" style={{ marginBottom: '1rem' }}>
          {feedback}
        </div>
      )}
      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <div className="lbi-admin-layout">
        <aside className="lbi-admin-sidebar" aria-label="Admin Portal Navigation">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`lbi-admin-nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => {
                setError(null);
                setFeedback(null);
                setActiveTab(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
        </aside>

        <div>
          {activeTab === 'dashboard' && (
            <section className="lbi-card">
              <div className="lbi-status-row">
                <h3>Platform Governance Dashboard</h3>
                <button
                  type="button"
                  className="lbi-btn lbi-btn-secondary"
                  onClick={() => void loadDashboard()}
                >
                  Refresh Metrics
                </button>
              </div>
              {!dashboard ? (
                <p className="lbi-muted">Loading database-backed governance metrics...</p>
              ) : (
                <>
                  <div className="lbi-kpi-grid">
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Registered Users</p>
                      <p className="lbi-kpi-value">{dashboard.kpis.totalUsers}</p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Business Owners / Investors / Customers</p>
                      <p className="lbi-kpi-value">
                        {dashboard.kpis.businessOwners} / {dashboard.kpis.investors} /{' '}
                        {dashboard.kpis.customers}
                      </p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Businesses (Verified / Total)</p>
                      <p className="lbi-kpi-value">
                        {dashboard.kpis.verifiedBusinesses} / {dashboard.kpis.registeredBusinesses}
                      </p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Pending Verifications (Biz / Inv)</p>
                      <p className="lbi-kpi-value">
                        {dashboard.kpis.pendingBusinessVerifications} /{' '}
                        {dashboard.kpis.pendingInvestorVerifications}
                      </p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Active Opportunities</p>
                      <p className="lbi-kpi-value">{dashboard.kpis.activeOpportunities}</p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Investor Enquiries</p>
                      <p className="lbi-kpi-value">{dashboard.kpis.investorEnquiries}</p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Open Support Tickets</p>
                      <p className="lbi-kpi-value">{dashboard.kpis.openSupportTickets}</p>
                    </div>
                    <div className="lbi-kpi-box">
                      <p className="lbi-kpi-label">Open Compliance Cases</p>
                      <p className="lbi-kpi-value">{dashboard.kpis.openComplianceCases}</p>
                    </div>
                  </div>

                  <h4 style={{ marginTop: '1.25rem' }}>Recent Administrative Activity</h4>
                  {dashboard.recentActivity.length === 0 ? (
                    <p className="lbi-muted">No administrative actions recorded yet.</p>
                  ) : (
                    <ul>
                      {dashboard.recentActivity.map((act) => (
                        <li key={act.id}>
                          <strong>{act.action}</strong> ({act.adminRole}) — {act.targetType}:{' '}
                          {act.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}

          {activeTab === 'businesses' && (
            <section className="lbi-card">
              <div className="lbi-status-row">
                <h3>Business Directory &amp; Verification Queue</h3>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    value={bizSearch}
                    onChange={(e) => setBizSearch(e.target.value)}
                    placeholder="Search business..."
                    aria-label="Search businesses"
                  />
                  <select
                    value={bizVerifFilter}
                    onChange={(e) => setBizVerifFilter(e.target.value)}
                    aria-label="Filter verification status"
                  >
                    <option value="">All Verification</option>
                    <option value="PENDING">Pending</option>
                    <option value="UNDER_REVIEW">Under Review</option>
                    <option value="ACTION_REQUIRED">Action Required</option>
                    <option value="VERIFIED">Verified</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
              </div>
              <p className="lbi-muted">
                Manual administrative review only — no government registry verification is claimed.
              </p>
              <label className="lbi-field">
                <span>Verification / Governance Decision Reason</span>
                <input value={bizReason} onChange={(e) => setBizReason(e.target.value)} />
              </label>
              {businesses.length === 0 ? (
                <p className="lbi-muted">No businesses match the current filters.</p>
              ) : (
                <table className="lbi-table">
                  <thead>
                    <tr>
                      <th>Business</th>
                      <th>Location</th>
                      <th>Status</th>
                      <th>Verification</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {businesses.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.legalName}</strong> ({b.categoryName})
                        </td>
                        <td>
                          {b.city}, {b.district}
                        </td>
                        <td>{b.status}</td>
                        <td>
                          <span className="lbi-badge">{b.verificationStatus}</span>
                        </td>
                        <td>
                          {hasPermission('admin:business:verify') && (
                            <>
                              <button
                                type="button"
                                className="lbi-btn"
                                onClick={() => void handleBusinessDecision(b.id, 'VERIFIED')}
                              >
                                Approve
                              </button>{' '}
                              <button
                                type="button"
                                className="lbi-btn lbi-btn-secondary"
                                onClick={() => void handleBusinessDecision(b.id, 'ACTION_REQUIRED')}
                              >
                                Request Info
                              </button>{' '}
                              <button
                                type="button"
                                className="lbi-btn lbi-btn-secondary"
                                onClick={() => void handleBusinessDecision(b.id, 'REJECTED')}
                              >
                                Reject
                              </button>
                            </>
                          )}{' '}
                          {hasPermission('admin:business:manage') && b.status !== 'SUSPENDED' && (
                            <button
                              type="button"
                              className="lbi-btn lbi-btn-secondary"
                              onClick={() => void handleSuspendBusiness(b.id)}
                            >
                              Suspend
                            </button>
                          )}
                          {hasPermission('admin:business:manage') && b.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              className="lbi-btn"
                              onClick={() => void handleReactivateBusiness(b.id)}
                            >
                              Reactivate
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'investors' && (
            <section className="lbi-card">
              <div className="lbi-status-row">
                <h3>Investor Directory &amp; KYC Queue</h3>
                <select
                  value={invKycFilter}
                  onChange={(e) => setInvKycFilter(e.target.value)}
                  aria-label="Filter investor KYC status"
                >
                  <option value="">All KYC Statuses</option>
                  <option value="PENDING">Pending</option>
                  <option value="UNDER_REVIEW">Under Review</option>
                  <option value="ACTION_REQUIRED">Action Required</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
              <label className="lbi-field">
                <span>KYC Decision Reason</span>
                <input value={invReason} onChange={(e) => setInvReason(e.target.value)} />
              </label>
              {investors.length === 0 ? (
                <p className="lbi-muted">No investors match the current filter.</p>
              ) : (
                <table className="lbi-table">
                  <thead>
                    <tr>
                      <th>Investor</th>
                      <th>Type</th>
                      <th>KYC</th>
                      <th>Flags</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {investors.map((inv) => (
                      <tr key={inv.user.id}>
                        <td>
                          <strong>{inv.displayName}</strong> ({inv.user.email})
                        </td>
                        <td>{inv.investorType}</td>
                        <td>
                          <span className="lbi-badge">{inv.kycStatus}</span>
                        </td>
                        <td>{inv.complianceFlagCount}</td>
                        <td>
                          {hasPermission('admin:investor:kyc:review') && (
                            <>
                              <button
                                type="button"
                                className="lbi-btn"
                                onClick={() => void handleInvestorDecision(inv.user.id, 'VERIFIED')}
                              >
                                Approve KYC
                              </button>{' '}
                              <button
                                type="button"
                                className="lbi-btn lbi-btn-secondary"
                                onClick={() =>
                                  void handleInvestorDecision(inv.user.id, 'ACTION_REQUIRED')
                                }
                              >
                                Request Info
                              </button>{' '}
                              <button
                                type="button"
                                className="lbi-btn lbi-btn-secondary"
                                onClick={() => void handleInvestorDecision(inv.user.id, 'REJECTED')}
                              >
                                Reject
                              </button>
                            </>
                          )}{' '}
                          {hasPermission('admin:investor:compliance') && (
                            <button
                              type="button"
                              className="lbi-btn lbi-btn-secondary"
                              onClick={() => void handleFlagInvestorCompliance(inv.user.id)}
                            >
                              Flag
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'users' && (
            <section className="lbi-card">
              <div className="lbi-status-row">
                <h3>User Directory &amp; RBAC Management</h3>
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search email or name..."
                  aria-label="Search users"
                />
              </div>
              <label className="lbi-field">
                <span>Suspension / Governance Reason</span>
                <input
                  value={userActionReason}
                  onChange={(e) => setUserActionReason(e.target.value)}
                />
              </label>
              <table className="lbi-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.fullName}</strong> ({u.email})
                      </td>
                      <td>
                        {hasPermission('super_admin:role:assign') && u.id !== user?.id ? (
                          <select
                            aria-label={`Assign role for ${u.email}`}
                            value={u.role}
                            onChange={(e) => void handleAssignRole(u.id, e.target.value)}
                          >
                            {[...ADMIN_ROLES, 'BUSINESS_OWNER', 'INVESTOR', 'CUSTOMER'].map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="lbi-badge">{u.role}</span>
                        )}
                      </td>
                      <td>{u.status}</td>
                      <td>
                        {u.id !== user?.id &&
                          hasPermission('admin:users:suspend') &&
                          u.status !== 'SUSPENDED' && (
                            <button
                              type="button"
                              className="lbi-btn lbi-btn-secondary"
                              onClick={() => void handleSuspendUser(u.id)}
                            >
                              Suspend
                            </button>
                          )}
                        {u.id !== user?.id &&
                          hasPermission('admin:users:reactivate') &&
                          u.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              className="lbi-btn"
                              onClick={() => void handleReactivateUser(u.id)}
                            >
                              Reactivate
                            </button>
                          )}{' '}
                        {u.id !== user?.id && hasPermission('admin:users:sessions:revoke') && (
                          <button
                            type="button"
                            className="lbi-btn lbi-btn-secondary"
                            onClick={() => void handleRevokeUserSessions(u.id)}
                          >
                            Revoke Sessions
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {activeTab === 'opportunities' && (
            <AdminOpportunitiesSection
              accessToken={token}
              onFeedback={reportFeedback}
              onError={reportError}
            />
          )}
          {activeTab === 'documents' && (
            <AdminDocumentsSection
              accessToken={token}
              onFeedback={reportFeedback}
              onError={reportError}
            />
          )}
          {activeTab === 'compliance' && (
            <AdminComplianceSection
              accessToken={token}
              onFeedback={reportFeedback}
              onError={reportError}
            />
          )}
          {activeTab === 'support' && (
            <AdminSupportSection
              accessToken={token}
              onFeedback={reportFeedback}
              onError={reportError}
            />
          )}
          {activeTab === 'analytics' && (
            <AdminAnalyticsSection accessToken={token} onError={reportError} />
          )}
          {activeTab === 'ai' && (
            <AdminAiAnalystSection accessToken={token} onError={reportError} />
          )}
          {activeTab === 'settings' && (
            <AdminSettingsSection
              accessToken={token}
              onFeedback={reportFeedback}
              onError={reportError}
            />
          )}
          {activeTab === 'audit' && (
            <AdminAuditLogsSection accessToken={token} onError={reportError} />
          )}
        </div>
      </div>

      {token && <MasterAIAssistantDrawer token={token} portalType="ADMIN" />}
    </div>
  );
}
