import { BadRequestError, NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import { BusinessModel } from '../models';
import { BiReportingPeriodDto, resolveBiPeriod } from '../utils/chart-response.util';
import { FinancialYearQuarter } from '../utils/financial-year.util';
import { AiContextDomain } from '../validators/phase9-ai.validators';
import {
  getCashFlowAnalytics,
  getExecutiveDashboardOverview,
  getExpenseAnalytics,
  getFinancialAnalytics,
  getRevenueAnalytics,
} from './bi-financial-analytics.service';
import {
  getInventoryAnalytics,
  getOperationsAnalytics,
  getProductionAnalytics,
  getProjectsAnalytics,
} from './bi-industrial-analytics.service';

export interface BusinessAiContextSnapshot {
  businessSummary: {
    businessId: string;
    ownerId: string;
    businessName: string;
    businessType: string;
    industry: string;
    category: string;
  };
  reportingPeriod: BiReportingPeriodDto;
  currency: CurrencyCode;
  financials?: {
    hasFinancialData: boolean;
    kpis: Awaited<ReturnType<typeof getExecutiveDashboardOverview>>['kpis'];
    fyComparison: Awaited<ReturnType<typeof getFinancialAnalytics>>['financialYearComparison'];
    financialPeriodComparison: Awaited<
      ReturnType<typeof getFinancialAnalytics>
    >['financialPeriodComparison'];
    outstandingPayments: Awaited<ReturnType<typeof getFinancialAnalytics>>['outstandingPayments'];
    healthIndicators: Awaited<ReturnType<typeof getFinancialAnalytics>>['healthIndicators'];
    revenueBySource: Array<{ source: string; amount: string }>;
    revenueByCategory: Array<{ category: string; amount: string }>;
    expensesByCategory: Array<{ category: string; amount: string }>;
    revenueCategoryComparisons: Awaited<
      ReturnType<typeof getRevenueAnalytics>
    >['summary']['categoryComparisons'];
    expenseCategoryComparisons: Awaited<
      ReturnType<typeof getExpenseAnalytics>
    >['summary']['categoryComparisons'];
    cashFlowActivities: Awaited<ReturnType<typeof getCashFlowAnalytics>>['summary']['activities'];
    cashReconciliation: Awaited<
      ReturnType<typeof getCashFlowAnalytics>
    >['summary']['reconciliation'];
    cashFlowComparison: Awaited<ReturnType<typeof getCashFlowAnalytics>>['summary']['comparison'];
  };
  inventory?: {
    summary: Awaited<ReturnType<typeof getInventoryAnalytics>>['summary'];
    lowStockItems: Array<{
      itemCode: string;
      name: string;
      availableQuantity: string;
      minimumStockQuantity: string;
      deficitQuantity: string;
    }>;
    slowAndNonMovingItems: Array<{
      itemCode: string;
      name: string;
      velocityTier: string;
      currentInventoryValue: string;
      outboundQuantityInPeriod: string;
    }>;
    poStatusDistribution: Array<{ status: string; count: string }>;
    topSuppliersByOutstanding: Array<{ supplier: string; ordered: string; outstanding: string }>;
  };
  operations?: {
    summary: Awaited<ReturnType<typeof getOperationsAnalytics>>['summary'];
    machineryDowntimeTop: Array<{ equipmentCode: string; downtimeMinutes: string }>;
    overdueMaintenanceCount: number;
    upcomingMaintenanceCount: number;
    overdueMaintenanceItems: Array<{
      equipmentCode: string;
      name: string;
      nextMaintenanceDueDate: Date;
    }>;
    upcomingMaintenanceItems: Array<{
      equipmentCode: string;
      name: string;
      nextMaintenanceDueDate: Date;
    }>;
    materialVariancesTop: Array<{
      itemCode: string;
      plannedQuantity: string;
      actualConsumedQuantity: string;
      varianceQuantity: string;
    }>;
  };
  production?: {
    summary: Awaited<ReturnType<typeof getProductionAnalytics>>['summary'];
    recentBatches: Array<{
      batchNumber: string;
      status: string;
      plannedQuantity: string;
      goodOutputQuantity: string;
      yieldPercent: string | null;
      totalBatchCost: string;
    }>;
  };
  projects?: {
    summary: Awaited<ReturnType<typeof getProjectsAnalytics>>['summary'];
    projectRows: Array<{
      projectCode: string;
      name: string;
      status: string;
      budgetAmount: string;
      totalActualCost: string;
      varianceAmount: string;
      isOverBudget: boolean;
      utilizationPercent: string | null;
      milestoneCompletionPercent: string;
      isOverdue: boolean;
    }>;
  };
  availableSources: string[];
  unavailableMetrics: string[];
}

export interface BuildAiContextParams {
  financialYear?: string;
  quarter?: FinancialYearQuarter;
  month?: string;
  fromDate?: Date;
  toDate?: Date;
  currency: CurrencyCode;
  upcomingDays?: number;
  includeDomains?: AiContextDomain[];
}

/**
 * Strictly read-only, business-scoped context retrieval aggregating existing Phase 2-8 analytics services.
 * Guarantees zero cross-business leakage, strips owner PII/credentials, and enumerates exact sources.
 */
export async function buildBusinessAiContext(
  businessId: string,
  params: BuildAiContextParams
): Promise<BusinessAiContextSnapshot> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId businessName businessType industry category'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const domains = new Set<AiContextDomain>(
    params.includeDomains ?? ['financial', 'inventory', 'operations', 'production', 'projects']
  );
  const period = resolveBiPeriod(params);

  const sharedBiQuery = {
    financialYear: params.financialYear,
    quarter: params.quarter,
    month: params.month,
    fromDate: params.fromDate,
    toDate: params.toDate,
    currency: params.currency,
    page: 1,
    limit: 25,
    upcomingDays: params.upcomingDays ?? 30,
  };

  const [
    dashOverview,
    finAnalytics,
    revAnalytics,
    expAnalytics,
    cfAnalytics,
    invAnalytics,
    opsAnalytics,
    prodAnalytics,
    projAnalytics,
  ] = await Promise.all([
    domains.has('financial')
      ? getExecutiveDashboardOverview(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('financial')
      ? getFinancialAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('financial')
      ? getRevenueAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('financial')
      ? getExpenseAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('financial')
      ? getCashFlowAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('inventory')
      ? getInventoryAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('operations')
      ? getOperationsAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('production')
      ? getProductionAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
    domains.has('projects')
      ? getProjectsAnalytics(businessId, sharedBiQuery)
      : Promise.resolve(null),
  ]);

  // Defensive cross-business check on retrieved sub-service payloads
  for (const sub of [
    dashOverview,
    finAnalytics,
    revAnalytics,
    expAnalytics,
    cfAnalytics,
    invAnalytics,
    opsAnalytics,
    prodAnalytics,
    projAnalytics,
  ]) {
    if (sub && sub.businessId !== businessId) {
      throw new BadRequestError(
        'Cross-business context mismatch detected',
        'AI_CONTEXT_ISOLATION_ERROR'
      );
    }
  }

  const availableSources: string[] = ['BusinessModel'];
  const unavailableMetrics = new Set<string>();

  let financialsSection: BusinessAiContextSnapshot['financials'];
  if (dashOverview && finAnalytics && revAnalytics && expAnalytics && cfAnalytics) {
    availableSources.push(
      'ExecutiveDashboardOverview',
      'FinancialAnalytics (P&L, BalanceSheet, CashFlow, YoY)',
      'RevenueAnalytics',
      'ExpenseAnalytics',
      'CashFlowAnalytics'
    );
    finAnalytics.healthIndicators.unavailableMetrics.forEach((m) => unavailableMetrics.add(m));
    revAnalytics.dataAvailability.unavailableMetrics.forEach((m) => unavailableMetrics.add(m));
    expAnalytics.dataAvailability.unavailableMetrics.forEach((m) => unavailableMetrics.add(m));
    [
      ...revAnalytics.summary.categoryComparisons,
      ...expAnalytics.summary.categoryComparisons,
    ].forEach((comparison) => {
      if (comparison.missingReason) unavailableMetrics.add(comparison.missingReason);
    });

    financialsSection = {
      hasFinancialData: dashOverview.dataAvailability.hasFinancialData,
      kpis: dashOverview.kpis,
      fyComparison: finAnalytics.financialYearComparison,
      financialPeriodComparison: finAnalytics.financialPeriodComparison,
      outstandingPayments: finAnalytics.outstandingPayments,
      healthIndicators: finAnalytics.healthIndicators,
      revenueBySource: revAnalytics.charts.sourceBreakdown.labels.map((label, idx) => ({
        source: label,
        amount: revAnalytics.charts.sourceBreakdown.values[idx] ?? '0.00',
      })),
      revenueByCategory: revAnalytics.charts.categoryBreakdown.labels.map((label, idx) => ({
        category: label,
        amount: revAnalytics.charts.categoryBreakdown.values[idx] ?? '0.00',
      })),
      expensesByCategory: expAnalytics.charts.categoryBreakdown.labels.map((label, idx) => ({
        category: label,
        amount: expAnalytics.charts.categoryBreakdown.values[idx] ?? '0.00',
      })),
      revenueCategoryComparisons: revAnalytics.summary.categoryComparisons,
      expenseCategoryComparisons: expAnalytics.summary.categoryComparisons,
      cashFlowActivities: cfAnalytics.summary.activities,
      cashReconciliation: cfAnalytics.summary.reconciliation,
      cashFlowComparison: cfAnalytics.summary.comparison,
    };
  }

  let inventorySection: BusinessAiContextSnapshot['inventory'];
  if (invAnalytics) {
    availableSources.push('InventoryAnalytics (Items, StockMovements, Suppliers, PurchaseOrders)');
    const supChart = invAnalytics.charts.supplierPurchaseAnalysis;
    const orderedSeries = supChart.series?.find((s) => s.name === 'Ordered Value')?.values ?? [];
    const outstandingSeries =
      supChart.series?.find((s) => s.name === 'Outstanding Payable')?.values ?? [];

    inventorySection = {
      summary: invAnalytics.summary,
      lowStockItems: invAnalytics.lowStockAlerts.slice(0, 10).map((i) => ({
        itemCode: i.itemCode,
        name: i.name,
        availableQuantity: i.availableQuantity,
        minimumStockQuantity: i.minimumStockQuantity,
        deficitQuantity: i.deficitQuantity,
      })),
      slowAndNonMovingItems: invAnalytics.items.items
        .filter((i) => i.velocityTier === 'slow_moving' || i.velocityTier === 'non_moving')
        .slice(0, 10)
        .map((i) => ({
          itemCode: i.itemCode,
          name: i.name,
          velocityTier: i.velocityTier,
          currentInventoryValue: i.currentInventoryValue,
          outboundQuantityInPeriod: i.outboundQuantityInPeriod,
        })),
      poStatusDistribution: invAnalytics.charts.purchaseOrderStatusDistribution.labels.map(
        (status, idx) => ({
          status,
          count: invAnalytics.charts.purchaseOrderStatusDistribution.values[idx] ?? '0',
        })
      ),
      topSuppliersByOutstanding: supChart.labels.slice(0, 10).map((supplier, idx) => ({
        supplier,
        ordered: orderedSeries[idx] ?? '0.00',
        outstanding: outstandingSeries[idx] ?? '0.00',
      })),
    };
  }

  let operationsSection: BusinessAiContextSnapshot['operations'];
  if (opsAnalytics) {
    availableSources.push('OperationsAnalytics (WorkOrders, Machinery, MaintenanceRecords)');
    opsAnalytics.summary.unavailableMetrics.forEach((m) => unavailableMetrics.add(m));

    operationsSection = {
      summary: opsAnalytics.summary,
      machineryDowntimeTop: opsAnalytics.charts.machineryDowntimeByEquipment.labels
        .slice(0, 10)
        .map((equipmentCode, idx) => ({
          equipmentCode,
          downtimeMinutes:
            opsAnalytics.charts.machineryDowntimeByEquipment.values[idx] ?? '0',
        })),
      overdueMaintenanceCount: opsAnalytics.summary.overdueMaintenanceCount,
      upcomingMaintenanceCount: opsAnalytics.summary.upcomingMaintenanceCount,
      overdueMaintenanceItems: opsAnalytics.maintenanceAlerts.overdueMaintenance.slice(0, 10),
      upcomingMaintenanceItems: opsAnalytics.maintenanceAlerts.upcomingMaintenance.slice(0, 10),
      materialVariancesTop: opsAnalytics.materialVariance.items.slice(0, 10).map((m) => ({
        itemCode: m.itemCode,
        plannedQuantity: m.plannedQuantity,
        actualConsumedQuantity: m.actualConsumedQuantity,
        varianceQuantity: m.varianceQuantity,
      })),
    };
  }

  let productionSection: BusinessAiContextSnapshot['production'];
  if (prodAnalytics) {
    availableSources.push('ProductionAnalytics (ProductionPlans, ProductionBatches, Scrap/Yield)');
    prodAnalytics.summary.unavailableMetrics.forEach((m) => unavailableMetrics.add(m));

    productionSection = {
      summary: prodAnalytics.summary,
      recentBatches: prodAnalytics.batches.items.slice(0, 10).map((b) => ({
        batchNumber: b.batchNumber,
        status: b.status,
        plannedQuantity: b.plannedQuantity,
        goodOutputQuantity: b.goodOutputQuantity,
        yieldPercent: b.yieldPercent,
        totalBatchCost: b.totalBatchCost,
      })),
    };
  }

  let projectsSection: BusinessAiContextSnapshot['projects'];
  if (projAnalytics) {
    availableSources.push('ProjectsAnalytics (Projects, Milestones, BudgetVsActual)');

    projectsSection = {
      summary: projAnalytics.summary,
      projectRows: projAnalytics.projects.items.slice(0, 15).map((p) => ({
        projectCode: p.projectCode,
        name: p.name,
        status: p.status,
        budgetAmount: p.budgetAmount,
        totalActualCost: p.totalActualCost,
        varianceAmount: p.varianceAmount,
        isOverBudget: p.isOverBudget,
        utilizationPercent: p.utilizationPercent,
        milestoneCompletionPercent: p.milestoneCompletionPercent,
        isOverdue: p.isOverdue,
      })),
    };
  }

  return {
    businessSummary: {
      businessId: business._id.toString(),
      ownerId: business.ownerId,
      businessName: business.businessName,
      businessType: business.businessType,
      industry: business.industry,
      category: business.category,
    },
    reportingPeriod: {
      financialYear: period.financialYear,
      quarter: period.quarter,
      month: period.month,
      fromDate: period.fromDate.toISOString(),
      toDate: period.toDate.toISOString(),
    },
    currency: params.currency,
    ...(financialsSection ? { financials: financialsSection } : {}),
    ...(inventorySection ? { inventory: inventorySection } : {}),
    ...(operationsSection ? { operations: operationsSection } : {}),
    ...(productionSection ? { production: productionSection } : {}),
    ...(projectsSection ? { projects: projectsSection } : {}),
    availableSources,
    unavailableMetrics: Array.from(unavailableMetrics),
  };
}
