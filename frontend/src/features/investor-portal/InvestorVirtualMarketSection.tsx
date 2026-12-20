import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatInrFromPaise } from '../../api/ownerApi';
import {
  virtualMarketApi,
  type PaperOrderItem,
  type SimulatedMarketCompanyItem,
  type VirtualWalletResponse,
} from '../../api/virtualMarketApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
}

export function InvestorVirtualMarketSection({ token }: Props) {
  const [walletData, setWalletData] = useState<VirtualWalletResponse | null>(null);
  const [companies, setCompanies] = useState<SimulatedMarketCompanyItem[]>([]);
  const [orders, setOrders] = useState<PaperOrderItem[]>([]);
  const [selectedBizId, setSelectedBizId] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [unitsInput, setUnitsInput] = useState('25');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [w, c, o] = await Promise.all([
        virtualMarketApi.getWallet(token),
        virtualMarketApi.listCompanies(token),
        virtualMarketApi.listOrders(token, 25),
      ]);
      setWalletData(w);
      setCompanies(c.companies);
      setOrders(o.orders);
      if (c.companies.length > 0) {
        setSelectedBizId((prev) => prev || c.companies[0]!.businessId);
      }
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : 'Unable to load virtual paper-trading market.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedCompany = companies.find((c) => c.businessId === selectedBizId) ?? null;
  const parsedUnits = Math.max(1, Math.floor(Number(unitsInput) || 0));
  const estimatedOrderPaise = selectedCompany ? selectedCompany.simulatedUnitPricePaise * parsedUnits : 0;

  const handleOrderSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBizId || parsedUnits < 1) return;
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await virtualMarketApi.placeOrder(token, {
        businessId: selectedBizId,
        side,
        units: parsedUnits,
        note: note.trim() || undefined,
      });
      setStatusMsg(
        `Simulated ${res.order.side} executed: ${res.order.units} units of ${res.order.businessName} (${formatInrFromPaise(res.order.totalAmountPaise)}) — PAPER TRADE ONLY.`,
      );
      setNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Simulated paper order failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetWallet = async () => {
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      await virtualMarketApi.resetWallet(token);
      setStatusMsg('Virtual paper-trading wallet reset to ₹10,00,000.00 (Simulated).');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to reset virtual wallet.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="lbi-stack" data-testid="investor-virtual-market-section">
      {/* Mandatory Non-Real-Money Simulation Disclaimer Banner */}
      <section className="lbi-card" style={{ borderColor: 'var(--lbi-warning)' }}>
        <div className="lbi-status-row">
          <div>
            <span className="lbi-badge" style={{ borderColor: 'var(--lbi-warning)' }}>
              PAPER TRADE / VIRTUAL INVESTMENT — SIMULATED ONLY
            </span>
            <h3 style={{ marginTop: '0.5rem', marginBottom: '0.25rem' }}>
              Investor Virtual Market &amp; Paper-Trading Simulator
            </h3>
            <p className="lbi-muted" style={{ margin: 0 }}>
              {walletData?.disclaimer ??
                'PAPER TRADE / VIRTUAL INVESTMENT — SIMULATED ONLY. No real-money settlement, brokerage, or live exchange trading is performed.'}
            </p>
          </div>
          <button
            type="button"
            className="lbi-btn lbi-btn-secondary"
            disabled={submitting || loading}
            onClick={() => void handleResetWallet()}
          >
            Reset ₹10,00,000 Virtual Wallet
          </button>
        </div>
      </section>

      {statusMsg && (
        <div className="lbi-alert lbi-alert-success" role="status">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading && !walletData ? (
        <section className="lbi-card">
          <p className="lbi-muted">Loading simulated virtual wallet &amp; approved market companies...</p>
        </section>
      ) : (
        <>
          {/* Virtual Wallet KPI Summary */}
          {walletData && (
            <section className="lbi-grid">
              <article className="lbi-card">
                <p className="lbi-muted">Virtual Cash Available</p>
                <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                  {formatInrFromPaise(walletData.wallet.cashBalancePaise)}
                </strong>
                <p className="lbi-muted" style={{ fontSize: '0.78rem', marginBottom: 0 }}>
                  Initial Grant: {formatInrFromPaise(walletData.wallet.initialBalancePaise)}
                </p>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Paper Holdings Value</p>
                <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                  {formatInrFromPaise(walletData.wallet.holdingsMarketValuePaise)}
                </strong>
                <p className="lbi-muted" style={{ fontSize: '0.78rem', marginBottom: 0 }}>
                  Active Positions: {walletData.holdings.length}
                </p>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Total Virtual Portfolio</p>
                <strong className="lbi-kpi-value" style={{ fontSize: '1.25rem' }}>
                  {formatInrFromPaise(walletData.wallet.totalPortfolioValuePaise)}
                </strong>
                <p className="lbi-muted" style={{ fontSize: '0.78rem', marginBottom: 0 }}>
                  Cash + Paper Holdings
                </p>
              </article>
              <article className="lbi-card">
                <p className="lbi-muted">Simulated Total P&amp;L</p>
                <strong
                  className="lbi-kpi-value"
                  style={{
                    fontSize: '1.25rem',
                    color:
                      walletData.wallet.totalPnlPaise >= 0 ? 'var(--lbi-success)' : 'var(--lbi-error)',
                  }}
                >
                  {walletData.wallet.totalPnlPaise >= 0 ? '+' : ''}
                  {formatInrFromPaise(walletData.wallet.totalPnlPaise)} ({walletData.wallet.totalPnlPct}%)
                </strong>
                <p className="lbi-muted" style={{ fontSize: '0.78rem', marginBottom: 0 }}>
                  Realized: {formatInrFromPaise(walletData.wallet.realizedPnlPaise)}
                </p>
              </article>
            </section>
          )}

          {/* Simulated Paper Order Ticket */}
          <section className="lbi-card">
            <div className="lbi-status-row">
              <h3>Execute Simulated Paper Investment Order</h3>
              <span className="lbi-badge">SIMULATED PAPER ORDER</span>
            </div>
            <form onSubmit={handleOrderSubmit} className="lbi-form">
              <div className="lbi-form-grid" style={{ gap: '0.85rem' }}>
                <label className="lbi-field">
                  <span>Approved LBI Business</span>
                  <select
                    value={selectedBizId}
                    onChange={(e) => setSelectedBizId(e.target.value)}
                    required
                  >
                    {companies.map((c) => (
                      <option key={c.businessId} value={c.businessId}>
                        {c.tickerCode} — {c.businessName} ({formatInrFromPaise(c.simulatedUnitPricePaise)}/unit)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="lbi-field">
                  <span>Order Side</span>
                  <select value={side} onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}>
                    <option value="BUY">BUY (Paper Allocation)</option>
                    <option value="SELL">SELL (Close Paper Units)</option>
                  </select>
                </label>

                <label className="lbi-field">
                  <span>Paper Units (1–10,000)</span>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={unitsInput}
                    onChange={(e) => setUnitsInput(e.target.value)}
                    required
                  />
                </label>

                <label className="lbi-field">
                  <span>Thesis Note (Optional)</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g., Strong 24m margin stability"
                  />
                </label>
              </div>

              <div className="lbi-status-row">
                <p className="lbi-muted" style={{ margin: 0 }}>
                  Estimated Simulated Order Value:{' '}
                  <strong className="lbi-mono">{formatInrFromPaise(estimatedOrderPaise)}</strong>
                  {selectedCompany && (
                    <span>
                      {' '}
                      @ {formatInrFromPaise(selectedCompany.simulatedUnitPricePaise)}/unit ({selectedCompany.riskTier} Risk)
                    </span>
                  )}
                </p>
                <button
                  type="submit"
                  className="lbi-btn"
                  disabled={submitting || !selectedCompany}
                >
                  {submitting
                    ? 'Executing Paper Order...'
                    : `Execute Simulated ${side} Order`}
                </button>
              </div>
            </form>
          </section>

          {/* Current Paper Holdings */}
          <section className="lbi-card">
            <h3>Simulated Paper Holdings ({walletData?.holdings.length ?? 0})</h3>
            {!walletData || walletData.holdings.length === 0 ? (
              <p className="lbi-muted">
                No simulated paper holdings yet. Place a virtual BUY order above to test portfolio allocation.
              </p>
            ) : (
              <div className="lbi-table-wrap">
                <table className="lbi-table">
                  <thead>
                    <tr>
                      <th>Ticker &amp; Business</th>
                      <th>Sector</th>
                      <th>Units</th>
                      <th>Avg Cost</th>
                      <th>Current Sim. Unit</th>
                      <th>Market Value</th>
                      <th>Unrealized P&amp;L</th>
                      <th>Quick Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {walletData.holdings.map((h) => (
                      <tr key={h.holdingId}>
                        <td>
                          <strong>{h.tickerCode}</strong>
                          <div className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                            {h.businessName}
                          </div>
                        </td>
                        <td>{h.sector}</td>
                        <td className="lbi-mono">{h.units}</td>
                        <td className="lbi-mono">{formatInrFromPaise(h.avgUnitCostPaise)}</td>
                        <td className="lbi-mono">{formatInrFromPaise(h.currentUnitPricePaise)}</td>
                        <td className="lbi-mono">{formatInrFromPaise(h.marketValuePaise)}</td>
                        <td
                          className="lbi-mono"
                          style={{
                            color:
                              h.unrealizedPnlPaise >= 0 ? 'var(--lbi-success)' : 'var(--lbi-error)',
                          }}
                        >
                          {h.unrealizedPnlPaise >= 0 ? '+' : ''}
                          {formatInrFromPaise(h.unrealizedPnlPaise)} ({h.unrealizedPnlPct}%)
                        </td>
                        <td>
                          <button
                            type="button"
                            className="lbi-btn lbi-btn-secondary"
                            style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                            onClick={() => {
                              setSelectedBizId(h.businessId);
                              setSide('SELL');
                              setUnitsInput(String(Math.min(10, h.units)));
                            }}
                          >
                            Prepare Sell
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Approved Virtual Market Directory */}
          <section className="lbi-card">
            <div className="lbi-status-row">
              <h3>Approved Companies in Virtual Market ({companies.length})</h3>
              <span className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                Simulated prices derived deterministically from 24-month verified LBI ledgers
              </span>
            </div>
            <div className="lbi-table-wrap">
              <table className="lbi-table">
                <thead>
                  <tr>
                    <th>Ticker</th>
                    <th>Business</th>
                    <th>Location</th>
                    <th>24m Revenue</th>
                    <th>Margin %</th>
                    <th>Sim. Unit Price</th>
                    <th>Risk Tier</th>
                    <th>Trade</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.businessId}>
                      <td className="lbi-mono">
                        <strong>{c.tickerCode}</strong>
                      </td>
                      <td>
                        <strong>{c.businessName}</strong>
                        <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
                          {c.industry}
                        </div>
                      </td>
                      <td>
                        {c.city}, {c.state}
                      </td>
                      <td className="lbi-mono">{formatInrFromPaise(c.revenue24mPaise)}</td>
                      <td className="lbi-mono">{c.profitMarginPct}%</td>
                      <td className="lbi-mono">
                        <strong>{formatInrFromPaise(c.simulatedUnitPricePaise)}</strong>
                      </td>
                      <td>
                        <span className="lbi-badge">{c.riskTier}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="lbi-btn"
                          style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                          onClick={() => {
                            setSelectedBizId(c.businessId);
                            setSide('BUY');
                            setUnitsInput('20');
                          }}
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Persisted Paper Order History */}
          <section className="lbi-card">
            <h3>Simulated Paper Order History ({orders.length})</h3>
            {orders.length === 0 ? (
              <p className="lbi-muted">No simulated orders executed yet.</p>
            ) : (
              <div className="lbi-table-wrap">
                <table className="lbi-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Side</th>
                      <th>Company</th>
                      <th>Units</th>
                      <th>Sim. Unit Price</th>
                      <th>Total Amount</th>
                      <th>Tag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td className="lbi-mono" style={{ fontSize: '0.8rem' }}>
                          {new Date(o.createdAt).toLocaleString()}
                        </td>
                        <td>
                          <span className="lbi-badge">{o.side}</span>
                        </td>
                        <td>
                          <strong>{o.tickerCode}</strong> — {o.businessName}
                        </td>
                        <td className="lbi-mono">{o.units}</td>
                        <td className="lbi-mono">{formatInrFromPaise(o.unitPricePaise)}</td>
                        <td className="lbi-mono">{formatInrFromPaise(o.totalAmountPaise)}</td>
                        <td>
                          <span className="lbi-badge">PAPER TRADE</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
