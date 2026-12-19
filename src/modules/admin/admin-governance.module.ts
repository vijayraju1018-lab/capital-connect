import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { NotFoundError } from '../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../core/utils';
import {
  AdminActionLogModel,
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  SharedAuthConfig,
  UserModel,
} from '../auth';
import { BusinessDocumentRecordModel, BusinessModel } from '../business-owner/models';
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
    documentScope: { type: String, enum: ['BUSINESS_DOCUMENT', 'INVESTOR_KYC', 'AGREEMENT'], required: true },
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

export const DocumentReviewAuditModel: Model<DocumentReviewAuditDoc> =
  (mongoose.models.DocumentReviewAudit as Model<DocumentReviewAuditDoc> | undefined) ??
  mongoose.model<DocumentReviewAuditDoc>('DocumentReviewAudit', docReviewAuditSchema);

export interface ComplianceCaseDoc extends Document {
  _id: Types.ObjectId;
  caseCode: string;
  caseType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'INVESTIGATING' | 'ESCALATED' | 'RESOLVED' | 'DISMISSED';
  title: string;
  description: string;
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
      enum: ['OPEN', 'INVESTIGATING', 'ESCALATED', 'RESOLVED', 'DISMISSED'],
      default: 'OPEN',
    },
    title: { type: String, required: true, maxlength: 180 },
    description: { type: String, required: true, maxlength: 2500 },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'compliance_cases' },
);
complianceCaseSchema.index({ status: 1, severity: 1, createdAt: -1 });

export const ComplianceCaseModel: Model<ComplianceCaseDoc> =
  (mongoose.models.ComplianceCase as Model<ComplianceCaseDoc> | undefined) ??
  mongoose.model<ComplianceCaseDoc>('ComplianceCase', complianceCaseSchema);

export interface PlatformConfigDoc extends Document {
  _id: Types.ObjectId;
  configKey: 'GLOBAL';
  industries: string[];
  featureFlags: Record<string, boolean>;
  publicTagline: string;
  updatedAt: Date;
}

const platformConfigSchema = new Schema<PlatformConfigDoc>(
  {
    configKey: { type: String, enum: ['GLOBAL'], required: true, unique: true, default: 'GLOBAL' },
    industries: {
      type: [String],
      default: ['Mechanical & Fabrication', 'Precision CNC', 'Agro Processing'],
    },
    featureFlags: {
      type: Schema.Types.Mixed,
      default: { businessOnboarding: true, investorDiscovery: true, supportTickets: true },
    },
    publicTagline: {
      type: String,
      default: 'One Platform. Every Local Business. More Opportunities.',
    },
  },
  { timestamps: true, collection: 'platform_configs' },
);

export const PlatformConfigModel: Model<PlatformConfigDoc> =
  (mongoose.models.PlatformConfig as Model<PlatformConfigDoc> | undefined) ??
  mongoose.model<PlatformConfigDoc>('PlatformConfig', platformConfigSchema);

export function createExtendedAdminRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  // Real DB-backed governance dashboard over canonical collections
  router.get(
    '/dashboard',
    requirePermissions(PERMISSIONS.ADMIN_DASHBOARD_READ),
    asyncHandler(async (_req, res) => {
      const [
        totalUsers,
        registeredBusinesses,
        verifiedBusinesses,
        pendingInvestorVerifs,
        investorEnquiries,
        openSupportTickets,
        openComplianceCases,
      ] = await Promise.all([
        UserModel.countDocuments({}),
        BusinessModel.countDocuments({ isActive: true }),
        BusinessModel.countDocuments({ isActive: true, verificationStatus: 'approved' }),
        InvestorVerificationModel.countDocuments({ kycStatus: { $in: ['PENDING', 'UNDER_REVIEW'] } }),
        InvestorBusinessInterestModel.countDocuments({}),
        SupportTicketModel.countDocuments({ status: { $in: ['OPEN', 'IN_REVIEW', 'WAITING_FOR_USER'] } }),
        ComplianceCaseModel.countDocuments({ status: { $in: ['OPEN', 'INVESTIGATING', 'ESCALATED'] } }),
      ]);

      sendSuccess(res, {
        message: 'Admin governance dashboard fetched',
        data: {
          kpis: {
            totalUsers,
            registeredBusinesses,
            verifiedBusinesses,
            pendingInvestorVerifications: pendingInvestorVerifs,
            investorEnquiries,
            openSupportTickets,
            openComplianceCases,
          },
        },
      });
    }),
  );

  // Investor KYC verification review
  router.post(
    '/investors/:userId/verification/review',
    requirePermissions(PERMISSIONS.ADMIN_INVESTOR_KYC_REVIEW),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          decision: z.enum(['UNDER_REVIEW', 'ACTION_REQUIRED', 'VERIFIED', 'REJECTED']),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(req.body);

      const user = await UserModel.findOne({ _id: req.params.userId, role: 'INVESTOR' });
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
        { $set: { kycStatus: body.decision === 'VERIFIED' ? 'VERIFIED' : body.decision === 'REJECTED' ? 'REJECTED' : 'PENDING' } },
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

  // Audited review of canonical BusinessDocumentRecordModel
  router.post(
    '/documents/business/:documentId/audit-access',
    requirePermissions(PERMISSIONS.ADMIN_DOCUMENT_REVIEW),
    asyncHandler(async (req, res) => {
      const doc = await BusinessDocumentRecordModel.findById(req.params.documentId).lean();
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
        data: { documentId: doc._id.toString(), documentType: doc.documentType, auditLogged: true },
      });
    }),
  );

  // Compliance case creation
  router.post(
    '/compliance/cases',
    requirePermissions(PERMISSIONS.ADMIN_COMPLIANCE_MANAGE),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          caseType: z.string().trim().min(3).max(80),
          severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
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

      sendSuccess(res, { statusCode: 201, message: 'Compliance case created', data: { complianceCase: c } });
    }),
  );

  // Admin support ticket management (internal notes + status transitions)
  router.get(
    '/support/tickets',
    requirePermissions(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const [tickets, total] = await Promise.all([
        SupportTicketModel.find({}).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
        SupportTicketModel.countDocuments({}),
      ]);
      sendPaginated(res, { message: 'Support queue fetched', data: tickets, page, limit, total });
    }),
  );

  router.post(
    '/support/tickets/:ticketId/responses',
    requirePermissions(PERMISSIONS.ADMIN_SUPPORT_MANAGE),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          visibility: z.enum(['USER_VISIBLE', 'INTERNAL_NOTE']),
          message: z.string().trim().min(1).max(2000),
        })
        .parse(req.body);
      const ticket = await SupportTicketModel.findById(req.params.ticketId);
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
      const body = z
        .object({
          status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
          priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
          note: z.string().trim().min(3).max(500),
        })
        .parse(req.body);
      const ticket = await SupportTicketModel.findById(req.params.ticketId);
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

  router.get(
    '/config',
    requirePermissions(PERMISSIONS.ADMIN_DASHBOARD_READ),
    asyncHandler(async (_req, res) => {
      let cfg = await PlatformConfigModel.findOne({ configKey: 'GLOBAL' });
      if (!cfg) cfg = await PlatformConfigModel.create({ configKey: 'GLOBAL' });
      sendSuccess(res, { message: 'Platform configuration fetched', data: { config: cfg } });
    }),
  );

  return router;
}
