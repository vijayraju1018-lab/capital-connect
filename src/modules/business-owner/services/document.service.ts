import crypto from 'node:crypto';
import { BadRequestError, ConflictError, NotFoundError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import {
  MULTI_FILE_DOCUMENT_TYPES,
  AllowedDocumentMimeType,
} from '../constants/business.constants';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  BusinessUploadedDocument,
} from '../models';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import {
  UploadDocumentMetadataInput,
  verifyFileMagicBytes,
} from '../validators/business-owner.validators';
import { validateAndNormalizeDocumentFilename } from '../middlewares/document-upload.middleware';
import { recordAuditEvent } from './audit-log.service';
import { allocateNextDocumentVersion } from '../../documents/document-version-counter.model';
import { assertDocumentIntegrityOrThrow } from '../../documents/document-storage.security';

export interface SafeDocumentDto {
  id: string;
  businessId: string;
  ownerId: string;
  documentType: string;
  title: string;
  description?: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  storageProvider: string;
  verificationStatus: string;
  verification: {
    reviewedBy?: string;
    reviewedAt?: Date;
    remarks?: string;
  };
  version: number;
  uploadedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toSafeDocumentDto(doc: BusinessUploadedDocument): SafeDocumentDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    documentType: doc.documentType,
    title: doc.title,
    description: doc.description,
    originalFileName: doc.fileMetadata.originalFileName,
    mimeType: doc.fileMetadata.mimeType,
    sizeBytes: doc.fileMetadata.sizeBytes,
    sha256Checksum: doc.fileMetadata.sha256Checksum,
    storageProvider: doc.fileMetadata.storageProvider,
    verificationStatus: doc.verificationStatus,
    verification: {
      reviewedBy: doc.verification?.reviewedBy,
      reviewedAt: doc.verification?.reviewedAt,
      remarks: doc.verification?.remarks,
    },
    version: doc.version,
    uploadedBy: doc.uploadedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function uploadBusinessDocument(params: {
  businessId: string;
  file?: Express.Multer.File;
  metadata: UploadDocumentMetadataInput;
  actor: AuthenticatedUser;
  storage: DocumentStorageProvider;
  requestId?: string;
}): Promise<SafeDocumentDto> {
  const { businessId, file, metadata, actor, storage, requestId } = params;

  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestError('A non-empty document file is required', 'FILE_REQUIRED');
  }

  const safeOriginalFileName = validateAndNormalizeDocumentFilename(
    file.originalname,
    file.mimetype
  );

  if (!verifyFileMagicBytes(file.buffer, file.mimetype)) {
    throw new BadRequestError(
      'Uploaded file contents do not match the declared MIME type',
      'INVALID_FILE_CONTENT'
    );
  }

  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  if (business.verificationStatus === 'under_review') {
    throw new ConflictError(
      'Documents cannot be modified while business verification is under review',
      'BUSINESS_UNDER_REVIEW'
    );
  }

  const stored = await storage.save({
    businessId: business._id.toString(),
    originalFileName: safeOriginalFileName,
    mimeType: file.mimetype as AllowedDocumentMimeType,
    buffer: file.buffer,
  });

  const allowsMultiple = MULTI_FILE_DOCUMENT_TYPES.includes(metadata.documentType);
  const logicalDocumentId = allowsMultiple
    ? `doc_${business._id.toString()}_${metadata.documentType}_${crypto.randomUUID().slice(0, 12)}`
    : `doc_${business._id.toString()}_${metadata.documentType}`;

  let nextVersion = 1;
  if (!allowsMultiple) {
    const previousLatest = await BusinessDocumentRecordModel.findOne({
      businessId: business._id,
      documentType: metadata.documentType,
    }).sort({ version: -1 });
    nextVersion = await allocateNextDocumentVersion(
      logicalDocumentId,
      previousLatest?.version ?? 0,
    );
    await BusinessDocumentRecordModel.updateMany(
      {
        businessId: business._id,
        documentType: metadata.documentType,
        isActive: true,
        version: { $lt: nextVersion },
      },
      { $set: { isActive: false } },
    );
  } else {
    nextVersion = await allocateNextDocumentVersion(logicalDocumentId, 0);
  }

  const record = await BusinessDocumentRecordModel.create({
    logicalDocumentId,
    documentScope: 'BUSINESS',
    businessId: business._id,
    ownerId: business.ownerId,
    documentType: metadata.documentType,
    title: metadata.title,
    description: metadata.description,
    fileMetadata: {
      originalFileName: file.originalname,
      storedFileName: stored.storedFileName,
      storageKey: stored.storageKey,
      storageProvider: stored.storageProvider,
      mimeType: file.mimetype as AllowedDocumentMimeType,
      sizeBytes: stored.sizeBytes,
      sha256Checksum: stored.sha256Checksum,
    },
    verificationStatus: 'pending',
    accessClassification: 'OWNER_PRIVATE',
    version: nextVersion,
    uploadedBy: actor.userId,
    isActive: true,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'DOCUMENT_UPLOADED',
    entityType: 'document',
    entityId: record._id.toString(),
    newState: {
      documentType: record.documentType,
      version: record.version,
      sizeBytes: record.fileMetadata.sizeBytes,
      mimeType: record.fileMetadata.mimeType,
    },
    requestId,
  });

  return toSafeDocumentDto(record);
}

export interface SafeDocumentVersionDto extends SafeDocumentDto {
  isLatest: boolean;
}

export async function listBusinessDocuments(businessId: string): Promise<SafeDocumentDto[]> {
  const docs = await BusinessDocumentRecordModel.find({
    businessId,
    isActive: true,
  }).sort({ createdAt: -1 });

  return docs.map(toSafeDocumentDto);
}

export async function listBusinessDocumentVersions(
  businessId: string,
  documentType?: string
): Promise<SafeDocumentVersionDto[]> {
  const query: Record<string, unknown> = { businessId };
  if (documentType && documentType.trim().length > 0) {
    query.documentType = documentType.trim();
  }

  const docs = await BusinessDocumentRecordModel.find(query).sort({
    documentType: 1,
    version: -1,
    createdAt: -1,
  });

  return docs.map((doc) => ({
    ...toSafeDocumentDto(doc),
    isLatest: doc.isActive,
  }));
}

export async function getBusinessDocumentMetadata(
  businessId: string,
  documentId: string
): Promise<SafeDocumentDto> {
  const doc = await BusinessDocumentRecordModel.findOne({
    _id: documentId,
    businessId,
    isActive: true,
  });

  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  return toSafeDocumentDto(doc);
}

export async function downloadBusinessDocument(
  businessId: string,
  documentId: string,
  storage: DocumentStorageProvider
): Promise<{
  buffer: Buffer;
  mimeType: string;
  originalFileName: string;
  sizeBytes: number;
}> {
  const doc = await BusinessDocumentRecordModel.findOne({
    _id: documentId,
    businessId,
    isActive: true,
  });

  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const buffer = await storage.readBuffer(doc.fileMetadata.storageKey);
  assertDocumentIntegrityOrThrow(buffer, doc.fileMetadata.sha256Checksum);

  return {
    buffer,
    mimeType: doc.fileMetadata.mimeType,
    originalFileName: doc.fileMetadata.originalFileName,
    sizeBytes: buffer.length,
  };
}

export async function deleteBusinessDocument(params: {
  businessId: string;
  documentId: string;
  actor: AuthenticatedUser;
  storage: DocumentStorageProvider;
  requestId?: string;
}): Promise<void> {
  const { businessId, documentId, actor, storage, requestId } = params;

  const [business, doc] = await Promise.all([
    BusinessModel.findOne({ _id: businessId, isActive: true }),
    BusinessDocumentRecordModel.findOne({ _id: documentId, businessId, isActive: true }),
  ]);

  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  if (business.verificationStatus === 'under_review') {
    throw new ConflictError(
      'Documents cannot be deleted while business verification is under review',
      'BUSINESS_UNDER_REVIEW'
    );
  }

  if (doc.verificationStatus === 'approved' && business.verificationStatus !== 'resubmission_required') {
    throw new ConflictError(
      'Approved documents cannot be deleted unless resubmission is requested',
      'APPROVED_DOCUMENT_LOCKED'
    );
  }

  doc.isActive = false;
  await doc.save();
  await storage.delete(doc.fileMetadata.storageKey);

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'DOCUMENT_DELETED',
    entityType: 'document',
    entityId: doc._id.toString(),
    previousState: {
      documentType: doc.documentType,
      version: doc.version,
      verificationStatus: doc.verificationStatus,
    },
    newState: { isActive: false },
    requestId,
  });
}
