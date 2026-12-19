import { env } from '../../../config';
import { AppError, InternalServerError, NotFoundError } from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  PdfReportType,
  REPORT_CATEGORY_BY_TYPE,
  ReportCategory,
  ReportStatus,
} from '../constants/phase10-reports-notifications.constants';
import {
  BusinessModel,
  GeneratedReportDocument,
  GeneratedReportModel,
} from '../models';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import { resolveBiPeriod } from '../utils/chart-response.util';
import { getFinancialYearForDate } from '../utils/financial-year.util';
import { renderStructuredReportPdf, StructuredPdfDocument } from '../utils/pdf-renderer.util';
import { GenerateReportInput, ListReportsQueryInput } from '../validators/phase10-reports-notifications.validators';
import { getBusinessInsights, runRootCauseAnalysis } from './ai-root-cause.service';
import { recordAuditEvent } from './audit-log.service';
import { getExpenseAnalytics, getRevenueAnalytics } from './bi-financial-analytics.service';
import { getFinancialDashboard } from './financial-dashboard.service';
import { runFinancialReconciliation } from './financial-reconciliation.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from './financial-statements.service';
import {
  getInventoryValuationReport,
  getLowStockAlertsReport,
  getPurchaseOrderStatusReport,
  getStockSummaryReport,
  getSupplierPurchaseSummaryReport,
} from './industrial-reports.service';
import { listStockMovements } from './inventory.service';
import {
  getMachineryUtilizationReport,
  getMaintenanceHistoryAndUpcomingReport,
  getProductionBatchHistoryReport,
  getProductionEfficiencyReport,
  getProjectBudgetVsActualReport,
  getProjectProgressReport,
  getScrapAndWastageReport,
  getWorkOrderAnalysisReport,
} from './phase7-reports.service';
import { listPurchaseOrders } from './purchase-order.service';

export interface GeneratedReportDto {
  id: string;
  businessId: string;
  ownerId: string;
  requestedBy: string;
  reportType: PdfReportType;
  reportCategory: ReportCategory;
  title: string;
  status: ReportStatus;
  parameters: {
    financialYear?: string;
    quarter?: string;
    month?: string;
    fromDate?: Date;
    toDate?: Date;
    currency: CurrencyCode;
    upcomingDays?: number;
  };
  fileName: string;
  mimeType: 'application/pdf';
  pageCount?: number;
  sizeBytes?: number;
  sha256Checksum?: string;
  failureReason?: string;
  generatedAt?: Date;
  expiresAt: Date;
  isExpired: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Intentionally omits storageKey and storageProvider internals so no local path leaks to API clients.
 */
export function toGeneratedReportDto(doc: GeneratedReportDocument): GeneratedReportDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    requestedBy: doc.requestedBy,
    reportType: doc.reportType,
    reportCategory: doc.reportCategory,
    title: doc.title,
    status: doc.status,
    parameters: {
      financialYear: doc.parameters?.financialYear,
      quarter: doc.parameters?.quarter,
      month: doc.parameters?.month,
      fromDate: doc.parameters?.fromDate,
      toDate: doc.parameters?.toDate,
      currency: doc.parameters?.currency ?? 'INR',
      upcomingDays: doc.parameters?.upcomingDays,
    },
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    pageCount: doc.pageCount,
    sizeBytes: doc.sizeBytes,
    sha256Checksum: doc.sha256Checksum,
    failureReason: doc.failureReason,
    generatedAt: doc.generatedAt,
    expiresAt: doc.expiresAt,
    isExpired: doc.status === 'expired' || doc.expiresAt.getTime() < Date.now(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

const REPORT_TITLES: Record<PdfReportType, string> = {
  profit_and_loss: 'Profit & Loss Statement',
  balance_sheet: 'Balance Sheet Statement',
  cash_flow: 'Cash Flow Statement',
  financial_year_summary: 'Indian Financial Year Summary',
  revenue_report: 'Revenue Performance Report',
  expense_report: 'Expense & Payables Report',
  financial_reconciliation: 'Financial Reconciliation Report',
  inventory_summary: 'Inventory Stock Summary Report',
  inventory_valuation: 'Inventory Valuation (WAC) Report',
  stock_movement: 'Inventory Stock Movement Report',
  supplier_purchase_summary: 'Supplier Purchase Summary Report',
  purchase_order_summary: 'Purchase Order Status & Summary Report',
  project_progress: 'Project Progress & Budget Report',
  work_order_summary: 'Work Order Cost & Status Report',
  production_report: 'Production Output, Efficiency & Scrap Report',
  machinery_maintenance: 'Machinery Utilization & Maintenance Report',
  ai_business_insights: 'AI Business Analyst Insights & Recommendations Report',
  ai_root_cause_analysis: 'AI Root-Cause Analysis Report',
};

function formatPeriodLabel(period: ReturnType<typeof resolveBiPeriod>): string {
  const rangeStr = `${period.fromDate.toISOString().slice(0, 10)} to ${period.toDate
    .toISOString()
    .slice(0, 10)}`;
  if (period.financialYear && period.quarter) {
    return `${period.financialYear} ${period.quarter} (${rangeStr})`;
  }
  if (period.financialYear && period.month) {
    return `${period.financialYear} Month ${period.month} (${rangeStr})`;
  }
  if (period.financialYear) {
    return `${period.financialYear} (${rangeStr})`;
  }
  return rangeStr;
}

async function buildStructuredPdfDocument(
  businessId: string,
  businessName: string,
  input: GenerateReportInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<StructuredPdfDocument> {
  const period = resolveBiPeriod(input);
  const targetFy = period.financialYear ?? getFinancialYearForDate(period.toDate);
  const generatedAt = new Date().toISOString();
  const reportingPeriodLabel = formatPeriodLabel(period);

  const stmtArgs =
    period.financialYear && period.quarter
      ? { financialYear: period.financialYear, quarter: period.quarter, currency: input.currency }
      : period.financialYear && !period.month && period.monthKeys.length === 12
        ? { financialYear: period.financialYear, currency: input.currency }
        : { fromDate: period.fromDate, toDate: period.toDate, currency: input.currency };

  const biQuery = {
    financialYear: input.financialYear,
    quarter: input.quarter,
    month: input.month,
    fromDate: input.fromDate,
    toDate: input.toDate,
    currency: input.currency,
    page: 1,
    limit: 50,
    upcomingDays: input.upcomingDays,
  };

  switch (input.reportType) {
    case 'profit_and_loss': {
      const pnl = await getProfitAndLossStatement(businessId, stmtArgs);
      return {
        title: REPORT_TITLES.profit_and_loss,
        subtitle: 'Accrual Income Statement derived from posted LedgerTransactions',
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Profit & Loss Totals',
            keyValues: [
              { label: 'Total Revenue', value: pnl.totals.totalRevenue },
              { label: 'Gross Profit', value: pnl.totals.grossProfit ?? 'Unavailable (no COGS accounts configured)' },
              { label: 'Operating Profit', value: pnl.totals.operatingProfit },
              { label: 'Total Expenses', value: pnl.totals.totalExpenses },
              { label: 'Net Profit / (Loss)', value: pnl.totals.netProfit },
            ],
          },
          {
            heading: 'Section Breakdown',
            keyValues: [
              { label: 'Operating Revenue', value: pnl.sections.operatingRevenue },
              { label: 'Other Income', value: pnl.sections.otherIncome },
              { label: 'Direct Expenses (COGS)', value: pnl.sections.directExpenses },
              { label: 'Indirect Operating Expenses', value: pnl.sections.indirectOperatingExpenses },
              { label: 'Non-Operating Expenses', value: pnl.sections.nonOperatingExpenses },
              { label: 'Tax Expenses', value: pnl.sections.taxExpenses },
            ],
          },
          {
            heading: 'Account Breakdown',
            table: {
              headers: ['Code', 'Account Name', 'SubType', 'Amount'],
              rows: [...pnl.accountBreakdown.revenueAccounts, ...pnl.accountBreakdown.expenseAccounts].map(
                (a) => [a.accountCode, a.accountName, a.subType, a.amount]
              ),
            },
          },
        ],
        notesAndDisclaimers: [
          'Profit & Loss reflects accrual ledger revenue and expenses and is strictly distinct from Cash Flow.',
          ...pnl.dataAvailability.unavailableFields.map((f) => `Unavailable metric: ${f}`),
        ],
      };
    }

    case 'balance_sheet': {
      const bs = await getBalanceSheetStatement(businessId, {
        financialYear: period.financialYear ?? undefined,
        asOfDate: period.toDate,
        currency: input.currency,
      });
      return {
        title: REPORT_TITLES.balance_sheet,
        subtitle: 'Point-in-time Statement of Financial Position',
        businessName,
        generatedAt,
        reportingPeriodLabel: `As of ${bs.asOfDate.slice(0, 10)}`,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Assets Summary',
            keyValues: [
              { label: 'Current Assets', value: bs.assets.currentAssets },
              { label: 'Gross Non-Current Assets', value: bs.assets.grossNonCurrentAssets },
              { label: 'Accumulated Depreciation', value: bs.assets.accumulatedDepreciation },
              { label: 'Net Non-Current Assets', value: bs.assets.netNonCurrentAssets },
              { label: 'Total Assets', value: bs.assets.totalAssets },
            ],
          },
          {
            heading: 'Liabilities & Equity Summary',
            keyValues: [
              { label: 'Current Liabilities', value: bs.liabilities.currentLiabilities },
              { label: 'Non-Current Liabilities', value: bs.liabilities.nonCurrentLiabilities },
              { label: 'Total Liabilities', value: bs.liabilities.totalLiabilities },
              { label: 'Contributed Equity', value: bs.equity.contributedEquity },
              { label: 'Retained Earnings', value: bs.equity.retainedEarnings },
              { label: 'Total Equity', value: bs.equity.totalEquity },
            ],
          },
          {
            heading: 'Accounting Equation Verification',
            keyValues: [
              { label: 'Assets', value: bs.accountingEquation.assets },
              { label: 'Liabilities + Equity', value: bs.accountingEquation.liabilitiesPlusEquity },
              { label: 'Difference', value: bs.accountingEquation.difference },
              { label: 'Is Balanced', value: String(bs.accountingEquation.isBalanced) },
            ],
          },
        ],
        notesAndDisclaimers: [
          'Cumulative ledger balances up to the selected asOfDate; Assets = Liabilities + Equity verified in BigInt minor units.',
        ],
      };
    }

    case 'cash_flow': {
      const cf = await getCashFlowStatement(businessId, stmtArgs);
      return {
        title: REPORT_TITLES.cash_flow,
        subtitle: 'Cash & Bank Equivalent Movements Report',
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Cash Flow Summary',
            keyValues: [
              { label: 'Opening Cash Balance', value: cf.openingCashBalance },
              { label: 'Operating Net Cash Flow', value: cf.activities.operating.netCashFlow },
              { label: 'Investing Net Cash Flow', value: cf.activities.investing.netCashFlow },
              { label: 'Financing Net Cash Flow', value: cf.activities.financing.netCashFlow },
              { label: 'Unclassified Net Cash Flow', value: cf.activities.unclassified.netCashFlow },
              { label: 'Net Change in Cash', value: cf.netChangeInCash },
              { label: 'Closing Cash Balance', value: cf.closingCashBalance },
              { label: 'Reconciled', value: String(cf.reconciliation.isReconciled) },
            ],
          },
          {
            heading: 'Activity Breakdown',
            table: {
              headers: ['Activity', 'Inflows', 'Outflows', 'Net Cash Flow', 'Tx Count'],
              rows: [
                [
                  'Operating',
                  cf.activities.operating.inflows,
                  cf.activities.operating.outflows,
                  cf.activities.operating.netCashFlow,
                  String(cf.activities.operating.transactionCount),
                ],
                [
                  'Investing',
                  cf.activities.investing.inflows,
                  cf.activities.investing.outflows,
                  cf.activities.investing.netCashFlow,
                  String(cf.activities.investing.transactionCount),
                ],
                [
                  'Financing',
                  cf.activities.financing.inflows,
                  cf.activities.financing.outflows,
                  cf.activities.financing.netCashFlow,
                  String(cf.activities.financing.transactionCount),
                ],
                [
                  'Unclassified',
                  cf.activities.unclassified.inflows,
                  cf.activities.unclassified.outflows,
                  cf.activities.unclassified.netCashFlow,
                  String(cf.activities.unclassified.transactionCount),
                ],
              ],
            },
          },
        ],
        notesAndDisclaimers: [
          'Cash Flow reflects actual movements on cash/bank equivalent ledger accounts and is strictly separate from accrual profit.',
          'Cash movements without enough account or entry-type information are reported as unclassified, not assumed to be operating.',
        ],
      };
    }

    case 'financial_year_summary': {
      const dash = await getFinancialDashboard(businessId, {
        financialYear: targetFy,
        currency: input.currency,
      });
      return {
        title: REPORT_TITLES.financial_year_summary,
        subtitle: `Indian Financial Year ${targetFy} (April - March) Summary`,
        businessName,
        generatedAt,
        reportingPeriodLabel: `${targetFy} (${dash.selectedPeriod.startDate.slice(0, 10)} to ${dash.selectedPeriod.endDate.slice(0, 10)})`,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Key Performance Indicators',
            keyValues: [
              { label: 'Period Status', value: dash.selectedPeriod.periodStatus.toUpperCase() },
              { label: 'Total Revenue', value: dash.kpis.totalRevenue },
              { label: 'Gross Profit', value: dash.kpis.grossProfit ?? 'Unavailable' },
              { label: 'Net Profit', value: dash.kpis.netProfit },
              { label: 'Total Assets', value: dash.kpis.totalAssets },
              { label: 'Total Liabilities', value: dash.kpis.totalLiabilities },
              { label: 'Net Worth', value: dash.kpis.netWorth },
              { label: 'Closing Cash Balance', value: dash.kpis.closingCashBalance },
              { label: 'Reconciliation Health', value: `${dash.reconciliationHealth.status} (${dash.reconciliationHealth.discrepancyCount} discrepancy)` },
            ],
          },
          {
            heading: 'Quarterly Breakdown (Q1-Q4)',
            table: {
              headers: ['Quarter', 'Revenue', 'Expenses', 'Net Profit', 'Net Cash Flow'],
              rows: dash.quarterlySeries.map((q) => [
                q.period,
                q.revenue,
                q.expenses,
                q.netProfit,
                q.netCashFlow,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Indian financial year spans April 1 to March 31. Accrual profit and cash flow are reported distinctly.',
        ],
      };
    }

    case 'revenue_report': {
      const rev = await getRevenueAnalytics(businessId, biQuery);
      return {
        title: REPORT_TITLES.revenue_report,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Revenue Summary',
            keyValues: [
              { label: 'Total Revenue', value: rev.summary.totalRevenue },
              { label: 'Record Count', value: String(rev.summary.recordCount) },
              { label: 'Comparison Period', value: rev.summary.comparison.comparisonPeriod },
              { label: 'Previous FY Total', value: rev.summary.comparison.previousTotal },
              { label: 'YoY % Change', value: rev.summary.comparison.percentageChange ?? 'Unavailable (0 baseline)' },
            ],
          },
          {
            heading: 'Revenue By Source',
            table: {
              headers: ['Source', 'Amount'],
              rows: rev.charts.sourceBreakdown.labels.map((l, i) => [
                l,
                rev.charts.sourceBreakdown.values[i] ?? '0.00',
              ]),
            },
          },
          {
            heading: 'Revenue Records (Top 50)',
            table: {
              headers: ['Date', 'Source', 'Category', 'Amount'],
              rows: rev.records.items.map((r) => [
                new Date(r.revenueDate).toISOString().slice(0, 10),
                r.source,
                r.category,
                r.amount,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [rev.accountingNote],
      };
    }

    case 'expense_report': {
      const exp = await getExpenseAnalytics(businessId, biQuery);
      return {
        title: REPORT_TITLES.expense_report,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Expense Summary',
            keyValues: [
              { label: 'Total Expenses', value: exp.summary.totalExpenses },
              { label: 'Paid Total', value: exp.summary.paidTotal },
              { label: 'Pending Total', value: exp.summary.pendingTotal },
              { label: 'Overdue Total', value: exp.summary.overdueTotal },
              { label: 'Recurring Count', value: String(exp.summary.recurringCount) },
              { label: 'Total Records', value: String(exp.summary.recordCount) },
            ],
          },
          {
            heading: 'Expenses By Category',
            table: {
              headers: ['Category', 'Amount'],
              rows: exp.charts.categoryBreakdown.labels.map((l, i) => [
                l,
                exp.charts.categoryBreakdown.values[i] ?? '0.00',
              ]),
            },
          },
          {
            heading: 'Expense Records (Top 50)',
            table: {
              headers: ['Date', 'Vendor', 'Category', 'Status', 'Amount'],
              rows: exp.records.items.map((r) => [
                new Date(r.expenseDate).toISOString().slice(0, 10),
                r.vendorName,
                r.category,
                r.effectivePaymentStatus,
                r.amount,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [exp.accountingNote],
      };
    }

    case 'financial_reconciliation': {
      const recon = await runFinancialReconciliation(businessId, {
        financialYear: targetFy,
        currency: input.currency,
      });
      return {
        title: REPORT_TITLES.financial_reconciliation,
        businessName,
        generatedAt,
        reportingPeriodLabel: `${targetFy}`,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Reconciliation Status',
            keyValues: [
              { label: 'Overall Status', value: recon.status.toUpperCase() },
              { label: 'Discrepancy Count', value: String(recon.discrepancies.length) },
              { label: 'Trial Balance Balanced', value: String(recon.checks.trialBalance.isBalanced) },
              { label: 'Revenue Ledger Match', value: String(recon.checks.revenueReconciliation.isReconciled) },
              { label: 'Expense Ledger Match', value: String(recon.checks.expenseReconciliation.isReconciled) },
              { label: 'Assets Register Match', value: String(recon.checks.assetReconciliation.isReconciled) },
              { label: 'Liabilities Ledger Match', value: String(recon.checks.liabilityReconciliation.isReconciled) },
            ],
          },
          {
            heading: 'Discrepancies Detected',
            table: {
              headers: ['Area', 'Code', 'Severity', 'Difference', 'Explanation'],
              rows: recon.discrepancies.map((d) => [
                d.area,
                d.code,
                d.severity,
                d.difference,
                d.explanation,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Read-only reconciliation diagnostic; no ledger transactions or historical registers are modified.',
        ],
      };
    }

    case 'inventory_summary': {
      const [summary, lowStock] = await Promise.all([
        getStockSummaryReport(businessId, { currency: input.currency }),
        getLowStockAlertsReport(businessId),
      ]);
      return {
        title: REPORT_TITLES.inventory_summary,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Milli-unit Quantities (Scale 3) / Currency (Scale 2)',
        sections: [
          {
            heading: 'Inventory Totals',
            keyValues: [
              { label: 'Total Items', value: String(summary.totalItems) },
              { label: 'Active Items', value: String(summary.activeItemCount) },
              { label: 'Low-Stock Alerts', value: String(lowStock.alertCount) },
              { label: 'Total Available Quantity', value: summary.totals.availableQuantity },
              { label: 'Total Reserved Quantity', value: summary.totals.reservedQuantity },
              { label: 'Total Damaged Quantity', value: summary.totals.damagedQuantity },
              { label: 'Total Carrying Value (WAC)', value: summary.totals.totalInventoryValue },
            ],
          },
          {
            heading: 'Low Stock Alert Items',
            table: {
              headers: ['Item Code', 'Name', 'Available', 'Min Stock', 'Deficit'],
              rows: lowStock.items.map((i) => [
                i.itemCode,
                i.name,
                i.availableQuantity,
                i.minimumStockQuantity,
                i.deficitQuantity,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Inventory asset valuation is separate from Cash Flow and Profit & Loss expenses.',
        ],
      };
    }

    case 'inventory_valuation': {
      const valReport = await getInventoryValuationReport(businessId, { currency: input.currency });
      return {
        title: REPORT_TITLES.inventory_valuation,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Quantities (Scale 3) / Cost & Value (Scale 2)',
        sections: [
          {
            heading: 'Valuation Summary',
            keyValues: [
              { label: 'Valuation Method', value: valReport.valuationMethod },
              { label: 'Total Inventory Value', value: valReport.totalInventoryValue },
              { label: 'Valued Items Count', value: String(valReport.items.length) },
            ],
          },
          {
            heading: 'Item Valuation Breakdown',
            table: {
              headers: ['Item Code', 'Type', 'Valued Qty', 'WAC Unit Cost', 'Total Value'],
              rows: valReport.items.map((i) => [
                i.itemCode,
                i.itemType,
                i.valuedQuantity,
                i.weightedAverageUnitCost,
                i.totalInventoryValue,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [valReport.note],
      };
    }

    case 'stock_movement': {
      const mv = await listStockMovements(businessId, {
        page: 1,
        limit: 50,
        fromDate: period.fromDate,
        toDate: period.toDate,
      });
      return {
        title: REPORT_TITLES.stock_movement,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Quantities (Scale 3) / Cost (Scale 2)',
        sections: [
          {
            heading: 'Movement Ledger Summary',
            keyValues: [
              { label: 'Total Movements in Period', value: String(mv.total) },
              { label: 'Showing Latest', value: String(mv.items.length) },
            ],
          },
          {
            heading: 'Recent Stock Movements',
            table: {
              headers: ['Date', 'Type', 'Qty', 'Total Cost', 'Avail After', 'Ref'],
              rows: mv.items.map((m) => [
                new Date(m.movementDate).toISOString().slice(0, 10),
                m.movementType,
                m.quantity,
                m.totalCost,
                m.availableAfter,
                m.referenceNumber ?? '-',
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'StockMovement records are immutable and updated atomically inside inventory transactions.',
        ],
      };
    }

    case 'supplier_purchase_summary': {
      const sup = await getSupplierPurchaseSummaryReport(businessId, {
        currency: input.currency,
        fromDate: period.fromDate,
        toDate: period.toDate,
      });
      return {
        title: REPORT_TITLES.supplier_purchase_summary,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Totals Across All Suppliers',
            keyValues: [
              { label: 'Total Ordered Value', value: sup.totals.totalOrderedValue },
              { label: 'Total Received Value', value: sup.totals.totalReceivedValue },
              { label: 'Total Paid Amount', value: sup.totals.totalPaidAmount },
              { label: 'Total Outstanding Payable', value: sup.totals.totalOutstandingPayable },
            ],
          },
          {
            heading: 'Supplier Breakdown',
            table: {
              headers: ['Code', 'Supplier Name', 'POs', 'Received', 'Paid', 'Outstanding'],
              rows: sup.suppliers.map((s) => [
                s.supplierCode,
                s.name,
                String(s.poCount),
                s.totalReceivedValue,
                s.totalPaidAmount,
                s.outstandingPayableAmount,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Payables accrue upon Goods Receipt; Draft/Approved Purchase Orders do not create financial payables.',
        ],
      };
    }

    case 'purchase_order_summary': {
      const [statusRpt, poList] = await Promise.all([
        getPurchaseOrderStatusReport(businessId, {
          currency: input.currency,
          fromDate: period.fromDate,
          toDate: period.toDate,
        }),
        listPurchaseOrders(businessId, {
          page: 1,
          limit: 30,
          currency: input.currency,
          fromDate: period.fromDate,
          toDate: period.toDate,
        }),
      ]);
      return {
        title: REPORT_TITLES.purchase_order_summary,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Decimal currency (Scale 2)',
        sections: [
          {
            heading: 'Status Distribution',
            table: {
              headers: ['Status', 'Count', 'Grand Total', 'Received Value', 'Outstanding'],
              rows: statusRpt.byStatus.map((s) => [
                s.status,
                String(s.count),
                s.grandTotal,
                s.totalReceivedValue,
                s.outstandingPayableAmount,
              ]),
            },
          },
          {
            heading: 'Purchase Orders (Latest 30)',
            table: {
              headers: ['PO Number', 'Order Date', 'Status', 'Grand Total', 'Outstanding'],
              rows: poList.items.map((po) => [
                po.poNumber,
                new Date(po.orderDate).toISOString().slice(0, 10),
                po.status,
                po.grandTotal,
                po.outstandingPayableAmount,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Purchase Orders impact accounting balances only upon Goods Receipt or Supplier Payment.',
        ],
      };
    }

    case 'project_progress': {
      const [prog, budget] = await Promise.all([
        getProjectProgressReport(businessId, { upcomingDays: input.upcomingDays }),
        getProjectBudgetVsActualReport(businessId, { upcomingDays: input.upcomingDays }),
      ]);
      const progMap = new Map(prog.projects.map((p) => [p.projectId, p]));
      return {
        title: REPORT_TITLES.project_progress,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Currency (Scale 2) / Percent',
        sections: [
          {
            heading: 'Portfolio Summary',
            keyValues: [
              { label: 'Total Projects', value: String(prog.totalProjects) },
              { label: 'Total Planning Budget', value: budget.summary.totalBudgetAmount },
              { label: 'Total Actual Cost', value: budget.summary.totalActualCost },
              { label: 'Variance', value: budget.summary.totalVarianceAmount },
              { label: 'Overall Utilization %', value: budget.summary.overallUtilizationPercent ?? 'Unavailable' },
            ],
          },
          {
            heading: 'Project Details',
            table: {
              headers: ['Code', 'Status', 'Milestone %', 'Budget', 'Actual Cost', 'OverBudget'],
              rows: budget.projects.map((b) => [
                b.projectCode,
                b.status,
                progMap.get(b.projectId)?.milestoneProgress.completionPercent ?? '0.00',
                b.budgetAmount,
                b.totalActualCost,
                String(b.isOverBudget),
              ]),
            },
          },
        ],
        notesAndDisclaimers: [budget.accountingNote],
      };
    }

    case 'work_order_summary': {
      const wo = await getWorkOrderAnalysisReport(businessId, {
        fromDate: period.fromDate,
        toDate: period.toDate,
        upcomingDays: input.upcomingDays,
      });
      return {
        title: REPORT_TITLES.work_order_summary,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Currency (Scale 2) / Qty (Scale 3)',
        sections: [
          {
            heading: 'Work Order Cost Summary',
            keyValues: [
              { label: 'Total Work Orders', value: String(wo.summary.totalWorkOrders) },
              { label: 'Overdue Work Orders', value: String(wo.summary.overdueWorkOrders) },
              { label: 'Total Material Cost', value: wo.summary.totalMaterialCost },
              { label: 'Total Labour & Ops Cost', value: wo.summary.totalLabourAndOperationalCost },
              { label: 'Total Actual Cost', value: wo.summary.totalActualCost },
            ],
          },
          {
            heading: 'Work Orders',
            table: {
              headers: ['WO Number', 'Status', 'Priority', 'Material', 'Labour/Ops', 'Total Cost'],
              rows: wo.workOrders.map((w) => [
                w.workOrderNumber,
                w.status,
                w.priority,
                w.materialCost,
                w.labourAndOperationalCost,
                w.totalActualCost,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Material costs track BOM inventory issues minus returns via Phase 6 Weighted Average Cost.',
        ],
      };
    }

    case 'production_report': {
      const [eff, scrap, hist] = await Promise.all([
        getProductionEfficiencyReport(businessId, {
          fromDate: period.fromDate,
          toDate: period.toDate,
          upcomingDays: input.upcomingDays,
        }),
        getScrapAndWastageReport(businessId, {
          fromDate: period.fromDate,
          toDate: period.toDate,
          upcomingDays: input.upcomingDays,
        }),
        getProductionBatchHistoryReport(businessId, {
          fromDate: period.fromDate,
          toDate: period.toDate,
          upcomingDays: input.upcomingDays,
        }),
      ]);
      return {
        title: REPORT_TITLES.production_report,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Quantities (Scale 3) / Currency (Scale 2)',
        sections: [
          {
            heading: 'Production Efficiency & Wastage Totals',
            keyValues: [
              { label: 'Total Batches', value: String(eff.summary.totalBatches) },
              { label: 'Planned Quantity', value: eff.summary.totalPlannedQuantity },
              { label: 'Good Output Quantity', value: eff.summary.totalGoodOutputQuantity },
              { label: 'Overall Yield %', value: eff.summary.overallYieldPercent ?? 'Unavailable' },
              { label: 'Total Scrap + Rejected', value: scrap.summary.totalWastageQuantity },
              { label: 'Scrap Rate %', value: scrap.summary.overallScrapRatePercent ?? 'Unavailable' },
              { label: 'Total Production Cost', value: eff.summary.totalProductionCost },
            ],
          },
          {
            heading: 'Production Batch History',
            table: {
              headers: ['Batch #', 'Item', 'Status', 'QA', 'Good Qty', 'Batch Cost'],
              rows: hist.batches.map((b) => [
                b.batchNumber,
                b.finishedGoodItemCode,
                b.status,
                b.qualityStatus,
                b.goodOutputQuantity,
                b.totalBatchCost,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Finished goods output enters inventory exactly once per batch using total batch cost divided by good output quantity.',
        ],
      };
    }

    case 'machinery_maintenance': {
      const [util, maint] = await Promise.all([
        getMachineryUtilizationReport(businessId, { upcomingDays: input.upcomingDays }),
        getMaintenanceHistoryAndUpcomingReport(businessId, {
          fromDate: period.fromDate,
          toDate: period.toDate,
          upcomingDays: input.upcomingDays,
        }),
      ]);
      return {
        title: REPORT_TITLES.machinery_maintenance,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        units: 'Minutes / Currency (Scale 2)',
        sections: [
          {
            heading: 'Equipment & Maintenance Summary',
            keyValues: [
              { label: 'Total Equipment', value: String(util.summary.totalEquipment) },
              { label: 'Assigned Equipment', value: String(util.summary.assignedEquipment) },
              { label: 'Cumulative Downtime (min)', value: String(util.summary.totalDowntimeMinutes) },
              { label: 'Period Maintenance Records', value: String(maint.summary.totalMaintenanceRecords) },
              { label: 'Period Maintenance Cost', value: maint.summary.totalMaintenanceCost },
              { label: 'Overdue Maintenance Count', value: String(maint.summary.overdueCount) },
              { label: 'Upcoming Maintenance Count', value: String(maint.summary.upcomingCount) },
            ],
          },
          {
            heading: 'Equipment Fleet',
            table: {
              headers: ['Code', 'Name', 'Status', 'Downtime(m)', 'Maint Cost'],
              rows: util.equipment.map((e) => [
                e.equipmentCode,
                e.name,
                e.operationalStatus,
                String(e.totalDowntimeMinutes),
                e.totalMaintenanceCost,
              ]),
            },
          },
        ],
        notesAndDisclaimers: [
          'Historical MaintenanceRecord documents are strictly immutable once created.',
        ],
      };
    }

    case 'ai_business_insights': {
      const insights = await getBusinessInsights(
        businessId,
        {
          financialYear: input.financialYear,
          quarter: input.quarter,
          month: input.month,
          fromDate: input.fromDate,
          toDate: input.toDate,
          currency: input.currency,
          upcomingDays: input.upcomingDays,
          includeAiNarrative: false,
        },
        actor,
        undefined,
        requestId
      );
      return {
        title: REPORT_TITLES.ai_business_insights,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        sections: [
          {
            heading: 'Executive Summary & Availability',
            keyValues: [
              { label: 'Recommendations Generated', value: String(insights.recommendationsCount) },
              { label: 'Sufficient Data Available', value: String(insights.dataAvailability.hasSufficientData) },
            ],
            paragraphs: insights.recommendations.map(
              (r) => `[${r.priority.toUpperCase()}] ${r.title} -> Action: ${r.action} (Evidence: ${r.evidenceSummary})`
            ),
          },
        ],
        notesAndDisclaimers: [insights.outcomeDisclaimer],
      };
    }

    case 'ai_root_cause_analysis': {
      const rca = await runRootCauseAnalysis(
        businessId,
        {
          financialYear: input.financialYear,
          quarter: input.quarter,
          month: input.month,
          fromDate: input.fromDate,
          toDate: input.toDate,
          currency: input.currency,
          upcomingDays: input.upcomingDays,
          includeAiNarrative: false,
        },
        actor,
        undefined,
        requestId
      );
      return {
        title: REPORT_TITLES.ai_root_cause_analysis,
        businessName,
        generatedAt,
        reportingPeriodLabel,
        currency: input.currency,
        sections: [
          {
            heading: 'Root-Cause Diagnostic Summary',
            keyValues: [
              { label: 'Findings Count', value: String(rca.findingsCount) },
              { label: 'Sufficient Data', value: String(rca.dataAvailability.hasSufficientData) },
              { label: 'Sources Evaluated', value: rca.dataAvailability.availableSources.join(', ') },
            ],
            paragraphs:
              rca.findings.length === 0
                ? ['No threshold-based root-cause anomalies detected for this reporting period.']
                : rca.findings.map(
                    (f) =>
                      `[${f.severity.toUpperCase()} | Confidence: ${f.confidenceLevel}] ${f.title}. Possible factors: ${f.possibleContributingFactors.join('; ')}. Next steps: ${f.recommendedNextSteps.join('; ')}`
                  ),
          },
        ],
        notesAndDisclaimers: [rca.disclaimers.causation, rca.disclaimers.outcomes],
      };
    }
  }
}

export async function generateBusinessPdfReport(
  businessId: string,
  input: GenerateReportInput,
  actor: AuthenticatedUser,
  deps: { storage: DocumentStorageProvider },
  requestId?: string
): Promise<GeneratedReportDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId businessName'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const expiryHours = input.expiryHours ?? env.REPORT_EXPIRY_HOURS;
  const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000);
  const title = REPORT_TITLES[input.reportType];
  const fileName = `${input.reportType}-${Date.now()}.pdf`;

  const reportDoc = await GeneratedReportModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    requestedBy: actor.userId,
    reportType: input.reportType,
    reportCategory: REPORT_CATEGORY_BY_TYPE[input.reportType],
    title,
    status: 'pending',
    parameters: {
      financialYear: input.financialYear,
      quarter: input.quarter,
      month: input.month,
      fromDate: input.fromDate,
      toDate: input.toDate,
      currency: input.currency,
      upcomingDays: input.upcomingDays,
    },
    fileName,
    mimeType: 'application/pdf',
    expiresAt,
  });

  reportDoc.status = 'processing';
  await reportDoc.save();

  try {
    const structuredDoc = await buildStructuredPdfDocument(
      businessId,
      business.businessName,
      input,
      actor,
      requestId
    );

    const { buffer, pageCount } = renderStructuredReportPdf(structuredDoc);
    const stored = await deps.storage.save({
      businessId,
      originalFileName: fileName,
      mimeType: 'application/pdf',
      buffer,
    });

    reportDoc.status = 'completed';
    reportDoc.pageCount = pageCount;
    reportDoc.sizeBytes = stored.sizeBytes;
    reportDoc.sha256Checksum = stored.sha256Checksum;
    reportDoc.storageKey = stored.storageKey;
    reportDoc.storageProvider = stored.storageProvider;
    reportDoc.generatedAt = new Date();
    await reportDoc.save();

    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'PDF_REPORT_GENERATED',
      entityType: 'generated_report',
      entityId: reportDoc._id.toString(),
      newState: {
        reportType: reportDoc.reportType,
        pageCount,
        sizeBytes: stored.sizeBytes,
        status: 'completed',
      },
      requestId,
    });

    return toGeneratedReportDto(reportDoc);
  } catch (err) {
    const safeReason =
      err instanceof AppError ? err.message : 'PDF rendering or storage failure';
    reportDoc.status = 'failed';
    reportDoc.failureReason = safeReason.slice(0, 500);
    await reportDoc.save();

    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'PDF_REPORT_FAILED',
      entityType: 'generated_report',
      entityId: reportDoc._id.toString(),
      newState: { reportType: reportDoc.reportType, status: 'failed' },
      notes: safeReason.slice(0, 200),
      requestId,
    });

    if (err instanceof AppError) {
      throw err;
    }
    throw new InternalServerError(
      'Failed to generate PDF report',
      'REPORT_GENERATION_FAILED',
      { reportId: reportDoc._id.toString() }
    );
  }
}

export async function listGeneratedReports(
  businessId: string,
  query: ListReportsQueryInput
): Promise<{ items: GeneratedReportDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.reportType) filter.reportType = query.reportType;
  if (query.reportCategory) filter.reportCategory = query.reportCategory;
  if (query.status) filter.status = query.status;

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    GeneratedReportModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    GeneratedReportModel.countDocuments(filter),
  ]);

  return { items: docs.map(toGeneratedReportDto), total };
}

export async function getGeneratedReportMetadata(
  businessId: string,
  reportId: string
): Promise<GeneratedReportDto> {
  const doc = await GeneratedReportModel.findOne({ _id: reportId, businessId });
  if (!doc) {
    throw new NotFoundError('Generated report not found', 'REPORT_NOT_FOUND');
  }
  return toGeneratedReportDto(doc);
}

export async function downloadGeneratedReport(
  businessId: string,
  reportId: string,
  storage: DocumentStorageProvider
): Promise<{ buffer: Buffer; fileName: string; mimeType: 'application/pdf'; sizeBytes: number }> {
  const doc = await GeneratedReportModel.findOne({ _id: reportId, businessId });
  if (!doc) {
    throw new NotFoundError('Generated report not found', 'REPORT_NOT_FOUND');
  }

  if (doc.status === 'expired' || doc.expiresAt.getTime() < Date.now()) {
    if (doc.status !== 'expired') {
      if (doc.storageKey) {
        await storage.delete(doc.storageKey);
      }
      doc.status = 'expired';
      doc.storageKey = undefined;
      await doc.save();
    }
    throw new NotFoundError(
      'Generated report has expired and is no longer available for download',
      'REPORT_EXPIRED'
    );
  }

  if (doc.status !== 'completed' || !doc.storageKey) {
    throw new NotFoundError(
      `Report is not downloadable in "${doc.status}" status`,
      'REPORT_NOT_AVAILABLE'
    );
  }

  const buffer = await storage.readBuffer(doc.storageKey);
  return {
    buffer,
    fileName: doc.fileName,
    mimeType: 'application/pdf',
    sizeBytes: buffer.length,
  };
}

export async function deleteGeneratedReport(
  businessId: string,
  reportId: string,
  actor: AuthenticatedUser,
  storage: DocumentStorageProvider,
  requestId?: string
): Promise<{ deleted: true; id: string }> {
  const doc = await GeneratedReportModel.findOne({ _id: reportId, businessId });
  if (!doc) {
    throw new NotFoundError('Generated report not found', 'REPORT_NOT_FOUND');
  }

  if (doc.storageKey) {
    await storage.delete(doc.storageKey);
  }

  await GeneratedReportModel.deleteOne({ _id: doc._id, businessId });

  await recordAuditEvent({
    businessId: doc.businessId,
    ownerId: doc.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PDF_REPORT_DELETED',
    entityType: 'generated_report',
    entityId: doc._id.toString(),
    requestId,
  });

  return { deleted: true, id: doc._id.toString() };
}

export async function cleanupExpiredReports(
  storage: DocumentStorageProvider,
  businessId?: string
): Promise<{ cleanedCount: number }> {
  const filter: Record<string, unknown> = {
    status: 'completed',
    expiresAt: { $lte: new Date() },
  };
  if (businessId) {
    filter.businessId = businessId;
  }

  const expired = await GeneratedReportModel.find(filter);
  let cleanedCount = 0;

  for (const doc of expired) {
    if (doc.storageKey) {
      await storage.delete(doc.storageKey);
    }
    doc.status = 'expired';
    doc.storageKey = undefined;
    await doc.save();
    cleanedCount += 1;
  }

  return { cleanedCount };
}
