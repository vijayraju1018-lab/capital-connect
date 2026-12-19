import mongoose, { Schema, type Document, type Types } from 'mongoose';

// 1. InvestmentOpportunityGovernance (Non-binding disclosure & publication governance only)
export const OPPORTUNITY_PUBLICATION_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'CORRECTION_REQUIRED',
  'REJECTED',
  'UNPUBLISHED',
] as const;

export type OpportunityPublicationStatus = (typeof OPPORTUNITY_PUBLICATION_STATUSES)[number];

export interface InvestmentOpportunityGovernanceDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  title: string;
  summary: string;
  targetAmountPaise: number;
  fundingPurpose: string;
  businessStage: 'EARLY' | 'GROWTH' | 'ESTABLISHED' | 'EXPANSION';
  proposedTerms?: string;
  publicationStatus: OpportunityPublicationStatus;
  disclosureEligible: boolean;
  reportCount: number;
  reports: Array<{
    _id?: Types.ObjectId;
    reportedByUserId: Types.ObjectId;
    reason: string;
    status: 'OPEN' | 'REVIEWED' | 'DISMISSED';
    reviewedByUserId?: Types.ObjectId;
    resolutionNote?: string;
    createdAt: Date;
  }>;
  reviewedByUserId?: Types.ObjectId;
  reviewReason?: string;
  reviewedAt?: Date;
  approvalHistory: Array<{
    status: OpportunityPublicationStatus;
    actorUserId: Types.ObjectId;
    actorRole: string;
    reason: string;
    timestamp: Date;
  }>;
  isNonBindingDisclosureOnly: true;
  createdAt: Date;
  updatedAt: Date;
}

const investmentOpportunitySchema = new Schema<InvestmentOpportunityGovernanceDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 4, maxlength: 180 },
    summary: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    targetAmountPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => Number.isSafeInteger(v) && v >= 0,
        message: 'targetAmountPaise must be a non-negative safe integer',
      },
    },
    fundingPurpose: { type: String, required: true, trim: true, maxlength: 300 },
    businessStage: {
      type: String,
      enum: ['EARLY', 'GROWTH', 'ESTABLISHED', 'EXPANSION'],
      required: true,
      default: 'ESTABLISHED',
    },
    proposedTerms: { type: String, trim: true, maxlength: 1500 },
    publicationStatus: {
      type: String,
      enum: OPPORTUNITY_PUBLICATION_STATUSES,
      required: true,
      default: 'PENDING_REVIEW',
    },
    disclosureEligible: { type: Boolean, required: true, default: false },
    reportCount: { type: Number, required: true, default: 0, min: 0 },
    reports: {
      type: [
        {
          reportedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          reason: { type: String, required: true, trim: true, maxlength: 500 },
          status: {
            type: String,
            enum: ['OPEN', 'REVIEWED', 'DISMISSED'],
            required: true,
            default: 'OPEN',
          },
          reviewedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
          resolutionNote: { type: String, trim: true, maxlength: 500 },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    reviewedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewReason: { type: String, trim: true, maxlength: 500 },
    reviewedAt: { type: Date },
    approvalHistory: {
      type: [
        {
          status: { type: String, enum: OPPORTUNITY_PUBLICATION_STATUSES, required: true },
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          actorRole: { type: String, required: true, maxlength: 40 },
          reason: { type: String, required: true, trim: true, maxlength: 500 },
          timestamp: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    isNonBindingDisclosureOnly: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'investment_opportunities' },
);

investmentOpportunitySchema.index({ publicationStatus: 1, updatedAt: -1 });
investmentOpportunitySchema.index({ reportCount: -1, updatedAt: -1 });

export const InvestmentOpportunityModel =
  (mongoose.models.InvestmentOpportunity as
    mongoose.Model<InvestmentOpportunityGovernanceDoc> | undefined) ??
  mongoose.model<InvestmentOpportunityGovernanceDoc>(
    'InvestmentOpportunity',
    investmentOpportunitySchema,
  );

// 2. DocumentReviewAudit (Immutable log of authorized document reviews and downloads)
export interface DocumentReviewAuditDoc extends Document {
  _id: Types.ObjectId;
  documentScope: 'BUSINESS_DOCUMENT' | 'INVESTOR_KYC' | 'AGREEMENT';
  documentId: string;
  businessId?: Types.ObjectId;
  targetUserId?: Types.ObjectId;
  action: 'VIEWED' | 'DOWNLOADED' | 'REVIEWED';
  previousStatus?: string;
  newStatus?: string;
  reviewerUserId: Types.ObjectId;
  reviewerRole: string;
  comment?: string;
  ipAddress?: string;
  requestId?: string;
  createdAt: Date;
}

const documentReviewAuditSchema = new Schema<DocumentReviewAuditDoc>(
  {
    documentScope: {
      type: String,
      enum: ['BUSINESS_DOCUMENT', 'INVESTOR_KYC', 'AGREEMENT'],
      required: true,
    },
    documentId: { type: String, required: true, trim: true, maxlength: 120 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    targetUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, enum: ['VIEWED', 'DOWNLOADED', 'REVIEWED'], required: true },
    previousStatus: { type: String, maxlength: 40 },
    newStatus: { type: String, maxlength: 40 },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reviewerRole: { type: String, required: true, maxlength: 40 },
    comment: { type: String, trim: true, maxlength: 500 },
    ipAddress: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 128 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'document_review_audits' },
);

documentReviewAuditSchema.index({ documentId: 1, createdAt: -1 });
documentReviewAuditSchema.index({ reviewerUserId: 1, createdAt: -1 });
documentReviewAuditSchema.index({ businessId: 1, createdAt: -1 });

export const DocumentReviewAuditModel =
  (mongoose.models.DocumentReviewAudit as mongoose.Model<DocumentReviewAuditDoc> | undefined) ??
  mongoose.model<DocumentReviewAuditDoc>('DocumentReviewAudit', documentReviewAuditSchema);

// 3. ComplianceCase (Suspicious activity flags, policy violations, and review cases)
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
  caseType: (typeof COMPLIANCE_CASE_TYPES)[number];
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: (typeof COMPLIANCE_CASE_STATUSES)[number];
  targetUserId?: Types.ObjectId;
  businessId?: Types.ObjectId;
  title: string;
  description: string;
  createdByUserId: Types.ObjectId;
  assignedAdminUserId?: Types.ObjectId;
  resolutionNote?: string;
  resolvedAt?: Date;
  history: Array<{
    status: (typeof COMPLIANCE_CASE_STATUSES)[number];
    actorUserId: Types.ObjectId;
    actorRole: string;
    note: string;
    timestamp: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const complianceCaseSchema = new Schema<ComplianceCaseDoc>(
  {
    caseCode: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    caseType: { type: String, enum: COMPLIANCE_CASE_TYPES, required: true },
    severity: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      required: true,
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: COMPLIANCE_CASE_STATUSES,
      required: true,
      default: 'OPEN',
    },
    targetUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business' },
    title: { type: String, required: true, trim: true, minlength: 4, maxlength: 180 },
    description: { type: String, required: true, trim: true, minlength: 5, maxlength: 2500 },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAdminUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: { type: String, trim: true, maxlength: 1000 },
    resolvedAt: { type: Date },
    history: {
      type: [
        {
          status: { type: String, enum: COMPLIANCE_CASE_STATUSES, required: true },
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          actorRole: { type: String, required: true, maxlength: 40 },
          note: { type: String, required: true, trim: true, maxlength: 500 },
          timestamp: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
  },
  { timestamps: true, collection: 'compliance_cases' },
);

complianceCaseSchema.index({ status: 1, severity: 1, createdAt: -1 });
complianceCaseSchema.index({ targetUserId: 1, createdAt: -1 });
complianceCaseSchema.index({ businessId: 1, createdAt: -1 });

export const ComplianceCaseModel =
  (mongoose.models.ComplianceCase as mongoose.Model<ComplianceCaseDoc> | undefined) ??
  mongoose.model<ComplianceCaseDoc>('ComplianceCase', complianceCaseSchema);

// 4. SupportTicket (Customers, business owners, investors -> Support Admin)
export const SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'IN_REVIEW',
  'WAITING_FOR_USER',
  'RESOLVED',
  'CLOSED',
] as const;

export const SUPPORT_TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export const SUPPORT_TICKET_CATEGORIES = [
  'ACCOUNT',
  'VERIFICATION',
  'BILLING',
  'INVESTOR_ENQUIRY',
  'TECHNICAL',
  'COMPLAINT',
  'OTHER',
] as const;

export interface SupportTicketDoc extends Document {
  _id: Types.ObjectId;
  ticketCode: string;
  submittedByUserId: Types.ObjectId;
  submittedByRole: string;
  category: (typeof SUPPORT_TICKET_CATEGORIES)[number];
  subject: string;
  description: string;
  priority: (typeof SUPPORT_TICKET_PRIORITIES)[number];
  status: (typeof SUPPORT_TICKET_STATUSES)[number];
  assignedAdminUserId?: Types.ObjectId;
  responses: Array<{
    _id?: Types.ObjectId;
    authorUserId: Types.ObjectId;
    authorRole: string;
    visibility: 'USER_VISIBLE' | 'INTERNAL_NOTE';
    message: string;
    createdAt: Date;
  }>;
  resolutionHistory: Array<{
    status: (typeof SUPPORT_TICKET_STATUSES)[number];
    actorUserId: Types.ObjectId;
    actorRole: string;
    note: string;
    timestamp: Date;
  }>;
  resolvedAt?: Date;
  closedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const supportTicketSchema = new Schema<SupportTicketDoc>(
  {
    ticketCode: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    submittedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedByRole: { type: String, required: true, maxlength: 40 },
    category: { type: String, enum: SUPPORT_TICKET_CATEGORIES, required: true, default: 'OTHER' },
    subject: { type: String, required: true, trim: true, minlength: 4, maxlength: 180 },
    description: { type: String, required: true, trim: true, minlength: 5, maxlength: 3000 },
    priority: { type: String, enum: SUPPORT_TICKET_PRIORITIES, required: true, default: 'MEDIUM' },
    status: { type: String, enum: SUPPORT_TICKET_STATUSES, required: true, default: 'OPEN' },
    assignedAdminUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    responses: {
      type: [
        {
          authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          authorRole: { type: String, required: true, maxlength: 40 },
          visibility: {
            type: String,
            enum: ['USER_VISIBLE', 'INTERNAL_NOTE'],
            required: true,
            default: 'USER_VISIBLE',
          },
          message: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    resolutionHistory: {
      type: [
        {
          status: { type: String, enum: SUPPORT_TICKET_STATUSES, required: true },
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          actorRole: { type: String, required: true, maxlength: 40 },
          note: { type: String, required: true, trim: true, maxlength: 500 },
          timestamp: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    resolvedAt: { type: Date },
    closedAt: { type: Date },
  },
  { timestamps: true, collection: 'support_tickets' },
);

supportTicketSchema.index({ submittedByUserId: 1, status: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, priority: 1, updatedAt: -1 });
supportTicketSchema.index({ assignedAdminUserId: 1, status: 1 });

export const SupportTicketModel =
  (mongoose.models.SupportTicket as mongoose.Model<SupportTicketDoc> | undefined) ??
  mongoose.model<SupportTicketDoc>('SupportTicket', supportTicketSchema);

// 5. PlatformConfig (Strictly non-secret platform governance settings; NEVER stores credentials)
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
    createdBy: Types.ObjectId;
    createdAt: Date;
  }>;
  notificationTemplates: Array<{
    key: string;
    channel: 'EMAIL' | 'IN_APP';
    subject: string;
    body: string;
    updatedAt: Date;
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
  updatedByUserId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const platformConfigSchema = new Schema<PlatformConfigDoc>(
  {
    configKey: { type: String, enum: ['GLOBAL'], required: true, unique: true, default: 'GLOBAL' },
    industries: {
      type: [String],
      required: true,
      default: [
        'Mechanical & Fabrication',
        'Precision CNC & Machining',
        'Agro & Food Processing',
        'Electrical & Control Panels',
        'Construction Materials',
        'Logistics & Warehousing',
      ],
    },
    locations: {
      type: [
        {
          state: { type: String, required: true, trim: true, maxlength: 80 },
          districts: {
            type: [
              {
                name: { type: String, required: true, trim: true, maxlength: 80 },
                cities: { type: [String], required: true, default: [] },
              },
            ],
            required: true,
            default: [],
          },
        },
      ],
      required: true,
      default: [
        {
          state: 'Andhra Pradesh',
          districts: [
            { name: 'Visakhapatnam', cities: ['Visakhapatnam', 'Gajuwaka', 'Anakapalle'] },
            { name: 'NTR', cities: ['Vijayawada', 'Autonagar'] },
            { name: 'Guntur', cities: ['Guntur', 'Tenali', 'Mangalagiri'] },
            { name: 'Tirupati', cities: ['Tirupati', 'Sri City'] },
          ],
        },
      ],
    },
    verificationRequirements: {
      businessRequiredDocs: {
        type: [String],
        required: true,
        default: ['GST_CERTIFICATE', 'PAN_CARD', 'UDYAM_CERT'],
      },
      investorRequiredDocs: {
        type: [String],
        required: true,
        default: ['PAN_CARD', 'ADDRESS_PROOF'],
      },
      manualReviewMandatory: { type: Boolean, required: true, default: true },
      governmentApiClaimEnabled: { type: Boolean, required: true, default: false },
    },
    announcements: {
      type: [
        {
          id: { type: String, required: true, maxlength: 60 },
          title: { type: String, required: true, trim: true, maxlength: 140 },
          message: { type: String, required: true, trim: true, maxlength: 1000 },
          audience: {
            type: String,
            enum: ['ALL', 'OWNERS', 'INVESTORS', 'CUSTOMERS'],
            required: true,
            default: 'ALL',
          },
          active: { type: Boolean, required: true, default: true },
          createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    notificationTemplates: {
      type: [
        {
          key: { type: String, required: true, trim: true, maxlength: 80 },
          channel: { type: String, enum: ['EMAIL', 'IN_APP'], required: true, default: 'EMAIL' },
          subject: { type: String, required: true, trim: true, maxlength: 160 },
          body: { type: String, required: true, trim: true, maxlength: 2000 },
          updatedAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [
        {
          key: 'BUSINESS_VERIFICATION_DECISION',
          channel: 'EMAIL',
          subject: 'LBI Business Verification Status Updated',
          body: 'Your business verification status has been reviewed by an authorized LBI administrator.',
          updatedAt: new Date(),
        },
        {
          key: 'INVESTOR_KYC_DECISION',
          channel: 'EMAIL',
          subject: 'LBI Investor Verification Status Updated',
          body: 'Your investor KYC review status has been updated by an authorized LBI administrator.',
          updatedAt: new Date(),
        },
      ],
    },
    featureFlags: {
      businessOnboarding: { type: Boolean, required: true, default: true },
      investorDiscovery: { type: Boolean, required: true, default: true },
      aiAnalyst: { type: Boolean, required: true, default: true },
      supportTickets: { type: Boolean, required: true, default: true },
      customerDirectory: { type: Boolean, required: true, default: false },
    },
    publicContent: {
      tagline: {
        type: String,
        required: true,
        default: 'One Platform. Every Local Business. More Opportunities.',
        maxlength: 200,
      },
      supportEmail: { type: String, required: true, default: 'support@lbi.local', maxlength: 120 },
      disclaimer: {
        type: String,
        required: true,
        default:
          'LBI is a local business management and discovery platform. Disclosures are informational only and do not constitute regulated securities brokerage or investment advice.',
        maxlength: 600,
      },
    },
    updatedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'platform_configs' },
);

export const PlatformConfigModel =
  (mongoose.models.PlatformConfig as mongoose.Model<PlatformConfigDoc> | undefined) ??
  mongoose.model<PlatformConfigDoc>('PlatformConfig', platformConfigSchema);

export async function getOrCreatePlatformConfig(): Promise<PlatformConfigDoc> {
  const existing = await PlatformConfigModel.findOne({ configKey: 'GLOBAL' });
  if (existing) return existing;
  return PlatformConfigModel.create({ configKey: 'GLOBAL' });
}
