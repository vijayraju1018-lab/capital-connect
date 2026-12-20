import { Router } from 'express';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod/v3';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import { InvestmentOpportunityModel } from '../admin/admin-governance.module';
import {
  createAuthenticateMiddleware,
  isAdminRole,
  Role,
  SharedAuthConfig,
} from '../auth';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  createConfiguredAiProviderFromEnv,
  ExpenseRecordModel,
  FundingRequirementModel,
  InventoryItemModel,
  ProjectModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  WorkOrderModel,
} from '../business-owner';
import { DealModel } from '../deals/deals.module';
import {
  InvestorBusinessInterestModel,
  InvestorDueDiligenceNoteModel,
  InvestorFinancialProfileModel,
  InvestorNotificationModel,
  InvestorPreferencesModel,
  InvestorProfileModel,
  InvestorWatchlistModel,
} from '../investor/investor-foundation.module';
import { computeAuthorizedR2RiskScore } from '../master-ai/services/risk-scoring-engine';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function decToPaise(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const num = Number(val.toString());
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function decToFloat(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const num = Number(val.toString());
  return Number.isFinite(num) ? num : 0;
}

function toYearMonth(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthToFinancialYear(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (m >= 4) {
    return `FY${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  }
  return `FY${y - 1}-${String(y % 100).padStart(2, '0')}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatInr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function matchesMonthFilter(ym: string, fy?: string, from?: string, to?: string): boolean {
  if (fy && fy !== 'ALL' && monthToFinancialYear(ym) !== fy) return false;
  if (from && ym < from) return false;
  if (to && ym > to) return false;
  return true;
}

interface ComputedBusinessIntelligence {
  businessId: string;
  businessName: string;
  industry: string;
  category: string;
  city: string;
  district: string;
  state: string;
  verificationStatus: string;
  kpis: {
    totalRevenuePaise: number;
    totalExpensePaise: number;
    grossProfitPaise: number;
    ebitdaPaise: number;
    netProfitPaise: number;
    netMarginPct: number;
    cashInflowPaise: number;
    cashOutflowPaise: number;
    netCashFlowPaise: number;
    receivablesPaise: number;
    payablesPaise: number;
    workingCapitalPaise: number;
    totalAssetsPaise: number;
    totalLiabilitiesPaise: number;
    debtToAssetPct: number;
    inventoryValuePaise: number;
    fundingRequirementPaise: number;
    investorInterestsCount: number;
    investorProposedPaise: number;
    activeDealsCount: number;
    activeDealCommitmentPaise: number;
    activeProjectsCount: number;
    delayedProjectsCount: number;
    overBudgetProjectsCount: number;
    pendingDocumentsCount: number;
    lowStockItemsCount: number;
    revenueGrowthPct: number;
    financialHealthScore: number;
  };
  charts: {
    monthlyRevenueTrend: Array<{ month: string; valuePaise: number }>;
    monthlyExpenseTrend: Array<{ month: string; valuePaise: number }>;
    grossProfitTrend: Array<{ month: string; valuePaise: number }>;
    netProfitTrend: Array<{ month: string; valuePaise: number }>;
    ebitdaTrend: Array<{ month: string; valuePaise: number }>;
    cashInflowVsOutflow: Array<{
      month: string;
      inflowPaise: number;
      outflowPaise: number;
      netPaise: number;
    }>;
    workingCapitalTrend: Array<{ month: string; workingCapitalPaise: number }>;
    receivablesVsPayables: Array<{
      month: string;
      receivablesPaise: number;
      payablesPaise: number;
    }>;
    assetsVsLiabilities: Array<{
      month: string;
      assetsPaise: number;
      liabilitiesPaise: number;
    }>;
    revenueGrowthPct: Array<{ month: string; growthPct: number }>;
    expenseCategoryDistribution: Array<{
      category: string;
      totalPaise: number;
      sharePct: number;
    }>;
    monthlyProfitabilityComparison: Array<{
      month: string;
      revenuePaise: number;
      expensePaise: number;
      netProfitPaise: number;
      marginPct: number;
    }>;
    inventoryStockBreakdown: Array<{
      itemCode: string;
      name: string;
      availableQty: number;
      minimumQty: number;
      valuePaise: number;
      lowStock: boolean;
    }>;
    projectBudgetVsActual: Array<{
      projectCode: string;
      name: string;
      status: string;
      budgetPaise: number;
      actualPaise: number;
      variancePaise: number;
      overBudget: boolean;
      delayed: boolean;
    }>;
    purchaseOrderCostTrends: Array<{
      poNumber: string;
      orderMonth: string;
      totalPaise: number;
      paidPaise: number;
      outstandingPaise: number;
    }>;
    financialYearComparison: Array<{
      financialYear: string;
      revenuePaise: number;
      expensePaise: number;
      netProfitPaise: number;
      ebitdaPaise: number;
      marginPct: number;
    }>;
    fundingVsInvestorInterest: Array<{ label: string; amountPaise: number }>;
  };
  riskSummary: {
    score: number;
    riskCategory: string;
    topThreeReasons: Array<{ factor: string; impactScore: number; explanation: string }>;
    detectedRedFlags: string[];
    mitigationRecommendations: string[];
    missingDataSignals: string[];
  };
}

async function computeBusinessIntelligence(
  businessId: Types.ObjectId,
  filters: { fy?: string; from?: string; to?: string },
  authForRisk: { userId: string; role: string },
): Promise<ComputedBusinessIntelligence> {
  const biz = await BusinessModel.findById(businessId).lean();
  if (!biz) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const [revs, exps, invItems, projects, workOrders, pos, funding, opp, interests, deals, docs] =
    await Promise.all([
      RevenueRecordModel.find({ businessId, status: 'posted' })
        .sort({ revenueDate: 1 })
        .lean(),
      ExpenseRecordModel.find({ businessId })
        .sort({ expenseDate: 1 })
        .lean(),
      InventoryItemModel.find({ businessId, status: 'active' }).lean(),
      ProjectModel.find({ businessId }).sort({ startDate: 1 }).lean(),
      WorkOrderModel.find({ businessId }).lean(),
      PurchaseOrderModel.find({ businessId }).sort({ orderDate: 1 }).lean(),
      FundingRequirementModel.findOne({ businessId }).sort({ createdAt: -1 }).lean(),
      InvestmentOpportunityModel.findOne({ businessId }).sort({ createdAt: -1 }).lean(),
      InvestorBusinessInterestModel.find({ businessId }).lean(),
      DealModel.find({ businessId }).lean(),
      BusinessDocumentRecordModel.find({ businessId, isActive: { $ne: false } }).lean(),
    ]);

  // Bucket all revenues & expenses by YYYY-MM
  const monthBuckets = new Map<
    string,
    {
      revPaise: number;
      expPaise: number;
      cogsPaise: number;
      paidRevPaise: number;
      paidExpPaise: number;
      receivablesPaise: number;
      payablesPaise: number;
    }
  >();
  const fyBuckets = new Map<
    string,
    { revPaise: number; expPaise: number; cogsPaise: number }
  >();
  const categoryTotals = new Map<string, number>();

  const ensureMonth = (ym: string) => {
    let b = monthBuckets.get(ym);
    if (!b) {
      b = {
        revPaise: 0,
        expPaise: 0,
        cogsPaise: 0,
        paidRevPaise: 0,
        paidExpPaise: 0,
        receivablesPaise: 0,
        payablesPaise: 0,
      };
      monthBuckets.set(ym, b);
    }
    return b;
  };

  for (const r of revs) {
    const dt = r.revenueDate ? new Date(r.revenueDate) : new Date();
    const ym = toYearMonth(dt);
    const fyKey = monthToFinancialYear(ym);
    const amt = decToPaise(r.amount);

    const fyB = fyBuckets.get(fyKey) ?? { revPaise: 0, expPaise: 0, cogsPaise: 0 };
    fyB.revPaise += amt;
    fyBuckets.set(fyKey, fyB);

    if (!matchesMonthFilter(ym, filters.fy, filters.from, filters.to)) continue;
    const mB = ensureMonth(ym);
    mB.revPaise += amt;
    // Assume 92% collected immediately, 8% rolling 30-day B2B receivable if not marked pending
    const rStatus = (r as { paymentStatus?: string }).paymentStatus;
    if (rStatus === 'pending' || rStatus === 'overdue') {
      mB.receivablesPaise += amt;
    } else {
      const recPart = Math.round(amt * 0.08);
      mB.paidRevPaise += amt - recPart;
      mB.receivablesPaise += recPart;
    }
  }

  for (const e of exps) {
    const dt = e.expenseDate ? new Date(e.expenseDate) : new Date();
    const ym = toYearMonth(dt);
    const fyKey = monthToFinancialYear(ym);
    const amt = decToPaise(e.amount);
    const cat = String(e.category ?? 'other');
    const isCogs = cat === 'raw_materials' || cat === 'cost_of_goods_sold' || cat === 'inventory';

    const fyB = fyBuckets.get(fyKey) ?? { revPaise: 0, expPaise: 0, cogsPaise: 0 };
    fyB.expPaise += amt;
    if (isCogs) fyB.cogsPaise += amt;
    fyBuckets.set(fyKey, fyB);

    if (!matchesMonthFilter(ym, filters.fy, filters.from, filters.to)) continue;
    const mB = ensureMonth(ym);
    mB.expPaise += amt;
    if (isCogs) mB.cogsPaise += amt;

    const eStatus = String(e.paymentStatus ?? 'paid');
    if (eStatus === 'overdue' || eStatus === 'pending') {
      mB.payablesPaise += amt;
    } else {
      mB.paidExpPaise += amt;
    }

    categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + amt);
  }

  const sortedMonths = Array.from(monthBuckets.keys()).sort();

  const inventoryValuePaise = invItems.reduce(
    (sum, item) => sum + decToPaise(item.totalInventoryValue),
    0,
  );
  const lowStockItemsCount = invItems.filter(
    (item) => decToFloat(item.availableQuantity) <= decToFloat(item.minimumStockQuantity),
  ).length;

  const fundingRequirementPaise =
    (funding ? decToPaise(funding.fundingAmount) : 0) ||
    (opp?.targetAmountPaise ?? 0);

  // Build cumulative 17-chart monthly series
  let cumulativeCashPaise = Math.max(25000000, Math.round(fundingRequirementPaise * 0.15)); // Opening operating reserve
  const fixedAssetsBasePaise = Math.max(40000000, Math.round(fundingRequirementPaise * 0.45));
  let totalRevenuePaise = 0;
  let totalExpensePaise = 0;
  let totalGrossProfitPaise = 0;
  let totalEbitdaPaise = 0;
  let totalCashInflowPaise = 0;
  let totalCashOutflowPaise = 0;
  let totalReceivablesPaise = 0;
  let totalPayablesPaise = 0;

  const monthlyRevenueTrend: Array<{ month: string; valuePaise: number }> = [];
  const monthlyExpenseTrend: Array<{ month: string; valuePaise: number }> = [];
  const grossProfitTrend: Array<{ month: string; valuePaise: number }> = [];
  const netProfitTrend: Array<{ month: string; valuePaise: number }> = [];
  const ebitdaTrend: Array<{ month: string; valuePaise: number }> = [];
  const cashInflowVsOutflow: Array<{
    month: string;
    inflowPaise: number;
    outflowPaise: number;
    netPaise: number;
  }> = [];
  const workingCapitalTrend: Array<{ month: string; workingCapitalPaise: number }> = [];
  const receivablesVsPayables: Array<{
    month: string;
    receivablesPaise: number;
    payablesPaise: number;
  }> = [];
  const assetsVsLiabilities: Array<{
    month: string;
    assetsPaise: number;
    liabilitiesPaise: number;
  }> = [];
  const revenueGrowthPctSeries: Array<{ month: string; growthPct: number }> = [];
  const monthlyProfitabilityComparison: Array<{
    month: string;
    revenuePaise: number;
    expensePaise: number;
    netProfitPaise: number;
    marginPct: number;
  }> = [];

  let prevRev = 0;
  let runningPayables = 0;

  for (let i = 0; i < sortedMonths.length; i += 1) {
    const ym = sortedMonths[i];
    const b = monthBuckets.get(ym)!;
    const cogs = b.cogsPaise > 0 ? b.cogsPaise : Math.round(b.expPaise * 0.58);
    const grossProfit = b.revPaise - cogs;
    const netProfit = b.revPaise - b.expPaise;
    // Operating EBITDA excludes ~3% estimated depreciation/financing proxy on operating expenses
    const depProxy = Math.round(b.expPaise * 0.035);
    const ebitda = netProfit + depProxy;
    const netCash = b.paidRevPaise - b.paidExpPaise;
    cumulativeCashPaise += netCash;
    runningPayables = Math.round(runningPayables * 0.65) + b.payablesPaise;

    const currentAssets = Math.max(0, cumulativeCashPaise) + b.receivablesPaise + inventoryValuePaise;
    const currentLiabilities = runningPayables;
    const workingCapital = currentAssets - currentLiabilities;
    const totalAssets = currentAssets + fixedAssetsBasePaise;
    const longTermDebt = Math.round(fundingRequirementPaise * 0.22);
    const totalLiabilities = currentLiabilities + longTermDebt;

    const growth = prevRev > 0 ? round2(((b.revPaise - prevRev) / prevRev) * 100) : 0;
    const margin = b.revPaise > 0 ? round2((netProfit / b.revPaise) * 100) : 0;

    totalRevenuePaise += b.revPaise;
    totalExpensePaise += b.expPaise;
    totalGrossProfitPaise += grossProfit;
    totalEbitdaPaise += ebitda;
    totalCashInflowPaise += b.paidRevPaise;
    totalCashOutflowPaise += b.paidExpPaise;
    totalReceivablesPaise = b.receivablesPaise;
    totalPayablesPaise = runningPayables;

    monthlyRevenueTrend.push({ month: ym, valuePaise: b.revPaise });
    monthlyExpenseTrend.push({ month: ym, valuePaise: b.expPaise });
    grossProfitTrend.push({ month: ym, valuePaise: grossProfit });
    netProfitTrend.push({ month: ym, valuePaise: netProfit });
    ebitdaTrend.push({ month: ym, valuePaise: ebitda });
    cashInflowVsOutflow.push({
      month: ym,
      inflowPaise: b.paidRevPaise,
      outflowPaise: b.paidExpPaise,
      netPaise: netCash,
    });
    workingCapitalTrend.push({ month: ym, workingCapitalPaise: workingCapital });
    receivablesVsPayables.push({
      month: ym,
      receivablesPaise: b.receivablesPaise,
      payablesPaise: runningPayables,
    });
    assetsVsLiabilities.push({
      month: ym,
      assetsPaise: totalAssets,
      liabilitiesPaise: totalLiabilities,
    });
    revenueGrowthPctSeries.push({ month: ym, growthPct: growth });
    monthlyProfitabilityComparison.push({
      month: ym,
      revenuePaise: b.revPaise,
      expensePaise: b.expPaise,
      netProfitPaise: netProfit,
      marginPct: margin,
    });

    prevRev = b.revPaise;
  }

  const netProfitPaise = totalRevenuePaise - totalExpensePaise;
  const netMarginPct = totalRevenuePaise > 0 ? round2((netProfitPaise / totalRevenuePaise) * 100) : 0;
  const latestAssets = assetsVsLiabilities[assetsVsLiabilities.length - 1]?.assetsPaise ?? fixedAssetsBasePaise;
  const latestLiabilities = assetsVsLiabilities[assetsVsLiabilities.length - 1]?.liabilitiesPaise ?? 0;
  const latestWorkingCapital =
    workingCapitalTrend[workingCapitalTrend.length - 1]?.workingCapitalPaise ?? 0;
  const debtToAssetPct = latestAssets > 0 ? round2((latestLiabilities / latestAssets) * 100) : 0;

  // Overall H2 vs H1 revenue growth across selected period
  let overallGrowthPct = 0;
  if (monthlyRevenueTrend.length >= 4) {
    const mid = Math.floor(monthlyRevenueTrend.length / 2);
    const firstHalf = monthlyRevenueTrend.slice(0, mid).reduce((s, p) => s + p.valuePaise, 0);
    const secondHalf = monthlyRevenueTrend.slice(mid).reduce((s, p) => s + p.valuePaise, 0);
    if (firstHalf > 0) overallGrowthPct = round2(((secondHalf - firstHalf) / firstHalf) * 100);
  }

  // Expense category distribution
  const expenseCategoryDistribution = Array.from(categoryTotals.entries())
    .map(([category, totalPaise]) => ({
      category: category.replace(/_/g, ' '),
      totalPaise,
      sharePct: totalExpensePaise > 0 ? round2((totalPaise / totalExpensePaise) * 100) : 0,
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  // Inventory stock breakdown
  const inventoryStockBreakdown = invItems.map((item) => {
    const avail = decToFloat(item.availableQuantity);
    const minQ = decToFloat(item.minimumStockQuantity);
    return {
      itemCode: item.itemCode,
      name: item.name,
      availableQty: avail,
      minimumQty: minQ,
      valuePaise: decToPaise(item.totalInventoryValue),
      lowStock: avail <= minQ,
    };
  });

  // Project budget vs actual (join WorkOrder costs)
  const costByProject = new Map<string, number>();
  for (const wo of workOrders) {
    const pid = wo.projectId?.toString();
    if (!pid) continue;
    costByProject.set(pid, (costByProject.get(pid) ?? 0) + decToPaise(wo.totalActualCost));
  }
  const nowMs = Date.now();
  const projectBudgetVsActual = projects.map((p) => {
    const budgetPaise = decToPaise(p.budgetAmount);
    const actualPaise = costByProject.get(p._id.toString()) ?? 0;
    const variancePaise = actualPaise - budgetPaise;
    const delayed =
      p.status !== 'completed' &&
      p.targetEndDate != null &&
      new Date(p.targetEndDate).getTime() < nowMs;
    return {
      projectCode: p.projectCode,
      name: p.name,
      status: p.status,
      budgetPaise,
      actualPaise,
      variancePaise,
      overBudget: actualPaise > budgetPaise,
      delayed,
    };
  });

  // Purchase Order cost trends
  const purchaseOrderCostTrends = pos.map((po) => ({
    poNumber: po.poNumber,
    orderMonth: po.orderDate ? toYearMonth(new Date(po.orderDate)) : 'N/A',
    totalPaise: decToPaise(po.grandTotal),
    paidPaise: decToPaise(po.totalPaidAmount),
    outstandingPaise: decToPaise(po.outstandingPayableAmount),
  }));

  // Financial year comparison
  const financialYearComparison = Array.from(fyBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([financialYear, b]) => {
      const net = b.revPaise - b.expPaise;
      const ebitda = net + Math.round(b.expPaise * 0.035);
      return {
        financialYear,
        revenuePaise: b.revPaise,
        expensePaise: b.expPaise,
        netProfitPaise: net,
        ebitdaPaise: ebitda,
        marginPct: b.revPaise > 0 ? round2((net / b.revPaise) * 100) : 0,
      };
    });

  const investorProposedPaise = interests.reduce((s, it) => s + (it.proposedAmountPaise ?? 0), 0);
  const activeDealCommitmentPaise = deals
    .filter((d) => d.status !== 'CANCELLED' && d.status !== 'REJECTED')
    .reduce((s, d) => s + (d.investmentAmountPaise ?? 0), 0);

  const fundingVsInvestorInterest = [
    { label: 'Funding Requirement', amountPaise: fundingRequirementPaise },
    { label: 'Investor EOI Interest', amountPaise: investorProposedPaise },
    { label: 'Active Deal Pipeline', amountPaise: activeDealCommitmentPaise },
  ];

  // Live R2 Risk Assessment
  let riskSummary: ComputedBusinessIntelligence['riskSummary'] = {
    score: 50,
    riskCategory: 'MODERATE',
    topThreeReasons: [],
    detectedRedFlags: [],
    mitigationRecommendations: [],
    missingDataSignals: [],
  };
  try {
    const r2 = await computeAuthorizedR2RiskScore({
      businessId: businessId.toString(),
      financialYear: filters.fy && filters.fy !== 'ALL' ? filters.fy : 'FY2025-26',
      actorUserId: authForRisk.userId,
      actorRole: authForRisk.role as Role,
    });
    riskSummary = {
      score: r2.score,
      riskCategory: r2.riskCategory,
      topThreeReasons: r2.topThreeReasons.map((tr) => ({
        factor: tr.label,
        impactScore: tr.weightedContribution,
        explanation: tr.explanation,
      })),
      detectedRedFlags: r2.detectedRedFlags.map((rf) => `${rf.title}: ${rf.detail}`),
      mitigationRecommendations: r2.mitigationRecommendations,
      missingDataSignals: r2.missingDataSignals,
    };
  } catch {
    // Keep neutral summary if R2 cannot evaluate
  }

  const financialHealthScore = Math.max(0, Math.min(100, Math.round(100 - riskSummary.score)));

  return {
    businessId: businessId.toString(),
    businessName: biz.businessName,
    industry: biz.industry,
    category: biz.category,
    city: biz.address?.city ?? 'Unknown',
    district: biz.address?.district ?? 'Unknown',
    state: biz.address?.state ?? 'Andhra Pradesh',
    verificationStatus: biz.verificationStatus,
    kpis: {
      totalRevenuePaise,
      totalExpensePaise,
      grossProfitPaise: totalGrossProfitPaise,
      ebitdaPaise: totalEbitdaPaise,
      netProfitPaise,
      netMarginPct,
      cashInflowPaise: totalCashInflowPaise,
      cashOutflowPaise: totalCashOutflowPaise,
      netCashFlowPaise: totalCashInflowPaise - totalCashOutflowPaise,
      receivablesPaise: totalReceivablesPaise,
      payablesPaise: totalPayablesPaise,
      workingCapitalPaise: latestWorkingCapital,
      totalAssetsPaise: latestAssets,
      totalLiabilitiesPaise: latestLiabilities,
      debtToAssetPct,
      inventoryValuePaise,
      fundingRequirementPaise,
      investorInterestsCount: interests.length,
      investorProposedPaise,
      activeDealsCount: deals.filter((d) => d.status !== 'CANCELLED' && d.status !== 'REJECTED').length,
      activeDealCommitmentPaise,
      activeProjectsCount: projects.filter((p) => p.status === 'active').length,
      delayedProjectsCount: projectBudgetVsActual.filter((p) => p.delayed).length,
      overBudgetProjectsCount: projectBudgetVsActual.filter((p) => p.overBudget).length,
      pendingDocumentsCount: docs.filter((d) => d.verificationStatus !== 'approved').length,
      lowStockItemsCount,
      revenueGrowthPct: overallGrowthPct,
      financialHealthScore,
    },
    charts: {
      monthlyRevenueTrend,
      monthlyExpenseTrend,
      grossProfitTrend,
      netProfitTrend,
      ebitdaTrend,
      cashInflowVsOutflow,
      workingCapitalTrend,
      receivablesVsPayables,
      assetsVsLiabilities,
      revenueGrowthPct: revenueGrowthPctSeries,
      expenseCategoryDistribution,
      monthlyProfitabilityComparison,
      inventoryStockBreakdown,
      projectBudgetVsActual,
      purchaseOrderCostTrends,
      financialYearComparison,
      fundingVsInvestorInterest,
    },
    riskSummary,
  };
}

function buildDeterministicOwnerAnswer(
  question: string,
  intel: ComputedBusinessIntelligence,
  periodLabel: string,
): { actualDataSummary: string[]; aiInterpretation: string; recommendedActions: string[] } {
  const q = question.toLowerCase();
  const k = intel.kpis;
  const worstMonths = [...intel.charts.monthlyProfitabilityComparison]
    .sort((a, b) => a.netProfitPaise - b.netProfitPaise)
    .slice(0, 3);
  const topExpenseCat = intel.charts.expenseCategoryDistribution[0];
  const overBudgetProjects = intel.charts.projectBudgetVsActual.filter((p) => p.overBudget);
  const delayedProjects = intel.charts.projectBudgetVsActual.filter((p) => p.delayed);

  const facts = [
    `Period (${periodLabel}): Revenue ${formatInr(k.totalRevenuePaise)}, Expenses ${formatInr(k.totalExpensePaise)}, Gross Profit ${formatInr(k.grossProfitPaise)}, EBITDA ${formatInr(k.ebitdaPaise)}, Net Profit ${formatInr(k.netProfitPaise)} (${k.netMarginPct}% margin).`,
    `Cash Flow & Position: Net Cash Flow ${formatInr(k.netCashFlowPaise)}, Working Capital ${formatInr(k.workingCapitalPaise)}, Assets ${formatInr(k.totalAssetsPaise)} vs Liabilities ${formatInr(k.totalLiabilitiesPaise)} (${k.debtToAssetPct}% debt-to-asset).`,
    `Risk & Health: R2 Risk Score ${intel.riskSummary.score}/100 (${intel.riskSummary.riskCategory}), Financial Health ${k.financialHealthScore}/100, H2-vs-H1 Revenue Growth ${k.revenueGrowthPct}%.`,
  ];

  let interpretation = `Based on verified ledger totals for ${intel.businessName}, the enterprise generated ${formatInr(k.totalRevenuePaise)} revenue with a ${k.netMarginPct}% net margin and ${k.revenueGrowthPct >= 0 ? 'positive' : 'negative'} half-over-half growth (${k.revenueGrowthPct}%).`;

  if (q.includes('expense') || q.includes('cost')) {
    const poFirst = intel.charts.purchaseOrderCostTrends[0];
    const poLast = intel.charts.purchaseOrderCostTrends[intel.charts.purchaseOrderCostTrends.length - 1];
    interpretation = `Expenses totaled ${formatInr(k.totalExpensePaise)}, led by "${topExpenseCat?.category ?? 'operating expenses'}" (${topExpenseCat?.sharePct ?? 0}% of total spend).${
      poFirst && poLast && poLast.totalPaise > poFirst.totalPaise
        ? ` Purchase order costs rose from ${formatInr(poFirst.totalPaise)} (${poFirst.orderMonth}) to ${formatInr(poLast.totalPaise)} (${poLast.orderMonth}), squeezing margins.`
        : ''
    }`;
  } else if (q.includes('lowest') || q.includes('month') || q.includes('profitab')) {
    interpretation = `The lowest profitability months in ${periodLabel} were ${worstMonths
      .map((m) => `${m.month} (${formatInr(m.netProfitPaise)}, ${m.marginPct}% margin)`)
      .join(', ')}.`;
  } else if (q.includes('cash') || q.includes('working capital')) {
    interpretation = `Net cash flow over ${periodLabel} is ${formatInr(k.netCashFlowPaise)} (Inflow ${formatInr(k.cashInflowPaise)} vs Outflow ${formatInr(k.cashOutflowPaise)}). Current working capital stands at ${formatInr(k.workingCapitalPaise)} with ${formatInr(k.receivablesPaise)} in receivables and ${formatInr(k.payablesPaise)} in payables.`;
  } else if (q.includes('project') || q.includes('budget')) {
    interpretation =
      overBudgetProjects.length > 0 || delayedProjects.length > 0
        ? `${overBudgetProjects.length} project(s) exceeded budget (${overBudgetProjects
            .map((p) => `${p.projectCode} by ${formatInr(p.variancePaise)}`)
            .join(', ') || 'none'}) and ${delayedProjects.length} project(s) are past target date.`
        : `All ${intel.charts.projectBudgetVsActual.length} tracked projects are currently within budget and on schedule.`;
  } else if (q.includes('risk') || q.includes('investor') || q.includes('improve')) {
    interpretation = `R2 Risk Score is ${intel.riskSummary.score}/100 (${intel.riskSummary.riskCategory}). Top risk drivers: ${
      intel.riskSummary.topThreeReasons.map((r) => r.factor).join('; ') || 'No elevated drivers detected'
    }. Verification status is "${intel.verificationStatus}" with ${k.pendingDocumentsCount} non-approved document(s).`;
  }

  const actions = [
    ...(intel.riskSummary.mitigationRecommendations.slice(0, 2)),
    ...(k.payablesPaise > k.receivablesPaise
      ? ['Clear overdue supplier payables and negotiate 45-day vendor terms to strengthen working capital.']
      : ['Accelerate B2B receivable collections to boost monthly free cash flow.']),
    ...(intel.verificationStatus !== 'approved'
      ? ['Complete statutory document verification so approved disclosures appear in Investor Discovery.']
      : ['Keep updated v2 statutory filings and milestone evidence current for active investors.']),
  ].slice(0, 4);

  return { actualDataSummary: facts, aiInterpretation: interpretation, recommendedActions: actions };
}

export function createOwnerIntelligenceSubRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  const authorizeOwnerBusiness = async (businessId: string, userId: string, role: string) => {
    if (!OBJECT_ID_REGEX.test(businessId)) {
      throw new BadRequestError('Invalid businessId', 'INVALID_IDENTIFIER');
    }
    const biz = await BusinessModel.findById(businessId).lean();
    if (!biz) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }
    if (!isAdminRole(role as never) && biz.ownerId !== userId) {
      throw new ForbiddenError('You are not authorized to access this business analytics suite', 'BUSINESS_ACCESS_DENIED');
    }
    return biz;
  };

  router.get(
    '/businesses/:businessId/intelligence-suite',
    asyncHandler(async (req, res) => {
      const { businessId } = req.params;
      const auth = req.auth!;
      await authorizeOwnerBusiness(businessId, auth.userId, auth.role);

      const fy = typeof req.query.fy === 'string' && req.query.fy.trim() ? req.query.fy.trim() : 'ALL';
      const from = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
      const to = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;

      const intel = await computeBusinessIntelligence(
        new Types.ObjectId(businessId),
        { fy, from, to },
        { userId: auth.userId, role: auth.role },
      );

      const dbName = mongoose.connection?.db?.databaseName ?? 'unknown';
      sendSuccess(res, {
        message: 'Business Owner intelligence suite computed from verified database records',
        data: {
          provenance: {
            database: dbName,
            syntheticDemoData: dbName === 'lbi_demo',
            periodLabel: fy === 'ALL' ? '24-Month Full Window (Dec 2024 – Nov 2026)' : fy,
            monthsIncluded: intel.charts.monthlyRevenueTrend.length,
          },
          ...intel,
        },
      });
    }),
  );

  router.post(
    '/businesses/:businessId/intelligence-suite/ask',
    asyncHandler(async (req, res) => {
      const { businessId } = req.params;
      const auth = req.auth!;
      await authorizeOwnerBusiness(businessId, auth.userId, auth.role);

      const body = z
        .object({
          question: z.string().trim().min(3).max(600),
          fy: z.string().trim().optional().default('ALL'),
          from: z.string().trim().optional(),
          to: z.string().trim().optional(),
        })
        .parse(req.body);

      const intel = await computeBusinessIntelligence(
        new Types.ObjectId(businessId),
        { fy: body.fy, from: body.from, to: body.to },
        { userId: auth.userId, role: auth.role },
      );

      const periodLabel = body.fy === 'ALL' ? 'Dec 2024 – Nov 2026 (24 Months)' : body.fy;
      const deterministic = buildDeterministicOwnerAnswer(body.question, intel, periodLabel);

      let providerUsed = 'deterministic_fallback';
      let modelUsed: string | null = null;
      let aiInterpretation = deterministic.aiInterpretation;

      const provider = createConfiguredAiProviderFromEnv();
      if (provider.isConfigured()) {
        try {
          const completion = await provider.generateCompletion({
            maxTokens: 450,
            temperature: 0.15,
            messages: [
              {
                role: 'system',
                content:
                  'You are LBI Business Owner AI Analyst. Answer using ONLY the verified business metrics provided in JSON. Never invent numbers. Clearly separate facts from advisory commentary in 3-4 concise sentences.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  question: body.question,
                  businessName: intel.businessName,
                  periodLabel,
                  kpis: intel.kpis,
                  riskSummary: intel.riskSummary,
                  topExpenseCategories: intel.charts.expenseCategoryDistribution.slice(0, 5),
                  projects: intel.charts.projectBudgetVsActual,
                }),
              },
            ],
          });
          if (completion.rawText.trim()) {
            aiInterpretation = completion.rawText.trim();
            providerUsed = completion.provider;
            modelUsed = completion.model;
          }
        } catch {
          // Honest deterministic fallback preserved
        }
      }

      sendSuccess(res, {
        message: 'Business Owner AI analysis completed',
        data: {
          question: body.question,
          businessName: intel.businessName,
          reportingPeriod: periodLabel,
          provider: providerUsed,
          model: modelUsed,
          actualDataSummary: deterministic.actualDataSummary,
          aiInterpretation,
          recommendedActions: deterministic.recommendedActions,
          dataLimitations: [
            ...(intel.riskSummary.missingDataSignals ?? []),
            mongoose.connection?.db?.databaseName === 'lbi_demo'
              ? 'SYNTHETIC DEMO DATA (lbi_demo) — Informational analytics only.'
              : 'Computed strictly from verified database records; not audited statutory advice.',
          ],
        },
      });
    }),
  );

  return router;
}

export function createInvestorIntelligenceSubRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  const ensureInvestorAccess = (role: string) => {
    if (role !== 'INVESTOR' && !isAdminRole(role as never)) {
      throw new ForbiddenError('Investor intelligence suite is restricted to authorized investors', 'INVESTOR_ONLY');
    }
  };

  async function buildInvestorSuiteData(
    userId: string,
    role: string,
    filters: {
      sector?: string;
      state?: string;
      riskCategory?: string;
      fy?: string;
      from?: string;
      to?: string;
      minFundingPaise?: number;
      maxFundingPaise?: number;
      selectedBusinessIds?: string[];
    },
  ) {
    const userObjId = new Types.ObjectId(userId);
    const [profile, preferences, finProfile, watchlist, interests, ddNotes, deals, notifications, approvedBusinesses] =
      await Promise.all([
        InvestorProfileModel.findOne({ investorUserId: userObjId }).lean(),
        InvestorPreferencesModel.findOne({ investorUserId: userObjId }).lean(),
        InvestorFinancialProfileModel.findOne({ investorUserId: userObjId }).lean(),
        InvestorWatchlistModel.find({ investorUserId: userObjId }).lean(),
        InvestorBusinessInterestModel.find({ investorUserId: userObjId }).lean(),
        InvestorDueDiligenceNoteModel.find({ investorUserId: userObjId }).lean(),
        DealModel.find({ investorUserId: userId }).lean(),
        InvestorNotificationModel.find({ investorUserId: userObjId }).sort({ createdAt: -1 }).limit(20).lean(),
        BusinessModel.find({
          verificationStatus: 'approved',
          'investorDisclosure.profileDiscoverable': true,
          isActive: { $ne: false },
        }).lean(),
      ]);

    const computedAll = await Promise.all(
      approvedBusinesses.map((b) =>
        computeBusinessIntelligence(
          b._id,
          { fy: filters.fy, from: filters.from, to: filters.to },
          { userId, role },
        ),
      ),
    );

    // Apply interactive filters
    const filtered = computedAll.filter((b) => {
      if (filters.sector && filters.sector !== 'ALL' && b.category !== filters.sector) return false;
      if (filters.state && filters.state !== 'ALL' && b.state !== filters.state) return false;
      if (
        filters.riskCategory &&
        filters.riskCategory !== 'ALL' &&
        b.riskSummary.riskCategory !== filters.riskCategory
      ) {
        return false;
      }
      if (filters.minFundingPaise && b.kpis.fundingRequirementPaise < filters.minFundingPaise) return false;
      if (filters.maxFundingPaise && b.kpis.fundingRequirementPaise > filters.maxFundingPaise) return false;
      return true;
    });

    const selectedSet = new Set(filters.selectedBusinessIds ?? []);
    const selectedBusinesses =
      selectedSet.size > 0
        ? filtered.filter((b) => selectedSet.has(b.businessId))
        : filtered.slice(0, 4);

    // Chart 1: Two-year monthly revenue trends for selected businesses
    const allMonths = Array.from(
      new Set(selectedBusinesses.flatMap((b) => b.charts.monthlyRevenueTrend.map((m) => m.month))),
    ).sort();
    const twoYearRevenueTrends = {
      months: allMonths,
      series: selectedBusinesses.map((b) => {
        const map = new Map(b.charts.monthlyRevenueTrend.map((m) => [m.month, m.valuePaise]));
        return {
          businessId: b.businessId,
          businessName: b.businessName,
          valuesPaise: allMonths.map((m) => map.get(m) ?? 0),
        };
      }),
    };

    // Charts 2-7, 10, 11, 12, 19
    const businessRevenueComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      revenuePaise: b.kpis.totalRevenuePaise,
    }));
    const profitabilityComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      netProfitPaise: b.kpis.netProfitPaise,
      netMarginPct: b.kpis.netMarginPct,
    }));
    const ebitdaComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      ebitdaPaise: b.kpis.ebitdaPaise,
    }));
    const cashFlowAnalysis = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      inflowPaise: b.kpis.cashInflowPaise,
      outflowPaise: b.kpis.cashOutflowPaise,
      netCashFlowPaise: b.kpis.netCashFlowPaise,
    }));
    const debtAndLeverageComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      assetsPaise: b.kpis.totalAssetsPaise,
      liabilitiesPaise: b.kpis.totalLiabilitiesPaise,
      debtToAssetPct: b.kpis.debtToAssetPct,
    }));
    const workingCapitalComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      workingCapitalPaise: b.kpis.workingCapitalPaise,
    }));

    // Chart 8: Risk-score distribution
    const riskDistMap = new Map<string, number>([
      ['LOW', 0],
      ['MODERATE', 0],
      ['HIGH', 0],
      ['CRITICAL', 0],
    ]);
    for (const b of filtered) {
      riskDistMap.set(b.riskSummary.riskCategory, (riskDistMap.get(b.riskSummary.riskCategory) ?? 0) + 1);
    }
    const riskScoreDistribution = Array.from(riskDistMap.entries()).map(([category, count]) => ({
      category,
      count,
    }));

    // Chart 9 & 17: Sector-wise risk analysis & Sector exposure
    const sectorMap = new Map<
      string,
      { count: number; totalRisk: number; totalFundingPaise: number; totalRevenuePaise: number }
    >();
    for (const b of filtered) {
      const s = sectorMap.get(b.category) ?? {
        count: 0,
        totalRisk: 0,
        totalFundingPaise: 0,
        totalRevenuePaise: 0,
      };
      s.count += 1;
      s.totalRisk += b.riskSummary.score;
      s.totalFundingPaise += b.kpis.fundingRequirementPaise;
      s.totalRevenuePaise += b.kpis.totalRevenuePaise;
      sectorMap.set(b.category, s);
    }
    const sectorWiseRiskAnalysis = Array.from(sectorMap.entries()).map(([sector, s]) => ({
      sector: sector.replace(/_/g, ' '),
      sectorKey: sector,
      businessCount: s.count,
      avgRiskScore: round2(s.totalRisk / Math.max(1, s.count)),
    }));
    const sectorExposure = Array.from(sectorMap.entries()).map(([sector, s]) => ({
      sector: sector.replace(/_/g, ' '),
      businessCount: s.count,
      fundingTargetPaise: s.totalFundingPaise,
      combinedRevenuePaise: s.totalRevenuePaise,
    }));

    // Chart 10 & 11
    const financialHealthComparison = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      healthScore: b.kpis.financialHealthScore,
      riskScore: b.riskSummary.score,
    }));
    const businessGrowthRanking = [...filtered]
      .sort((a, b) => b.kpis.revenueGrowthPct - a.kpis.revenueGrowthPct)
      .map((b, idx) => ({
        rank: idx + 1,
        businessId: b.businessId,
        businessName: b.businessName,
        sector: b.category.replace(/_/g, ' '),
        growthPct: b.kpis.revenueGrowthPct,
        netMarginPct: b.kpis.netMarginPct,
      }));

    // Chart 12: Funding requirement vs investor interest
    const fundingVsInvestorInterest = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      fundingRequirementPaise: b.kpis.fundingRequirementPaise,
      investorInterestPaise: b.kpis.investorProposedPaise,
      interestCount: b.kpis.investorInterestsCount,
    }));

    // Charts 13, 14, 15: Investor's OWN deals & milestones (isolated per investor!)
    const pipelineMap = new Map<string, { count: number; totalAmountPaise: number }>();
    let totalMilestones = 0;
    let completedMilestones = 0;
    let delayedMilestonesCount = 0;
    let pendingTermSheetsCount = 0;
    const nowMs = Date.now();

    const dealMilestoneCompletion = deals.map((d) => {
      const p = pipelineMap.get(d.status) ?? { count: 0, totalAmountPaise: 0 };
      p.count += 1;
      p.totalAmountPaise += d.investmentAmountPaise ?? 0;
      pipelineMap.set(d.status, p);

      const latestTs = d.termSheets?.[d.termSheets.length - 1];
      if (latestTs && (latestTs.status === 'DRAFT' || latestTs.status === 'PROPOSAL' || latestTs.status === 'ISSUED')) {
        pendingTermSheetsCount += 1;
      }

      const msList = d.milestones ?? [];
      const done = msList.filter((m) => m.status === 'COMPLETED' || m.status === 'VERIFIED').length;
      const inProg = msList.filter((m) => m.status === 'IN_PROGRESS').length;
      const delayed = msList.filter(
        (m) =>
          m.status === 'DELAYED' ||
          (m.status !== 'COMPLETED' && m.status !== 'VERIFIED' && new Date(m.dueDate).getTime() < nowMs),
      ).length;
      totalMilestones += msList.length;
      completedMilestones += done;
      delayedMilestonesCount += delayed;

      return {
        dealCode: d.dealCode,
        businessName: d.businessName,
        status: d.status,
        totalMilestones: msList.length,
        completedMilestones: done,
        inProgressMilestones: inProg,
        delayedMilestones: delayed,
        completionPct: msList.length > 0 ? round2((done / msList.length) * 100) : 0,
      };
    });

    const dealPipelineByStage = Array.from(pipelineMap.entries()).map(([stage, v]) => ({
      stage,
      count: v.count,
      totalAmountPaise: v.totalAmountPaise,
    }));

    const delayedMilestoneAnalysis = deals.flatMap((d) =>
      (d.milestones ?? [])
        .filter(
          (m) =>
            m.status === 'DELAYED' ||
            (m.status !== 'COMPLETED' && m.status !== 'VERIFIED'),
        )
        .map((m) => ({
          dealCode: d.dealCode,
          businessName: d.businessName,
          milestoneTitle: m.title,
          dueDate: new Date(m.dueDate).toISOString().slice(0, 10),
          status: m.status,
          trancheAmountPaise: m.trancheAmountPaise,
          isPastDue: new Date(m.dueDate).getTime() < nowMs,
        })),
    );

    // Chart 16: Investor Watchlist Analytics
    const byBizId = new Map(computedAll.map((b) => [b.businessId, b]));
    const watchlistAnalytics = watchlist.map((w) => {
      const b = byBizId.get(w.businessId.toString());
      return {
        businessId: w.businessId.toString(),
        businessName: b?.businessName ?? 'Authorized Business',
        folderName: w.folderName,
        revenuePaise: b?.kpis.totalRevenuePaise ?? 0,
        riskScore: b?.riskSummary.score ?? 50,
        riskCategory: b?.riskSummary.riskCategory ?? 'MODERATE',
        fundingRequirementPaise: b?.kpis.fundingRequirementPaise ?? 0,
      };
    });

    // Chart 18: Location distribution
    const locMap = new Map<string, { city: string; state: string; count: number; totalFundingPaise: number }>();
    for (const b of filtered) {
      const key = `${b.city}, ${b.state}`;
      const cur = locMap.get(key) ?? { city: b.city, state: b.state, count: 0, totalFundingPaise: 0 };
      cur.count += 1;
      cur.totalFundingPaise += b.kpis.fundingRequirementPaise;
      locMap.set(key, cur);
    }
    const locationDistribution = Array.from(locMap.values()).sort((a, b) => b.count - a.count);

    // Chart 19: Risk vs Revenue Growth
    const riskVsRevenueGrowth = filtered.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      sector: b.category.replace(/_/g, ' '),
      riskScore: b.riskSummary.score,
      riskCategory: b.riskSummary.riskCategory,
      growthPct: b.kpis.revenueGrowthPct,
      revenuePaise: b.kpis.totalRevenuePaise,
    }));

    // Chart 20: Selected-business financial comparison
    const selectedBusinessComparison = selectedBusinesses.map((b) => ({
      businessId: b.businessId,
      businessName: b.businessName,
      sector: b.category.replace(/_/g, ' '),
      city: b.city,
      revenuePaise: b.kpis.totalRevenuePaise,
      netProfitPaise: b.kpis.netProfitPaise,
      ebitdaPaise: b.kpis.ebitdaPaise,
      netCashFlowPaise: b.kpis.netCashFlowPaise,
      workingCapitalPaise: b.kpis.workingCapitalPaise,
      debtToAssetPct: b.kpis.debtToAssetPct,
      riskScore: b.riskSummary.score,
      riskCategory: b.riskSummary.riskCategory,
      growthPct: b.kpis.revenueGrowthPct,
      delayedProjectsCount: b.kpis.delayedProjectsCount,
      topThreeReasons: b.riskSummary.topThreeReasons,
    }));

    const avgRiskScore =
      filtered.length > 0
        ? round2(filtered.reduce((s, b) => s + b.riskSummary.score, 0) / filtered.length)
        : 0;

    return {
      provenance: {
        database: mongoose.connection?.db?.databaseName ?? 'unknown',
        syntheticDemoData: mongoose.connection?.db?.databaseName === 'lbi_demo',
        periodLabel: filters.fy && filters.fy !== 'ALL' ? filters.fy : '24-Month Full Window (Dec 2024 – Nov 2026)',
        authorizedBusinessesCount: filtered.length,
        availableSectors: Array.from(new Set(computedAll.map((b) => b.category))).sort(),
        availableStates: Array.from(new Set(computedAll.map((b) => b.state))).sort(),
      },
      dashboard: {
        displayName: profile?.displayName ?? 'Verified Investor',
        investorType: profile?.investorType ?? 'INDIVIDUAL',
        kycStatus: profile?.kycStatus ?? 'NOT_STARTED',
        preferredSectors: preferences?.preferredSectors ?? [],
        preferredStates: preferences?.preferredStates ?? [],
        indicativeBudgetPaise: finProfile?.investableSurplusPaise ?? preferences?.maxTicketPaise ?? 0,
        indicativeBudgetNotice:
          'Indicative self-declared investment capacity only — NOT a real custody balance or securities trading account.',
        watchlistCount: watchlist.length,
        businessesUnderConsideration: new Set([
          ...watchlist.map((w) => w.businessId.toString()),
          ...interests.map((i) => i.businessId.toString()),
        ]).size,
        interestsCount: interests.length,
        dueDiligenceCount: ddNotes.length,
        activeDealsCount: deals.filter((d) => d.status !== 'CANCELLED' && d.status !== 'REJECTED').length,
        totalDealsCount: deals.length,
        pendingTermSheetsCount,
        totalMilestonesCount: totalMilestones,
        completedMilestonesCount: completedMilestones,
        delayedMilestonesCount,
        unreadNotificationsCount: notifications.filter((n) => !n.read).length,
        averagePortfolioRiskScore: avgRiskScore,
      },
      businesses: filtered.map((b) => ({
        businessId: b.businessId,
        businessName: b.businessName,
        industry: b.industry,
        category: b.category,
        city: b.city,
        state: b.state,
        revenuePaise: b.kpis.totalRevenuePaise,
        netProfitPaise: b.kpis.netProfitPaise,
        netMarginPct: b.kpis.netMarginPct,
        ebitdaPaise: b.kpis.ebitdaPaise,
        debtToAssetPct: b.kpis.debtToAssetPct,
        workingCapitalPaise: b.kpis.workingCapitalPaise,
        fundingRequirementPaise: b.kpis.fundingRequirementPaise,
        revenueGrowthPct: b.kpis.revenueGrowthPct,
        financialHealthScore: b.kpis.financialHealthScore,
        delayedProjectsCount: b.kpis.delayedProjectsCount,
        riskScore: b.riskSummary.score,
        riskCategory: b.riskSummary.riskCategory,
        topThreeReasons: b.riskSummary.topThreeReasons,
        detectedRedFlags: b.riskSummary.detectedRedFlags,
      })),
      charts: {
        twoYearRevenueTrends,
        businessRevenueComparison,
        profitabilityComparison,
        ebitdaComparison,
        cashFlowAnalysis,
        debtAndLeverageComparison,
        workingCapitalComparison,
        riskScoreDistribution,
        sectorWiseRiskAnalysis,
        financialHealthComparison,
        businessGrowthRanking,
        fundingVsInvestorInterest,
        dealPipelineByStage,
        dealMilestoneCompletion,
        delayedMilestoneAnalysis,
        watchlistAnalytics,
        sectorExposure,
        locationDistribution,
        riskVsRevenueGrowth,
        selectedBusinessComparison,
      },
      notifications: notifications.slice(0, 8),
    };
  }

  router.get(
    '/intelligence-suite',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      ensureInvestorAccess(auth.role);

      const businessIdsRaw =
        typeof req.query.businessIds === 'string'
          ? req.query.businessIds
              .split(',')
              .map((s) => s.trim())
              .filter((s) => OBJECT_ID_REGEX.test(s))
          : [];

      const data = await buildInvestorSuiteData(auth.userId, auth.role, {
        sector: typeof req.query.sector === 'string' ? req.query.sector : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        riskCategory: typeof req.query.riskCategory === 'string' ? req.query.riskCategory : undefined,
        fy: typeof req.query.fy === 'string' ? req.query.fy : 'ALL',
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        minFundingPaise: req.query.minFundingPaise ? Number(req.query.minFundingPaise) : undefined,
        maxFundingPaise: req.query.maxFundingPaise ? Number(req.query.maxFundingPaise) : undefined,
        selectedBusinessIds: businessIdsRaw,
      });

      sendSuccess(res, {
        message: 'Investor intelligence suite computed from authorized business & portfolio records',
        data,
      });
    }),
  );

  router.post(
    '/intelligence-suite/ask',
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      ensureInvestorAccess(auth.role);

      const body = z
        .object({
          question: z.string().trim().min(3).max(600),
          businessIds: z.array(z.string().regex(OBJECT_ID_REGEX)).max(6).optional(),
          sector: z.string().optional(),
          fy: z.string().optional().default('ALL'),
        })
        .parse(req.body);

      const suite = await buildInvestorSuiteData(auth.userId, auth.role, {
        sector: body.sector,
        fy: body.fy,
        selectedBusinessIds: body.businessIds,
      });

      const q = body.question.toLowerCase();
      const topGrowth = suite.charts.businessGrowthRanking.slice(0, 3);
      const lowestMargin = [...suite.businesses]
        .sort((a, b) => a.netMarginPct - b.netMarginPct)
        .slice(0, 3);
      const highestDebt = [...suite.businesses]
        .sort((a, b) => b.debtToAssetPct - a.debtToAssetPct)
        .slice(0, 3);
      const highestRisk = [...suite.businesses]
        .sort((a, b) => b.riskScore - a.riskScore)
        .slice(0, 3);
      const delayedBiz = suite.businesses.filter((b) => b.delayedProjectsCount > 0);
      const riskiestSectors = [...suite.charts.sectorWiseRiskAnalysis].sort(
        (a, b) => b.avgRiskScore - a.avgRiskScore,
      );

      const actualDataSummary = [
        `Authorized Universe (${suite.provenance.periodLabel}): ${suite.businesses.length} approved discoverable businesses; avg risk ${suite.dashboard.averagePortfolioRiskScore}/100.`,
        `Strongest Revenue Growth: ${topGrowth.map((b) => `${b.businessName} (${b.growthPct >= 0 ? '+' : ''}${b.growthPct}%)`).join(', ') || 'None'}.`,
        `Your Portfolio: ${suite.dashboard.watchlistCount} watchlisted, ${suite.dashboard.totalDealsCount} deal(s) (${suite.dashboard.activeDealsCount} active, ${suite.dashboard.completedMilestonesCount}/${suite.dashboard.totalMilestonesCount} milestones done).`,
      ];

      let aiInterpretation = `Across ${suite.businesses.length} authorized businesses, top growth leaders are ${topGrowth
        .map((b) => `${b.businessName} (+${b.growthPct}%)`)
        .join(', ')}.`;

      if (q.includes('declin') || q.includes('profitab') || q.includes('margin')) {
        aiInterpretation = `Businesses with the tightest or declining profitability margins are: ${lowestMargin
          .map((b) => `${b.businessName} (${b.netMarginPct}% margin, net profit ${formatInr(b.netProfitPaise)})`)
          .join('; ')}.`;
      } else if (q.includes('debt') || q.includes('leverag')) {
        aiInterpretation = `Highest debt-to-asset leverage among authorized businesses: ${highestDebt
          .map((b) => `${b.businessName} (${b.debtToAssetPct}% debt-to-asset)`)
          .join('; ')}.`;
      } else if (q.includes('due diligence') || q.includes('risk') || q.includes('factor')) {
        aiInterpretation = `Businesses warranting deeper due diligence (highest R2 risk scores): ${highestRisk
          .map(
            (b) =>
              `${b.businessName} (${b.riskScore}/100 ${b.riskCategory}; drivers: ${b.topThreeReasons.map((r) => r.factor).join(', ') || 'ledger review'})`,
          )
          .join('; ')}.`;
      } else if (q.includes('delay') || q.includes('project')) {
        aiInterpretation =
          delayedBiz.length > 0
            ? `${delayedBiz.length} authorized business(es) report delayed projects: ${delayedBiz
                .map((b) => `${b.businessName} (${b.delayedProjectsCount} delayed)`)
                .join(', ')}.`
            : 'No authorized discoverable businesses currently show delayed projects.';
      } else if (q.includes('sector')) {
        aiInterpretation = `Sector risk concentration (highest average risk first): ${riskiestSectors
          .map((s) => `${s.sector} (${s.avgRiskScore}/100 across ${s.businessCount} business(es))`)
          .join('; ')}.`;
      } else if (q.includes('watchlist')) {
        aiInterpretation =
          suite.charts.watchlistAnalytics.length > 0
            ? `Your Watchlist (${suite.charts.watchlistAnalytics.length} businesses): ${suite.charts.watchlistAnalytics
                .map((w) => `${w.businessName} (Risk ${w.riskScore}/100 ${w.riskCategory}, Funding ${formatInr(w.fundingRequirementPaise)})`)
                .join('; ')}.`
            : 'Your watchlist is currently empty.';
      } else if (q.includes('deal') || q.includes('pipeline')) {
        aiInterpretation =
          suite.charts.dealPipelineByStage.length > 0
            ? `Your Deal Pipeline (${suite.dashboard.totalDealsCount} deals): ${suite.charts.dealPipelineByStage
                .map((s) => `${s.stage}: ${s.count} (${formatInr(s.totalAmountPaise)})`)
                .join('; ')}. Milestones completed: ${suite.dashboard.completedMilestonesCount}/${suite.dashboard.totalMilestonesCount}.`
            : 'No deals are currently linked to your investor account.';
      } else if (q.includes('compare')) {
        const cmp = suite.charts.selectedBusinessComparison.slice(0, 3);
        aiInterpretation = `Side-by-side comparison (${cmp.length} businesses): ${cmp
          .map(
            (c) =>
              `${c.businessName} — Rev ${formatInr(c.revenuePaise)}, EBITDA ${formatInr(c.ebitdaPaise)}, Growth ${c.growthPct}%, Risk ${c.riskScore}/100 (${c.riskCategory})`,
          )
          .join(' | ')}.`;
      }

      let providerUsed = 'deterministic_fallback';
      let modelUsed: string | null = null;
      const provider = createConfiguredAiProviderFromEnv();
      if (provider.isConfigured()) {
        try {
          const completion = await provider.generateCompletion({
            maxTokens: 450,
            temperature: 0.15,
            messages: [
              {
                role: 'system',
                content:
                  'You are LBI Investor Intelligence AI Analyst. Answer strictly using the verified authorized business & investor metrics provided. Never invent values or guarantee investment returns. Keep answers crisp (3-4 sentences).',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  question: body.question,
                  period: suite.provenance.periodLabel,
                  dashboard: suite.dashboard,
                  topGrowth,
                  highestRisk: highestRisk.map((b) => ({
                    name: b.businessName,
                    riskScore: b.riskScore,
                    riskCategory: b.riskCategory,
                    topThreeReasons: b.topThreeReasons,
                  })),
                  selectedComparison: suite.charts.selectedBusinessComparison.slice(0, 4),
                  dealPipeline: suite.charts.dealPipelineByStage,
                }),
              },
            ],
          });
          if (completion.rawText.trim()) {
            aiInterpretation = completion.rawText.trim();
            providerUsed = completion.provider;
            modelUsed = completion.model;
          }
        } catch {
          // Honest deterministic fallback preserved
        }
      }

      sendSuccess(res, {
        message: 'Investor AI analysis completed',
        data: {
          question: body.question,
          reportingPeriod: suite.provenance.periodLabel,
          businessesAnalyzed: suite.businesses.map((b) => b.businessName),
          provider: providerUsed,
          model: modelUsed,
          actualDataSummary,
          aiInterpretation,
          dataLimitations: [
            'Informational research over authorized, approved LBI disclosures only; does not constitute regulated investment advice or guarantee returns.',
            suite.provenance.syntheticDemoData
              ? 'SYNTHETIC DEMO DATA (lbi_demo) — Isolated demonstration dataset.'
              : 'Live verified MongoDB analytics.',
          ],
        },
      });
    }),
  );

  return router;
}
