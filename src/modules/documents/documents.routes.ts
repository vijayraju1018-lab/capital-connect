import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod/v3';
import { BadRequestError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import { createAuthenticateMiddleware, SharedAuthConfig } from '../auth';
import { DOCUMENT_TYPES } from '../business-owner/constants/business.constants';
import { uploadSingleDocument } from '../business-owner/middlewares/document-upload.middleware';
import {
  DOCUMENT_ACCESS_CLASSIFICATIONS,
  DOCUMENT_SCOPES,
} from '../business-owner/models/business-document.model';
import { DocumentStorageProvider } from '../business-owner/storage/document-storage.interface';
import { LocalDocumentStorageProvider } from '../business-owner/storage/local-document-storage';
import {
  archiveCentralDocument,
  getCentralDocumentMetadata,
  listCentralDocuments,
  listCentralDocumentVersions,
  readCentralDocumentBinary,
  uploadCentralDocument,
  uploadNewCentralDocumentVersion,
} from './central-document.service';
import { analyzeAuthorizedDocument } from './document-intelligence.service';
import { applySecureDocumentHeaders } from './document-storage.security';

const uploadCentralDocSchema = z.object({
  businessId: z.string().trim().regex(/^[0-9a-fA-F]{24}$/, 'Valid businessId required'),
  dealId: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Valid dealId required')
    .optional(),
  scope: z.enum(DOCUMENT_SCOPES).default('BUSINESS'),
  documentType: z.enum(DOCUMENT_TYPES),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(1000).optional(),
  changeSummary: z.string().trim().max(500).optional(),
  accessClassification: z.enum(DOCUMENT_ACCESS_CLASSIFICATIONS).optional(),
});

const uploadVersionSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(1000).optional(),
  changeSummary: z.string().trim().min(3).max(500),
});

const archiveDocSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export interface DocumentsRouterOptions {
  authConfig?: SharedAuthConfig;
  storage?: DocumentStorageProvider;
  uploadRateLimitMaxPerMinute?: number;
}

export function createDocumentsRouter(options: DocumentsRouterOptions = {}): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(options.authConfig);
  const storage = options.storage ?? new LocalDocumentStorageProvider();
  const uploadRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: options.uploadRateLimitMaxPerMinute ?? 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip ?? '127.0.0.1'),
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'DOCUMENT_UPLOAD_RATE_LIMITED',
          message: 'Too many document upload requests. Please wait a minute and try again.',
        },
        requestId: req.requestId,
      });
    },
  });

  router.use(authenticate);

  /**
   * POST /api/v1/documents
   * Uploads a new business or deal document through the unified secure storage pipeline.
   */
  router.post(
    '/',
    uploadRateLimiter,
    uploadSingleDocument,
    asyncHandler(async (req, res) => {
      const parsed = uploadCentralDocSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_VALIDATION_ERROR',
        );
      }

      const document = await uploadCentralDocument({
        auth: req.auth!,
        file: req.file,
        ...parsed.data,
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: 'Document uploaded successfully',
        data: { document },
      });
    }),
  );

  /**
   * GET /api/v1/documents
   * Lists documents strictly filtered by caller role, ownership, and deal participation.
   */
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const scopeRaw = typeof req.query.scope === 'string' ? req.query.scope : undefined;
      const scope =
        scopeRaw && (DOCUMENT_SCOPES as readonly string[]).includes(scopeRaw)
          ? (scopeRaw as (typeof DOCUMENT_SCOPES)[number])
          : undefined;

      const result = await listCentralDocuments({
        auth: req.auth!,
        businessId: typeof req.query.businessId === 'string' ? req.query.businessId : undefined,
        dealId: typeof req.query.dealId === 'string' ? req.query.dealId : undefined,
        scope,
        documentType:
          typeof req.query.documentType === 'string' ? req.query.documentType : undefined,
        includeArchived: req.query.includeArchived === 'true',
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 25,
      });

      sendSuccess(res, {
        message: 'Authorized documents retrieved',
        data: result,
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id
   * Returns sanitized metadata for a single authorized document (never leaks storageKey).
   */
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const document = await getCentralDocumentMetadata({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document metadata retrieved',
        data: { document },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/versions
   * Lists complete version history for an authorized logical document.
   */
  router.get(
    '/:id/versions',
    asyncHandler(async (req, res) => {
      const history = await listCentralDocumentVersions({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document version history retrieved',
        data: history,
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/versions
   * Uploads a new version of an existing logical document atomically without overwriting prior versions.
   */
  router.post(
    '/:id/versions',
    uploadRateLimiter,
    uploadSingleDocument,
    asyncHandler(async (req, res) => {
      const parsed = uploadVersionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_VALIDATION_ERROR',
        );
      }

      const document = await uploadNewCentralDocumentVersion({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        file: req.file,
        ...parsed.data,
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: `Document version v${document.version} uploaded successfully`,
        data: { document },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/download
   * Streams a SHA-256 verified binary download (supports ?version=N for historical versions).
   */
  router.get(
    '/:id/download',
    asyncHandler(async (req, res) => {
      const version = req.query.version !== undefined ? Number(req.query.version) : undefined;
      if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
        throw new BadRequestError('Invalid version query parameter', 'INVALID_VERSION');
      }

      const { buffer, doc } = await readCentralDocumentBinary({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        version,
        mode: 'download',
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      applySecureDocumentHeaders({
        res,
        mode: 'download',
        mimeType: doc.mimeType,
        fileName: doc.originalFileName,
        sizeBytes: buffer.length,
        sha256Checksum: doc.sha256Checksum,
        version: doc.version,
      });
      res.status(200).send(buffer);
    }),
  );

  /**
   * GET /api/v1/documents/:id/preview
   * Streams a SHA-256 verified sandboxed inline preview for permitted MIME types only.
   */
  router.get(
    '/:id/preview',
    asyncHandler(async (req, res) => {
      const version = req.query.version !== undefined ? Number(req.query.version) : undefined;
      if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
        throw new BadRequestError('Invalid version query parameter', 'INVALID_VERSION');
      }

      const { buffer, doc } = await readCentralDocumentBinary({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        version,
        mode: 'preview',
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      applySecureDocumentHeaders({
        res,
        mode: 'preview',
        mimeType: doc.mimeType,
        fileName: doc.originalFileName,
        sizeBytes: buffer.length,
        sha256Checksum: doc.sha256Checksum,
        version: doc.version,
      });
      res.status(200).send(buffer);
    }),
  );

  /**
   * POST /api/v1/documents/:id/archive
   * Non-destructive archival preserving all historical files and version metadata.
   */
  router.post(
    '/:id/archive',
    asyncHandler(async (req, res) => {
      const parsed = archiveDocSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_VALIDATION_ERROR',
        );
      }

      const result = await archiveCentralDocument({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        reason: parsed.data.reason,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document archived without destroying historical records',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/analyze
   * Runs authorized Document Intelligence (PDF text extraction, classification, GSTIN/PAN/CIN/date/amount extraction,
   * completeness, consistency, SHA-256 duplicate check, and calibrated confidence with human-review gating).
   */
  router.post(
    '/:id/analyze',
    asyncHandler(async (req, res) => {
      const analysis = await analyzeAuthorizedDocument({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document intelligence analysis completed',
        data: { analysis },
      });
    }),
  );

  return router;
}
