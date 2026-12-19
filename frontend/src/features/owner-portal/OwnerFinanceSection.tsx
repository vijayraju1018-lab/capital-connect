import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatInrFromPaise, ownerApi, type FinancialRecord } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

export function OwnerFinanceSection({ token, businessId }: Props) {
  const [records, setRecords] = useState<FinancialRecord[]>([]);
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [kind, setKind] = useState<'SALE' | 'INCOME' | 'PURCHASE' | 'EXPENSE'>('SALE');
  const [category, setCategory] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [paidRupees, setPaidRupees] = useState('0');
  const [paymentMode, setPaymentMode] = useState('BANK');
  const [bankReference, setBankReference] = useState('');
  const [occurredOn, setOccurredOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const q = outstandingOnly ? '?outstanding=true' : '';
      const res = await ownerApi.listFinancialRecords(token, businessId, q);
      setRecords(res.records);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load financial records.');
    } finally {
      setLoading(false);
    }
  }, [businessId, outstandingOnly, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const amountPaise = Math.round(Number(amountRupees) * 100);
      const paidAmountPaise = Math.round(Number(paidRupees || '0') * 100);
      await ownerApi.createFinancialRecord(token, businessId, {
        kind,
        category,
        counterparty: counterparty || undefined,
        amountPaise,
        paidAmountPaise,
        paymentMode,
        bankReference: bankReference || undefined,
        occurredOn,
      });
      setCategory('');
      setCounterparty('');
      setAmountRupees('');
      setPaidRupees('0');
      setBankReference('');
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to create financial record.');
    }
  };

  const handleSettle = async (rec: FinancialRecord) => {
    const remaining = rec.amountPaise - rec.paidAmountPaise;
    if (remaining <= 0) return;
    setError(null);
    try {
      await ownerApi.recordPayment(token, businessId, rec._id, {
        amountPaise: remaining,
        mode: 'BANK',
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to record payment.');
    }
  };

  return (
    <div className="lbi-stack">
      <section className="lbi-card">
        <h3>Record Financial Transaction (INR, April–March FY)</h3>
        {error && (
          <div className="lbi-alert lbi-alert-error" role="alert">
            {error}
          </div>
        )}
        <form onSubmit={handleCreate} className="lbi-form lbi-form-grid">
          <label className="lbi-field">
            <span>Type</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as FinancialRecord['kind'])}
            >
              <option value="SALE">Sale</option>
              <option value="INCOME">Other Income</option>
              <option value="PURCHASE">Purchase (COGS)</option>
              <option value="EXPENSE">Operating Expense</option>
            </select>
          </label>
          <label className="lbi-field">
            <span>Category</span>
            <input
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Fabrication / Raw Steel / Power"
            />
          </label>
          <label className="lbi-field">
            <span>Counterparty</span>
            <input
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder="Customer or Supplier name"
            />
          </label>
          <label className="lbi-field">
            <span>Amount (INR)</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
            />
          </label>
          <label className="lbi-field">
            <span>Paid Now (INR)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={paidRupees}
              onChange={(e) => setPaidRupees(e.target.value)}
            />
          </label>
          <label className="lbi-field">
            <span>Mode</span>
            <select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CREDIT">Credit</option>
            </select>
          </label>
          <label className="lbi-field">
            <span>Bank / UTR Reference</span>
            <input value={bankReference} onChange={(e) => setBankReference(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Transaction Date</span>
            <input
              type="date"
              required
              value={occurredOn}
              onChange={(e) => setOccurredOn(e.target.value)}
            />
          </label>
          <div>
            <button type="submit" className="lbi-btn">
              Save Transaction
            </button>
          </div>
        </form>
      </section>

      <section className="lbi-card">
        <div className="lbi-status-row">
          <h3>Persisted Financial Ledger</h3>
          <label className="lbi-inline-check">
            <input
              type="checkbox"
              checked={outstandingOnly}
              onChange={(e) => setOutstandingOnly(e.target.checked)}
            />
            <span>Outstanding Receivables / Payables Only</span>
          </label>
        </div>

        {loading ? (
          <p className="lbi-muted">Loading financial records...</p>
        ) : records.length === 0 ? (
          <p className="lbi-muted">No financial records persisted yet for this filter.</p>
        ) : (
          <div className="lbi-table-wrap">
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Date (FY)</th>
                  <th>Type</th>
                  <th>Category</th>
                  <th>Amount</th>
                  <th>Paid</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r._id}>
                    <td>
                      {r.occurredOn.slice(0, 10)} ({r.financialYear})
                    </td>
                    <td>{r.kind}</td>
                    <td>{r.category}</td>
                    <td>{formatInrFromPaise(r.amountPaise)}</td>
                    <td>{formatInrFromPaise(r.paidAmountPaise)}</td>
                    <td>
                      <span className="lbi-badge">{r.paymentStatus}</span>
                    </td>
                    <td>
                      {r.paymentStatus !== 'PAID' ? (
                        <button
                          type="button"
                          className="lbi-btn lbi-btn-secondary"
                          onClick={() => void handleSettle(r)}
                        >
                          Mark Settled
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
