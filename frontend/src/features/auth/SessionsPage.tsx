import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { useAuth } from '../../app/AuthProvider';
import { ApiRequestError, type SessionItem } from '../../types/auth';

export function SessionsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    if (!auth.accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.getSessions(auth.accessToken);
      setSessions(res.sessions);
    } catch (err) {
      if (err instanceof ApiRequestError && err.statusCode === 401) {
        auth.markSessionExpired();
        navigate('/login?expired=1', { replace: true });
        return;
      }
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load sessions.');
    } finally {
      setLoading(false);
    }
  }, [auth, navigate]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (sessionId: string) => {
    if (!auth.accessToken) return;
    try {
      await authApi.revokeSession(auth.accessToken, sessionId);
      if (sessionId === auth.sessionId) {
        navigate('/login', { replace: true });
        auth.markSessionExpired();
        return;
      }
      await loadSessions();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to revoke session.');
    }
  };

  const handleLogoutAll = async () => {
    navigate('/login', { replace: true });
    await auth.logoutAll();
  };

  return (
    <section className="lbi-card">
      <div className="lbi-status-row">
        <div>
          <h2>Active Devices & Sessions</h2>
          <p className="lbi-muted">
            Review devices signed into your account and revoke any unrecognized session immediately.
          </p>
        </div>
        <button type="button" className="lbi-btn lbi-btn-secondary" onClick={handleLogoutAll}>
          Revoke All Sessions
        </button>
      </div>

      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="lbi-muted">Loading sessions...</p>
      ) : sessions.length === 0 ? (
        <p className="lbi-muted">No session records found.</p>
      ) : (
        <div className="lbi-grid">
          {sessions.map((s) => (
            <article key={s.id} className="lbi-card">
              <h3>
                {s.deviceName}{' '}
                {s.id === auth.sessionId && <span className="lbi-badge">Current</span>}
              </h3>
              <p className="lbi-muted">Status: {s.status}</p>
              <p className="lbi-muted">IP: {s.ipAddress}</p>
              <p className="lbi-muted">Last Used: {new Date(s.lastUsedAt).toLocaleString()}</p>
              {s.status === 'ACTIVE' && (
                <button
                  type="button"
                  className="lbi-btn lbi-btn-secondary"
                  onClick={() => void handleRevoke(s.id)}
                >
                  Revoke Session
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
