import mongoose from 'mongoose';
import type { AiProvider, AnalystFacts } from '../ai/aiProvider';
import { AdminActionLogModel } from '../audit/audit.models';
import { BusinessModel, BusinessVerificationModel } from '../business/business.models';
import { FinancialRecordModel } from '../finance/finance.models';
import {
  InvestorBusinessInterestModel,
  InvestorVerificationModel,
} from '../investor/investor.models';
import { UserModel } from '../users/user.model';
import {
  ComplianceCaseModel,
  InvestmentOpportunityModel,
  SupportTicketModel,
} from './governance.models';

export interface AdminDashboardMetrics {
  kpis: {
    totalUsers: number;
    businessOwners: number;
    investors: number;
    customers: number;
    adminUsers: number;
    registeredBusinesses: number;
    verifiedBusinesses: number;
    pendingBusinessVerifications: number;
    pendingInvestorVerifications: number;
    activeOpportunities: number;
    pendingOpportunityReviews: number;
    investorEnquiries: number;
    openSupportTickets: number;
    openComplianceCases: number;
  };
  verificationWorkload: {
    businessPending: number;
    businessUnderReview: number;
    businessActionRequired: number;
    investorPending: number;
    investorUnderReview: number;
    investorActionRequired: number;
    opportunitiesPending: number;
  };
  platformGrowthMonthly: Array<{
    month: string;
    users: number;
    businesses: number;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    adminRole: string;
    targetType: string;
    targetId: string;
    reason: string;
    createdAt: Date;
  }>;
}

export async function computeAdminDashboard(): Promise<AdminDashboardMetrics> {
  const [
    userCountsByRole,
    registeredBusinesses,
    verifiedBusinesses,
    businessVerifCounts,
    investorVerifCounts,
    activeOpportunities,
    pendingOpportunityReviews,
    investorEnquiries,
    openSupportTickets,
    openComplianceCases,
    userGrowthAgg,
    businessGrowthAgg,
    recentActions,
  ] = await Promise.all([
    UserModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    BusinessModel.countDocuments({}),
    BusinessVerificationModel.countDocuments({ status: 'VERIFIED' }),
    BusinessVerificationModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    InvestorVerificationModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$kycStatus', count: { $sum: 1 } } },
    ]),
    InvestmentOpportunityModel.countDocuments({ publicationStatus: 'PUBLISHED' }),
    InvestmentOpportunityModel.countDocuments({ publicationStatus: 'PENDING_REVIEW' }),
    InvestorBusinessInterestModel.countDocuments({}),
    SupportTicketModel.countDocuments({
      status: mongoose.trusted({ $in: ['OPEN', 'IN_REVIEW', 'WAITING_FOR_USER'] }),
    }),
    ComplianceCaseModel.countDocuments({
      status: mongoose.trusted({ $in: ['OPEN', 'INVESTIGATING', 'ESCALATED'] }),
    }),
    UserModel.aggregate<{ _id: string; count: number }>([
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 12 },
    ]),
    BusinessModel.aggregate<{ _id: string; count: number }>([
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 12 },
    ]),
    AdminActionLogModel.find({}).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  const roleMap = new Map(userCountsByRole.map((r) => [r._id, r.count]));
  const bvMap = new Map(businessVerifCounts.map((r) => [r._id, r.count]));
  const ivMap = new Map(investorVerifCounts.map((r) => [r._id, r.count]));

  const businessOwners = roleMap.get('BUSINESS_OWNER') ?? 0;
  const investors = roleMap.get('INVESTOR') ?? 0;
  const customers = roleMap.get('CUSTOMER') ?? 0;
  const totalUsers = userCountsByRole.reduce((acc, r) => acc + r.count, 0);
  const adminUsers = totalUsers - businessOwners - investors - customers;

  const months = Array.from(
    new Set([...userGrowthAgg.map((u) => u._id), ...businessGrowthAgg.map((b) => b._id)]),
  ).sort();
  const userMonthMap = new Map(userGrowthAgg.map((u) => [u._id, u.count]));
  const bizMonthMap = new Map(businessGrowthAgg.map((b) => [b._id, b.count]));

  return {
    kpis: {
      totalUsers,
      businessOwners,
      investors,
      customers,
      adminUsers,
      registeredBusinesses,
      verifiedBusinesses,
      pendingBusinessVerifications: (bvMap.get('PENDING') ?? 0) + (bvMap.get('UNDER_REVIEW') ?? 0),
      pendingInvestorVerifications: (ivMap.get('PENDING') ?? 0) + (ivMap.get('UNDER_REVIEW') ?? 0),
      activeOpportunities,
      pendingOpportunityReviews,
      investorEnquiries,
      openSupportTickets,
      openComplianceCases,
    },
    verificationWorkload: {
      businessPending: bvMap.get('PENDING') ?? 0,
      businessUnderReview: bvMap.get('UNDER_REVIEW') ?? 0,
      businessActionRequired: bvMap.get('ACTION_REQUIRED') ?? 0,
      investorPending: ivMap.get('PENDING') ?? 0,
      investorUnderReview: ivMap.get('UNDER_REVIEW') ?? 0,
      investorActionRequired: ivMap.get('ACTION_REQUIRED') ?? 0,
      opportunitiesPending: pendingOpportunityReviews,
    },
    platformGrowthMonthly: months.map((m) => ({
      month: m,
      users: userMonthMap.get(m) ?? 0,
      businesses: bizMonthMap.get(m) ?? 0,
    })),
    recentActivity: recentActions.map((a) => ({
      id: a._id.toString(),
      action: a.action,
      adminRole: a.adminRole,
      targetType: a.targetType,
      targetId: a.targetId,
      reason: a.reason,
      createdAt: a.createdAt,
    })),
  };
}

export interface PlatformBiAnalytics {
  businessRegistrationsOverTime: Array<{ month: string; count: number }>;
  investorRegistrationsOverTime: Array<{ month: string; count: number }>;
  industryDistribution: Array<{ category: string; count: number }>;
  geographicDistribution: Array<{ state: string; district: string; count: number }>;
  verificationTurnaround: {
    reviewedBusinessCount: number;
    avgBusinessTurnaroundHours: number | null;
    reviewedInvestorCount: number;
    avgInvestorTurnaroundHours: number | null;
  };
  opportunityActivity: Array<{ status: string; count: number; totalTargetPaise: number }>;
  investorEngagement: Array<{ status: string; count: number }>;
  businessPerformanceDistribution: {
    businessesWithFinancials: number;
    totalRecordedRevenuePaise: number;
    totalRecordedExpensePaise: number;
  };
}

export async function computePlatformAnalytics(): Promise<PlatformBiAnalytics> {
  const [
    bizMonthly,
    invMonthly,
    industryDist,
    geoDist,
    bizTurnaround,
    invTurnaround,
    oppActivity,
    invEngagement,
    finAgg,
  ] = await Promise.all([
    BusinessModel.aggregate<{ _id: string; count: number }>([
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    UserModel.aggregate<{ _id: string; count: number }>([
      { $match: { role: 'INVESTOR' } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    BusinessModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$categoryName', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 15 },
    ]),
    BusinessModel.aggregate<{ _id: { state: string; district: string }; count: number }>([
      { $group: { _id: { state: '$state', district: '$district' }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 20 },
    ]),
    BusinessVerificationModel.aggregate<{ count: number; avgMs: number }>([
      { $match: { submittedAt: { $exists: true }, reviewedAt: { $exists: true } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          avgMs: { $avg: { $subtract: ['$reviewedAt', '$submittedAt'] } },
        },
      },
    ]),
    InvestorVerificationModel.aggregate<{ count: number; avgMs: number }>([
      { $match: { reviewedAt: { $exists: true } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          avgMs: { $avg: { $subtract: ['$reviewedAt', '$createdAt'] } },
        },
      },
    ]),
    InvestmentOpportunityModel.aggregate<{
      _id: string;
      count: number;
      totalTargetPaise: number;
    }>([
      {
        $group: {
          _id: '$publicationStatus',
          count: { $sum: 1 },
          totalTargetPaise: { $sum: '$targetAmountPaise' },
        },
      },
    ]),
    InvestorBusinessInterestModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    FinancialRecordModel.aggregate<{
      businesses: string[];
      revenuePaise: number;
      expensePaise: number;
    }>([
      {
        $group: {
          _id: null,
          businesses: { $addToSet: { $toString: '$businessId' } },
          revenuePaise: {
            $sum: {
              $cond: [{ $in: ['$kind', ['SALE', 'INCOME']] }, '$amountPaise', 0],
            },
          },
          expensePaise: {
            $sum: {
              $cond: [{ $in: ['$kind', ['PURCHASE', 'EXPENSE']] }, '$amountPaise', 0],
            },
          },
        },
      },
    ]),
  ]);

  const bt = bizTurnaround[0];
  const it = invTurnaround[0];
  const fa = finAgg[0];

  return {
    businessRegistrationsOverTime: bizMonthly.map((r) => ({ month: r._id, count: r.count })),
    investorRegistrationsOverTime: invMonthly.map((r) => ({ month: r._id, count: r.count })),
    industryDistribution: industryDist.map((r) => ({ category: r._id, count: r.count })),
    geographicDistribution: geoDist.map((r) => ({
      state: r._id.state,
      district: r._id.district,
      count: r.count,
    })),
    verificationTurnaround: {
      reviewedBusinessCount: bt?.count ?? 0,
      avgBusinessTurnaroundHours:
        bt && bt.count > 0 ? Math.round((bt.avgMs / (1000 * 60 * 60)) * 100) / 100 : null,
      reviewedInvestorCount: it?.count ?? 0,
      avgInvestorTurnaroundHours:
        it && it.count > 0 ? Math.round((it.avgMs / (1000 * 60 * 60)) * 100) / 100 : null,
    },
    opportunityActivity: oppActivity.map((r) => ({
      status: r._id,
      count: r.count,
      totalTargetPaise: r.totalTargetPaise,
    })),
    investorEngagement: invEngagement.map((r) => ({ status: r._id, count: r.count })),
    businessPerformanceDistribution: {
      businessesWithFinancials: fa?.businesses.length ?? 0,
      totalRecordedRevenuePaise: fa?.revenuePaise ?? 0,
      totalRecordedExpensePaise: fa?.expensePaise ?? 0,
    },
  };
}

export const ADMIN_AI_MODES = [
  'PLATFORM_SUMMARY',
  'VERIFICATION_WORKLOAD',
  'GROWTH_INSIGHTS',
  'OPPORTUNITY_ACTIVITY',
  'COMPLIANCE_ASSIST',
  'MONTHLY_REPORT',
] as const;

export type AdminAiMode = (typeof ADMIN_AI_MODES)[number];

export async function runAdminAiAnalyst(
  mode: AdminAiMode,
  aiProvider: AiProvider | null,
): Promise<{
  mode: AdminAiMode;
  aiStatus: 'AVAILABLE' | 'UNAVAILABLE';
  provider: string | null;
  model: string | null;
  advisoryOnly: true;
  autonomousActionsPermitted: false;
  disclaimer: string;
  deterministicFindings: string[];
  dataGaps: string[];
  narrative: string | null;
  metricsSnapshot: AdminDashboardMetrics['kpis'];
}> {
  const [dashboard, analytics] = await Promise.all([
    computeAdminDashboard(),
    computePlatformAnalytics(),
  ]);

  const findings: string[] = [];
  const dataGaps: string[] = [];

  const k = dashboard.kpis;
  findings.push(
    `Platform currently holds ${k.totalUsers} registered users (${k.businessOwners} owners, ${k.investors} investors, ${k.customers} customers, ${k.adminUsers} admins).`,
  );
  findings.push(
    `Businesses: ${k.registeredBusinesses} registered, ${k.verifiedBusinesses} verified, ${k.pendingBusinessVerifications} pending verification.`,
  );
  findings.push(
    `Investor verification queue: ${k.pendingInvestorVerifications} pending/under-review; active published opportunities: ${k.activeOpportunities} (${k.pendingOpportunityReviews} pending review).`,
  );
  findings.push(
    `Governance queues: ${k.openSupportTickets} open support tickets and ${k.openComplianceCases} open compliance cases.`,
  );

  if (analytics.verificationTurnaround.avgBusinessTurnaroundHours !== null) {
    findings.push(
      `Average business verification turnaround across ${analytics.verificationTurnaround.reviewedBusinessCount} reviewed applications: ${analytics.verificationTurnaround.avgBusinessTurnaroundHours} hours.`,
    );
  } else {
    dataGaps.push(
      'Insufficient completed business verification records with both submittedAt and reviewedAt timestamps to compute average turnaround.',
    );
  }

  if (analytics.industryDistribution.length === 0) {
    dataGaps.push('No businesses registered yet to compute industry concentration.');
  }

  if (analytics.businessPerformanceDistribution.businessesWithFinancials === 0) {
    dataGaps.push('No financial records posted yet across platform businesses.');
  }

  // Strictly aggregate, PII-free facts payload sent to external AI provider (never emails, PANs, GSTINs, or raw docs)
  const facts: AnalystFacts = {
    periodLabel: `Admin ${mode} (${new Date().toISOString().slice(0, 10)})`,
    currency: 'INR',
    figuresInPaise: {
      totalRecordedRevenuePaise:
        analytics.businessPerformanceDistribution.totalRecordedRevenuePaise,
      totalRecordedExpensePaise:
        analytics.businessPerformanceDistribution.totalRecordedExpensePaise,
      totalUsers: k.totalUsers,
      registeredBusinesses: k.registeredBusinesses,
      verifiedBusinesses: k.verifiedBusinesses,
      pendingBusinessVerifications: k.pendingBusinessVerifications,
      pendingInvestorVerifications: k.pendingInvestorVerifications,
      activeOpportunities: k.activeOpportunities,
      openSupportTickets: k.openSupportTickets,
      openComplianceCases: k.openComplianceCases,
    },
    findings,
    dataGaps,
  };

  const disclaimer =
    'Advisory administrative analysis only. AI cannot approve, reject, suspend, or verify users, businesses, or opportunities. Human administrator authorization is required for all governance actions.';

  if (!aiProvider || !aiProvider.isConfigured()) {
    return {
      mode,
      aiStatus: 'UNAVAILABLE',
      provider: aiProvider?.name ?? null,
      model: null,
      advisoryOnly: true,
      autonomousActionsPermitted: false,
      disclaimer,
      deterministicFindings: findings,
      dataGaps,
      narrative: null,
      metricsSnapshot: k,
    };
  }

  try {
    const result = await aiProvider.explain(facts);
    return {
      mode,
      aiStatus: 'AVAILABLE',
      provider: result.provider,
      model: result.model,
      advisoryOnly: true,
      autonomousActionsPermitted: false,
      disclaimer,
      deterministicFindings: findings,
      dataGaps,
      narrative: result.narrative,
      metricsSnapshot: k,
    };
  } catch {
    return {
      mode,
      aiStatus: 'UNAVAILABLE',
      provider: aiProvider.name,
      model: null,
      advisoryOnly: true,
      autonomousActionsPermitted: false,
      disclaimer,
      deterministicFindings: findings,
      dataGaps: [
        ...dataGaps,
        'Configured AI provider did not return a response; deterministic summary shown.',
      ],
      narrative: null,
      metricsSnapshot: k,
    };
  }
}
