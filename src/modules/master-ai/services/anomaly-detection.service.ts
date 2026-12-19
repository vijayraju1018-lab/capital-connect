import { Types } from 'mongoose';
import { ForbiddenError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  ExpenseRecordModel,
  InventoryItemModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  SupplierModel,
} from '../../business-owner/models';
import { getProjectsAnalytics } from '../../business-owner/services/bi-industrial-analytics.service';
import {
  getLowStockAlertsReport,
  getSupplierPurchaseSummaryReport,
} from '../../business-owner/services/industrial-reports.service';
import {
  decimal128ToMinorUnits,
  parseMoneyToMinorUnits,
} from '../../business-owner/utils/money.util';
import { AgentEvidence } from '../contracts/master-ai.types';
import { formatMinorUnits, monthKeyToOrdinal, roundToMinorUnits } from './forecasting.service';

export type AnomalySignalType =
  | 'revenue_decline'
  | 'expense_increase'
  | 'profit_margin_deterioration'
  | 'material_price_escalation'
  | 'project_cost_overrun'
  | 'project_delay'
  | 'inventory_shortage'
  | 'supplier_concentration'
  | 'supplier_payment_delay';

export interface ExplainableAnomalyFinding {
  anomalyType: AnomalySignalType;
  category: string;
  title: string;
  severity: 'info' | 'warning' | 'critical';
  observedValue: string;
  observedMinorUnits?: number;
  comparisonBaseline: string;
  baselineMinorUnits?: number;
  methodOrRule: string;
  affectedPeriod: string;
  sourceCollection: string;
  sourceRecordIds: string[];
  limitations: string[];
  isProvenRootCause: false;
  causationDisclaimer: string;
}

export interface AnomalyDetectionSummary {
  businessId: string;
  businessName: string;
  detectedAt: string;
  findings: ExplainableAnomalyFinding[];
  evidence: AgentEvidence[];
  sourceRecordIds: string[];
  limitations: string[];
}

const ANOMALY_CAUSATION_DISCLAIMER =
  'Detected statistical/threshold anomaly — not a proven root cause or a prediction of business failure. Operational verification is required.';

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes robust Modified Z-Score using Median Absolute Deviation (MAD)
 * strictly against prior baseline observations (never including the target point).
 */
export function computeModifiedZScore(
  observed: number,
  baselineValues: readonly number[],
): { median: number; mad: number; modifiedZScore: number | null } {
  if (baselineValues.length === 0) {
    return { median: 0, mad: 0, modifiedZScore: null };
  }
  const median = computeMedian(baselineValues);
  const absDevs = baselineValues.map((v) => Math.abs(v - median));
  const mad = computeMedian(absDevs);
  if (mad === 0) {
    return { median, mad: 0, modifiedZScore: null };
  }
  const z = (0.6745 * (observed - median)) / mad;
  return { median, mad, modifiedZScore: Number(z.toFixed(2)) };
}

/**
 * Pure anomaly detector over chronological monthly revenue & expense minor-unit series.
 */
export function detectMonthlyFinancialAnomalies(params: {
  monthlySeries: ReadonlyArray<{
    month: string;
    revenueMinorUnits: number;
    expenseMinorUnits: number;
    recordIds: string[];
  }>;
  currency?: CurrencyCode;
}): ExplainableAnomalyFinding[] {
  const { currency = 'INR' } = params;
  const sorted = [...params.monthlySeries].sort(
    (a, b) => monthKeyToOrdinal(a.month) - monthKeyToOrdinal(b.month),
  );
  if (sorted.length < 2) return [];

  const findings: ExplainableAnomalyFinding[] = [];
  const latest = sorted[sorted.length - 1];
  const prior = sorted.slice(0, sorted.length - 1);

  // 1. Revenue decline detection
  const priorRevs = prior.map((p) => p.revenueMinorUnits);
  const revStats = computeModifiedZScore(latest.revenueMinorUnits, priorRevs);
  const revBaseline = roundToMinorUnits(
    priorRevs.length >= 3 ? revStats.median : priorRevs[priorRevs.length - 1],
  );

  if (revBaseline > 0) {
    const revPctChange = ((latest.revenueMinorUnits - revBaseline) / revBaseline) * 100;
    const zTriggered = revStats.modifiedZScore !== null && revStats.modifiedZScore <= -2.0;
    const pctTriggered = revPctChange <= -15;

    if (zTriggered || pctTriggered) {
      findings.push({
        anomalyType: 'revenue_decline',
        category: 'financial_anomaly',
        title: `Unusual monthly revenue decline in ${latest.month}`,
        severity: revPctChange <= -30 || (revStats.modifiedZScore ?? 0) <= -3.0 ? 'critical' : 'warning',
        observedValue: `${currency} ${formatMinorUnits(latest.revenueMinorUnits)}`,
        observedMinorUnits: latest.revenueMinorUnits,
        comparisonBaseline: `${currency} ${formatMinorUnits(revBaseline)} (${priorRevs.length >= 3 ? `prior ${priorRevs.length}-month median` : `prior month ${prior[prior.length - 1].month}`})`,
        baselineMinorUnits: revBaseline,
        methodOrRule: zTriggered
          ? `Robust MAD Modified Z-Score (${revStats.modifiedZScore}) <= -2.0 and ${revPctChange.toFixed(1)}% vs prior median`
          : `Deterministic threshold rule: ${revPctChange.toFixed(1)}% decline (<= -15% vs baseline)`,
        affectedPeriod: latest.month,
        sourceCollection: 'revenue_records',
        sourceRecordIds: latest.recordIds.slice(0, 25),
        limitations: [
          'Comparison uses recorded posted revenues only; timing shifts in invoicing or seasonal slowdowns can trigger this signal.',
        ],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }
  }

  // 2. Expense increase detection
  const priorExps = prior.map((p) => p.expenseMinorUnits);
  const expStats = computeModifiedZScore(latest.expenseMinorUnits, priorExps);
  const expBaseline = roundToMinorUnits(
    priorExps.length >= 3 ? expStats.median : priorExps[priorExps.length - 1],
  );

  if (expBaseline > 0) {
    const expPctChange = ((latest.expenseMinorUnits - expBaseline) / expBaseline) * 100;
    const zTriggered = expStats.modifiedZScore !== null && expStats.modifiedZScore >= 2.0;
    const pctTriggered = expPctChange >= 20;

    if (zTriggered || pctTriggered) {
      findings.push({
        anomalyType: 'expense_increase',
        category: 'financial_anomaly',
        title: `Unusual monthly expense increase in ${latest.month}`,
        severity: expPctChange >= 35 || (expStats.modifiedZScore ?? 0) >= 3.0 ? 'critical' : 'warning',
        observedValue: `${currency} ${formatMinorUnits(latest.expenseMinorUnits)}`,
        observedMinorUnits: latest.expenseMinorUnits,
        comparisonBaseline: `${currency} ${formatMinorUnits(expBaseline)} (${priorExps.length >= 3 ? `prior ${priorExps.length}-month median` : `prior month ${prior[prior.length - 1].month}`})`,
        baselineMinorUnits: expBaseline,
        methodOrRule: zTriggered
          ? `Robust MAD Modified Z-Score (${expStats.modifiedZScore}) >= 2.0 and +${expPctChange.toFixed(1)}% vs prior median`
          : `Deterministic threshold rule: +${expPctChange.toFixed(1)}% increase (>= +20% vs baseline)`,
        affectedPeriod: latest.month,
        sourceCollection: 'expense_records',
        sourceRecordIds: latest.recordIds.slice(0, 25),
        limitations: [
          'One-off bulk raw-material purchases or annual renewals can elevate single-month recorded expenses.',
        ],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }
  }

  // 3. Profit-margin deterioration detection
  const latestProfit = latest.revenueMinorUnits - latest.expenseMinorUnits;
  const priorProfits = prior.map((p) => p.revenueMinorUnits - p.expenseMinorUnits);
  const priorMarginsBps = prior
    .filter((p) => p.revenueMinorUnits > 0)
    .map((p) =>
      roundToMinorUnits(((p.revenueMinorUnits - p.expenseMinorUnits) / p.revenueMinorUnits) * 10000),
    );

  if (latest.revenueMinorUnits > 0 && priorMarginsBps.length > 0) {
    const latestMarginBps = roundToMinorUnits((latestProfit / latest.revenueMinorUnits) * 10000);
    const baselineMarginBps = roundToMinorUnits(computeMedian(priorMarginsBps));
    const bpsDrop = baselineMarginBps - latestMarginBps;

    if (bpsDrop >= 500 || (latestProfit < 0 && priorProfits[priorProfits.length - 1] >= 0)) {
      findings.push({
        anomalyType: 'profit_margin_deterioration',
        category: 'profitability_anomaly',
        title: `Profit margin deterioration detected in ${latest.month}`,
        severity: latestProfit < 0 || bpsDrop >= 1200 ? 'critical' : 'warning',
        observedValue: `${(latestMarginBps / 100).toFixed(2)}% (Net Profit ${currency} ${formatMinorUnits(latestProfit)})`,
        observedMinorUnits: latestProfit,
        comparisonBaseline: `${(baselineMarginBps / 100).toFixed(2)}% (prior median margin)`,
        methodOrRule: `Margin deterioration rule: drop of ${(bpsDrop / 100).toFixed(2)} percentage points (>= 5.00 pp threshold)`,
        affectedPeriod: latest.month,
        sourceCollection: 'revenue_records,expense_records',
        sourceRecordIds: latest.recordIds.slice(0, 25),
        limitations: [
          'Monthly margin is computed on posted revenue minus non-cancelled expenses without inventory accrual adjustments.',
        ],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }
  } else if (latest.revenueMinorUnits === 0 && latestProfit < 0) {
    findings.push({
      anomalyType: 'profit_margin_deterioration',
      category: 'profitability_anomaly',
      title: `Zero recorded revenue with negative net profit in ${latest.month}`,
      severity: 'critical',
      observedValue: `Net Profit ${currency} ${formatMinorUnits(latestProfit)} (Zero revenue)`,
      observedMinorUnits: latestProfit,
      comparisonBaseline: `Prior month net profit ${currency} ${formatMinorUnits(priorProfits[priorProfits.length - 1])}`,
      baselineMinorUnits: priorProfits[priorProfits.length - 1],
      methodOrRule: 'Zero-revenue operating loss rule (margin percentage undefined due to zero denominator)',
      affectedPeriod: latest.month,
      sourceCollection: 'revenue_records,expense_records',
      sourceRecordIds: latest.recordIds.slice(0, 25),
      limitations: ['Profit margin % is undefined when monthly revenue is 0.00.'],
      isProvenRootCause: false,
      causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
    });
  }

  return findings;
}

/**
 * Pure material unit-price escalation detector over chronological PO line observations.
 */
export function detectMaterialPriceAnomalies(params: {
  observations: ReadonlyArray<{
    itemCode: string;
    itemName: string;
    unitOfMeasure: string;
    orderDate: Date;
    unitPriceMinorUnits: number;
    poId: string;
  }>;
  currency?: CurrencyCode;
}): ExplainableAnomalyFinding[] {
  const { currency = 'INR' } = params;
  const byMaterial = new Map<
    string,
    Array<{
      itemCode: string;
      itemName: string;
      unitOfMeasure: string;
      orderDate: Date;
      unitPriceMinorUnits: number;
      poId: string;
    }>
  >();

  for (const obs of params.observations) {
    if (obs.unitPriceMinorUnits <= 0) continue;
    const key = obs.itemCode.toUpperCase();
    const list = byMaterial.get(key) ?? [];
    list.push(obs);
    byMaterial.set(key, list);
  }

  const findings: ExplainableAnomalyFinding[] = [];
  for (const entries of byMaterial.values()) {
    entries.sort((a, b) => a.orderDate.getTime() - b.orderDate.getTime());
    if (entries.length < 2) continue;

    const latest = entries[entries.length - 1];
    const prior = entries.slice(0, entries.length - 1);
    const priorPrices = prior.map((p) => p.unitPriceMinorUnits);
    const stats = computeModifiedZScore(latest.unitPriceMinorUnits, priorPrices);
    const baselinePrice = roundToMinorUnits(
      priorPrices.length >= 3 ? stats.median : priorPrices[0],
    );
    if (baselinePrice <= 0) continue;

    const pctIncrease = ((latest.unitPriceMinorUnits - baselinePrice) / baselinePrice) * 100;
    const zTriggered = stats.modifiedZScore !== null && stats.modifiedZScore >= 2.0;
    const pctTriggered = pctIncrease >= 10;

    if (zTriggered || pctTriggered) {
      findings.push({
        anomalyType: 'material_price_escalation',
        category: 'procurement_anomaly',
        title: `Unusual material price increase: ${latest.itemName} (${latest.itemCode})`,
        severity: pctIncrease >= 20 || (stats.modifiedZScore ?? 0) >= 3.0 ? 'critical' : 'warning',
        observedValue: `${currency} ${formatMinorUnits(latest.unitPriceMinorUnits)} / ${latest.unitOfMeasure}`,
        observedMinorUnits: latest.unitPriceMinorUnits,
        comparisonBaseline: `${currency} ${formatMinorUnits(baselinePrice)} / ${latest.unitOfMeasure} (${priorPrices.length >= 3 ? `prior ${priorPrices.length}-order median` : `initial order ${prior[0].orderDate.toISOString().slice(0, 10)}`})`,
        baselineMinorUnits: baselinePrice,
        methodOrRule: zTriggered
          ? `Robust MAD Modified Z-Score (${stats.modifiedZScore}) >= 2.0 and +${pctIncrease.toFixed(2)}% over prior median unit price`
          : `Deterministic threshold rule: +${pctIncrease.toFixed(2)}% unit-price increase (>= +10% threshold across ${entries.length} purchase orders)`,
        affectedPeriod: `${prior[0].orderDate.toISOString().slice(0, 7)} to ${latest.orderDate.toISOString().slice(0, 7)}`,
        sourceCollection: 'purchase_orders',
        sourceRecordIds: Array.from(new Set(entries.map((e) => e.poId))),
        limitations: [
          'Compares purchase-order unit prices without adjusting for grade changes, rush freight, or order-volume tier discounts.',
        ],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }
  }

  return findings;
}

/**
 * Full authorized anomaly & risk-signal scan across financials, material procurement,
 * projects, inventory shortages, supplier concentration, and payment delays.
 */
export async function detectAuthorizedBusinessAnomalies(params: {
  businessId: string;
  ownerId: string;
  currency?: CurrencyCode;
  syntheticData?: boolean;
  domains?: ReadonlyArray<
    'financial' | 'material_prices' | 'projects' | 'inventory' | 'suppliers'
  >;
}): Promise<AnomalyDetectionSummary> {
  const {
    businessId,
    ownerId,
    currency = 'INR',
    syntheticData = false,
    domains = ['financial', 'material_prices', 'projects', 'inventory', 'suppliers'],
  } = params;

  const owned = await BusinessModel.findOne({
    _id: businessId,
    ownerId,
    isActive: true,
  })
    .select('_id businessName')
    .lean();

  if (!owned) {
    throw new ForbiddenError(
      'Business not found or not owned by authenticated business owner',
      'FORBIDDEN_BUSINESS_OWNERSHIP',
    );
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const bizOid = new Types.ObjectId(businessId);
  const findings: ExplainableAnomalyFinding[] = [];
  const evidence: AgentEvidence[] = [];
  const sourceRecordIds = new Set<string>([businessId]);
  const limitations: string[] = [];

  // 1. Monthly Financial Anomalies (Revenue decline, Expense increase, Margin deterioration)
  if (domains.includes('financial')) {
    const [revs, exps] = await Promise.all([
      RevenueRecordModel.find({ businessId: bizOid, status: 'posted', currency })
        .select('_id amount revenueDate')
        .sort({ revenueDate: 1 })
        .lean(),
      ExpenseRecordModel.find({
        businessId: bizOid,
        currency,
        paymentStatus: { $ne: 'cancelled' },
      })
        .select('_id amount expenseDate')
        .sort({ expenseDate: 1 })
        .lean(),
    ]);

    const buckets = new Map<
      string,
      { revenueMinorUnits: number; expenseMinorUnits: number; recordIds: string[] }
    >();

    for (const r of revs) {
      const m = r.revenueDate.toISOString().slice(0, 7);
      const b = buckets.get(m) ?? { revenueMinorUnits: 0, expenseMinorUnits: 0, recordIds: [] };
      b.revenueMinorUnits += Number(decimal128ToMinorUnits(r.amount));
      b.recordIds.push(r._id.toString());
      sourceRecordIds.add(r._id.toString());
      buckets.set(m, b);
    }
    for (const e of exps) {
      const m = e.expenseDate.toISOString().slice(0, 7);
      const b = buckets.get(m) ?? { revenueMinorUnits: 0, expenseMinorUnits: 0, recordIds: [] };
      b.expenseMinorUnits += Number(decimal128ToMinorUnits(e.amount));
      b.recordIds.push(e._id.toString());
      sourceRecordIds.add(e._id.toString());
      buckets.set(m, b);
    }

    const monthlySeries = Array.from(buckets.entries()).map(([month, b]) => ({
      month,
      ...b,
    }));

    if (monthlySeries.length < 2) {
      limitations.push(
        'Fewer than 2 monthly financial periods found; month-over-month financial anomaly detection requires at least 2 months.',
      );
    } else {
      findings.push(...detectMonthlyFinancialAnomalies({ monthlySeries, currency }));
    }

    evidence.push({
      sourceCollection: 'revenue_records,expense_records',
      serviceName: 'detectMonthlyFinancialAnomalies',
      recordIds: Array.from(sourceRecordIds).slice(0, 30),
      computedAt: nowIso,
      syntheticData,
    });
  }

  // 2. Material Price Escalation
  if (domains.includes('material_prices')) {
    const pos = await PurchaseOrderModel.find({
      businessId: bizOid,
      status: { $ne: 'cancelled' },
    })
      .select('_id orderDate lines')
      .sort({ orderDate: 1 })
      .limit(100)
      .lean();

    const poLineObs: Array<{
      itemCode: string;
      itemName: string;
      unitOfMeasure: string;
      orderDate: Date;
      unitPriceMinorUnits: number;
      poId: string;
    }> = [];

    for (const po of pos) {
      sourceRecordIds.add(po._id.toString());
      for (const line of po.lines ?? []) {
        poLineObs.push({
          itemCode: line.itemCode,
          itemName: line.itemName,
          unitOfMeasure: line.unitOfMeasure,
          orderDate: po.orderDate,
          unitPriceMinorUnits: Number(decimal128ToMinorUnits(line.unitPrice)),
          poId: po._id.toString(),
        });
      }
    }

    findings.push(...detectMaterialPriceAnomalies({ observations: poLineObs, currency }));
    if (pos.length > 0) {
      evidence.push({
        sourceCollection: 'purchase_orders',
        serviceName: 'detectMaterialPriceAnomalies',
        recordIds: pos.map((p) => p._id.toString()).slice(0, 25),
        computedAt: nowIso,
        syntheticData,
      });
    }
  }

  // 3. Project Cost Overruns & Delays (Reusing Lasya's getProjectsAnalytics)
  if (domains.includes('projects')) {
    const projectsAnalytics = await getProjectsAnalytics(businessId, {
      currency,
      page: 1,
      limit: 50,
      upcomingDays: 30,
    });

    const projectRecordIds: string[] = [];
    for (const row of projectsAnalytics.projects.items) {
      projectRecordIds.push(row.projectId);
      sourceRecordIds.add(row.projectId);

      if (row.isOverBudget) {
        const actualMinor = Number(parseMoneyToMinorUnits(row.totalActualCost, { allowZero: true }));
        const budgetMinor = Number(parseMoneyToMinorUnits(row.budgetAmount, { allowZero: true }));
        findings.push({
          anomalyType: 'project_cost_overrun',
          category: 'project_anomaly',
          title: `Project cost overrun: ${row.name} (${row.projectCode})`,
          severity: 'critical',
          observedValue: `${currency} ${row.totalActualCost} actual cost`,
          observedMinorUnits: actualMinor,
          comparisonBaseline: `${currency} ${row.budgetAmount} approved budget`,
          baselineMinorUnits: budgetMinor,
          methodOrRule: `Budget overrun rule: actual work-order cost exceeds budget by ${currency} ${row.varianceAmount} (${row.utilizationPercent ?? 'N/A'}% utilization)`,
          affectedPeriod: projectsAnalytics.reportingPeriod.financialYear ?? nowIso.slice(0, 7),
          sourceCollection: 'projects,work_orders',
          sourceRecordIds: [row.projectId],
          limitations: [
            'Actual project cost reflects recorded work-order material, labour, and direct cost postings only.',
          ],
          isProvenRootCause: false,
          causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
        });
      }

      if (row.isOverdue) {
        findings.push({
          anomalyType: 'project_delay',
          category: 'project_anomaly',
          title: `Project schedule delay: ${row.name} (${row.projectCode})`,
          severity: 'warning',
          observedValue: `${row.milestoneCompletionPercent}% milestones completed (overdue)`,
          comparisonBaseline: `100% completion expected by target end date`,
          methodOrRule: 'Schedule delay rule: active project past targetEndDate with incomplete milestones',
          affectedPeriod: nowIso.slice(0, 7),
          sourceCollection: 'projects',
          sourceRecordIds: [row.projectId],
          limitations: ['Customer-approved timeline extensions not updated on the project record may trigger this flag.'],
          isProvenRootCause: false,
          causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
        });
      }
    }

    if (projectRecordIds.length > 0) {
      evidence.push({
        sourceCollection: 'projects,work_orders',
        serviceName: 'getProjectsAnalytics',
        recordIds: projectRecordIds.slice(0, 25),
        computedAt: nowIso,
        syntheticData,
      });
    }
  }

  // 4. Inventory Shortages (Reusing Lasya's getLowStockAlertsReport)
  if (domains.includes('inventory')) {
    const [lowStock, items] = await Promise.all([
      getLowStockAlertsReport(businessId),
      InventoryItemModel.find({ businessId: bizOid, status: 'active' })
        .select('_id itemCode')
        .lean(),
    ]);
    const codeToId = new Map(items.map((i) => [i.itemCode, i._id.toString()]));

    for (const alert of lowStock.items) {
      const itemId = codeToId.get(alert.itemCode) ?? alert.id ?? businessId;
      sourceRecordIds.add(itemId);
      findings.push({
        anomalyType: 'inventory_shortage',
        category: 'inventory_anomaly',
        title: `Inventory shortage alert: ${alert.name} (${alert.itemCode})`,
        severity: Number(alert.availableQuantity) <= 0 ? 'critical' : 'warning',
        observedValue: `${alert.availableQuantity} ${alert.unitOfMeasure} available`,
        comparisonBaseline: `${alert.minimumStockQuantity} ${alert.unitOfMeasure} minimum threshold`,
        methodOrRule: `Low-stock threshold rule: availableQuantity <= minimumStockQuantity (deficit: ${alert.deficitQuantity} ${alert.unitOfMeasure})`,
        affectedPeriod: nowIso.slice(0, 7),
        sourceCollection: 'inventory_items',
        sourceRecordIds: [itemId],
        limitations: ['Reflects current inventory balances; open in-transit purchase orders not yet received are excluded.'],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }

    if (lowStock.items.length > 0) {
      evidence.push({
        sourceCollection: 'inventory_items',
        serviceName: 'getLowStockAlertsReport',
        recordIds: lowStock.items
          .map((a) => codeToId.get(a.itemCode) ?? a.id)
          .filter((id): id is string => Boolean(id)),
        computedAt: nowIso,
        syntheticData,
      });
    }
  }

  // 5. Supplier Concentration & Payment Delays
  if (domains.includes('suppliers')) {
    const [supplierSummary, overdueExpenses, unpaidPos, suppliers] = await Promise.all([
      getSupplierPurchaseSummaryReport(businessId, { currency }),
      ExpenseRecordModel.find({
        businessId: bizOid,
        currency,
        $or: [
          { paymentStatus: 'overdue' },
          { paymentStatus: 'pending', dueDate: { $lt: now } },
        ],
      })
        .select('_id vendorName amount dueDate paymentStatus')
        .limit(25)
        .lean(),
      PurchaseOrderModel.find({
        businessId: bizOid,
        status: { $in: ['approved', 'partially_received', 'received'] },
      })
        .select('_id poNumber supplierId expectedDeliveryDate outstandingPayableAmount')
        .limit(50)
        .lean(),
      SupplierModel.find({ businessId: bizOid }).select('_id name').lean(),
    ]);

    const supplierNameMap = new Map(suppliers.map((s) => [s._id.toString(), s.name]));

    // Supplier concentration check (>= 60% of total PO spend with >= 2 POs)
    const totalOrderedMinor = supplierSummary.suppliers.reduce(
      (acc, s) => acc + Number(parseMoneyToMinorUnits(s.totalOrderedValue, { allowZero: true })),
      0,
    );
    const totalPoCount = supplierSummary.suppliers.reduce((acc, s) => acc + s.poCount, 0);

    if (totalOrderedMinor > 0 && totalPoCount >= 2) {
      for (const sup of supplierSummary.suppliers) {
        const supMinor = Number(parseMoneyToMinorUnits(sup.totalOrderedValue, { allowZero: true }));
        const sharePct = (supMinor / totalOrderedMinor) * 100;
        if (sharePct >= 60) {
          sourceRecordIds.add(sup.supplierId);
          findings.push({
            anomalyType: 'supplier_concentration',
            category: 'supplier_risk_signal',
            title: `High supplier spend concentration: ${sup.name}`,
            severity: sharePct >= 80 ? 'critical' : 'warning',
            observedValue: `${sharePct.toFixed(1)}% of PO spend (${currency} ${sup.totalOrderedValue})`,
            observedMinorUnits: supMinor,
            comparisonBaseline: `< 60.0% concentration guideline (total PO spend ${currency} ${formatMinorUnits(totalOrderedMinor)})`,
            baselineMinorUnits: totalOrderedMinor,
            methodOrRule: `Supplier concentration rule: single supplier represents ${sharePct.toFixed(1)}% (>= 60% across ${totalPoCount} purchase orders)`,
            affectedPeriod: nowIso.slice(0, 7),
            sourceCollection: 'suppliers,purchase_orders',
            sourceRecordIds: [sup.supplierId],
            limitations: [
              'Single-source specialty metal/component suppliers may be operationally intentional; verify alternate vendor availability.',
            ],
            isProvenRootCause: false,
            causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
          });
        }
      }
    }

    // Supplier / vendor payment delays (overdue expenses + unpaid POs past expectedDeliveryDate)
    if (overdueExpenses.length > 0) {
      const overdueTotalMinor = overdueExpenses.reduce(
        (acc, e) => acc + Number(decimal128ToMinorUnits(e.amount)),
        0,
      );
      const ids = overdueExpenses.map((e) => e._id.toString());
      for (const id of ids) sourceRecordIds.add(id);

      findings.push({
        anomalyType: 'supplier_payment_delay',
        category: 'payment_delay_signal',
        title: `${overdueExpenses.length} overdue vendor/operating payable(s) detected`,
        severity: overdueExpenses.length >= 3 ? 'critical' : 'warning',
        observedValue: `${currency} ${formatMinorUnits(overdueTotalMinor)} overdue across ${overdueExpenses.length} expense record(s)`,
        observedMinorUnits: overdueTotalMinor,
        comparisonBaseline: `${currency} 0.00 overdue payables`,
        baselineMinorUnits: 0,
        methodOrRule: 'Payment delay rule: expense records marked overdue or pending past dueDate',
        affectedPeriod: nowIso.slice(0, 7),
        sourceCollection: 'expense_records',
        sourceRecordIds: ids,
        limitations: ['Excludes payments settled outside the LBI ledger not yet reconciled.'],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }

    const overduePos = unpaidPos.filter((po) => {
      const outstanding = Number(decimal128ToMinorUnits(po.outstandingPayableAmount));
      return outstanding > 0 && po.expectedDeliveryDate && po.expectedDeliveryDate.getTime() < now.getTime();
    });
    if (overduePos.length > 0) {
      const overduePoTotal = overduePos.reduce(
        (acc, po) => acc + Number(decimal128ToMinorUnits(po.outstandingPayableAmount)),
        0,
      );
      const poIds = overduePos.map((p) => p._id.toString());
      for (const id of poIds) sourceRecordIds.add(id);

      findings.push({
        anomalyType: 'supplier_payment_delay',
        category: 'payment_delay_signal',
        title: `${overduePos.length} purchase order(s) with unpaid balance past expected delivery date`,
        severity: 'warning',
        observedValue: `${currency} ${formatMinorUnits(overduePoTotal)} outstanding across ${overduePos.length} PO(s)`,
        observedMinorUnits: overduePoTotal,
        comparisonBaseline: `${currency} 0.00 past-due PO payables`,
        baselineMinorUnits: 0,
        methodOrRule: `PO payable aging rule: outstandingPayableAmount > 0 and expectedDeliveryDate < current date (${overduePos
          .slice(0, 3)
          .map((p) => `${p.poNumber}/${supplierNameMap.get(p.supplierId.toString()) ?? 'Supplier'}`)
          .join(', ')})`,
        affectedPeriod: nowIso.slice(0, 7),
        sourceCollection: 'purchase_orders,supplier_payments',
        sourceRecordIds: poIds,
        limitations: ['Supplier credit terms (e.g. Net-30/Net-60) after delivery may make unpaid balances non-delinquent.'],
        isProvenRootCause: false,
        causationDisclaimer: ANOMALY_CAUSATION_DISCLAIMER,
      });
    }

    if (supplierSummary.suppliers.length > 0 || overdueExpenses.length > 0) {
      evidence.push({
        sourceCollection: 'suppliers,purchase_orders,expense_records',
        serviceName: 'getSupplierPurchaseSummaryReport + ExpenseRecordModel',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        computedAt: nowIso,
        syntheticData,
      });
    }
  }

  return {
    businessId,
    businessName: owned.businessName,
    detectedAt: nowIso,
    findings,
    evidence,
    sourceRecordIds: Array.from(sourceRecordIds),
    limitations,
  };
}
