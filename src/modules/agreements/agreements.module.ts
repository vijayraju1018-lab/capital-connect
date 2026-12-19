import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import {
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  ROLES,
  Role,
  sha256Hex,
  SharedAuthConfig,
} from '../auth';

export const AGREEMENT_CATEGORIES = [
  'TERMS_AND_CONDITIONS',
  'PRIVACY_POLICY',
  'COOKIE_POLICY',
  'BUSINESS_OWNER_AGREEMENT',
  'INVESTOR_AGREEMENT',
  'CUSTOMER_TERMS',
  'KYC_CONSENT',
  'FINANCIAL_DISCLOSURE_CONSENT',
  'RISK_DISCLOSURE',
  'NDA',
  'ELECTRONIC_COMMUNICATION_CONSENT',
  'E_SIGNATURE_CONSENT',
] as const;

export type AgreementCategory = (typeof AGREEMENT_CATEGORIES)[number];

export interface AgreementTemplateDoc extends Document {
  _id: Types.ObjectId;
  code: string;
  category: AgreementCategory;
  title: string;
  applicableRoles: Role[];
  isMandatory: boolean;
  revocable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const agreementTemplateSchema = new Schema<AgreementTemplateDoc>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 80 },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    applicableRoles: { type: [String], enum: ROLES, required: true },
    isMandatory: { type: Boolean, required: true, default: true },
    revocable: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: 'agreement_templates' },
);

export const AgreementTemplateModel: Model<AgreementTemplateDoc> =
  (mongoose.models.AgreementTemplate as Model<AgreementTemplateDoc> | undefined) ??
  mongoose.model<AgreementTemplateDoc>('AgreementTemplate', agreementTemplateSchema);

export interface AgreementVersionDoc extends Document {
  _id: Types.ObjectId;
  templateId: Types.ObjectId;
  category: AgreementCategory;
  versionNumber: string;
  effectiveDate: Date;
  contentMarkdown: string;
  contentSha256: string;
  isActive: boolean;
  publishedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const agreementVersionSchema = new Schema<AgreementVersionDoc>(
  {
    templateId: { type: Schema.Types.ObjectId, ref: 'AgreementTemplate', required: true },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    versionNumber: { type: String, required: true, trim: true, maxlength: 32 },
    effectiveDate: { type: Date, required: true },
    contentMarkdown: { type: String, required: true, minlength: 10 },
    contentSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    isActive: { type: Boolean, required: true, default: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'agreement_versions' },
);
agreementVersionSchema.index({ templateId: 1, versionNumber: 1 }, { unique: true });
agreementVersionSchema.index({ category: 1, isActive: 1, effectiveDate: -1 });

export const AgreementVersionModel: Model<AgreementVersionDoc> =
  (mongoose.models.AgreementVersion as Model<AgreementVersionDoc> | undefined) ??
  mongoose.model<AgreementVersionDoc>('AgreementVersion', agreementVersionSchema);

export interface UserAgreementDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  userRole: Role;
  templateId: Types.ObjectId;
  versionId: Types.ObjectId;
  category: AgreementCategory;
  versionNumber: string;
  status: 'ACCEPTED' | 'REVOKED';
  acceptedAt: Date;
  revokedAt?: Date;
  revocationReason?: string;
  consentPurpose: string;
  evidenceMetadata: { ipAddress?: string; userAgent?: string; requestId?: string };
  createdAt: Date;
  updatedAt: Date;
}

const userAgreementSchema = new Schema<UserAgreementDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userRole: { type: String, enum: ROLES, required: true },
    templateId: { type: Schema.Types.ObjectId, ref: 'AgreementTemplate', required: true },
    versionId: { type: Schema.Types.ObjectId, ref: 'AgreementVersion', required: true },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    versionNumber: { type: String, required: true, maxlength: 32 },
    status: { type: String, enum: ['ACCEPTED', 'REVOKED'], required: true, default: 'ACCEPTED' },
    acceptedAt: { type: Date, required: true, default: () => new Date() },
    revokedAt: { type: Date },
    revocationReason: { type: String, trim: true, maxlength: 400 },
    consentPurpose: { type: String, required: true, trim: true, maxlength: 300 },
    evidenceMetadata: {
      ipAddress: { type: String, maxlength: 64 },
      userAgent: { type: String, maxlength: 400 },
      requestId: { type: String, maxlength: 128 },
    },
  },
  { timestamps: true, collection: 'user_agreements' },
);
userAgreementSchema.index({ userId: 1, versionId: 1 }, { unique: true });
userAgreementSchema.index({ userId: 1, category: 1, status: 1 });

export const UserAgreementModel: Model<UserAgreementDoc> =
  (mongoose.models.UserAgreement as Model<UserAgreementDoc> | undefined) ??
  mongoose.model<UserAgreementDoc>('UserAgreement', userAgreementSchema);

export interface ConsentRecordDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  userRole: Role;
  purpose: string;
  category: AgreementCategory;
  versionId?: Types.ObjectId;
  action: 'GRANTED' | 'REVOKED';
  ipAddress?: string;
  requestId?: string;
  recordedAt: Date;
}

const consentRecordSchema = new Schema<ConsentRecordDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userRole: { type: String, enum: ROLES, required: true },
    purpose: { type: String, required: true, trim: true, maxlength: 300 },
    category: { type: String, enum: AGREEMENT_CATEGORIES, required: true },
    versionId: { type: Schema.Types.ObjectId, ref: 'AgreementVersion' },
    action: { type: String, enum: ['GRANTED', 'REVOKED'], required: true },
    ipAddress: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 128 },
    recordedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: false, collection: 'consent_records' },
);
consentRecordSchema.index({ userId: 1, recordedAt: -1 });

export const ConsentRecordModel: Model<ConsentRecordDoc> =
  (mongoose.models.ConsentRecord as Model<ConsentRecordDoc> | undefined) ??
  mongoose.model<ConsentRecordDoc>('ConsentRecord', consentRecordSchema);

const publishSchema = z.object({
  code: z.string().trim().min(3).max(80).toUpperCase(),
  category: z.enum(AGREEMENT_CATEGORIES),
  title: z.string().trim().min(3).max(200),
  applicableRoles: z.array(z.enum(ROLES)).min(1),
  isMandatory: z.boolean().default(true),
  revocable: z.boolean().default(false),
  versionNumber: z.string().trim().min(1).max(32),
  effectiveDate: z.string().datetime(),
  contentMarkdown: z.string().min(10).max(50000),
});

const acceptSchema = z.object({
  versionId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  consentPurpose: z.string().trim().min(5).max(300),
});

const revokeSchema = z.object({
  reason: z.string().trim().min(5).max(400),
});

export function createAgreementsRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  router.post(
    '/versions',
    requirePermissions(PERMISSIONS.AGREEMENT_MANAGE_ADMIN),
    asyncHandler(async (req, res) => {
      const body = publishSchema.parse(req.body);
      let template = await AgreementTemplateModel.findOne({ code: body.code });
      if (!template) {
        template = await AgreementTemplateModel.create({
          code: body.code,
          category: body.category,
          title: body.title,
          applicableRoles: body.applicableRoles,
          isMandatory: body.isMandatory,
          revocable: body.revocable,
        });
      }
      const existing = await AgreementVersionModel.findOne({
        templateId: template._id,
        versionNumber: body.versionNumber,
      }).lean();
      if (existing) {
        throw new ConflictError('Agreement version already exists', 'AGREEMENT_VERSION_EXISTS');
      }

      await AgreementVersionModel.updateMany(
        { templateId: template._id, isActive: true },
        { $set: { isActive: false } },
      );

      const version = await AgreementVersionModel.create({
        templateId: template._id,
        category: body.category,
        versionNumber: body.versionNumber,
        effectiveDate: new Date(body.effectiveDate),
        contentMarkdown: body.contentMarkdown,
        contentSha256: sha256Hex(body.contentMarkdown),
        isActive: true,
        publishedBy: req.auth!.userId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Agreement version published',
        data: {
          templateId: template._id.toString(),
          versionId: version._id.toString(),
          category: version.category,
          versionNumber: version.versionNumber,
          contentSha256: version.contentSha256,
        },
      });
    }),
  );

  router.get(
    '/active',
    requirePermissions(PERMISSIONS.AGREEMENT_READ_ACTIVE),
    asyncHandler(async (req, res) => {
      const templates = await AgreementTemplateModel.find({
        applicableRoles: req.auth!.role,
      }).lean();
      const templateIds = templates.map((t) => t._id);
      const versions = await AgreementVersionModel.find({
        templateId: { $in: templateIds },
        isActive: true,
      }).lean();
      const tMap = new Map(templates.map((t) => [t._id.toString(), t]));
      sendSuccess(res, {
        message: 'Active agreements fetched',
        data: {
          agreements: versions.map((v) => ({
            versionId: v._id.toString(),
            templateId: v.templateId.toString(),
            code: tMap.get(v.templateId.toString())?.code,
            title: tMap.get(v.templateId.toString())?.title,
            category: v.category,
            versionNumber: v.versionNumber,
            effectiveDate: v.effectiveDate,
            contentSha256: v.contentSha256,
            revocable: tMap.get(v.templateId.toString())?.revocable ?? false,
          })),
        },
      });
    }),
  );

  router.post(
    '/accept',
    requirePermissions(PERMISSIONS.AGREEMENT_ACCEPT_OWN),
    asyncHandler(async (req, res) => {
      const body = acceptSchema.parse(req.body);
      const version = await AgreementVersionModel.findById(body.versionId);
      if (!version || !version.isActive) {
        throw new NotFoundError('Active agreement version not found', 'AGREEMENT_NOT_FOUND');
      }

      const acceptance = await UserAgreementModel.findOneAndUpdate(
        { userId: req.auth!.userId, versionId: version._id },
        {
          $set: {
            userRole: req.auth!.role,
            templateId: version.templateId,
            category: version.category,
            versionNumber: version.versionNumber,
            status: 'ACCEPTED',
            acceptedAt: new Date(),
            revokedAt: undefined,
            revocationReason: undefined,
            consentPurpose: body.consentPurpose,
            evidenceMetadata: {
              ipAddress: req.ip,
              userAgent: req.header('user-agent'),
              requestId: req.requestId,
            },
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

      await ConsentRecordModel.create({
        userId: req.auth!.userId,
        userRole: req.auth!.role,
        purpose: body.consentPurpose,
        category: version.category,
        versionId: version._id,
        action: 'GRANTED',
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Agreement accepted',
        data: { id: acceptance._id.toString(), status: acceptance.status },
      });
    }),
  );

  router.post(
    '/:agreementId/revoke',
    requirePermissions(PERMISSIONS.AGREEMENT_ACCEPT_OWN),
    asyncHandler(async (req, res) => {
      const { reason } = revokeSchema.parse(req.body);
      const record = await UserAgreementModel.findOne({
        _id: req.params.agreementId,
        userId: req.auth!.userId,
      });
      if (!record) throw new NotFoundError('Accepted agreement not found', 'AGREEMENT_NOT_FOUND');

      const template = await AgreementTemplateModel.findById(record.templateId).lean();
      if (!template?.revocable) {
        throw new ForbiddenError('This agreement cannot be self-revoked', 'AGREEMENT_NOT_REVOCABLE');
      }

      record.status = 'REVOKED';
      record.revokedAt = new Date();
      record.revocationReason = reason;
      await record.save();

      await ConsentRecordModel.create({
        userId: req.auth!.userId,
        userRole: req.auth!.role,
        purpose: record.consentPurpose,
        category: record.category,
        versionId: record.versionId,
        action: 'REVOKED',
        ipAddress: req.ip,
        requestId: req.requestId,
      });

      sendSuccess(res, {
        message: 'Consent revoked',
        data: { id: record._id.toString(), status: record.status },
      });
    }),
  );

  router.get(
    '/me',
    requirePermissions(PERMISSIONS.AGREEMENT_READ_ACTIVE),
    asyncHandler(async (req, res) => {
      const [acceptances, consentHistory] = await Promise.all([
        UserAgreementModel.find({ userId: req.auth!.userId }).sort({ acceptedAt: -1 }).lean(),
        ConsentRecordModel.find({ userId: req.auth!.userId }).sort({ recordedAt: -1 }).lean(),
      ]);
      sendSuccess(res, {
        message: 'User agreement history fetched',
        data: { acceptances, consentHistory },
      });
    }),
  );

  return router;
}
