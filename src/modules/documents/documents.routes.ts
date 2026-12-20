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
import { MasterAiProviderService } from '../master-ai/providers/master-ai-provider.service';
import {
  archiveCentralDocument,
  getCentralDocumentMetadata,
  listCentralDocuments,
  listCentralDocumentVersions,
  readCentralDocumentBinary,
  uploadCentralDocument,
  uploadNewCentralDocumentVersion,
} from './central-document.service';
import {
  analyzeAuthorizedDocument,
  applyManualDocumentCorrection,
  approveAuthorizedDocument,
  compareAuthorizedDocumentVersions,
  getDocumentClassification,
  getDocumentFinancialExtraction,
  getDocumentOcrResults,
  getDocumentProcessingStatus,
  getDocumentReviewHistory,
  getOrGenerateDocumentAiSummary,
  getPersistedDocumentIntelligence,
  rejectAuthorizedDocument,
  submitDocumentForReview,
} from './document-intelligence.service';
import { applySecureDocumentHeaders } from './document-storage.security';
import {
  FINANCIAL_METRIC_KEYS,
  PHASE4_DOCUMENT_CATEGORIES,
} from './financial-extraction.service';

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

const analyzeBodySchema = z.object({
  forceReprocess: z.boolean().optional(),
});

const financialMetricOverrideSchema = z
  .object({
    amountPaise: z.number().finite(),
    currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
    unit: z
      .enum(['INR', 'INR_THOUSANDS', 'INR_LAKHS', 'INR_CRORES', 'USD', 'EUR', 'GBP'])
      .optional(),
    pageNumber: z.number().int().min(1).nullable().optional(),
  })
  .nullable();

const financialMetricsOverrideMap = Object.fromEntries(
  FINANCIAL_METRIC_KEYS.map((k) => [k, financialMetricOverrideSchema.optional()]),
) as Record<(typeof FINANCIAL_METRIC_KEYS)[number], z.ZodOptional<typeof financialMetricOverrideSchema>>;

const manualCorrectionSchema = z.object({
  correctedCategory: z
    .enum([
      'gst_certificate',
      'pan_card',
      'cin_certificate',
      'udyam_certificate',
      'invoice',
      'purchase_order',
      'financial_statement',
      'project_document',
      'term_sheet_or_agreement',
      'identity_or_address_proof',
      'unknown',
    ])
    .optional(),
  correctedDocumentCategory: z.enum(PHASE4_DOCUMENT_CATEGORIES).optional(),
  correctedEntities: z
    .object({
      gstins: z.array(z.string().trim().min(5).max(32)).max(10).optional(),
      pans: z.array(z.string().trim().min(5).max(32)).max(10).optional(),
      cins: z.array(z.string().trim().min(5).max(32)).max(10).optional(),
      udyams: z.array(z.string().trim().min(5).max(40)).max(10).optional(),
      dates: z.array(z.string().trim().min(6).max(20)).max(25).optional(),
      financialAmountsInr: z
        .array(
          z.object({
            raw: z.string().trim().min(1).max(60),
            numericInr: z.number().nonnegative(),
          }),
        )
        .max(25)
        .optional(),
    })
    .optional(),
  correctedFinancialMetrics: z.object(financialMetricsOverrideMap).optional(),
  correctedReportingPeriod: z.string().trim().min(2).max(60).nullable().optional(),
  correctedCurrency: z.enum(['INR', 'USD', 'EUR', 'GBP']).nullable().optional(),
  correctionNote: z.string().trim().min(5).max(500),
});

const reviewSubmitSchema = z.object({
  comments: z.string().trim().max(500).optional(),
});

const approveDocSchema = z.object({
  comments: z.string().trim().max(500).optional(),
});

const rejectDocSchema = z.object({
  rejectionReason: z.string().trim().min(5).max(500),
  comments: z.string().trim().max(500).optional(),
  allowResubmission: z.boolean().optional(),
});

const summaryRefreshSchema = z.object({
  refresh: z.boolean().optional(),
});

export interface DocumentsRouterOptions {
  authConfig?: SharedAuthConfig;
  storage?: DocumentStorageProvider;
  providerService?: MasterAiProviderService;
  uploadRateLimitMaxPerMinute?: number;
  analyzeRateLimitMaxPerMinute?: number;
}

export function createDocumentsRouter(options: DocumentsRouterOptions = {}): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(options.authConfig);
  const storage = options.storage ?? new LocalDocumentStorageProvider();
  const providerService = options.providerService ?? new MasterAiProviderService();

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

  const analyzeRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: options.analyzeRateLimitMaxPerMinute ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip ?? '127.0.0.1'),
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'DOCUMENT_PROCESSING_RATE_LIMITED',
          message: 'Too many OCR/Document Intelligence requests. Please wait a minute and try again.',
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
   * GET /api/v1/documents/:id/versions/compare
   * Compares two versions of an authorized logical document (?fromVersion=1&toVersion=2).
   */
  router.get(
    '/:id/versions/compare',
    analyzeRateLimiter,
    asyncHandler(async (req, res) => {
      const fromVersion =
        req.query.fromVersion !== undefined ? Number(req.query.fromVersion) : undefined;
      const toVersion =
        req.query.toVersion !== undefined ? Number(req.query.toVersion) : undefined;
      if (
        (fromVersion !== undefined && (!Number.isInteger(fromVersion) || fromVersion < 1)) ||
        (toVersion !== undefined && (!Number.isInteger(toVersion) || toVersion < 1))
      ) {
        throw new BadRequestError('Invalid fromVersion or toVersion query parameter', 'INVALID_VERSION');
      }

      const comparison = await compareAuthorizedDocumentVersions({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        fromVersion,
        toVersion,
        storage,
        providerService,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document version comparison completed',
        data: { comparison },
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
   * Runs authorized Document Intelligence (native PDF extraction, Tesseract OCR for scanned PDFs & images,
   * 14-category classification, 13-field financial extraction, AI summary, completeness, duplicate check).
   */
  router.post(
    '/:id/analyze',
    analyzeRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = analyzeBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError('Invalid analyze options', 'DOCUMENT_ANALYZE_VALIDATION_ERROR');
      }

      const analysis = await analyzeAuthorizedDocument({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        storage,
        providerService,
        forceReprocess: parsed.data.forceReprocess,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document intelligence analysis completed',
        data: { analysis },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/status
   * Returns current workflow status, processing attempts, and OCR runtime availability.
   */
  router.get(
    '/:id/status',
    asyncHandler(async (req, res) => {
      const status = await getDocumentProcessingStatus({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document processing status retrieved',
        data: { status },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/ocr
   * Returns OCR extraction details (pages, confidence, rotation, warnings, text preview).
   */
  router.get(
    '/:id/ocr',
    asyncHandler(async (req, res) => {
      const ocr = await getDocumentOcrResults({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document OCR results retrieved',
        data: { ocr },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/classification
   * Returns 14-category classification result, confidence, evidence, and review requirement.
   */
  router.get(
    '/:id/classification',
    asyncHandler(async (req, res) => {
      const classification = await getDocumentClassification({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document classification retrieved',
        data: { classification },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/financials
   * Returns 13-field structured financial extraction (always pending review; never overwrites ledger).
   */
  router.get(
    '/:id/financials',
    asyncHandler(async (req, res) => {
      const financials = await getDocumentFinancialExtraction({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document financial extraction retrieved',
        data: { financials },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/summary
   * Retrieves the prompt-injection-safe AI document summary (generates if not yet analyzed).
   */
  router.get(
    '/:id/summary',
    analyzeRateLimiter,
    asyncHandler(async (req, res) => {
      const result = await getOrGenerateDocumentAiSummary({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        refresh: req.query.refresh === 'true',
        providerService,
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, {
        message: 'Document AI summary retrieved',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/summary
   * Generates or refreshes the prompt-injection-safe AI document summary.
   */
  router.post(
    '/:id/summary',
    analyzeRateLimiter,
    asyncHandler(async (req, res) => {
      const parsed = summaryRefreshSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError('Invalid summary request body', 'DOCUMENT_SUMMARY_VALIDATION_ERROR');
      }

      const result = await getOrGenerateDocumentAiSummary({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        refresh: parsed.data.refresh ?? true,
        providerService,
        storage,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, {
        message: 'Document AI summary generated',
        data: result,
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/intelligence
   * Returns the latest persisted Document Intelligence record and manual correction history.
   */
  router.get(
    '/:id/intelligence',
    asyncHandler(async (req, res) => {
      const data = await getPersistedDocumentIntelligence({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document intelligence record retrieved',
        data,
      });
    }),
  );

  /**
   * PATCH /api/v1/documents/:id/intelligence/correction
   * Allows authorized Business Owner or Admin Reviewer to submit manual category, entity, or financial corrections.
   * Never auto-approves the document or modifies ledger records.
   */
  router.patch(
    '/:id/intelligence/correction',
    asyncHandler(async (req, res) => {
      const parsed = manualCorrectionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_CORRECTION_VALIDATION_ERROR',
        );
      }

      const result = await applyManualDocumentCorrection({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        correctedCategory: parsed.data.correctedCategory,
        correctedDocumentCategory: parsed.data.correctedDocumentCategory,
        correctedEntities: parsed.data.correctedEntities,
        correctedFinancialMetrics: parsed.data.correctedFinancialMetrics,
        correctedReportingPeriod: parsed.data.correctedReportingPeriod,
        correctedCurrency: parsed.data.correctedCurrency,
        correctionNote: parsed.data.correctionNote,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Manual document intelligence correction saved (pending authorized human review)',
        data: result,
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/review/submit
   * Submits a document version for authorized human reviewer approval (PENDING_REVIEW).
   */
  router.post(
    '/:id/review/submit',
    asyncHandler(async (req, res) => {
      const parsed = reviewSubmitSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_REVIEW_VALIDATION_ERROR',
        );
      }

      const submission = await submitDocumentForReview({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        comments: parsed.data.comments,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document submitted for authorized human review',
        data: { submission },
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/approve
   * Approves a document version. Strictly restricted to authorized Admin/Verifier reviewers.
   */
  router.post(
    '/:id/approve',
    asyncHandler(async (req, res) => {
      const parsed = approveDocSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_APPROVAL_VALIDATION_ERROR',
        );
      }

      const approval = await approveAuthorizedDocument({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        comments: parsed.data.comments,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document approved by authorized reviewer',
        data: { approval },
      });
    }),
  );

  /**
   * POST /api/v1/documents/:id/reject
   * Rejects a document version with mandatory rejection reason. Restricted to Admin/Verifier reviewers.
   */
  router.post(
    '/:id/reject',
    asyncHandler(async (req, res) => {
      const parsed = rejectDocSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'DOCUMENT_REJECTION_VALIDATION_ERROR',
        );
      }

      const rejection = await rejectAuthorizedDocument({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
        rejectionReason: parsed.data.rejectionReason,
        comments: parsed.data.comments,
        allowResubmission: parsed.data.allowResubmission,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        message: 'Document rejected by authorized reviewer',
        data: { rejection },
      });
    }),
  );

  /**
   * GET /api/v1/documents/:id/review-history
   * Returns complete review, manual correction, approval, and audit history.
   */
  router.get(
    '/:id/review-history',
    asyncHandler(async (req, res) => {
      const history = await getDocumentReviewHistory({
        auth: req.auth!,
        documentId: String(req.params.id ?? ''),
      });
      sendSuccess(res, {
        message: 'Document review history retrieved',
        data: { history },
      });
    }),
  );

  return router;
}
