import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { env } from '../../config';
import { BadRequestError, ConflictError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import { AgreementTemplateModel, AgreementVersionModel } from '../agreements/agreements.module';
import {
  AdminActionLogModel,
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  SecurityEventModel,
  SharedAuthConfig,
  toSafeUserView,
  UserModel,
} from '../auth';
import {
  INVESTOR_DISCLOSABLE_DOCUMENT_TYPES,
  VerificationStatus,
} from '../business-owner/constants/business.constants';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  ExpenseRecordModel,
  RevenueRecordModel,
} from '../business-owner/models';
import {
  InvestorBusinessInterestModel,
  InvestorProfileModel,
  InvestorVerificationModel,
} from '../investor/investor-foundation.module';
import {
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  SupportTicketModel,
} from '../support/support.module';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function assertObjectId(id: string | undefined, label: string): string {
  const value = String(id ?? '');
  if (!OBJECT_ID_REGEX.test(value)) {
    throw new BadRequestError(`Invalid ${label}`, 'INVALID_IDENTIFIER');
  }
  return value;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toDisplayBusinessVerif(status: VerificationStatus): string {
  switch (status) {
    case 'approved':
      return 'VERIFIED';
    case 'rejected':
      return 'REJECTED';
    case 'under_review':
      return 'UNDER_REVIEW';
    case 'resubmission_required':
      return 'ACTION_REQUIRED';
    case 'draft':
    case 'submitted':
    default:
      return 'PENDING';
  }
}

function toCanonicalBusinessVerif(
  decision: string,
): 'under_review' | 'resubmission_required' | 'approved' | 'rejected' {
  switch (decision.toUpperCase()) {
    case 'VERIFIED':
    case 'APPROVED':
      return 'approved';
    case 'REJECTED':
      return 'rejected';
    case 'ACTION_REQUIRED':
    case 'RESUBMISSION_REQUIRED':
      return 'resubmission_required';
    case 'UNDER_REVIEW':
    default:
      return 'under_review';
  }
}

/* ============================================================================
 * CANONICAL ADMIN GOVERNANCE MODELS
 * ========================================================================== */

export interface DocumentReviewAuditDoc extends Document {
  _id: Types.ObjectId;
  documentScope: 'BUSINESS_DOCUMENT' | 'INVESTOR_KYC' | 'AGREEMENT';
  documentId: string;
  businessId?: Types.ObjectId;
  action: 'VIEWED' | 'DOWNLOADED' | 'REVIEWED';
  reviewerUserId: Types.ObjectId;
  reviewerRole: string;
  comment?: string;
  createdAt: Date;
}

const docReviewAuditSchema = new Schema<DocumentReviewAuditDoc>(
  {
    documentScope: {
      type: String,
      enum: ['BUSINESS_DOCUMENT', 'INVESTOR_KYC', 'AGREEMENT'],
      required: true,
    },
    documentId: { type: String, required: true, maxlength: 120 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    action: { type: String, enum: ['VIEWED', 'DOWNLOADED', 'REVIEWED'], required: true },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reviewerRole: { type: String, required: true, maxlength: 40 },
    comment: { type: String, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'document_review_audits' },
);
docReviewAuditSchema.index({ documentId: 1, createdAt: -1 });
docReviewAuditSchema.index({ createdAt: -1 });

export const DocumentReviewAuditModel: Model<DocumentReviewAuditDoc> =
  (mongoose.models.DocumentReviewAudit as Model<DocumentReviewAuditDoc> | undefined) ??
  mongoose.model<DocumentReviewAuditDoc>('DocumentReviewAudit', docReviewAuditSchema);

export const COMPLIANCE_CASE_TYPES = [
  'SUSPICIOUS_ACTIVITY',
  'POLICY_VIOLATION',
  'INVESTOR_COMPLIANCE_FLAG',
  'BUSINESS_DISCLOSURE_BREACH',
  'DOCUMENT_ANOMALY',
] as const;

export const COMPLIANCE_CASE_STATUSES = [
  'OPEN',
  'INVESTIGATING',
  'ESCALATED',
  'RESOLVED',
  'DISMISSED',
] as const;

export interface ComplianceCaseDoc extends Document {
  _id: Types.ObjectId;
  caseCode: string;
  caseType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: (typeof COMPLIANCE_CASE_STATUSES)[number];
  targetUserId?: Types.ObjectId;
  businessId?: Types.ObjectId;
  title: string;
  description: string;
  assignedAdminUserId?: Types.ObjectId;
  notes: Array<{
    actorUserId: Types.ObjectId;
    actorRole: string;
    note: string;
    status: string;
    timestamp: Date;
  }>;
  createdByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const complianceCaseSchema = new Schema<ComplianceCaseDoc>(
  {
    caseCode: { type: String, required: true, unique: true, maxlength: 40 },
    caseType: { type: String, required: true, maxlength: 80 },
    severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
    status: {
      type: String,
      enum: COMPLIANCE_CASE_STATUSES,
      default: 'OPEN',
    },
    targetUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    title: { type: String, required: true, maxlength: 180 },
    description: { type: String, required: true, maxlength: 2500 },
    assignedAdminUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: {
      type: [
        {
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          actorRole: { type: String, required: true, maxlength: 40 },
          note: { type: String, required: true, maxlength: 500 },
          status: { type: String, required: true, maxlength: 30 },
          timestamp: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'compliance_cases' },
);
complianceCaseSchema.index({ status: 1, severity: 1, createdAt: -1 });

export const ComplianceCaseModel: Model<ComplianceCaseDoc> =
  (mongoose.models.ComplianceCase as Model<ComplianceCaseDoc> | undefined) ??
  mongoose.model<ComplianceCaseDoc>('ComplianceCase', complianceCaseSchema);

export const OPPORTUNITY_PUBLICATION_STATUSES = [
  'PENDING_REVIEW',
  'PUBLISHED',
  'CORRECTION_REQUIRED',
  'REJECTED',
  'UNPUBLISHED',
] as const;

export interface InvestmentOpportunityDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdByUserId: Types.ObjectId;
  title: string;
  summary: string;
  targetAmountPaise: number;
  fundingPurpose: string;
  businessStage: 'EARLY' | 'GROWTH' | 'ESTABLISHED' | 'EXPANSION';
  proposedTerms?: string;
  publicationStatus: (typeof OPPORTUNITY_PUBLICATION_STATUSES)[number];
  disclosureEligible: boolean;
  reportCount: number;
  reviewReason?: string;
  approvalHistory: Array<{
    decision: string;
    reason: string;
    adminUserId: Types.ObjectId;
    adminRole: string;
    timestamp: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const investmentOpportunitySchema = new Schema<InvestmentOpportunityDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    summary: { type: String, required: true, trim: true, maxlength: 2000 },
    targetAmountPaise: { type: Number, required: true, min: 0 },
    fundingPurpose: { type: String, required: true, trim: true, maxlength: 300 },
    businessStage: {
      type: String,
      enum: ['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION'],
      default: 'ESTABLISHED',
    },
    proposedTerms: { type: String, trim: true, maxlength: 1500 },
    publicationStatus: {
      type: String,
      enum: OPPORTUNITY_PUBLICATION_STATUSES,
      default: 'PENDING_REVIEW',
    },
    disclosureEligible: { type: Boolean, default: false },
    reportCount: { type: Number, default: 0, min: 0 },
    reviewReason: { type: String, maxlength: 500 },
    approvalHistory: {
      type: [
        {
          decision: { type: String, required: true, maxlength: 40 },
          reason: { type: String, required: true, maxlength: 500 },
          adminUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          adminRole: { type: String, required: true, maxlength: 40 },
          timestamp: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'investment_opportunities' },
);
investmentOpportunitySchema.index({ publicationStatus: 1, updatedAt: -1 });

export const InvestmentOpportunityModel: Model<InvestmentOpportunityDoc> =
  (mongoose.models.InvestmentOpportunity as Model<InvestmentOpportunityDoc> | undefined) ??
  mongoose.model<InvestmentOpportunityDoc>('InvestmentOpportunity', investmentOpportunitySchema);

export interface PlatformConfigDoc extends Document {
  _id: Types.ObjectId;
  configKey: 'GLOBAL';
  industries: string[];
  locations: Array<{
    state: string;
    districts: Array<{ name: string; cities: string[] }>;
  }>;
  verificationRequirements: {
    businessRequiredDocs: string[];
    investorRequiredDocs: string[];
    manualReviewMandatory: boolean;
    governmentApiClaimEnabled: false;
  };
  announcements: Array<{
    id: string;
    title: string;
    message: string;
    audience: 'ALL' | 'OWNERS' | 'INVESTORS' | 'CUSTOMERS';
    active: boolean;
    createdAt: Date;
  }>;
  notificationTemplates: Array<{
    key: string;
    channel: 'EMAIL' | 'IN_APP';
    subject: string;
    body: string;
  }>;
  featureFlags: {
    businessOnboarding: boolean;
    investorDiscovery: boolean;
    aiAnalyst: boolean;
    supportTickets: boolean;
    customerDirectory: boolean;
  };
  publicContent: {
    tagline: string;
    supportEmail: string;
    disclaimer: string;
  };
  updatedAt: Date;
}

const platformConfigSchema = new Schema<PlatformConfigDoc>(
  {
    configKey: { type: String, enum: ['GLOBAL'], required: true, unique: true, default: 'GLOBAL' },
    industries: {
      type: [String],
      default: [
        'Mechanical & Fabrication',
        'Precision CNC Machining',
        'Industrial Equipment',
        'Agro Processing',
        'Logistics & Warehousing',
      ],
    },
    locations: {
      type: [
        {
          state: { type: String, required: true },
          districts: [
            {
              name: { type: String, required: true },
              cities: [String],
            },
          ],
        },
      ],
      default: [
        {
          state: 'Andhra Pradesh',
          districts: [
            { name: 'Visakhapatnam', cities: ['Visakhapatnam', 'Gajuwaka', 'Anakapalle'] },
            { name: 'NTR', cities: ['Vijayawada', 'Autonagar'] },
            { name: 'Guntur', cities: ['Guntur', 'Tenali'] },
            { name: 'Tirupati', cities: ['Tirupati', 'Sri City'] },
          ],
        },
      ],
    },
    verificationRequirements: {
      businessRequiredDocs: {
        type: [String],
        default: ['business_registration_certificate', 'owner_identity_proof', 'address_proof'],
      },
      investorRequiredDocs: {
        type: [String],
        default: ['pan_card', 'identity_proof'],
      },
      manualReviewMandatory: { type: Boolean, default: true },
      governmentApiClaimEnabled: { type: Boolean, default: false },
    },
    announcements: {
      type: [
        {
          id: { type: String, required: true },
          title: { type: String, required: true, maxlength: 140 },
          message: { type: String, required: true, maxlength: 1000 },
          audience: { type: String, enum: ['ALL', 'OWNERS', 'INVESTORS', 'CUSTOMERS'], default: 'ALL' },
          active: { type: Boolean, default: true },
          createdAt: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
    notificationTemplates: {
      type: [
        {
          key: { type: String, required: true },
          channel: { type: String, enum: ['EMAIL', 'IN_APP'], required: true },
          subject: { type: String, required: true },
          body: { type: String, required: true },
        },
      ],
      default: [],
    },
    featureFlags: {
      businessOnboarding: { type: Boolean, default: true },
      investorDiscovery: { type: Boolean, default: true },
      aiAnalyst: { type: Boolean, default: true },
      supportTickets: { type: Boolean, default: true },
      customerDirectory: { type: Boolean, default: true },
    },
    publicContent: {
      tagline: {
        type: String,
        default: 'One Platform. Every Local Business. More Opportunities.',
      },
      supportEmail: { type: String, default: 'support@lbi.local' },
      disclaimer: {
        type: String,
        default:
          'LBI provides local business discovery, operational intelligence, and informational disclosures only. No real-money securities trading or brokerage execution is enabled.',
      },
    },
  },
  { timestamps: true, collection: 'platform_configs' },
);

export const PlatformConfigModel: Model<PlatformConfigDoc> =
  (mongoose.models.PlatformConfig as Model<PlatformConfigDoc> | undefined) ??
  mongoose.model<PlatformConfigDoc>('PlatformConfig', platformConfigSchema);

/* ============================================================================
 * REAL MONGODB AGGREGATION SERVICES (DASHBOARD, BI ANALYTICS, ADMIN AI ANALYST)
 * ========================================================================== */

export const ADMIN_AI_MODES = [
  'PLATFORM_SUMMARY',
  'VERIFICATION_WORKLOAD',
  'GROWTH_INSIGHTS',
  'OPPORTUNITY_ACTIVITY',
  'COMPLIANCE_ASSIST',
  'MONTHLY_REPORT',
] as const;

export type AdminAiMode = (typeof ADMIN_AI_MODES)[number];

async function computeAdminDashboard() {
  const [
    userCountsByRole,
    registeredBusinesses,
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
    BusinessModel.countDocuments({ isActive: true }),
    BusinessModel.aggregate<{ _id: string; count: number }>([
      { $match: { isActive: true } },
      { $group: { _id: '$verificationStatus', count: { $sum: 1 } } },
    ]),
    InvestorVerificationModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$kycStatus', count: { $sum: 1 } } },
    ]),
    InvestmentOpportunityModel.countDocuments({ publicationStatus: 'PUBLISHED' }),
    InvestmentOpportunityModel.countDocuments({ publicationStatus: 'PENDING_REVIEW' }),
    InvestorBusinessInterestModel.countDocuments({}),
    SupportTicketModel.countDocuments({
      status: { $in: ['OPEN', 'IN_REVIEW', 'WAITING_FOR_USER'] },
    }),
    ComplianceCaseModel.countDocuments({
      status: { $in: ['OPEN', 'INVESTIGATING', 'ESCALATED'] },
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

  const businessPending = (bvMap.get('draft') ?? 0) + (bvMap.get('submitted') ?? 0);
  const businessUnderReview = bvMap.get('under_review') ?? 0;
  const businessActionRequired = bvMap.get('resubmission_required') ?? 0;
  const verifiedBusinesses = bvMap.get('approved') ?? 0;

  const investorPending = ivMap.get('PENDING') ?? 0;
  const investorUnderReview = ivMap.get('UNDER_REVIEW') ?? 0;
  const investorActionRequired = ivMap.get('ACTION_REQUIRED') ?? 0;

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
      pendingBusinessVerifications: businessPending + businessUnderReview,
      pendingInvestorVerifications: investorPending + investorUnderReview,
      activeOpportunities,
      pendingOpportunityReviews,
      investorEnquiries,
      openSupportTickets,
      openComplianceCases,
    },
    verificationWorkload: {
      businessPending,
      businessUnderReview,
      businessActionRequired,
      investorPending,
      investorUnderReview,
      investorActionRequired,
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
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

async function computePlatformAnalytics() {
  const [
    bizMonthly,
    invMonthly,
    industryDist,
    geoDist,
    bizTurnaround,
    invTurnaround,
    oppActivity,
    invEngagement,
    revAgg,
    expAgg,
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
      { $group: { _id: '$industry', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 15 },
    ]),
    BusinessModel.aggregate<{ _id: { state: string; district: string }; count: number }>([
      {
        $group: {
          _id: { state: '$address.state', district: '$address.district' },
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 20 },
    ]),
    BusinessModel.aggregate<{ count: number; avgMs: number }>([
      {
        $match: {
          'verification.submittedAt': { $exists: true },
          'verification.reviewedAt': { $exists: true },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          avgMs: { $avg: { $subtract: ['$verification.reviewedAt', '$verification.submittedAt'] } },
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
    RevenueRecordModel.aggregate<{ businesses: string[]; totalRupees: number }>([
      { $match: { status: 'posted' } },
      {
        $group: {
          _id: null,
          businesses: { $addToSet: { $toString: '$businessId' } },
          totalRupees: { $sum: { $toDouble: '$amount' } },
        },
      },
    ]),
    ExpenseRecordModel.aggregate<{ businesses: string[]; totalRupees: number }>([
      {
        $group: {
          _id: null,
          businesses: { $addToSet: { $toString: '$businessId' } },
          totalRupees: { $sum: { $toDouble: '$amount' } },
        },
      },
    ]),
  ]);

  const bt = bizTurnaround[0];
  const it = invTurnaround[0];
  const rev = revAgg[0];
  const exp = expAgg[0];
  const bizSet = new Set<string>([...(rev?.businesses ?? []), ...(exp?.businesses ?? [])]);

  return {
    businessRegistrationsOverTime: bizMonthly.map((r) => ({ month: r._id, count: r.count })),
    investorRegistrationsOverTime: invMonthly.map((r) => ({ month: r._id, count: r.count })),
    industryDistribution: industryDist.map((r) => ({ category: r._id || 'Other', count: r.count })),
    geographicDistribution: geoDist.map((r) => ({
      state: r._id.state || 'Unknown',
      district: r._id.district || 'Unknown',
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
      businessesWithFinancials: bizSet.size,
      totalRecordedRevenuePaise: Math.round((rev?.totalRupees ?? 0) * 100),
      totalRecordedExpensePaise: Math.round((exp?.totalRupees ?? 0) * 100),
    },
  };
}

async function runAdminAiAnalyst(mode: AdminAiMode) {
  const [dashboard, analytics] = await Promise.all([
    computeAdminDashboard(),
    computePlatformAnalytics(),
  ]);

  const findings: string[] = [];
  const dataGaps: string[] = [];
  const k = dashboard.kpis;

  findings.push(
    `Platform currently holds ${k.totalUsers} registered users (${k.businessOwners} business owners, ${k.investors} investors, ${k.customers} customers, ${k.adminUsers} admins).`,
  );
  findings.push(
    `Businesses: ${k.registeredBusinesses} active registered, ${k.verifiedBusinesses} verified, ${k.pendingBusinessVerifications} pending verification.`,
  );
  findings.push(
    `Investor KYC queue: ${k.pendingInvestorVerifications} pending/under-review; opportunities: ${k.activeOpportunities} published, ${k.pendingOpportunityReviews} pending review.`,
  );
  findings.push(
    `Governance queues: ${k.openSupportTickets} open support tickets and ${k.openComplianceCases} open compliance cases.`,
  );

  if (analytics.verificationTurnaround.avgBusinessTurnaroundHours !== null) {
    findings.push(
      `Average business verification turnaround (${analytics.verificationTurnaround.reviewedBusinessCount} reviewed): ${analytics.verificationTurnaround.avgBusinessTurnaroundHours} hours.`,
    );
  } else {
    dataGaps.push(
      'Insufficient completed business verifications with submittedAt and reviewedAt timestamps.',
    );
  }

  if (analytics.businessPerformanceDistribution.businessesWithFinancials === 0) {
    dataGaps.push('No posted financial ledger entries exist across platform businesses yet.');
  } else {
    findings.push(
      `Recorded platform financial activity across ${analytics.businessPerformanceDistribution.businessesWithFinancials} business(es): revenue ₹${(
        analytics.businessPerformanceDistribution.totalRecordedRevenuePaise / 100
      ).toLocaleString('en-IN')}, expenses ₹${(
        analytics.businessPerformanceDistribution.totalRecordedExpensePaise / 100
      ).toLocaleString('en-IN')}.`,
    );
  }

  const disclaimer =
    'Advisory administrative analysis only. AI cannot approve, reject, suspend, or verify users, businesses, documents, or opportunities.';

  let aiStatus: 'AVAILABLE' | 'UNAVAILABLE' = 'UNAVAILABLE';
  let provider: string | null = null;
  let model: string | null = null;
  let narrative: string | null = null;

  const activeProvider =
    env.AI_PROVIDER === 'openai' && env.OPENAI_API_KEY
      ? {
          name: 'openai',
          baseUrl: env.OPENAI_BASE_URL,
          apiKey: env.OPENAI_API_KEY,
          model: env.OPENAI_MODEL,
        }
      : env.AI_PROVIDER === 'grok' && env.GROK_API_KEY
        ? {
            name: 'grok',
            baseUrl: env.GROK_BASE_URL,
            apiKey: env.GROK_API_KEY,
            model: env.GROK_MODEL,
          }
        : null;

  if (activeProvider) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), env.AI_REQUEST_TIMEOUT_MS);
      const response = await fetch(`${activeProvider.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeProvider.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: activeProvider.model,
          max_tokens: Math.min(512, env.AI_MAX_OUTPUT_TOKENS),
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                'You are an advisory-only platform governance analyst for Local Business Investor (LBI). Summarize ONLY the aggregate PII-free JSON metrics provided. Never invent numbers or claim autonomous enforcement.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                mode,
                kpis: k,
                verificationWorkload: dashboard.verificationWorkload,
                industryDistribution: analytics.industryDistribution,
                businessPerformanceDistribution: analytics.businessPerformanceDistribution,
              }),
            },
          ],
        }),
      });
      clearTimeout(timeout);
      if (response.ok) {
        const json = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json.choices?.[0]?.message?.content?.trim();
        if (content) {
          aiStatus = 'AVAILABLE';
          provider = activeProvider.name;
          model = activeProvider.model;
          narrative = content;
        }
      }
    } catch {
      // Fall back gracefully to deterministic database analytics without failing the request
    }
  }

  return {
    mode,
    aiStatus,
    provider,
    model,
    advisoryOnly: true as const,
    autonomousActionsPermitted: false as const,
    disclaimer,
    deterministicFindings: findings,
    dataGaps,
    narrative,
    metricsSnapshot: k,
  };
}

/* ============================================================================
 * EXTENDED ADMIN GOVERNANCE ROUTER
 * ========================================================================== */

export function createExtendedAdminRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  // 1. Dashboard (full real DB aggregations + recent activity)
  router.get(
    '/dashboard',
    requirePermissions(PERMISSIONS.ADMIN_DASHBOARD_READ),
    asyncHandler(async (_req, res) => {
      const dashboard = await computeAdminDashboard();
      sendSuccess(res, {
        message: 'Admin governance dashboard fetched',
        data: dashboard,
      });
    }),
  );

  // 2. Business Directory & Verification Queue (canonical BusinessModel)
  router.get(
    '/businesses',
    requirePermissions(PERMISSIONS.ADMIN_BUSINESS_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const filter: Record<string, unknown> = {};

      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const verif =
        typeof req.query.verificationStatus === 'string'
          ? req.query.verificationStatus.trim()
          : '';
      const lifecycle =
        typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

      if (q) {
        const rx = new RegExp(escapeRegex(q), 'i');
        filter.$or = [
          { businessName: rx },
          { industry: rx },
          { 'address.city': rx },
          { 'address.district': rx },
        ];
      }

      if (verif) {
        const upper = verif.toUpperCase();
        if (upper === 'PENDING') {
          filter.verificationStatus = { $in: ['draft', 'submitted'] };
        } else if (upper === 'VERIFIED' || verif === 'approved') {
          filter.verificationStatus = 'approved';
        } else if (upper === 'UNDER_REVIEW' || verif === 'under_review') {
          filter.verificationStatus = 'under_review';
        } else if (upper === 'ACTION_REQUIRED' || verif === 'resubmission_required') {
          filter.verificationStatus = 'resubmission_required';
        } else if (upper === 'REJECTED' || verif === 'rejected') {
          filter.verificationStatus = 'rejected';
        }
      }

      if (lifecycle && ['DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'].includes(lifecycle)) {
        filter.lifecycleStatus = lifecycle;
      }

      const [docs, total] = await Promise.all([
        BusinessModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        BusinessModel.countDocuments(filter),
      ]);

      const businesses = docs.map((b) => ({
        id: b._id.toString(),
        ownerUserId: b.ownerId,
        legalName: b.businessName,
        tradeName: b.businessName,
        categoryName: b.industry || b.category,
        entityType: b.ownershipStructure,
        state: b.address.state,
        district: b.address.district,
        city: b.address.city,
        status: b.lifecycleStatus,
        visibilityTier: b.visibilityTier,
        verificationStatus: toDisplayBusinessVerif(b.verificationStatus),
        canonicalVerificationStatus: b.verificationStatus,
        isActive: b.isActive,
        createdAt: b.createdAt.toISOString(),
      }));

      const totalPages = Math.max(1, Math.ceil(total / limit));
      sendSuccess(res, {
        message: 'Businesses fetched for administrative governance',
        data: { businesses, pagination: { total, page, limit, totalPages } },
      });
    }),
  );

  // 3. Business Approval, Rejection & Info Request (canonical BusinessModel)
  router.post(
    '/businesses/:businessId/verification/review',
    requirePermissions(PERMISSIONS.ADMIN_BUSINESS_VERIFY),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const body = z
        .object({
          decision: z.enum([
            'UNDER_REVIEW',
            'ACTION_REQUIRED',
            'VERIFIED',
            'REJECTED',
            'under_review',
            'resubmission_required',
            'approved',
            'rejected',
          ]),
          reason: z.string().trim().min(5).max(500),
          visibilityTier: z.enum(['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC']).optional(),
        })
        .parse(req.body);

      const biz = await BusinessModel.findById(businessId);
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const prevVerif = biz.verificationStatus;
      const prevTier = biz.visibilityTier;
      const nextCanonical = toCanonicalBusinessVerif(body.decision);

      biz.verificationStatus = nextCanonical;
      biz.verification.reviewedAt = new Date();
      biz.verification.reviewedBy = req.auth!.userId;
      if (nextCanonical === 'approved') {
        biz.lifecycleStatus = 'ACTIVE';
        biz.visibilityTier = body.visibilityTier ?? 'INVESTOR_DISCLOSED';
        biz.investorDisclosure.profileDiscoverable = biz.visibilityTier !== 'OWNER_PRIVATE';
        biz.verification.rejectionReason = undefined;
      } else if (nextCanonical === 'rejected') {
        biz.visibilityTier = 'OWNER_PRIVATE';
        biz.investorDisclosure.profileDiscoverable = false;
        biz.verification.rejectionReason = body.reason;
      } else if (nextCanonical === 'resubmission_required') {
        biz.verification.resubmissionNotes = body.reason;
      }

      await biz.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'BUSINESS_VERIFICATION_REVIEWED',
        targetType: 'Business',
        targetId: biz._id.toString(),
        reason: body.reason,
        beforeState: { verificationStatus: prevVerif, visibilityTier: prevTier },
        afterState: {
          verificationStatus: biz.verificationStatus,
          visibilityTier: biz.visibilityTier,
        },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Business verification decision recorded',
        data: {
          businessId: biz._id.toString(),
          verificationStatus: toDisplayBusinessVerif(biz.verificationStatus),
          canonicalVerificationStatus: biz.verificationStatus,
          visibilityTier: biz.visibilityTier,
        },
      });
    }),
  );

  // 4. Business Suspension & Reactivation & Disclosure Control
  router.post(
    '/businesses/:businessId/suspend',
    requirePermissions(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(req.body);

      const biz = await BusinessModel.findById(businessId);
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const prevState = { lifecycleStatus: biz.lifecycleStatus, isActive: biz.isActive };
      biz.lifecycleStatus = 'SUSPENDED';
      biz.isActive = false;
      biz.visibilityTier = 'OWNER_PRIVATE';
      biz.investorDisclosure.profileDiscoverable = false;
      await biz.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'BUSINESS_SUSPENDED',
        targetType: 'Business',
        targetId: biz._id.toString(),
        reason,
        beforeState: prevState,
        afterState: { lifecycleStatus: 'SUSPENDED', isActive: false },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Business suspended',
        data: { businessId: biz._id.toString(), status: biz.lifecycleStatus },
      });
    }),
  );

  router.post(
    '/businesses/:businessId/reactivate',
    requirePermissions(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(req.body);

      const biz = await BusinessModel.findById(businessId);
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const prevState = { lifecycleStatus: biz.lifecycleStatus, isActive: biz.isActive };
      biz.lifecycleStatus = 'ACTIVE';
      biz.isActive = true;
      await biz.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'BUSINESS_REACTIVATED',
        targetType: 'Business',
        targetId: biz._id.toString(),
        reason,
        beforeState: prevState,
        afterState: { lifecycleStatus: 'ACTIVE', isActive: true },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Business reactivated',
        data: { businessId: biz._id.toString(), status: biz.lifecycleStatus },
      });
    }),
  );

  router.patch(
    '/businesses/:businessId/disclosure',
    requirePermissions(PERMISSIONS.ADMIN_BUSINESS_MANAGE),
    asyncHandler(async (req, res) => {
      const businessId = assertObjectId(req.params.businessId, 'businessId');
      const body = z
        .object({
          visibilityTier: z.enum(['OWNER_PRIVATE', 'INVESTOR_DISCLOSED', 'PUBLIC']),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      const biz = await BusinessModel.findById(businessId);
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
      if (body.visibilityTier !== 'OWNER_PRIVATE' && biz.verificationStatus !== 'approved') {
        throw new ConflictError(
          'Only verified businesses may be promoted to INVESTOR_DISCLOSED or PUBLIC',
          'BUSINESS_NOT_VERIFIED',
        );
      }

      const prevTier = biz.visibilityTier;
      biz.visibilityTier = body.visibilityTier;
      biz.investorDisclosure.profileDiscoverable = body.visibilityTier !== 'OWNER_PRIVATE';
      await biz.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'BUSINESS_DISCLOSURE_UPDATED',
        targetType: 'Business',
        targetId: biz._id.toString(),
        reason: body.reason,
        beforeState: { visibilityTier: prevTier },
        afterState: { visibilityTier: biz.visibilityTier },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Business disclosure tier updated',
        data: { businessId: biz._id.toString(), visibilityTier: biz.visibilityTier },
      });
    }),
  );

  // 5. Investor Directory, KYC Verification & Compliance Flags
  router.get(
    '/investors',
    requirePermissions(PERMISSIONS.ADMIN_INVESTOR_READ),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const allowedKycStatuses = [
        'NOT_STARTED',
        'PENDING',
        'UNDER_REVIEW',
        'ACTION_REQUIRED',
        'VERIFIED',
        'REJECTED',
      ] as const;
      type KycStatus = (typeof allowedKycStatuses)[number];
      const rawKyc =
        typeof req.query.kycStatus === 'string' ? req.query.kycStatus.trim().toUpperCase() : '';
      const kycStatusFilter = (allowedKycStatuses as readonly string[]).includes(rawKyc)
        ? (rawKyc as KycStatus)
        : null;

      let userIdsFilter: Types.ObjectId[] | null = null;
      if (kycStatusFilter) {
        const matchingVerifs = await InvestorVerificationModel.find({
          kycStatus: kycStatusFilter,
        })
          .select('investorUserId')
          .lean();
        userIdsFilter = matchingVerifs.map((v) => v.investorUserId);
      }

      const userQuery: Record<string, unknown> = { role: 'INVESTOR' };
      if (userIdsFilter) {
        userQuery._id = { $in: userIdsFilter };
      }

      const [users, total] = await Promise.all([
        UserModel.find(userQuery).sort({ createdAt: -1 }).skip(skip).limit(limit),
        UserModel.countDocuments(userQuery),
      ]);

      const ids = users.map((u) => u._id);
      const [profiles, verifications] = await Promise.all([
        InvestorProfileModel.find({ investorUserId: { $in: ids } }).lean(),
        InvestorVerificationModel.find({ investorUserId: { $in: ids } }).lean(),
      ]);

      const profileMap = new Map(profiles.map((p) => [p.investorUserId.toString(), p]));
      const verifMap = new Map(verifications.map((v) => [v.investorUserId.toString(), v]));

      const investors = users.map((u) => {
        const uid = u._id.toString();
        const prof = profileMap.get(uid);
        const ver = verifMap.get(uid);
        return {
          user: toSafeUserView(u),
          displayName: prof?.displayName ?? u.fullName,
          investorType: prof?.investorType ?? 'INDIVIDUAL',
          kycStatus: ver?.kycStatus ?? 'NOT_STARTED',
          panMasked: ver?.panMasked ?? null,
          complianceFlagCount: ver?.complianceFlags?.length ?? 0,
          reviewedAt: ver?.reviewedAt ? ver.reviewedAt.toISOString() : null,
        };
      });

      const totalPages = Math.max(1, Math.ceil(total / limit));
      sendSuccess(res, {
        message: 'Investor directory fetched',
        data: { investors, pagination: { total, page, limit, totalPages } },
      });
    }),
  );

  router.post(
    '/investors/:userId/verification/review',
    requirePermissions(PERMISSIONS.ADMIN_INVESTOR_KYC_REVIEW),
    asyncHandler(async (req, res) => {
      const userId = assertObjectId(req.params.userId, 'userId');
      const body = z
        .object({
          decision: z.enum(['UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED']),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      const user = await UserModel.findOne({ _id: userId, role: 'INVESTOR' });
      if (!user) throw new NotFoundError('Investor not found', 'INVESTOR_NOT_FOUND');

      const kyc = await InvestorVerificationModel.findOneAndUpdate(
        { investorUserId: user._id },
        {
          $set: {
            kycStatus: body.decision,
            reviewerUserId: req.auth!.userId,
            decisionReason: body.reason,
            reviewedAt: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      await InvestorProfileModel.updateOne(
        { investorUserId: user._id },
        {
          $set: {
            kycStatus:
              body.decision === 'VERIFIED'
                ? 'VERIFIED'
                : body.decision === 'REJECTED'
                  ? 'REJECTED'
                  : 'PENDING',
          },
        },
      );

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'INVESTOR_KYC_REVIEWED',
        targetType: 'InvestorVerification',
        targetId: user._id.toString(),
        reason: body.reason,
        afterState: { kycStatus: kyc.kycStatus },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Investor KYC reviewed',
        data: { investorUserId: user._id.toString(), kycStatus: kyc.kycStatus },
      });
    }),
  );

  router.post(
    '/investors/:userId/compliance-flags',
    requirePermissions(PERMISSIONS.ADMIN_INVESTOR_COMPLIANCE),
    asyncHandler(async (req, res) => {
      const userId = assertObjectId(req.params.userId, 'userId');
      const body = z
        .object({
          flagType: z.string().trim().min(2).max(80),
          severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
          note: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      const user = await UserModel.findOne({ _id: userId, role: 'INVESTOR' });
      if (!user) throw new NotFoundError('Investor not found', 'INVESTOR_NOT_FOUND');

      const verif = await InvestorVerificationModel.findOneAndUpdate(
        { investorUserId: user._id },
        {
          $push: {
            complianceFlags: {
              flagType: body.flagType,
              severity: body.severity,
              note: body.note,
              flaggedByUserId: req.auth!.userId,
              createdAt: new Date(),
            },
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'INVESTOR_COMPLIANCE_FLAG_ADDED',
        targetType: 'InvestorVerification',
        targetId: user._id.toString(),
        reason: `${body.flagType} (${body.severity}): ${body.note}`,
        afterState: { complianceFlagCount: verif.complianceFlags.length },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Investor compliance flag recorded',
        data: {
          investorUserId: user._id.toString(),
          complianceFlagCount: verif.complianceFlags.length,
        },
      });
    }),
  );

  // 6. Investment Opportunity Governance (Informational Disclosure Only — No Brokerage)
  router.get(
    '/opportunities',
    requirePermissions(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    asyncHandler(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
      const filter: Record<string, unknown> = {};
      if (status && (OPPORTUNITY_PUBLICATION_STATUSES as readonly string[]).includes(status)) {
        filter.publicationStatus = status;
      }
      const opportunities = await InvestmentOpportunityModel.find(filter)
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean();

      sendSuccess(res, {
        message: 'Investment opportunities fetched for governance',
        data: { opportunities },
      });
    }),
  );

  router.post(
    '/opportunities',
    requirePermissions(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          businessId: z.string().regex(OBJECT_ID_REGEX),
          title: z.string().trim().min(4).max(180),
          summary: z.string().trim().min(10).max(2000),
          targetAmountPaise: z.number().int().nonnegative(),
          fundingPurpose: z.string().trim().min(4).max(300),
          businessStage: z.enum(['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION']).default('ESTABLISHED'),
          proposedTerms: z.string().trim().max(1500).optional(),
        })
        .parse(req.body);

      const biz = await BusinessModel.findById(body.businessId).lean();
      if (!biz) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

      const opportunity = await InvestmentOpportunityModel.create({
        ...body,
        createdByUserId: req.auth!.userId,
        disclosureEligible: biz.verificationStatus === 'approved',
        publicationStatus: 'PENDING_REVIEW',
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Investment opportunity queued for governance review',
        data: { opportunity },
      });
    }),
  );

  router.post(
    '/opportunities/:opportunityId/review',
    requirePermissions(PERMISSIONS.ADMIN_OPPORTUNITY_REVIEW),
    asyncHandler(async (req, res) => {
      const opportunityId = assertObjectId(req.params.opportunityId, 'opportunityId');
      const body = z
        .object({
          decision: z.enum(['PUBLISHED', 'REJECTED', 'CORRECTION_REQUIRED', 'UNPUBLISHED']),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      const opp = await InvestmentOpportunityModel.findById(opportunityId);
      if (!opp) throw new NotFoundError('Opportunity not found', 'OPPORTUNITY_NOT_FOUND');

      const biz = await BusinessModel.findById(opp.businessId).lean();
      const eligible = Boolean(biz && biz.isActive && biz.verificationStatus === 'approved');
      opp.disclosureEligible = eligible;

      if (body.decision === 'PUBLISHED' && !eligible) {
        throw new ConflictError(
          'Cannot publish opportunity until the underlying business is verified and active',
          'OPPORTUNITY_DISCLOSURE_INELIGIBLE',
        );
      }

      const prevStatus = opp.publicationStatus;
      opp.publicationStatus = body.decision;
      opp.reviewReason = body.reason;
      opp.approvalHistory.push({
        decision: body.decision,
        reason: body.reason,
        adminUserId: req.auth!.userId as unknown as Types.ObjectId,
        adminRole: req.auth!.role,
        timestamp: new Date(),
      });
      await opp.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'OPPORTUNITY_REVIEWED',
        targetType: 'InvestmentOpportunity',
        targetId: opp._id.toString(),
        reason: body.reason,
        beforeState: { publicationStatus: prevStatus },
        afterState: { publicationStatus: opp.publicationStatus },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Investment opportunity review recorded',
        data: { opportunity: opp },
      });
    }),
  );

  // 7. Business Document Verification & Audited Access (canonical BusinessDocumentRecordModel)
  router.get(
    '/documents',
    requirePermissions(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    asyncHandler(async (_req, res) => {
      const [docs, activeVersions, templates] = await Promise.all([
        BusinessDocumentRecordModel.find({ isActive: true }).sort({ createdAt: -1 }).limit(100).lean(),
        AgreementVersionModel.find({ isActive: true }).sort({ effectiveDate: -1 }).limit(50).lean(),
        AgreementTemplateModel.find({}).lean(),
      ]);

      const tplMap = new Map(templates.map((t) => [t._id.toString(), t.title]));

      const businessDocuments = docs.map((d) => ({
        _id: d._id.toString(),
        businessId: d.businessId.toString(),
        documentType: d.documentType,
        fileName: d.fileMetadata.originalFileName,
        accessLevel: d.investorDisclosure?.approved ? 'INVESTOR_DISCLOSED' : 'OWNER_PRIVATE',
        status: d.verificationStatus.toUpperCase(),
        reviewerComment: d.verification?.remarks,
        createdAt: d.createdAt.toISOString(),
      }));

      const agreements = activeVersions.map((v) => ({
        id: v._id.toString(),
        templateTitle: tplMap.get(v.templateId.toString()) ?? v.category,
        version: v.versionNumber,
        isActive: v.isActive,
      }));

      sendSuccess(res, {
        message: 'Governance documents fetched',
        data: { businessDocuments, agreements },
      });
    }),
  );

  router.post(
    '/documents/business/:documentId/review',
    requirePermissions(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    asyncHandler(async (req, res) => {
      const documentId = assertObjectId(req.params.documentId, 'documentId');
      const body = z
        .object({
          status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']),
          comment: z.string().trim().min(3).max(500),
        })
        .parse(req.body);

      const doc = await BusinessDocumentRecordModel.findById(documentId);
      if (!doc) throw new NotFoundError('Business document not found', 'DOCUMENT_NOT_FOUND');

      const prevStatus = doc.verificationStatus;
      const nextCanonical =
        body.status === 'APPROVED'
          ? 'approved'
          : body.status === 'REJECTED'
            ? 'rejected'
            : 'under_review';

      doc.verificationStatus = nextCanonical;
      if (!doc.verification) doc.verification = {};
      doc.verification.reviewedBy = req.auth!.userId;
      doc.verification.reviewedAt = new Date();
      doc.verification.remarks = body.comment;
      if (!doc.investorDisclosure) doc.investorDisclosure = { approved: false };
      if (
        nextCanonical === 'approved' &&
        INVESTOR_DISCLOSABLE_DOCUMENT_TYPES.includes(doc.documentType)
      ) {
        doc.investorDisclosure.approved = true;
        doc.investorDisclosure.approvedAt = new Date();
        doc.investorDisclosure.approvedBy = req.auth!.userId;
      } else if (nextCanonical === 'rejected') {
        doc.investorDisclosure.approved = false;
      }
      await doc.save();

      await Promise.all([
        DocumentReviewAuditModel.create({
          documentScope: 'BUSINESS_DOCUMENT',
          documentId: doc._id.toString(),
          businessId: doc.businessId,
          action: 'REVIEWED',
          reviewerUserId: req.auth!.userId,
          reviewerRole: req.auth!.role,
          comment: body.comment,
        }),
        AdminActionLogModel.create({
          adminUserId: req.auth!.userId,
          adminRole: req.auth!.role,
          action: 'BUSINESS_DOCUMENT_REVIEWED',
          targetType: 'BusinessDocument',
          targetId: doc._id.toString(),
          reason: body.comment,
          beforeState: { verificationStatus: prevStatus },
          afterState: { verificationStatus: doc.verificationStatus },
          ipAddress: req.ip,
          requestId: req.requestId,
        }),
      ]);

      sendSuccess(res, {
        message: 'Business document review recorded',
        data: {
          documentId: doc._id.toString(),
          status: doc.verificationStatus.toUpperCase(),
          canonicalStatus: doc.verificationStatus,
          auditLogged: true,
        },
      });
    }),
  );

  router.get(
    '/documents/business/:documentId/download',
    requirePermissions(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    asyncHandler(async (req, res) => {
      const documentId = assertObjectId(req.params.documentId, 'documentId');
      const doc = await BusinessDocumentRecordModel.findById(documentId).lean();
      if (!doc) throw new NotFoundError('Business document not found', 'DOCUMENT_NOT_FOUND');

      await DocumentReviewAuditModel.create({
        documentScope: 'BUSINESS_DOCUMENT',
        documentId: doc._id.toString(),
        businessId: doc.businessId,
        action: 'DOWNLOADED',
        reviewerUserId: req.auth!.userId,
        reviewerRole: req.auth!.role,
      });

      sendSuccess(res, {
        message: 'Authorized document download audited',
        data: {
          documentId: doc._id.toString(),
          fileName: doc.fileMetadata.originalFileName,
          mimeType: doc.fileMetadata.mimeType,
          sha256Checksum: doc.fileMetadata.sha256Checksum,
          authorizedStorageReference: doc.fileMetadata.storageKey,
          auditLogged: true,
        },
      });
    }),
  );

  router.post(
    '/documents/business/:documentId/audit-access',
    requirePermissions(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    asyncHandler(async (req, res) => {
      const documentId = assertObjectId(req.params.documentId, 'documentId');
      const doc = await BusinessDocumentRecordModel.findById(documentId).lean();
      if (!doc) throw new NotFoundError('Business document not found', 'DOCUMENT_NOT_FOUND');

      await DocumentReviewAuditModel.create({
        documentScope: 'BUSINESS_DOCUMENT',
        documentId: doc._id.toString(),
        businessId: doc.businessId,
        action: 'VIEWED',
        reviewerUserId: req.auth!.userId,
        reviewerRole: req.auth!.role,
      });

      sendSuccess(res, {
        message: 'Document access audited',
        data: {
          documentId: doc._id.toString(),
          documentType: doc.documentType,
          auditLogged: true,
        },
      });
    }),
  );

  // 8. Compliance Workspace & Immutable Audit Stream
  router.get(
    '/compliance/cases',
    requirePermissions(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    asyncHandler(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
      const filter: Record<string, unknown> = {};
      if (status && (COMPLIANCE_CASE_STATUSES as readonly string[]).includes(status)) {
        filter.status = status;
      }
      const cases = await ComplianceCaseModel.find(filter).sort({ createdAt: -1 }).limit(100).lean();
      sendSuccess(res, { message: 'Compliance cases fetched', data: { cases } });
    }),
  );

  router.post(
    '/compliance/cases',
    requirePermissions(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          caseType: z.string().trim().min(3).max(80),
          severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
          targetUserId: z.string().regex(OBJECT_ID_REGEX).optional(),
          businessId: z.string().regex(OBJECT_ID_REGEX).optional(),
          title: z.string().trim().min(4).max(180),
          description: z.string().trim().min(5).max(2500),
        })
        .parse(req.body);

      const caseCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const c = await ComplianceCaseModel.create({
        caseCode,
        ...body,
        createdByUserId: req.auth!.userId,
      });

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'COMPLIANCE_CASE_CREATED',
        targetType: 'ComplianceCase',
        targetId: c._id.toString(),
        reason: `${c.caseCode}: ${c.title}`,
        afterState: { severity: c.severity, status: c.status },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Compliance case created',
        data: { complianceCase: c },
      });
    }),
  );

  router.patch(
    '/compliance/cases/:caseId',
    requirePermissions(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    asyncHandler(async (req, res) => {
      const caseId = assertObjectId(req.params.caseId, 'caseId');
      const body = z
        .object({
          status: z.enum(COMPLIANCE_CASE_STATUSES),
          note: z.string().trim().min(3).max(500),
          assignedAdminUserId: z.string().regex(OBJECT_ID_REGEX).optional(),
        })
        .parse(req.body);

      const c = await ComplianceCaseModel.findById(caseId);
      if (!c) throw new NotFoundError('Compliance case not found', 'COMPLIANCE_CASE_NOT_FOUND');

      const prevStatus = c.status;
      c.status = body.status;
      if (body.assignedAdminUserId) {
        c.assignedAdminUserId = body.assignedAdminUserId as unknown as Types.ObjectId;
      }
      c.notes.push({
        actorUserId: req.auth!.userId as unknown as Types.ObjectId,
        actorRole: req.auth!.role,
        note: body.note,
        status: body.status,
        timestamp: new Date(),
      });
      await c.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'COMPLIANCE_CASE_UPDATED',
        targetType: 'ComplianceCase',
        targetId: c._id.toString(),
        reason: body.note,
        beforeState: { status: prevStatus },
        afterState: { status: c.status },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, { message: 'Compliance case updated', data: { complianceCase: c } });
    }),
  );

  router.get(
    '/compliance/audit-stream',
    requirePermissions(PERMISSIONS.ADMIN_AUDIT_READ),
    asyncHandler(async (req, res) => {
      const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      const targetType =
        typeof req.query.targetType === 'string' ? req.query.targetType.trim() : '';

      const actionQuery: Record<string, unknown> = {};
      if (actionFilter) {
        actionQuery.action = new RegExp(escapeRegex(actionFilter), 'i');
      }
      if (targetType) {
        actionQuery.targetType = targetType;
      }

      const [adminActions, documentAccesses, securityEvents] = await Promise.all([
        AdminActionLogModel.find(actionQuery).sort({ createdAt: -1 }).limit(100).lean(),
        DocumentReviewAuditModel.find({}).sort({ createdAt: -1 }).limit(100).lean(),
        SecurityEventModel.find({}).sort({ createdAt: -1 }).limit(50).lean(),
      ]);

      sendSuccess(res, {
        message: 'Immutable audit stream fetched',
        data: {
          adminActions,
          documentAccesses,
          securityEvents,
          immutableNotice:
            'Audit logs are append-only and cannot be modified or deleted via administrative APIs.',
        },
      });
    }),
  );

  // 9. Support Tickets Governance
  router.get(
    '/support/tickets',
    requirePermissions(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
      const filter: Record<string, unknown> = {};
      if (status && (SUPPORT_TICKET_STATUSES as readonly string[]).includes(status)) {
        filter.status = status;
      }

      const [tickets, total] = await Promise.all([
        SupportTicketModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
        SupportTicketModel.countDocuments(filter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      sendSuccess(res, {
        message: 'Support queue fetched',
        data: { tickets, pagination: { total, page, limit, totalPages } },
      });
    }),
  );

  router.post(
    '/support/tickets/:ticketId/responses',
    requirePermissions(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    asyncHandler(async (req, res) => {
      const ticketId = assertObjectId(req.params.ticketId, 'ticketId');
      const body = z
        .object({
          visibility: z.enum(['USER_VISIBLE', 'INTERNAL_NOTE']),
          message: z.string().trim().min(1).max(2000),
        })
        .parse(req.body);
      const ticket = await SupportTicketModel.findById(ticketId);
      if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');

      ticket.responses.push({
        authorUserId: req.auth!.userId as unknown as Types.ObjectId,
        authorRole: req.auth!.role,
        visibility: body.visibility,
        message: body.message,
        createdAt: new Date(),
      });
      await ticket.save();
      sendSuccess(res, { statusCode: 201, message: 'Admin response added', data: { ticket } });
    }),
  );

  router.patch(
    '/support/tickets/:ticketId',
    requirePermissions(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    asyncHandler(async (req, res) => {
      const ticketId = assertObjectId(req.params.ticketId, 'ticketId');
      const body = z
        .object({
          status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
          priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
          note: z.string().trim().min(3).max(500),
        })
        .parse(req.body);
      const ticket = await SupportTicketModel.findById(ticketId);
      if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
      if (body.status) ticket.status = body.status;
      if (body.priority) ticket.priority = body.priority;
      ticket.resolutionHistory.push({
        status: ticket.status,
        actorUserId: req.auth!.userId as unknown as Types.ObjectId,
        actorRole: req.auth!.role,
        note: body.note,
        timestamp: new Date(),
      });
      await ticket.save();
      sendSuccess(res, { message: 'Support ticket updated', data: { ticket } });
    }),
  );

  // 10. Platform Business Intelligence Analytics (Real MongoDB Aggregations)
  router.get(
    '/analytics',
    requirePermissions(PERMISSIONS.ADMIN_ANALYTICS_READ),
    asyncHandler(async (_req, res) => {
      const analytics = await computePlatformAnalytics();
      sendSuccess(res, { message: 'Platform analytics computed', data: analytics });
    }),
  );

  // 11. Admin AI Governance Analyst (Advisory Only — PII-Free)
  router.post(
    '/ai-analyst',
    requirePermissions(PERMISSIONS.ADMIN_AI_ANALYST_USE),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          mode: z.enum(ADMIN_AI_MODES).default('PLATFORM_SUMMARY'),
        })
        .parse(req.body ?? {});
      const report = await runAdminAiAnalyst(body.mode);
      sendSuccess(res, { message: 'Admin advisory analysis generated', data: report });
    }),
  );

  // 12. Platform Configuration (Non-Secret Governance Settings)
  router.get(
    '/config',
    requirePermissions(PERMISSIONS.ADMIN_DASHBOARD_READ),
    asyncHandler(async (_req, res) => {
      let cfg = await PlatformConfigModel.findOne({ configKey: 'GLOBAL' });
      if (!cfg) cfg = await PlatformConfigModel.create({ configKey: 'GLOBAL' });
      sendSuccess(res, { message: 'Platform configuration fetched', data: { config: cfg } });
    }),
  );

  router.patch(
    '/config',
    requirePermissions(PERMISSIONS.ADMIN_CONFIG_MANAGE),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          industries: z.array(z.string().trim().min(2).max(100)).max(100).optional(),
          announcement: z
            .object({
              title: z.string().trim().min(3).max(140),
              message: z.string().trim().min(5).max(1000),
              audience: z.enum(['ALL', 'OWNERS', 'INVESTORS', 'CUSTOMERS']).default('ALL'),
              active: z.boolean().default(true),
            })
            .optional(),
          featureFlags: z
            .object({
              businessOnboarding: z.boolean().optional(),
              investorDiscovery: z.boolean().optional(),
              aiAnalyst: z.boolean().optional(),
              supportTickets: z.boolean().optional(),
              customerDirectory: z.boolean().optional(),
            })
            .optional(),
          publicContent: z
            .object({
              tagline: z.string().trim().min(5).max(200).optional(),
              supportEmail: z.string().trim().email().max(120).optional(),
              disclaimer: z.string().trim().min(10).max(600).optional(),
            })
            .optional(),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      let cfg = await PlatformConfigModel.findOne({ configKey: 'GLOBAL' });
      if (!cfg) cfg = await PlatformConfigModel.create({ configKey: 'GLOBAL' });

      if (body.industries) cfg.industries = body.industries;
      if (body.announcement) {
        cfg.announcements.unshift({
          id: crypto.randomUUID(),
          ...body.announcement,
          createdAt: new Date(),
        });
      }
      if (body.featureFlags) {
        cfg.featureFlags = { ...cfg.featureFlags, ...body.featureFlags };
      }
      if (body.publicContent) {
        cfg.publicContent = { ...cfg.publicContent, ...body.publicContent };
      }
      await cfg.save();

      await AdminActionLogModel.create({
        adminUserId: req.auth!.userId,
        adminRole: req.auth!.role,
        action: 'PLATFORM_CONFIG_UPDATED',
        targetType: 'PlatformConfig',
        targetId: cfg._id.toString(),
        reason: body.reason,
        afterState: {
          industriesCount: cfg.industries.length,
          announcementsCount: cfg.announcements.length,
          featureFlags: cfg.featureFlags,
        },
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, { message: 'Platform configuration updated', data: { config: cfg } });
    }),
  );

  return router;
}
