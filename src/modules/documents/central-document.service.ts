import crypto from 'node:crypto';
import { Types } from 'mongoose';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '../../core/errors';
import {
  isAdminRole,
  SecurityEventModel,
  SrinuAuthContext,
} from '../auth';
import {
  AllowedDocumentMimeType,
  DocumentType,
} from '../business-owner/constants/business.constants';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  BusinessUploadedDocument,
} from '../business-owner/models';
import {
  DocumentAccessClassification,
  DocumentScope,
} from '../business-owner/models/business-document.model';
import { validateAndNormalizeDocumentFilename } from '../business-owner/middlewares/document-upload.middleware';
import { recordAuditEvent } from '../business-owner/services/audit-log.service';
import { DocumentStorageProvider } from '../business-owner/storage/document-storage.interface';
import { verifyFileMagicBytes } from '../business-owner/validators/business-owner.validators';
import { DealModel } from '../deals/deals.module';
import { allocateNextDocumentVersion } from './document-version-counter.model';
import { verifyDocumentBufferIntegrity } from './document-storage.security';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

/**
 * Sanitized document metadata DTO.
 * NEVER exposes internal filesystem paths, storage keys, or server directory locations.
 */
export interface CentralDocumentDto {
  id: string;
  logicalDocumentId: string;
  scope: DocumentScope;
  businessId: string;
  dealId?: string;
  ownerId: string;
  documentType: DocumentType;
  title: string;
  description?: string;
  changeSummary?: string;
  originalFileName: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256Checksum: string;
  version: number;
  isCurrentVersion: boolean;
  isArchived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
  verificationStatus: string;
  accessClassification: DocumentAccessClassification;
  verification: {
    reviewedBy?: string;
    reviewedAt?: string;
    remarks?: string;
  };
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export function resolveLogicalDocumentId(doc: BusinessUploadedDocument): string {
  if (doc.logicalDocumentId) return doc.logicalDocumentId;
  if (doc.dealId) {
    return `deal_${doc.dealId.toString()}_${doc.documentType}`;
  }
  return `doc_${doc.businessId.toString()}_${doc.documentType}`;
}

export function toCentralDocumentDto(doc: BusinessUploadedDocument): CentralDocumentDto {
  return {
    id: doc._id.toString(),
    logicalDocumentId: resolveLogicalDocumentId(doc),
    scope: doc.documentScope ?? (doc.dealId ? 'DEAL' : 'BUSINESS'),
    businessId: doc.businessId.toString(),
    dealId: doc.dealId?.toString(),
    ownerId: doc.ownerId,
    documentType: doc.documentType,
    title: doc.title,
    description: doc.description,
    changeSummary: doc.changeSummary,
    originalFileName: doc.fileMetadata.originalFileName,
    mimeType: doc.fileMetadata.mimeType,
    sizeBytes: doc.fileMetadata.sizeBytes,
    sha256Checksum: doc.fileMetadata.sha256Checksum,
    version: doc.version,
    isCurrentVersion: doc.isActive && !doc.archivedAt,
    isArchived: Boolean(doc.archivedAt),
    archivedAt: doc.archivedAt?.toISOString(),
    archivedBy: doc.archivedBy,
    archiveReason: doc.archiveReason,
    verificationStatus: doc.verificationStatus,
    accessClassification:
      doc.accessClassification ??
      (doc.dealId
        ? 'DEAL_PARTICIPANTS'
        : doc.investorDisclosure?.approved
          ? 'INVESTOR_DISCLOSED'
          : 'OWNER_PRIVATE'),
    verification: {
      reviewedBy: doc.verification?.reviewedBy,
      reviewedAt: doc.verification?.reviewedAt?.toISOString(),
      remarks: doc.verification?.remarks,
    },
    uploadedBy: doc.uploadedBy,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function logDocumentSecurityEvent(params: {
  auth: SrinuAuthContext;
  eventType:
    | 'DOCUMENT_UPLOADED'
    | 'DOCUMENT_VERSION_CREATED'
    | 'DOCUMENT_DOWNLOADED'
    | 'DOCUMENT_PREVIEWED'
    | 'DOCUMENT_ARCHIVED'
    | 'DOCUMENT_ACCESS_DENIED'
    | 'DOCUMENT_INTEGRITY_FAILED';
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  documentId?: string;
  businessId?: string;
  dealId?: string;
  requestId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const actorObjId = OBJECT_ID_REGEX.test(params.auth.userId)
    ? new Types.ObjectId(params.auth.userId)
    : undefined;

  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: params.eventType,
    outcome: params.outcome,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: params.documentId,
      businessId: params.businessId,
      dealId: params.dealId,
      ...(params.metadata ?? {}),
    },
  });
}

async function assertDocumentReadAccess(params: {
  doc: BusinessUploadedDocument;
  auth: SrinuAuthContext;
  requestId?: string;
  ipAddress?: string;
}): Promise<void> {
  const { doc, auth, requestId, ipAddress } = params;
  if (isAdminRole(auth.role)) return;

  const scope: DocumentScope = doc.documentScope ?? (doc.dealId ? 'DEAL' : 'BUSINESS');

  if (scope === 'DEAL' && doc.dealId) {
    const deal = await DealModel.findById(doc.dealId).select('investorUserId ownerId').lean();
    if (deal && (deal.investorUserId === auth.userId || deal.ownerId === auth.userId)) {
      return;
    }
    await logDocumentSecurityEvent({
      auth,
      eventType: 'DOCUMENT_ACCESS_DENIED',
      outcome: 'BLOCKED',
      documentId: doc._id.toString(),
      businessId: doc.businessId.toString(),
      dealId: doc.dealId.toString(),
      requestId,
      ipAddress,
      metadata: { reason: 'Not a deal participant' },
    });
    throw new ForbiddenError('You are not authorized to access this deal document', 'DOCUMENT_ACCESS_DENIED');
  }

  if (auth.role === 'BUSINESS_OWNER') {
    if (doc.ownerId === auth.userId) return;
  }

  if (auth.role === 'INVESTOR') {
    const business = await BusinessModel.findOne({ _id: doc.businessId, isActive: true })
      .select('verificationStatus investorDisclosure')
      .lean();
    const isDisclosed =
      business?.verificationStatus === 'approved' &&
      business.investorDisclosure?.profileDiscoverable === true &&
      (doc.investorDisclosure?.approved === true ||
        doc.accessClassification === 'INVESTOR_DISCLOSED' ||
        doc.accessClassification === 'PUBLIC_APPROVED');
    if (isDisclosed) return;
  }

  if (auth.role === 'CUSTOMER') {
    const business = await BusinessModel.findOne({ _id: doc.businessId, isActive: true })
      .select('verificationStatus')
      .lean();
    if (
      business?.verificationStatus === 'approved' &&
      doc.accessClassification === 'PUBLIC_APPROVED'
    ) {
      return;
    }
  }

  await logDocumentSecurityEvent({
    auth,
    eventType: 'DOCUMENT_ACCESS_DENIED',
    outcome: 'BLOCKED',
    documentId: doc._id.toString(),
    businessId: doc.businessId.toString(),
    requestId,
    ipAddress,
    metadata: { reason: 'Role or ownership check failed' },
  });
  throw new ForbiddenError('You are not authorized to access this document', 'DOCUMENT_ACCESS_DENIED');
}

async function assertDocumentWriteAccess(params: {
  scope: DocumentScope;
  businessId: string;
  dealId?: string;
  auth: SrinuAuthContext;
  requestId?: string;
  ipAddress?: string;
}): Promise<{ ownerId: string; businessObjId: Types.ObjectId; dealObjId?: Types.ObjectId }> {
  const { scope, businessId, dealId, auth, requestId, ipAddress } = params;

  if (!OBJECT_ID_REGEX.test(businessId)) {
    throw new BadRequestError('Invalid businessId', 'INVALID_IDENTIFIER');
  }

  const business = await BusinessModel.findOne({ _id: businessId, isActive: true })
    .select('_id ownerId verificationStatus')
    .lean();
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  if (scope === 'DEAL') {
    if (!dealId || !OBJECT_ID_REGEX.test(dealId)) {
      throw new BadRequestError('Valid dealId is required for DEAL scope documents', 'DEAL_ID_REQUIRED');
    }
    const deal = await DealModel.findById(dealId).select('_id businessId ownerId investorUserId').lean();
    if (!deal || deal.businessId.toString() !== business._id.toString()) {
      throw new NotFoundError('Deal not found for this business', 'DEAL_NOT_FOUND');
    }
    const isParticipant =
      isAdminRole(auth.role) ||
      deal.ownerId === auth.userId ||
      deal.investorUserId === auth.userId;
    if (!isParticipant) {
      await logDocumentSecurityEvent({
        auth,
        eventType: 'DOCUMENT_ACCESS_DENIED',
        outcome: 'BLOCKED',
        businessId,
        dealId,
        requestId,
        ipAddress,
        metadata: { reason: 'Unauthorized deal document upload attempt' },
      });
      throw new ForbiddenError('Only deal participants or admins can upload deal documents', 'DOCUMENT_ACCESS_DENIED');
    }
    return {
      ownerId: business.ownerId,
      businessObjId: business._id,
      dealObjId: deal._id,
    };
  }

  // BUSINESS scope upload: only owning Business Owner or Admin
  const canUploadBusinessDoc =
    isAdminRole(auth.role) ||
    (auth.role === 'BUSINESS_OWNER' && business.ownerId === auth.userId);
  if (!canUploadBusinessDoc) {
    await logDocumentSecurityEvent({
      auth,
      eventType: 'DOCUMENT_ACCESS_DENIED',
      outcome: 'BLOCKED',
      businessId,
      requestId,
      ipAddress,
      metadata: { reason: 'Unauthorized business document upload attempt' },
    });
    throw new ForbiddenError('Only the business owner or admin can upload business documents', 'DOCUMENT_ACCESS_DENIED');
  }

  if (business.verificationStatus === 'under_review' && !isAdminRole(auth.role)) {
    throw new ConflictError(
      'Documents cannot be modified while business verification is under review',
      'BUSINESS_UNDER_REVIEW',
    );
  }

  return {
    ownerId: business.ownerId,
    businessObjId: business._id,
  };
}

function validateFileOrThrow(file?: Express.Multer.File): {
  file: Express.Multer.File;
  safeOriginalFileName: string;
} {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestError('A non-empty document file is required', 'FILE_REQUIRED');
  }

  const safeOriginalFileName = validateAndNormalizeDocumentFilename(
    file.originalname,
    file.mimetype,
  );

  if (!verifyFileMagicBytes(file.buffer, file.mimetype)) {
    throw new BadRequestError(
      'Uploaded file contents do not match the declared MIME type',
      'INVALID_FILE_CONTENT',
    );
  }

  return { file, safeOriginalFileName };
}

export async function uploadCentralDocument(params: {
  auth: SrinuAuthContext;
  file?: Express.Multer.File;
  businessId: string;
  dealId?: string;
  scope: DocumentScope;
  documentType: DocumentType;
  title: string;
  description?: string;
  changeSummary?: string;
  accessClassification?: DocumentAccessClassification;
  storage: DocumentStorageProvider;
  requestId?: string;
  ipAddress?: string;
}): Promise<CentralDocumentDto> {
  const { file, safeOriginalFileName } = validateFileOrThrow(params.file);
  const { ownerId, businessObjId, dealObjId } = await assertDocumentWriteAccess({
    scope: params.scope,
    businessId: params.businessId,
    dealId: params.dealId,
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const logicalDocumentId =
    params.scope === 'DEAL'
      ? `deal_${dealObjId!.toString()}_${params.documentType}_${crypto.randomUUID().slice(0, 10)}`
      : `doc_${businessObjId.toString()}_${params.documentType}_${crypto.randomUUID().slice(0, 10)}`;

  const stored = await params.storage.save({
    businessId: businessObjId.toString(),
    originalFileName: safeOriginalFileName,
    mimeType: file.mimetype as AllowedDocumentMimeType,
    buffer: file.buffer,
  });

  const version = await allocateNextDocumentVersion(logicalDocumentId, 0);
  const defaultAccess: DocumentAccessClassification =
    params.scope === 'DEAL' ? 'DEAL_PARTICIPANTS' : 'OWNER_PRIVATE';
  const requestedAccess = params.accessClassification ?? defaultAccess;
  // Customers/owners cannot mark arbitrary docs PUBLIC_APPROVED unless admin or explicitly permitted
  const accessClassification: DocumentAccessClassification =
    requestedAccess === 'PUBLIC_APPROVED' && !isAdminRole(params.auth.role) && params.auth.role !== 'BUSINESS_OWNER'
      ? defaultAccess
      : requestedAccess;

  const doc = await BusinessDocumentRecordModel.create({
    logicalDocumentId,
    documentScope: params.scope,
    businessId: businessObjId,
    dealId: dealObjId,
    ownerId,
    documentType: params.documentType,
    title: params.title,
    description: params.description,
    changeSummary: params.changeSummary ?? 'Initial version uploaded',
    fileMetadata: {
      originalFileName: safeOriginalFileName,
      storedFileName: stored.storedFileName,
      storageKey: stored.storageKey,
      storageProvider: stored.storageProvider,
      mimeType: file.mimetype as AllowedDocumentMimeType,
      sizeBytes: stored.sizeBytes,
      sha256Checksum: stored.sha256Checksum,
    },
    verificationStatus: 'pending',
    investorDisclosure: {
      approved: accessClassification === 'INVESTOR_DISCLOSED',
    },
    accessClassification,
    version,
    uploadedBy: params.auth.userId,
    isActive: true,
  });

  await Promise.all([
    logDocumentSecurityEvent({
      auth: params.auth,
      eventType: 'DOCUMENT_UPLOADED',
      outcome: 'SUCCESS',
      documentId: doc._id.toString(),
      businessId: businessObjId.toString(),
      dealId: dealObjId?.toString(),
      requestId: params.requestId,
      ipAddress: params.ipAddress,
      metadata: {
        logicalDocumentId,
        version: doc.version,
        mimeType: doc.fileMetadata.mimeType,
        sizeBytes: doc.fileMetadata.sizeBytes,
        sha256Checksum: doc.fileMetadata.sha256Checksum,
      },
    }),
    recordAuditEvent({
      businessId: businessObjId,
      ownerId,
      actorUserId: params.auth.userId,
      actorRole: params.auth.role,
      action: 'CENTRAL_DOCUMENT_UPLOADED',
      entityType: 'document',
      entityId: doc._id.toString(),
      newState: {
        logicalDocumentId,
        scope: params.scope,
        version: doc.version,
        sha256Checksum: doc.fileMetadata.sha256Checksum,
      },
      requestId: params.requestId,
    }),
  ]);

  return toCentralDocumentDto(doc);
}

/**
 * Concurrency-safe new version upload preserving all previous versions and their files intact.
 */
export async function uploadNewCentralDocumentVersion(params: {
  auth: SrinuAuthContext;
  documentId: string;
  file?: Express.Multer.File;
  title?: string;
  description?: string;
  changeSummary: string;
  storage: DocumentStorageProvider;
  requestId?: string;
  ipAddress?: string;
}): Promise<CentralDocumentDto> {
  if (!OBJECT_ID_REGEX.test(params.documentId)) {
    throw new BadRequestError('Invalid documentId', 'INVALID_IDENTIFIER');
  }

  const { file, safeOriginalFileName } = validateFileOrThrow(params.file);
  const existing = await BusinessDocumentRecordModel.findById(params.documentId);
  if (!existing) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const scope: DocumentScope = existing.documentScope ?? (existing.dealId ? 'DEAL' : 'BUSINESS');
  await assertDocumentWriteAccess({
    scope,
    businessId: existing.businessId.toString(),
    dealId: existing.dealId?.toString(),
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const logicalDocumentId = resolveLogicalDocumentId(existing);
  // Ensure legacy documents created before logicalDocumentId existed get backfilled atomically
  if (!existing.logicalDocumentId) {
    await BusinessDocumentRecordModel.updateOne(
      { _id: existing._id, logicalDocumentId: { $exists: false } },
      { $set: { logicalDocumentId } },
    );
  }

  const latestDoc = await BusinessDocumentRecordModel.findOne({
    $or: [
      { logicalDocumentId },
      {
        businessId: existing.businessId,
        documentType: existing.documentType,
        dealId: existing.dealId ?? null,
      },
    ],
  }).sort({ version: -1 });

  const stored = await params.storage.save({
    businessId: existing.businessId.toString(),
    originalFileName: safeOriginalFileName,
    mimeType: file.mimetype as AllowedDocumentMimeType,
    buffer: file.buffer,
  });

  // Atomically allocate next strictly increasing version number — immune to concurrent upload races
  const nextVersion = await allocateNextDocumentVersion(
    logicalDocumentId,
    latestDoc?.version ?? existing.version,
  );

  // Create the new version record FIRST (protected by unique index { logicalDocumentId, version })
  const newVersionDoc = await BusinessDocumentRecordModel.create({
    logicalDocumentId,
    documentScope: scope,
    businessId: existing.businessId,
    dealId: existing.dealId,
    ownerId: existing.ownerId,
    documentType: existing.documentType,
    title: params.title ?? existing.title,
    description: params.description ?? existing.description,
    changeSummary: params.changeSummary,
    fileMetadata: {
      originalFileName: safeOriginalFileName,
      storedFileName: stored.storedFileName,
      storageKey: stored.storageKey,
      storageProvider: stored.storageProvider,
      mimeType: file.mimetype as AllowedDocumentMimeType,
      sizeBytes: stored.sizeBytes,
      sha256Checksum: stored.sha256Checksum,
    },
    verificationStatus: 'pending',
    investorDisclosure: existing.investorDisclosure,
    accessClassification: existing.accessClassification ?? (scope === 'DEAL' ? 'DEAL_PARTICIPANTS' : 'OWNER_PRIVATE'),
    version: nextVersion,
    uploadedBy: params.auth.userId,
    isActive: true,
  });

  // Deactivate only strictly older versions (if a higher concurrent version already won, keep highest active)
  await BusinessDocumentRecordModel.updateMany(
    {
      logicalDocumentId,
      version: { $lt: nextVersion },
      isActive: true,
    },
    { $set: { isActive: false } },
  );

  // If a higher concurrent version already exists, ensure this lower version isn't left active
  const higherExists = await BusinessDocumentRecordModel.exists({
    logicalDocumentId,
    version: { $gt: nextVersion },
  });
  if (higherExists) {
    newVersionDoc.isActive = false;
    await newVersionDoc.save();
  }

  await Promise.all([
    logDocumentSecurityEvent({
      auth: params.auth,
      eventType: 'DOCUMENT_VERSION_CREATED',
      outcome: 'SUCCESS',
      documentId: newVersionDoc._id.toString(),
      businessId: existing.businessId.toString(),
      dealId: existing.dealId?.toString(),
      requestId: params.requestId,
      ipAddress: params.ipAddress,
      metadata: {
        logicalDocumentId,
        version: nextVersion,
        changeSummary: params.changeSummary,
        sha256Checksum: stored.sha256Checksum,
      },
    }),
    recordAuditEvent({
      businessId: existing.businessId,
      ownerId: existing.ownerId,
      actorUserId: params.auth.userId,
      actorRole: params.auth.role,
      action: 'DOCUMENT_VERSION_CREATED',
      entityType: 'document',
      entityId: newVersionDoc._id.toString(),
      previousState: { version: existing.version },
      newState: {
        logicalDocumentId,
        version: nextVersion,
        changeSummary: params.changeSummary,
      },
      requestId: params.requestId,
    }),
  ]);

  return toCentralDocumentDto(newVersionDoc);
}

export async function listCentralDocuments(params: {
  auth: SrinuAuthContext;
  businessId?: string;
  dealId?: string;
  scope?: DocumentScope;
  documentType?: string;
  includeArchived?: boolean;
  page?: number;
  limit?: number;
}): Promise<{
  items: CentralDocumentDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 25));
  const query: Record<string, unknown> = {};

  if (!params.includeArchived) {
    query.isActive = true;
    query.archivedAt = { $exists: false };
  }
  if (params.scope) query.documentScope = params.scope;
  if (params.documentType) query.documentType = params.documentType;
  if (params.businessId) {
    if (!OBJECT_ID_REGEX.test(params.businessId)) {
      throw new BadRequestError('Invalid businessId', 'INVALID_IDENTIFIER');
    }
    query.businessId = new Types.ObjectId(params.businessId);
  }
  if (params.dealId) {
    if (!OBJECT_ID_REGEX.test(params.dealId)) {
      throw new BadRequestError('Invalid dealId', 'INVALID_IDENTIFIER');
    }
    query.dealId = new Types.ObjectId(params.dealId);
  }

  // Enforce strict query-level authorization isolation by role
  if (!isAdminRole(params.auth.role)) {
    if (params.auth.role === 'BUSINESS_OWNER') {
      const ownedDeals = await DealModel.find({ ownerId: params.auth.userId })
        .select('_id')
        .lean();
      const dealIds = ownedDeals.map((d) => d._id);
      query.$or = [{ ownerId: params.auth.userId }, { dealId: { $in: dealIds } }];
    } else if (params.auth.role === 'INVESTOR') {
      const [participantDeals, discoverableBusinesses] = await Promise.all([
        DealModel.find({ investorUserId: params.auth.userId }).select('_id').lean(),
        BusinessModel.find({
          isActive: true,
          verificationStatus: 'approved',
          'investorDisclosure.profileDiscoverable': true,
        })
          .select('_id')
          .lean(),
      ]);
      const dealIds = participantDeals.map((d) => d._id);
      const bizIds = discoverableBusinesses.map((b) => b._id);
      query.$or = [
        { documentScope: 'DEAL', dealId: { $in: dealIds } },
        {
          documentScope: 'BUSINESS',
          businessId: { $in: bizIds },
          $or: [
            { 'investorDisclosure.approved': true },
            { accessClassification: { $in: ['INVESTOR_DISCLOSED', 'PUBLIC_APPROVED'] } },
          ],
        },
      ];
    } else {
      // CUSTOMER: strictly PUBLIC_APPROVED documents on approved active businesses only
      const approvedBusinesses = await BusinessModel.find({
        isActive: true,
        verificationStatus: 'approved',
      })
        .select('_id')
        .lean();
      query.documentScope = 'BUSINESS';
      query.accessClassification = 'PUBLIC_APPROVED';
      query.businessId = { $in: approvedBusinesses.map((b) => b._id) };
    }
  }

  const [docs, total] = await Promise.all([
    BusinessDocumentRecordModel.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    BusinessDocumentRecordModel.countDocuments(query),
  ]);

  return {
    items: docs.map(toCentralDocumentDto),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getCentralDocumentMetadata(params: {
  auth: SrinuAuthContext;
  documentId: string;
  requestId?: string;
  ipAddress?: string;
}): Promise<CentralDocumentDto> {
  if (!OBJECT_ID_REGEX.test(params.documentId)) {
    throw new BadRequestError('Invalid documentId', 'INVALID_IDENTIFIER');
  }
  const doc = await BusinessDocumentRecordModel.findById(params.documentId);
  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  await assertDocumentReadAccess({
    doc,
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  return toCentralDocumentDto(doc);
}

export async function listCentralDocumentVersions(params: {
  auth: SrinuAuthContext;
  documentId: string;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  logicalDocumentId: string;
  totalVersions: number;
  versions: CentralDocumentDto[];
}> {
  if (!OBJECT_ID_REGEX.test(params.documentId)) {
    throw new BadRequestError('Invalid documentId', 'INVALID_IDENTIFIER');
  }
  const anchor = await BusinessDocumentRecordModel.findById(params.documentId);
  if (!anchor) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  await assertDocumentReadAccess({
    doc: anchor,
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const logicalDocumentId = resolveLogicalDocumentId(anchor);
  const query = anchor.logicalDocumentId
    ? { logicalDocumentId }
    : {
        businessId: anchor.businessId,
        documentType: anchor.documentType,
        ...(anchor.dealId ? { dealId: anchor.dealId } : {}),
      };

  const docs = await BusinessDocumentRecordModel.find(query).sort({ version: -1, createdAt: -1 });
  return {
    logicalDocumentId,
    totalVersions: docs.length,
    versions: docs.map(toCentralDocumentDto),
  };
}

export async function readCentralDocumentBinary(params: {
  auth: SrinuAuthContext;
  documentId: string;
  version?: number;
  mode: 'download' | 'preview';
  storage: DocumentStorageProvider;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  buffer: Buffer;
  doc: CentralDocumentDto;
}> {
  if (!OBJECT_ID_REGEX.test(params.documentId)) {
    throw new BadRequestError('Invalid documentId', 'INVALID_IDENTIFIER');
  }
  const anchor = await BusinessDocumentRecordModel.findById(params.documentId);
  if (!anchor) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  await assertDocumentReadAccess({
    doc: anchor,
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  let targetDoc = anchor;
  if (params.version !== undefined && params.version !== anchor.version) {
    const logicalDocumentId = resolveLogicalDocumentId(anchor);
    const historical = await BusinessDocumentRecordModel.findOne(
      anchor.logicalDocumentId
        ? { logicalDocumentId, version: params.version }
        : {
            businessId: anchor.businessId,
            documentType: anchor.documentType,
            version: params.version,
          },
    );
    if (!historical) {
      throw new NotFoundError(
        `Document version v${params.version} not found`,
        'DOCUMENT_VERSION_NOT_FOUND',
      );
    }
    targetDoc = historical;
  }

  const buffer = await params.storage.readBuffer(targetDoc.fileMetadata.storageKey);
  const integrity = verifyDocumentBufferIntegrity(buffer, targetDoc.fileMetadata.sha256Checksum);

  if (!integrity.valid) {
    await logDocumentSecurityEvent({
      auth: params.auth,
      eventType: 'DOCUMENT_INTEGRITY_FAILED',
      outcome: 'FAILURE',
      documentId: targetDoc._id.toString(),
      businessId: targetDoc.businessId.toString(),
      dealId: targetDoc.dealId?.toString(),
      requestId: params.requestId,
      ipAddress: params.ipAddress,
      metadata: {
        version: targetDoc.version,
        expectedSha256: targetDoc.fileMetadata.sha256Checksum,
        actualSha256: integrity.actualSha256,
      },
    });
    throw new InternalServerError(
      'Stored document failed SHA-256 integrity verification and cannot be served',
      'DOCUMENT_INTEGRITY_FAILED',
    );
  }

  await logDocumentSecurityEvent({
    auth: params.auth,
    eventType: params.mode === 'preview' ? 'DOCUMENT_PREVIEWED' : 'DOCUMENT_DOWNLOADED',
    outcome: 'SUCCESS',
    documentId: targetDoc._id.toString(),
    businessId: targetDoc.businessId.toString(),
    dealId: targetDoc.dealId?.toString(),
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      version: targetDoc.version,
      mimeType: targetDoc.fileMetadata.mimeType,
      integrityVerified: true,
    },
  });

  return {
    buffer,
    doc: toCentralDocumentDto(targetDoc),
  };
}

/**
 * Non-destructive archival: marks the logical document archived while preserving
 * all historical versions and underlying storage blobs intact.
 */
export async function archiveCentralDocument(params: {
  auth: SrinuAuthContext;
  documentId: string;
  reason: string;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  documentId: string;
  logicalDocumentId: string;
  archivedVersionsCount: number;
  archivedAt: string;
  filesPreserved: true;
}> {
  if (!OBJECT_ID_REGEX.test(params.documentId)) {
    throw new BadRequestError('Invalid documentId', 'INVALID_IDENTIFIER');
  }
  const doc = await BusinessDocumentRecordModel.findById(params.documentId);
  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const scope: DocumentScope = doc.documentScope ?? (doc.dealId ? 'DEAL' : 'BUSINESS');
  await assertDocumentWriteAccess({
    scope,
    businessId: doc.businessId.toString(),
    dealId: doc.dealId?.toString(),
    auth: params.auth,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  if (doc.verificationStatus === 'approved' && !isAdminRole(params.auth.role)) {
    throw new ConflictError(
      'Approved documents can only be archived by an authorized administrator',
      'APPROVED_DOCUMENT_LOCKED',
    );
  }

  const logicalDocumentId = resolveLogicalDocumentId(doc);
  const now = new Date();
  const filter = doc.logicalDocumentId
    ? { logicalDocumentId }
    : { _id: doc._id };

  const updateResult = await BusinessDocumentRecordModel.updateMany(filter, {
    $set: {
      isActive: false,
      archivedAt: now,
      archivedBy: params.auth.userId,
      archiveReason: params.reason,
    },
  });

  await Promise.all([
    logDocumentSecurityEvent({
      auth: params.auth,
      eventType: 'DOCUMENT_ARCHIVED',
      outcome: 'SUCCESS',
      documentId: doc._id.toString(),
      businessId: doc.businessId.toString(),
      dealId: doc.dealId?.toString(),
      requestId: params.requestId,
      ipAddress: params.ipAddress,
      metadata: {
        logicalDocumentId,
        reason: params.reason,
        archivedVersionsCount: updateResult.modifiedCount,
        filesPreserved: true,
      },
    }),
    recordAuditEvent({
      businessId: doc.businessId,
      ownerId: doc.ownerId,
      actorUserId: params.auth.userId,
      actorRole: params.auth.role,
      action: 'DOCUMENT_ARCHIVED',
      entityType: 'document',
      entityId: doc._id.toString(),
      newState: {
        logicalDocumentId,
        archivedAt: now.toISOString(),
        reason: params.reason,
      },
      requestId: params.requestId,
    }),
  ]);

  return {
    documentId: doc._id.toString(),
    logicalDocumentId,
    archivedVersionsCount: updateResult.modifiedCount,
    archivedAt: now.toISOString(),
    filesPreserved: true,
  };
}
