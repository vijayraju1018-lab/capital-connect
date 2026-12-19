import { useCallback, useEffect, useState } from 'react';
import {
  adminApi,
  type AdminAiReportData,
  type AdminAnalyticsData,
  type AdminBusinessDocumentRow,
  type AdminComplianceCaseRow,
  type AdminOpportunityRow,
  type AdminSupportTicketRow,
  type PlatformConfigData,
} from '../../api/adminApi';

interface SectionProps {
  accessToken: string;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminOpportunitiesSection({ accessToken, onFeedback, onError }: SectionProps) {
  const [rows, setRows] = useState<AdminOpportunityRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState(
    'Reviewed against verified business disclosure requirements.',
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = statusFilter ? `status=${encodeURIComponent(statusFilter)}` : '';
      const res = await adminApi.listOpportunities(accessToken, q);
      setRows(res.opportunities);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load opportunities');
    } finally {
      setLoading(false);
    }
  }, [accessToken, statusFilter, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (
    id: string,
    decision: 'PUBLISHED' | 'REJECTED' | 'CORRECTION_REQUIRED' | 'UNPUBLISHED',
  ) => {
    try {
      await adminApi.reviewOpportunity(accessToken, id, decision, reason);
      onFeedback(`Opportunity updated to ${decision}.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to review opportunity');
    }
  };

  return (
    <section className="lbi-card">
      <div className="lbi-status-row">
        <h3>Investment Opportunity Governance</h3>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="PENDING_REVIEW">Pending Review</option>
          <option value="PUBLISHED">Published</option>
          <option value="CORRECTION_REQUIRED">Correction Required</option>
          <option value="REJECTED">Rejected</option>
          <option value="UNPUBLISHED">Unpublished</option>
        </select>
      </div>
      <p className="lbi-muted">
        Informational disclosure governance only. No real-money investment execution or brokerage is
        enabled on LBI.
      </p>
      <label className="lbi-field">
        <span>Administrative Decision Reason</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {loading ? (
        <p className="lbi-muted">Loading opportunities...</p>
      ) : rows.length === 0 ? (
        <p className="lbi-muted">No investment opportunities match the current filter.</p>
      ) : (
        <table className="lbi-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Stage</th>
              <th>Target (INR)</th>
              <th>Status</th>
              <th>Reports</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o._id}>
                <td>{o.title}</td>
                <td>{o.businessStage}</td>
                <td>₹{(o.targetAmountPaise / 100).toLocaleString('en-IN')}</td>
                <td>
                  <span className="lbi-badge">{o.publicationStatus}</span>
                </td>
                <td>{o.reportCount}</td>
                <td>
                  <button
                    type="button"
                    className="lbi-btn"
                    onClick={() => void decide(o._id, 'PUBLISHED')}
                  >
                    Publish
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void decide(o._id, 'CORRECTION_REQUIRED')}
                  >
                    Request Fix
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void decide(o._id, 'UNPUBLISHED')}
                  >
                    Unpublish
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AdminDocumentsSection({ accessToken, onFeedback, onError }: SectionProps) {
  const [docs, setDocs] = useState<AdminBusinessDocumentRow[]>([]);
  const [agreements, setAgreements] = useState<
    Array<{ id: string; templateTitle: string; version: string; isActive: boolean }>
  >([]);
  const [comment, setComment] = useState('Verified document legibility and metadata.');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listDocuments(accessToken);
      setDocs(res.businessDocuments);
      setAgreements(res.agreements);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [accessToken, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const review = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    try {
      await adminApi.reviewDocument(accessToken, id, status, comment);
      onFeedback(`Document marked ${status}.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Document review failed');
    }
  };

  const auditedDownload = async (id: string) => {
    try {
      const res = await adminApi.downloadDocumentAudit(accessToken, id);
      onFeedback(
        `Authorized access audited for ${res.fileName} (logged: ${String(res.auditLogged)}).`,
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Authorized download failed');
    }
  };

  return (
    <section className="lbi-card">
      <h3>Document Review &amp; Audited Access</h3>
      <p className="lbi-muted">
        Private business and investor documents are never publicly exposed. Every review and
        download creates an immutable audit record.
      </p>
      <label className="lbi-field">
        <span>Reviewer Comment</span>
        <input value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      {loading ? (
        <p className="lbi-muted">Loading documents...</p>
      ) : docs.length === 0 ? (
        <p className="lbi-muted">No business documents uploaded yet.</p>
      ) : (
        <table className="lbi-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>File</th>
              <th>Access</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d._id}>
                <td>{d.documentType}</td>
                <td>{d.fileName}</td>
                <td>{d.accessLevel}</td>
                <td>
                  <span className="lbi-badge">{d.status}</span>
                </td>
                <td>
                  <button
                    type="button"
                    className="lbi-btn"
                    onClick={() => void review(d._id, 'APPROVED')}
                  >
                    Approve
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void review(d._id, 'REJECTED')}
                  >
                    Reject
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void auditedDownload(d._id)}
                  >
                    Audited Access
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {agreements.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <h4>Active Platform Agreements</h4>
          <ul>
            {agreements.map((a) => (
              <li key={a.id}>
                {a.templateTitle} — v{a.version}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function AdminComplianceSection({ accessToken, onFeedback, onError }: SectionProps) {
  const [cases, setCases] = useState<AdminComplianceCaseRow[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [caseType, setCaseType] = useState('SUSPICIOUS_ACTIVITY');
  const [severity, setSeverity] = useState('MEDIUM');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listComplianceCases(accessToken);
      setCases(res.cases);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load compliance cases');
    } finally {
      setLoading(false);
    }
  }, [accessToken, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const createCase = async () => {
    if (!title.trim() || !description.trim()) return;
    try {
      await adminApi.createComplianceCase(accessToken, { caseType, severity, title, description });
      setTitle('');
      setDescription('');
      onFeedback('Compliance review case opened.');
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to open compliance case');
    }
  };

  const updateCaseStatus = async (caseId: string, status: 'INVESTIGATING' | 'RESOLVED') => {
    try {
      await adminApi.updateComplianceCase(accessToken, caseId, {
        status,
        note: `Compliance case transitioned to ${status} via Admin Portal`,
      });
      onFeedback(`Compliance case marked ${status}.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to update compliance case');
    }
  };

  return (
    <section className="lbi-card">
      <h3>Compliance Workspace</h3>
      <div className="lbi-form" style={{ marginBottom: '1rem' }}>
        <div className="lbi-grid">
          <label className="lbi-field">
            <span>Case Type</span>
            <select value={caseType} onChange={(e) => setCaseType(e.target.value)}>
              <option value="SUSPICIOUS_ACTIVITY">Suspicious Activity</option>
              <option value="POLICY_VIOLATION">Policy Violation</option>
              <option value="INVESTOR_COMPLIANCE_FLAG">Investor Compliance Flag</option>
              <option value="BUSINESS_DISCLOSURE_BREACH">Business Disclosure Breach</option>
              <option value="DOCUMENT_ANOMALY">Document Anomaly</option>
            </select>
          </label>
          <label className="lbi-field">
            <span>Severity</span>
            <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
          </label>
        </div>
        <label className="lbi-field">
          <span>Case Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Describe compliance concern"
          />
        </label>
        <label className="lbi-field">
          <span>Case Details</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Evidence & initial observations"
          />
        </label>
        <button type="button" className="lbi-btn" onClick={() => void createCase()}>
          Open Compliance Case
        </button>
      </div>

      {loading ? (
        <p className="lbi-muted">Loading compliance cases...</p>
      ) : cases.length === 0 ? (
        <p className="lbi-muted">No compliance cases recorded.</p>
      ) : (
        <table className="lbi-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Type</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Title</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c._id}>
                <td>{c.caseCode}</td>
                <td>{c.caseType}</td>
                <td>{c.severity}</td>
                <td>
                  <span className="lbi-badge">{c.status}</span>
                </td>
                <td>{c.title}</td>
                <td>
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void updateCaseStatus(c._id, 'INVESTIGATING')}
                  >
                    Investigate
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn"
                    onClick={() => void updateCaseStatus(c._id, 'RESOLVED')}
                  >
                    Resolve
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AdminSupportSection({ accessToken, onFeedback, onError }: SectionProps) {
  const [tickets, setTickets] = useState<AdminSupportTicketRow[]>([]);
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listSupportTickets(accessToken);
      setTickets(res.tickets);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  }, [accessToken, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateStatus = async (id: string, status: string) => {
    try {
      await adminApi.updateSupportTicket(accessToken, id, {
        status,
        note: `Status transitioned to ${status} by administrator`,
      });
      onFeedback(`Ticket marked ${status}.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to update ticket');
    }
  };

  const respond = async (id: string, visibility: 'USER_VISIBLE' | 'INTERNAL_NOTE') => {
    if (!replyText.trim()) return;
    try {
      await adminApi.respondSupportTicket(accessToken, id, visibility, replyText);
      setReplyText('');
      onFeedback(
        `Added ${visibility === 'INTERNAL_NOTE' ? 'internal note' : 'user-visible reply'}.`,
      );
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to add response');
    }
  };

  return (
    <section className="lbi-card">
      <h3>Support Tickets &amp; Complaints</h3>
      <label className="lbi-field">
        <span>Response / Internal Note Draft</span>
        <input
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder="Type a user-visible response or internal admin note"
        />
      </label>
      {loading ? (
        <p className="lbi-muted">Loading support tickets...</p>
      ) : tickets.length === 0 ? (
        <p className="lbi-muted">No support tickets submitted yet.</p>
      ) : (
        <table className="lbi-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Role</th>
              <th>Subject</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t._id}>
                <td>{t.ticketCode}</td>
                <td>{t.submittedByRole}</td>
                <td>{t.subject}</td>
                <td>{t.priority}</td>
                <td>
                  <span className="lbi-badge">{t.status}</span>
                </td>
                <td>
                  <button
                    type="button"
                    className="lbi-btn"
                    onClick={() => void respond(t._id, 'USER_VISIBLE')}
                  >
                    Reply
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void respond(t._id, 'INTERNAL_NOTE')}
                  >
                    Internal Note
                  </button>{' '}
                  <button
                    type="button"
                    className="lbi-btn lbi-btn-secondary"
                    onClick={() => void updateStatus(t._id, 'RESOLVED')}
                  >
                    Resolve
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AdminAnalyticsSection({ accessToken, onError }: Omit<SectionProps, 'onFeedback'>) {
  const [data, setData] = useState<AdminAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    adminApi
      .getAnalytics(accessToken)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => onError(e instanceof Error ? e.message : 'Failed to load analytics'))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, onError]);

  if (loading)
    return (
      <section className="lbi-card">
        <p className="lbi-muted">Computing platform analytics...</p>
      </section>
    );
  if (!data) return null;

  const maxIndustry = Math.max(1, ...data.industryDistribution.map((i) => i.count));

  return (
    <section className="lbi-card">
      <h3>Platform Business Intelligence Analytics</h3>
      <div className="lbi-kpi-grid">
        <div className="lbi-kpi-box">
          <p className="lbi-kpi-label">Avg Business Turnaround</p>
          <p className="lbi-kpi-value">
            {data.verificationTurnaround.avgBusinessTurnaroundHours !== null
              ? `${data.verificationTurnaround.avgBusinessTurnaroundHours}h`
              : 'N/A'}
          </p>
        </div>
        <div className="lbi-kpi-box">
          <p className="lbi-kpi-label">Avg Investor KYC Turnaround</p>
          <p className="lbi-kpi-value">
            {data.verificationTurnaround.avgInvestorTurnaroundHours !== null
              ? `${data.verificationTurnaround.avgInvestorTurnaroundHours}h`
              : 'N/A'}
          </p>
        </div>
        <div className="lbi-kpi-box">
          <p className="lbi-kpi-label">Recorded Platform Revenue</p>
          <p className="lbi-kpi-value">
            ₹
            {(data.businessPerformanceDistribution.totalRecordedRevenuePaise / 100).toLocaleString(
              'en-IN',
            )}
          </p>
        </div>
      </div>

      <h4 style={{ marginTop: '1.25rem' }}>Industry Distribution</h4>
      {data.industryDistribution.length === 0 ? (
        <p className="lbi-muted">No business industry records yet.</p>
      ) : (
        data.industryDistribution.map((item) => (
          <div key={item.category} style={{ marginBottom: '0.5rem' }}>
            <div className="lbi-status-row">
              <span>{item.category}</span>
              <strong>{item.count}</strong>
            </div>
            <div className="lbi-bar-track">
              <div
                className="lbi-bar-fill"
                style={{ width: `${Math.round((item.count / maxIndustry) * 100)}%` }}
              />
            </div>
          </div>
        ))
      )}
    </section>
  );
}

export function AdminAiAnalystSection({ accessToken, onError }: Omit<SectionProps, 'onFeedback'>) {
  const [mode, setMode] = useState('PLATFORM_SUMMARY');
  const [report, setReport] = useState<AdminAiReportData | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    try {
      const res = await adminApi.runAiAnalyst(accessToken, mode);
      setReport(res);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Admin AI Analyst failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="lbi-card">
      <h3>Admin AI Governance Analyst</h3>
      <p className="lbi-muted">
        Advisory-only analysis over aggregate platform metrics. AI cannot approve, reject, suspend,
        or verify users.
      </p>
      <div className="lbi-status-row">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          aria-label="AI Analysis Mode"
        >
          <option value="PLATFORM_SUMMARY">Platform Activity Summary</option>
          <option value="VERIFICATION_WORKLOAD">Verification Workload Analysis</option>
          <option value="GROWTH_INSIGHTS">Business Growth Insights</option>
          <option value="OPPORTUNITY_ACTIVITY">Opportunity Activity Analysis</option>
          <option value="COMPLIANCE_ASSIST">Compliance Review Assistance</option>
          <option value="MONTHLY_REPORT">Monthly Administrative Report</option>
        </select>
        <button type="button" className="lbi-btn" disabled={running} onClick={() => void run()}>
          {running ? 'Analyzing...' : 'Run Admin Analysis'}
        </button>
      </div>

      {report && (
        <div style={{ marginTop: '1rem' }}>
          <p>
            <span className="lbi-badge">AI Status: {report.aiStatus}</span>{' '}
            <span className="lbi-badge">Advisory Only</span>
          </p>
          <p className="lbi-muted">{report.disclaimer}</p>
          <h4>Deterministic Findings (Database-Backed)</h4>
          <ul>
            {report.deterministicFindings.map((f, idx) => (
              <li key={idx}>{f}</li>
            ))}
          </ul>
          {report.dataGaps.length > 0 && (
            <>
              <h4>Data Gaps</h4>
              <ul>
                {report.dataGaps.map((g, idx) => (
                  <li key={idx}>{g}</li>
                ))}
              </ul>
            </>
          )}
          {report.narrative ? (
            <p>{report.narrative}</p>
          ) : (
            <div className="lbi-alert lbi-alert-warning" role="status">
              External AI provider is currently unavailable or unconfigured; showing deterministic
              database analytics above.
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminSettingsSection({ accessToken, onFeedback, onError }: SectionProps) {
  const [cfg, setCfg] = useState<PlatformConfigData | null>(null);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementMsg, setAnnouncementMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getConfig(accessToken);
      setCfg(res.config);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load platform settings');
    }
  }, [accessToken, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const publishAnnouncement = async () => {
    if (!announcementTitle.trim() || !announcementMsg.trim()) return;
    try {
      const res = await adminApi.updateConfig(accessToken, {
        announcement: {
          title: announcementTitle,
          message: announcementMsg,
          audience: 'ALL',
          active: true,
        },
        reason: 'Published platform announcement via Admin Portal',
      });
      setCfg(res.config);
      setAnnouncementTitle('');
      setAnnouncementMsg('');
      onFeedback('Platform announcement saved.');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to update platform settings');
    }
  };

  if (!cfg)
    return (
      <section className="lbi-card">
        <p className="lbi-muted">Loading platform configuration...</p>
      </section>
    );

  return (
    <section className="lbi-card">
      <h3>Platform Configuration</h3>
      <p className="lbi-muted">
        Non-secret governance configuration. Database URIs, JWT secrets, and AI keys are never
        accessible from this interface.
      </p>
      <p>
        <strong>Tagline:</strong> {cfg.publicContent.tagline} | <strong>Support Email:</strong>{' '}
        {cfg.publicContent.supportEmail}
      </p>
      <p>
        <strong>Industries:</strong> {cfg.industries.join(', ')}
      </p>
      <p>
        <strong>Feature Flags:</strong> Onboarding={String(cfg.featureFlags.businessOnboarding)},
        Discovery={String(cfg.featureFlags.investorDiscovery)}, AI=
        {String(cfg.featureFlags.aiAnalyst)}, Support={String(cfg.featureFlags.supportTickets)}
      </p>
      <div className="lbi-form" style={{ marginTop: '1rem' }}>
        <label className="lbi-field">
          <span>New Announcement Title</span>
          <input value={announcementTitle} onChange={(e) => setAnnouncementTitle(e.target.value)} />
        </label>
        <label className="lbi-field">
          <span>Announcement Message</span>
          <input value={announcementMsg} onChange={(e) => setAnnouncementMsg(e.target.value)} />
        </label>
        <button type="button" className="lbi-btn" onClick={() => void publishAnnouncement()}>
          Publish Announcement
        </button>
      </div>
    </section>
  );
}

export function AdminAuditLogsSection({ accessToken, onError }: Omit<SectionProps, 'onFeedback'>) {
  const [actions, setActions] = useState<
    Array<{
      _id: string;
      action: string;
      adminRole: string;
      targetType: string;
      targetId: string;
      reason: string;
      createdAt: string;
    }>
  >([]);
  const [docAccesses, setDocAccesses] = useState<
    Array<{
      _id: string;
      documentScope: string;
      documentId: string;
      action: string;
      reviewerRole: string;
      createdAt: string;
    }>
  >([]);
  const [notice, setNotice] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const q = actionFilter.trim() ? `action=${encodeURIComponent(actionFilter.trim())}` : '';
      const res = await adminApi.getAuditStream(accessToken, q);
      setActions(res.adminActions);
      setDocAccesses(res.documentAccesses);
      setNotice(res.immutableNotice);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load audit stream');
    }
  }, [accessToken, actionFilter, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="lbi-card">
      <div className="lbi-status-row">
        <h3>Immutable Administrative Audit Logs</h3>
        <input
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Filter by action code"
          aria-label="Filter audit logs by action"
        />
      </div>
      {notice && <p className="lbi-muted">{notice}</p>}
      <table className="lbi-table">
        <thead>
          <tr>
            <th>Action</th>
            <th>Role</th>
            <th>Target</th>
            <th>Reason</th>
          </tr>
        </thead>
        <tbody>
          {actions.map((a) => (
            <tr key={a._id}>
              <td>{a.action}</td>
              <td>{a.adminRole}</td>
              <td>
                {a.targetType}:{a.targetId.slice(-6)}
              </td>
              <td>{a.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {docAccesses.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <h4>Recent Document Access Audits</h4>
          <ul>
            {docAccesses.slice(0, 10).map((d) => (
              <li key={d._id}>
                {d.action} — {d.documentScope} ({d.reviewerRole})
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
