import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import {
  deleteBusinessDocument,
  downloadBusinessDocument,
  getBusinessDocumentMetadata,
  listBusinessDocuments,
  listBusinessDocumentVersions,
  uploadBusinessDocument,
} from '../services/document.service';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import {
  objectIdSchema,
  uploadDocumentMetadataSchema,
} from '../validators/business-owner.validators';

function parseDocumentId(documentId: string): string {
  const parsed = objectIdSchema.safeParse(documentId);
  if (!parsed.success) {
    throw new BadRequestError('Invalid document identifier', 'INVALID_IDENTIFIER', {
      field: 'documentId',
    });
  }
  return parsed.data;
}

function sanitizeContentDispositionFilename(filename: string): string {
  return filename.replace(/[\r\n"\\]/g, '_');
}

export function createDocumentControllers(storage: DocumentStorageProvider) {
  const uploadDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const metadata = uploadDocumentMetadataSchema.parse(req.body);
    const document = await uploadBusinessDocument({
      businessId: req.params.businessId,
      file: req.file,
      metadata,
      actor: req.user,
      storage,
      requestId: req.requestId,
    });

    sendSuccess(res, {
      statusCode: 201,
      message: 'Business document uploaded successfully',
      data: document,
    });
  });

  const listDocumentsHandler = asyncHandler(async (req: Request, res: Response) => {
    const documents = await listBusinessDocuments(req.params.businessId);
    sendSuccess(res, {
      message: 'Business documents retrieved successfully',
      data: documents,
    });
  });

  const listDocumentVersionsHandler = asyncHandler(async (req: Request, res: Response) => {
    const documentType =
      typeof req.query.documentType === 'string' ? req.query.documentType : undefined;
    const versions = await listBusinessDocumentVersions(req.params.businessId, documentType);
    sendSuccess(res, {
      message: 'Business document version history retrieved successfully',
      data: {
        businessId: req.params.businessId,
        totalVersions: versions.length,
        versions,
      },
    });
  });

  const getDocumentMetadataHandler = asyncHandler(async (req: Request, res: Response) => {
    const documentId = parseDocumentId(req.params.documentId);
    const document = await getBusinessDocumentMetadata(req.params.businessId, documentId);

    sendSuccess(res, {
      message: 'Business document metadata retrieved successfully',
      data: document,
    });
  });

  const downloadDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
    const documentId = parseDocumentId(req.params.documentId);
    const fileData = await downloadBusinessDocument(
      req.params.businessId,
      documentId,
      storage
    );

    const safeName = sanitizeContentDispositionFilename(fileData.originalFileName);
    res.setHeader('Content-Type', fileData.mimeType);
    res.setHeader('Content-Length', String(fileData.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(fileData.buffer);
  });

  const deleteDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const documentId = parseDocumentId(req.params.documentId);
    await deleteBusinessDocument({
      businessId: req.params.businessId,
      documentId,
      actor: req.user,
      storage,
      requestId: req.requestId,
    });

    sendSuccess(res, {
      message: 'Business document deleted successfully',
      data: { id: documentId, deleted: true },
    });
  });

  return {
    uploadDocumentHandler,
    listDocumentsHandler,
    listDocumentVersionsHandler,
    getDocumentMetadataHandler,
    downloadDocumentHandler,
    deleteDocumentHandler,
  };
}
