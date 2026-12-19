import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatInrFromPaise, ownerApi, type InventoryItem } from '../../api/ownerApi';
import { ApiRequestError } from '../../types/auth';

interface Props {
  token: string;
  businessId: string;
}

const UNITS = ['mm', 'cm', 'metres', 'kg', 'tonnes', 'litres', 'pieces'] as const;

export function OwnerIndustrialSection({ token, businessId }: Props) {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<
    Array<{ _id: string; supplierCode: string; name: string; district?: string }>
  >([]);
  const [pos, setPos] = useState<
    Array<{ _id: string; poNumber: string; status: string; totalAmountPaise: number }>
  >([]);
  const [projects, setProjects] = useState<
    Array<{
      _id: string;
      projectCode: string;
      name: string;
      status: string;
      budgetPaise: number;
      actualCostPaise: number;
      variancePaise: number;
    }>
  >([]);
  const [workOrders, setWorkOrders] = useState<
    Array<{
      _id: string;
      workOrderNumber: string;
      title: string;
      status: string;
      actualCostPaise: number;
    }>
  >([]);
  const [productionOrders, setProductionOrders] = useState<
    Array<{
      _id: string;
      orderNumber: string;
      plannedQuantity: number;
      completedQuantity: number;
      unit: string;
      status: string;
    }>
  >([]);

  const [matCode, setMatCode] = useState('');
  const [matName, setMatName] = useState('');
  const [matUnit, setMatUnit] = useState<(typeof UNITS)[number]>('kg');
  const [matQty, setMatQty] = useState('100');
  const [matCostRupees, setMatCostRupees] = useState('80');
  const [reorderLevel, setReorderLevel] = useState('25');

  const [projCode, setProjCode] = useState('');
  const [projName, setProjName] = useState('');
  const [clientName, setClientName] = useState('');
  const [budgetRupees, setBudgetRupees] = useState('');

  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [invRes, supRes, poRes, projRes, woRes, prodRes] = await Promise.all([
        ownerApi.listInventory(token, businessId),
        ownerApi.listSuppliers(token, businessId),
        ownerApi.listPurchaseOrders(token, businessId),
        ownerApi.listProjects(token, businessId),
        ownerApi.listWorkOrders(token, businessId),
        ownerApi.listProductionOrders(token, businessId),
      ]);
      setInventory(invRes.inventory);
      setSuppliers(supRes.suppliers);
      setPos(poRes.purchaseOrders);
      setProjects(projRes.projects);
      setWorkOrders(woRes.workOrders);
      setProductionOrders(prodRes.productionOrders);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load industrial data.');
    }
  }, [businessId, token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddMaterial = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await ownerApi.createRawMaterial(token, businessId, {
        materialCode: matCode,
        name: matName,
        unit: matUnit,
        openingQuantity: Number(matQty),
        standardUnitCostPaise: Math.round(Number(matCostRupees) * 100),
        reorderLevel: Number(reorderLevel),
      });
      setMatCode('');
      setMatName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to create raw material.');
    }
  };

  const handleAddProject = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await ownerApi.createProject(token, businessId, {
        projectCode: projCode,
        name: projName,
        clientName,
        budgetPaise: Math.round(Number(budgetRupees) * 100),
      });
      setProjCode('');
      setProjName('');
      setClientName('');
      setBudgetRupees('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to create project.');
    }
  };

  return (
    <div className="lbi-stack">
      {error && (
        <div className="lbi-alert lbi-alert-error" role="alert">
          {error}
        </div>
      )}

      <section className="lbi-card">
        <h3>Inventory & Raw Materials (mm, cm, metres, kg, tonnes, litres, pieces)</h3>
        <form onSubmit={handleAddMaterial} className="lbi-form lbi-form-grid">
          <label className="lbi-field">
            <span>Material Code</span>
            <input required value={matCode} onChange={(e) => setMatCode(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Material Name</span>
            <input required value={matName} onChange={(e) => setMatName(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Unit</span>
            <select
              value={matUnit}
              onChange={(e) => setMatUnit(e.target.value as (typeof UNITS)[number])}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <label className="lbi-field">
            <span>Opening Qty</span>
            <input
              type="number"
              min="0"
              value={matQty}
              onChange={(e) => setMatQty(e.target.value)}
            />
          </label>
          <label className="lbi-field">
            <span>Unit Cost (INR)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={matCostRupees}
              onChange={(e) => setMatCostRupees(e.target.value)}
            />
          </label>
          <label className="lbi-field">
            <span>Reorder Level</span>
            <input
              type="number"
              min="0"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
            />
          </label>
          <div>
            <button type="submit" className="lbi-btn">
              Add Raw Material
            </button>
          </div>
        </form>

        {inventory.length === 0 ? (
          <p className="lbi-muted">No inventory items recorded yet.</p>
        ) : (
          <div className="lbi-table-wrap">
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Material</th>
                  <th>Stock</th>
                  <th>Reorder</th>
                  <th>Valuation</th>
                  <th>Alert</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((i) => (
                  <tr key={i._id}>
                    <td>{i.materialCode ?? '—'}</td>
                    <td>{i.materialName ?? '—'}</td>
                    <td>
                      {i.closingQuantity} {i.unit}
                    </td>
                    <td>{i.reorderLevel}</td>
                    <td>{formatInrFromPaise(i.valuationPaise)}</td>
                    <td>
                      <span className="lbi-badge">{i.isLowStock ? 'LOW STOCK' : 'OK'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="lbi-card">
        <h3>Projects & Budget Variance</h3>
        <form onSubmit={handleAddProject} className="lbi-form lbi-form-grid">
          <label className="lbi-field">
            <span>Project Code</span>
            <input required value={projCode} onChange={(e) => setProjCode(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Project Name</span>
            <input required value={projName} onChange={(e) => setProjName(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Client</span>
            <input required value={clientName} onChange={(e) => setClientName(e.target.value)} />
          </label>
          <label className="lbi-field">
            <span>Budget (INR)</span>
            <input
              type="number"
              min="0"
              required
              value={budgetRupees}
              onChange={(e) => setBudgetRupees(e.target.value)}
            />
          </label>
          <div>
            <button type="submit" className="lbi-btn">
              Create Project
            </button>
          </div>
        </form>

        {projects.length === 0 ? (
          <p className="lbi-muted">No projects created yet.</p>
        ) : (
          <div className="lbi-table-wrap">
            <table className="lbi-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Project</th>
                  <th>Budget</th>
                  <th>Actual</th>
                  <th>Variance</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p._id}>
                    <td>{p.projectCode}</td>
                    <td>{p.name}</td>
                    <td>{formatInrFromPaise(p.budgetPaise)}</td>
                    <td>{formatInrFromPaise(p.actualCostPaise)}</td>
                    <td>{formatInrFromPaise(p.variancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="lbi-grid">
        <article className="lbi-card">
          <h3>Suppliers ({suppliers.length})</h3>
          {suppliers.length === 0 ? (
            <p className="lbi-muted">No suppliers registered.</p>
          ) : (
            <ul>
              {suppliers.map((s) => (
                <li key={s._id}>
                  {s.supplierCode} — {s.name}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="lbi-card">
          <h3>Purchase Orders ({pos.length})</h3>
          {pos.length === 0 ? (
            <p className="lbi-muted">No purchase orders created.</p>
          ) : (
            <ul>
              {pos.map((po) => (
                <li key={po._id}>
                  {po.poNumber} ({po.status}) — {formatInrFromPaise(po.totalAmountPaise)}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="lbi-card">
          <h3>
            Work Orders ({workOrders.length}) & Production ({productionOrders.length})
          </h3>
          <p className="lbi-muted">
            {workOrders.length === 0 && productionOrders.length === 0
              ? 'No work or production orders yet.'
              : `${workOrders.length} work orders and ${productionOrders.length} production orders persisted.`}
          </p>
        </article>
      </section>
    </div>
  );
}
