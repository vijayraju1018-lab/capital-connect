import crypto from 'node:crypto';
import mongoose, { Model, Schema, Types } from 'mongoose';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import { SecurityEventModel, SrinuAuthContext } from '../auth';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
} from '../business-owner/models';
import { DocumentStorageProvider } from '../business-owner/storage/document-storage.interface';
import { LocalDocumentStorageProvider } from '../business-owner/storage/local-document-storage';
import { MasterAiProviderService } from '../master-ai/providers/master-ai-provider.service';
import {
  getCentralDocumentMetadata,
  listCentralDocumentVersions,
  readCentralDocumentBinary,
} from './central-document.service';
import {
  classifyDocumentDetailed,
  computeDocumentVersionDiff,
  DocumentAiSummaryBlock,
  DocumentVersionComparisonResult,
  extractFinancialDataFromPages,
  FINANCIAL_METRIC_KEYS,
  FinancialMetricKey,
  generateAiDocumentSummary,
  LegacyClassifiedDocumentCategory,
  mapLegacyCategoryToPhase4,
  mapPhase4CategoryToLegacy,
  PHASE4_DOCUMENT_CATEGORIES,
  Phase4DocumentCategory,
  StructuredFinancialExtraction,
} from './financial-extraction.service';
import {
  DocumentExtractionMethod,
  extractDocumentTextWithOcr,
  ExtractedPageResult,
  extractTextFromPdfBufferNativeFallback,
  getOcrRuntimeStatus,
} from './ocr-extraction.service';

export type ClassifiedDocumentCategory = LegacyClassifiedDocumentCategory;

export type DocumentProcessingStatus = 'COMPLETED' | 'OCR_REQUIRED' | 'FAILED';

export type DocumentWorkflowStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'EXTRACTED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED';

export type DocumentReviewStatus =
  | 'PENDING_HUMAN_REVIEW'
  | 'CORRECTED_PENDING_REVIEW'
  | 'REVIEWED';

export interface ManualFinancialCorrectionOverride {
  amountPaise: number;
  currency?: 'INR' | 'USD' | 'EUR' | 'GBP';
  unit?: 'INR' | 'INR_THOUSANDS' | 'INR_LAKHS' | 'INR_CRORES' | 'USD' | 'EUR' | 'GBP';
  pageNumber?: number | null;
}

export interface ManualDocumentCorrectionEntry {
  correctedByUserId: string;
  correctedByRole: string;
  correctedAt: string;
  correctedCategory?: ClassifiedDocumentCategory;
  correctedDocumentCategory?: Phase4DocumentCategory;
  correctedEntities?: Partial<ExtractedDocumentEntities>;
  correctedFinancialMetrics?: Partial<Record<FinancialMetricKey, ManualFinancialCorrectionOverride | null>>;
  correctedReportingPeriod?: string | null;
  correctedCurrency?: 'INR' | 'USD' | 'EUR' | 'GBP' | null;
  correctionNote: string;
}

export interface DocumentReviewHistoryEntry {
  action:
    | 'ANALYZED'
    | 'SUBMITTED_FOR_REVIEW'
    | 'CORRECTED'
    | 'APPROVED'
    | 'REJECTED'
    | 'RESUBMITTED';
  actorUserId: string;
  actorRole: string;
  timestamp: string;
  previousWorkflowStatus: DocumentWorkflowStatus;
  newWorkflowStatus: DocumentWorkflowStatus;
  comments?: string;
  rejectionReason?: string;
}

export interface ExtractedDocumentEntities {
  gstins: string[];
  pans: string[];
  cins: string[];
  udyams: string[];
  dates: string[];
  financialAmountsInr: Array<{ raw: string; numericInr: number }>;
}

export interface DocumentConsistencyWarning {
  code: string;
  severity: 'LOW' | 'MODERATE' | 'HIGH';
  message: string;
}

export interface StoredPageMetadata {
  pageNumber: number;
  method: ExtractedPageResult['method'];
  textLength: number;
  textPreview: string;
  confidence: number;
  rotationDegrees: number;
  warnings: string[];
}

export interface DocumentIntelligenceResult {
  documentId: string;
  logicalDocumentId: string;
  businessId: string;
  originalFileName: string;
  mimeType: string;
  sha256Checksum: string;
  version: number;
  workflowStatus: DocumentWorkflowStatus;
  extractionMethod: DocumentExtractionMethod;
  ocrApplied: boolean;
  ocrEngine: 'tesseract.js' | 'none';
  pageCount: number;
  pages: StoredPageMetadata[];
  rotationDetectedDegrees: number;
  ocrWarnings: string[];
  processingStatus: DocumentProcessingStatus;
  processingFailureMessage?: string;
  processingAttempts: number;
  reusedCachedResult: boolean;
  ocrRequired: boolean;
  extractedTextLength: number;
  extractedTextPreview: string;
  classifiedCategory: ClassifiedDocumentCategory;
  documentCategory: Phase4DocumentCategory;
  classificationConfidence: number;
  classificationEvidence: string[];
  classificationReviewRequired: boolean;
  declaredDocumentType: string;
  entities: ExtractedDocumentEntities;
  financialExtraction: StructuredFinancialExtraction;
  aiSummary: DocumentAiSummaryBlock;
  missingFields: string[];
  completenessCheck: {
    requiredDocumentTypes: string[];
    presentDocumentTypes: string[];
    missingDocumentTypes: string[];
    completenessPercent: number;
  };
  duplicateCheck: {
    duplicateDetected: boolean;
    matchingDocumentIds: string[];
  };
  consistencyWarnings: DocumentConsistencyWarning[];
  confidenceScore: number; // 0.00 - 1.00
  requiresHumanReview: boolean;
  reviewStatus: DocumentReviewStatus;
  humanReviewReasons: string[];
  manualCorrections: ManualDocumentCorrectionEntry[];
  reviewHistory: DocumentReviewHistoryEntry[];
  reviewerComments?: string;
  rejectionReason?: string;
  summary: string;
  sourceReferences: Array<{
    documentId: string;
    fileName: string;
    version: number;
    sha256Prefix: string;
    pageNumbers?: number[];
  }>;
  safeguards: {
    autoApproved: false;
    financialRecordsModified: false;
    note: string;
  };
  analyzedAt: string;
}

export interface DocumentIntelligenceRecordDocument {
  _id: Types.ObjectId;
  documentId: Types.ObjectId;
  logicalDocumentId: string;
  businessId: Types.ObjectId;
  version: number;
  sha256Checksum: string;
  originalFileName: string;
  mimeType: string;
  workflowStatus: DocumentWorkflowStatus;
  processingLockId?: string | null;
  processingStartedAt?: Date | null;
  processingAttempts: number;
  extractionMethod: DocumentExtractionMethod;
  ocrApplied: boolean;
  ocrEngine: 'tesseract.js' | 'none';
  pageCount: number;
  pages: StoredPageMetadata[];
  rotationDetectedDegrees: number;
  ocrWarnings: string[];
  processingStatus: DocumentProcessingStatus;
  processingFailureMessage?: string;
  ocrRequired: boolean;
  extractedTextLength: number;
  extractedTextPreview: string;
  extractedFullText?: string;
  classifiedCategory: ClassifiedDocumentCategory;
  documentCategory: Phase4DocumentCategory;
  classificationConfidence: number;
  classificationEvidence: string[];
  classificationReviewRequired: boolean;
  declaredDocumentType: string;
  entities: ExtractedDocumentEntities;
  financialExtraction?: StructuredFinancialExtraction;
  aiSummary?: DocumentAiSummaryBlock;
  missingFields: string[];
  consistencyWarnings: DocumentConsistencyWarning[];
  confidenceScore: number;
  requiresHumanReview: boolean;
  reviewStatus: DocumentReviewStatus;
  humanReviewReasons: string[];
  manualCorrections: ManualDocumentCorrectionEntry[];
  reviewHistory: DocumentReviewHistoryEntry[];
  reviewerComments?: string;
  rejectionReason?: string;
  approvedByUserId?: Types.ObjectId;
  approvedAt?: Date;
  rejectedByUserId?: Types.ObjectId;
  rejectedAt?: Date;
  summary: string;
  analyzedByUserId?: Types.ObjectId;
  analyzedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const documentIntelligenceRecordSchema = new Schema<DocumentIntelligenceRecordDocument>(
  {
    documentId: { type: Schema.Types.ObjectId, required: true, unique: true, index: true },
    logicalDocumentId: { type: String, required: true, index: true },
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    version: { type: Number, required: true, default: 1 },
    sha256Checksum: { type: String, required: true },
    originalFileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    workflowStatus: {
      type: String,
      enum: ['UPLOADED', 'PROCESSING', 'EXTRACTED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'],
      required: true,
      default: 'PENDING_REVIEW',
      index: true,
    },
    processingLockId: { type: String, default: null },
    processingStartedAt: { type: Date, default: null },
    processingAttempts: { type: Number, required: true, default: 0 },
    extractionMethod: {
      type: String,
      enum: [
        'pdf_text_stream',
        'pdf_native_multi_page',
        'pdf_scanned_ocr',
        'pdf_hybrid_ocr',
        'image_ocr',
        'image_ocr_unavailable',
        'unreadable',
      ],
      required: true,
    },
    ocrApplied: { type: Boolean, required: true, default: false },
    ocrEngine: { type: String, enum: ['tesseract.js', 'none'], required: true, default: 'none' },
    pageCount: { type: Number, required: true, default: 1 },
    pages: { type: Schema.Types.Mixed, default: [] },
    rotationDetectedDegrees: { type: Number, required: true, default: 0 },
    ocrWarnings: { type: [String], default: [] },
    processingStatus: {
      type: String,
      enum: ['COMPLETED', 'OCR_REQUIRED', 'FAILED'],
      required: true,
    },
    processingFailureMessage: { type: String },
    ocrRequired: { type: Boolean, required: true, default: false },
    extractedTextLength: { type: Number, required: true, default: 0 },
    extractedTextPreview: { type: String, required: true, default: '' },
    extractedFullText: { type: String, default: '' },
    classifiedCategory: { type: String, required: true },
    documentCategory: {
      type: String,
      enum: PHASE4_DOCUMENT_CATEGORIES,
      required: true,
      default: 'other_document',
    },
    classificationConfidence: { type: Number, required: true, default: 0.5 },
    classificationEvidence: { type: [String], default: [] },
    classificationReviewRequired: { type: Boolean, required: true, default: true },
    declaredDocumentType: { type: String, required: true },
    entities: { type: Schema.Types.Mixed, required: true },
    financialExtraction: { type: Schema.Types.Mixed },
    aiSummary: { type: Schema.Types.Mixed },
    missingFields: { type: [String], default: [] },
    consistencyWarnings: { type: Schema.Types.Mixed, default: [] },
    confidenceScore: { type: Number, required: true },
    requiresHumanReview: { type: Boolean, required: true, default: true },
    reviewStatus: {
      type: String,
      enum: ['PENDING_HUMAN_REVIEW', 'CORRECTED_PENDING_REVIEW', 'REVIEWED'],
      required: true,
      default: 'PENDING_HUMAN_REVIEW',
      index: true,
    },
    humanReviewReasons: { type: [String], default: [] },
    manualCorrections: { type: Schema.Types.Mixed, default: [] },
    reviewHistory: { type: Schema.Types.Mixed, default: [] },
    reviewerComments: { type: String },
    rejectionReason: { type: String },
    approvedByUserId: { type: Schema.Types.ObjectId },
    approvedAt: { type: Date },
    rejectedByUserId: { type: Schema.Types.ObjectId },
    rejectedAt: { type: Date },
    summary: { type: String, required: true },
    analyzedByUserId: { type: Schema.Types.ObjectId },
    analyzedAt: { type: Date, required: true },
  },
  {
    collection: 'document_intelligence_records',
    timestamps: true,
  },
);

documentIntelligenceRecordSchema.index({ businessId: 1, updatedAt: -1 });
documentIntelligenceRecordSchema.index({ logicalDocumentId: 1, version: -1 });

export const DocumentIntelligenceRecordModel: Model<DocumentIntelligenceRecordDocument> =
  (mongoose.models.DocumentIntelligenceRecord as Model<DocumentIntelligenceRecordDocument>) ||
  mongoose.model<DocumentIntelligenceRecordDocument>(
    'DocumentIntelligenceRecord',
    documentIntelligenceRecordSchema,
  );

const REQUIRED_CORE_BUSINESS_DOCS = [
  'business_registration_certificate',
  'pan_card',
  'gst_certificate',
  'owner_identity_proof',
  'address_proof',
] as const;

const AUTHORIZED_REVIEWER_ROLES = new Set([
  'ADMIN',
  'SUPER_ADMIN',
  'BUSINESS_VERIFIER',
  'INVESTOR_VERIFIER',
  'COMPLIANCE_REVIEWER',
]);

const PROCESSING_LOCK_STALE_MS = 2 * 60 * 1000; // 2 minutes stale lock recovery for safe retries

/**
 * Re-exported native zlib PDF text extractor for backwards compatibility with existing unit tests.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  return extractTextFromPdfBufferNativeFallback(buffer);
}

export function extractEntitiesFromText(text: string): ExtractedDocumentEntities {
  const upper = text.toUpperCase();
  const gstins = Array.from(
    new Set(upper.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g) ?? []),
  );
  const pans = Array.from(new Set(upper.match(/\b[A-Z]{5}\d{4}[A-Z]\b/g) ?? [])).filter(
    (pan) => !gstins.some((g) => g.includes(pan)),
  );
  const cins = Array.from(
    new Set(upper.match(/\b[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/g) ?? []),
  );
  const udyams = Array.from(
    new Set(upper.match(/\bUDYAM-[A-Z]{2}-\d{2}-\d{7}\b/g) ?? []),
  );

  const dateMatches = [
    ...(text.match(/\b20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g) ?? []),
    ...(text.match(/\b(?:0[1-9]|[12]\d|3[01])[/.-](?:0[1-9]|1[0-2])[/.-]20\d{2}\b/g) ?? []),
  ];
  const dates = Array.from(new Set(dateMatches));

  const amountMatches =
    text.match(/(?:INR|Rs\.?|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi) ?? [];
  const financialAmountsInr: Array<{ raw: string; numericInr: number }> = [];
  const seenAmounts = new Set<string>();
  for (const raw of amountMatches) {
    const numStr = raw.replace(/(?:INR|Rs\.?|₹|\s|,)/gi, '');
    const numericInr = Number(numStr);
    if (Number.isFinite(numericInr) && numericInr > 0 && !seenAmounts.has(raw.trim())) {
      seenAmounts.add(raw.trim());
      financialAmountsInr.push({ raw: raw.trim(), numericInr });
    }
  }

  return { gstins, pans, cins, udyams, dates, financialAmountsInr };
}

export function classifyDocumentText(
  text: string,
  entities: ExtractedDocumentEntities,
  declaredDocumentType: string,
): ClassifiedDocumentCategory {
  const detailed = classifyDocumentDetailed({
    text,
    entities,
    declaredDocumentType,
    extractionConfidence: 0.9,
  });
  return detailed.legacyCategory;
}

function toActorObjectId(userId: string): Types.ObjectId | undefined {
  return /^[0-9a-fA-F]{24}$/.test(userId) ? new Types.ObjectId(userId) : undefined;
}

function inferWorkflowStatus(
  verificationStatus: string,
  record: DocumentIntelligenceRecordDocument | null,
): DocumentWorkflowStatus {
  if (verificationStatus === 'approved') return 'APPROVED';
  if (verificationStatus === 'rejected' || verificationStatus === 'resubmission_required') {
    return 'REJECTED';
  }
  if (!record) return 'UPLOADED';
  return record.workflowStatus ?? 'PENDING_REVIEW';
}

function buildStoredPages(pages: readonly ExtractedPageResult[]): StoredPageMetadata[] {
  return pages.map((p) => ({
    pageNumber: p.pageNumber,
    method: p.method,
    textLength: p.textLength,
    textPreview: p.text.slice(0, 240),
    confidence: p.confidence,
    rotationDegrees: p.rotationDegrees,
    warnings: p.warnings,
  }));
}

async function computeBusinessCompletenessAndDuplicates(params: {
  businessId: Types.ObjectId;
  documentId: string;
  sha256Checksum: string;
}) {
  const [business, activeBizDocs, duplicateDocs] = await Promise.all([
    BusinessModel.findById(params.businessId).select('identifiers businessName').lean(),
    BusinessDocumentRecordModel.find({
      businessId: params.businessId,
      documentScope: 'BUSINESS',
      isActive: true,
      archivedAt: { $exists: false },
    })
      .select('documentType')
      .lean(),
    BusinessDocumentRecordModel.find({
      businessId: params.businessId,
      'fileMetadata.sha256Checksum': params.sha256Checksum,
      _id: { $ne: new Types.ObjectId(params.documentId) },
    })
      .select('_id')
      .lean(),
  ]);

  const presentTypes = Array.from(new Set(activeBizDocs.map((d) => String(d.documentType))));
  const missingTypes = REQUIRED_CORE_BUSINESS_DOCS.filter((reqType) => !presentTypes.includes(reqType));
  const completenessPercent = Math.round(
    ((REQUIRED_CORE_BUSINESS_DOCS.length - missingTypes.length) / REQUIRED_CORE_BUSINESS_DOCS.length) *
      100,
  );
  const duplicateIds = duplicateDocs.map((d) => d._id.toString());

  return {
    business,
    completenessCheck: {
      requiredDocumentTypes: [...REQUIRED_CORE_BUSINESS_DOCS],
      presentDocumentTypes: presentTypes,
      missingDocumentTypes: [...missingTypes],
      completenessPercent,
    },
    duplicateCheck: {
      duplicateDetected: duplicateIds.length > 0,
      matchingDocumentIds: duplicateIds,
    },
  };
}

/**
 * Performs authorized, evidence-backed Document Intelligence analysis on a stored document:
 * 1. Enforces RBAC & SHA-256 verification via readCentralDocumentBinary()
 * 2. Prevents duplicate concurrent processing via atomic MongoDB lock (safe retries supported)
 * 3. Reuses native PDF extraction for text-based PDFs and runs real Tesseract.js OCR for scanned PDFs & images
 * 4. Runs 14-category classification, 13-field structured financial extraction, and prompt-injection-safe AI summarization
 * 5. Never auto-approves documents and never overwrites verified business financial records
 */
export async function analyzeAuthorizedDocument(params: {
  auth: SrinuAuthContext;
  documentId: string;
  storage?: DocumentStorageProvider;
  providerService?: MasterAiProviderService;
  forceReprocess?: boolean;
  requestId?: string;
  ipAddress?: string;
}): Promise<DocumentIntelligenceResult> {
  const storage = params.storage ?? new LocalDocumentStorageProvider();
  // Always enforce document-level RBAC and ownership first
  const docMeta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const docObjId = new Types.ObjectId(docMeta.id);
  const bizObjId = new Types.ObjectId(docMeta.businessId);
  const actorObjId = toActorObjectId(params.auth.userId);
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - PROCESSING_LOCK_STALE_MS);

  const existingRecord = await DocumentIntelligenceRecordModel.findOne({ documentId: docObjId }).lean();

  // Never silently overwrite an already approved document version via forceReprocess
  if (
    params.forceReprocess &&
    (docMeta.verificationStatus === 'approved' || existingRecord?.workflowStatus === 'APPROVED')
  ) {
    throw new ConflictError(
      'Approved documents cannot be reprocessed or overwritten; upload a new document version instead.',
      'APPROVED_DOCUMENT_LOCKED',
    );
  }

  // Duplicate concurrent processing guard
  if (
    existingRecord &&
    existingRecord.workflowStatus === 'PROCESSING' &&
    existingRecord.processingLockId &&
    existingRecord.processingStartedAt &&
    new Date(existingRecord.processingStartedAt) > staleCutoff
  ) {
    throw new ConflictError(
      'Document is currently being processed. Please wait for the active OCR/extraction run to finish.',
      'DOCUMENT_ALREADY_PROCESSING',
    );
  }

  // Idempotent reuse when already processed for the exact same SHA-256 unless forceReprocess=true or previous failed
  if (
    !params.forceReprocess &&
    existingRecord &&
    existingRecord.sha256Checksum === docMeta.sha256Checksum &&
    existingRecord.processingStatus === 'COMPLETED' &&
    existingRecord.financialExtraction &&
    existingRecord.aiSummary &&
    existingRecord.documentCategory
  ) {
    const { completenessCheck, duplicateCheck } = await computeBusinessCompletenessAndDuplicates({
      businessId: bizObjId,
      documentId: docMeta.id,
      sha256Checksum: docMeta.sha256Checksum,
    });
    const wfStatus = inferWorkflowStatus(docMeta.verificationStatus, existingRecord);
    return {
      documentId: docMeta.id,
      logicalDocumentId: docMeta.logicalDocumentId,
      businessId: docMeta.businessId,
      originalFileName: docMeta.originalFileName,
      mimeType: docMeta.mimeType,
      sha256Checksum: docMeta.sha256Checksum,
      version: docMeta.version,
      workflowStatus: wfStatus,
      extractionMethod: existingRecord.extractionMethod,
      ocrApplied: existingRecord.ocrApplied ?? false,
      ocrEngine: existingRecord.ocrEngine ?? 'none',
      pageCount: existingRecord.pageCount ?? 1,
      pages: existingRecord.pages ?? [],
      rotationDetectedDegrees: existingRecord.rotationDetectedDegrees ?? 0,
      ocrWarnings: existingRecord.ocrWarnings ?? [],
      processingStatus: existingRecord.processingStatus,
      processingFailureMessage: existingRecord.processingFailureMessage,
      processingAttempts: existingRecord.processingAttempts ?? 1,
      reusedCachedResult: true,
      ocrRequired: existingRecord.ocrRequired,
      extractedTextLength: existingRecord.extractedTextLength,
      extractedTextPreview: existingRecord.extractedTextPreview,
      classifiedCategory: existingRecord.classifiedCategory,
      documentCategory: existingRecord.documentCategory,
      classificationConfidence: existingRecord.classificationConfidence ?? existingRecord.confidenceScore,
      classificationEvidence: existingRecord.classificationEvidence ?? [],
      classificationReviewRequired: existingRecord.classificationReviewRequired ?? true,
      declaredDocumentType: docMeta.documentType,
      entities: existingRecord.entities,
      financialExtraction: existingRecord.financialExtraction,
      aiSummary: existingRecord.aiSummary,
      missingFields: existingRecord.missingFields ?? [],
      completenessCheck,
      duplicateCheck,
      consistencyWarnings: existingRecord.consistencyWarnings ?? [],
      confidenceScore: existingRecord.confidenceScore,
      requiresHumanReview: existingRecord.requiresHumanReview,
      reviewStatus: existingRecord.reviewStatus,
      humanReviewReasons: existingRecord.humanReviewReasons ?? [],
      manualCorrections: existingRecord.manualCorrections ?? [],
      reviewHistory: existingRecord.reviewHistory ?? [],
      reviewerComments: existingRecord.reviewerComments,
      rejectionReason: existingRecord.rejectionReason,
      summary: existingRecord.summary,
      sourceReferences: [
        {
          documentId: docMeta.id,
          fileName: docMeta.originalFileName,
          version: docMeta.version,
          sha256Prefix: docMeta.sha256Checksum.slice(0, 12),
          pageNumbers: existingRecord.financialExtraction.pageReferences,
        },
      ],
      safeguards: {
        autoApproved: false,
        financialRecordsModified: false,
        note: 'AI Document Intelligence is strictly advisory. Only an authorized Admin can approve business verification or documents.',
      },
      analyzedAt: new Date(existingRecord.analyzedAt).toISOString(),
    };
  }

  // Only read & SHA-256 verify binary from storage when extraction actually executes
  const { buffer, doc } = await readCentralDocumentBinary({
    auth: params.auth,
    documentId: params.documentId,
    mode: 'download',
    storage,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  // Acquire atomic processing lock (UPLOADED -> PROCESSING)
  const lockId = `lock_${crypto.randomUUID()}`;
  const prevWorkflowStatus: DocumentWorkflowStatus = existingRecord
    ? inferWorkflowStatus(doc.verificationStatus, existingRecord)
    : 'UPLOADED';

  try {
    await DocumentIntelligenceRecordModel.findOneAndUpdate(
      {
        documentId: docObjId,
        $or: [
          { processingLockId: null },
          { processingLockId: { $exists: false } },
          { processingStartedAt: { $lte: staleCutoff } },
          { workflowStatus: { $ne: 'PROCESSING' } },
        ],
      },
      {
        $set: {
          workflowStatus: 'PROCESSING',
          processingLockId: lockId,
          processingStartedAt: now,
          logicalDocumentId: doc.logicalDocumentId,
          businessId: bizObjId,
          version: doc.version,
          sha256Checksum: doc.sha256Checksum,
          originalFileName: doc.originalFileName,
          mimeType: doc.mimeType,
          declaredDocumentType: doc.documentType,
        },
        $inc: { processingAttempts: 1 },
        $setOnInsert: {
          documentId: docObjId,
          extractionMethod: doc.mimeType === 'application/pdf' ? 'pdf_text_stream' : 'image_ocr',
          ocrApplied: false,
          ocrEngine: 'none',
          pageCount: 1,
          pages: [],
          rotationDetectedDegrees: 0,
          ocrWarnings: [],
          processingStatus: 'COMPLETED',
          ocrRequired: false,
          extractedTextLength: 0,
          extractedTextPreview: '',
          extractedFullText: '',
          classifiedCategory: 'unknown',
          documentCategory: 'other_document',
          classificationConfidence: 0.1,
          classificationEvidence: [],
          classificationReviewRequired: true,
          entities: { gstins: [], pans: [], cins: [], udyams: [], dates: [], financialAmountsInr: [] },
          missingFields: [],
          consistencyWarnings: [],
          confidenceScore: 0.1,
          requiresHumanReview: true,
          reviewStatus: 'PENDING_HUMAN_REVIEW',
          humanReviewReasons: [],
          manualCorrections: [],
          reviewHistory: [],
          summary: 'Processing document...',
          analyzedAt: now,
        },
      },
      { upsert: true, new: true },
    );
  } catch (err: unknown) {
    // Duplicate key race on concurrent first-time analysis
    const mongoCode = (err as { code?: number })?.code;
    if (mongoCode === 11000) {
      throw new ConflictError(
        'Document is already queued for processing by another request.',
        'DOCUMENT_ALREADY_PROCESSING',
      );
    }
    throw err;
  }

  try {
    // 1. Real Native PDF + Scanned PDF / Image OCR pipeline
    const extraction = await extractDocumentTextWithOcr({
      buffer,
      mimeType: doc.mimeType,
    });

    const extractedText = extraction.fullText;
    const processingFailureMessage = extraction.processingFailureMessage;
    const processingStatus: DocumentProcessingStatus = processingFailureMessage
      ? 'FAILED'
      : extraction.unreadable
        ? 'OCR_REQUIRED'
        : 'COMPLETED';

    // 2. Entity extraction & 14-category classification
    const entities = extractEntitiesFromText(extractedText);
    const classification = classifyDocumentDetailed({
      text: extractedText,
      entities,
      declaredDocumentType: doc.documentType,
      extractionConfidence: extraction.averageConfidence,
    });
    const classifiedCategory = classification.legacyCategory;
    const documentCategory = classification.documentCategory;

    // 3. Structured 13-field financial extraction (paise precision, page refs, uncertainty flags)
    const financialExtraction = extractFinancialDataFromPages({
      pages: extraction.pages,
      fullText: extractedText,
    });

    // 4. Missing fields & completeness/duplicate/consistency checks
    const missingFields: string[] = [];
    if (documentCategory === 'gst_document' && entities.gstins.length === 0) {
      missingFields.push('gstin');
    }
    if (classifiedCategory === 'pan_card' && entities.pans.length === 0) {
      missingFields.push('pan');
    }
    if (
      documentCategory === 'business_registration_certificate' &&
      entities.cins.length === 0 &&
      entities.udyams.length === 0
    ) {
      missingFields.push('registration_identifier');
    }
    if (
      (documentCategory === 'invoice' ||
        documentCategory === 'purchase_order' ||
        documentCategory === 'financial_statement' ||
        documentCategory === 'profit_and_loss_statement' ||
        documentCategory === 'balance_sheet' ||
        documentCategory === 'cash_flow_statement') &&
      entities.financialAmountsInr.length === 0 &&
      financialExtraction.extractedMetricCount === 0
    ) {
      missingFields.push('financial_amounts_inr');
    }
    if (
      (documentCategory === 'invoice' ||
        documentCategory === 'purchase_order' ||
        documentCategory === 'financial_statement' ||
        documentCategory === 'term_sheet') &&
      entities.dates.length === 0 &&
      !financialExtraction.financialReportingPeriod
    ) {
      missingFields.push('document_date');
    }
    if (processingStatus !== 'COMPLETED') {
      missingFields.push('machine_readable_text');
    }

    const { business, completenessCheck, duplicateCheck } =
      await computeBusinessCompletenessAndDuplicates({
        businessId: bizObjId,
        documentId: doc.id,
        sha256Checksum: doc.sha256Checksum,
      });

    const consistencyWarnings: DocumentConsistencyWarning[] = [];
    if (duplicateCheck.duplicateDetected) {
      consistencyWarnings.push({
        code: 'DUPLICATE_DOCUMENT_SHA256',
        severity: 'MODERATE',
        message: `Identical SHA-256 file content already exists on ${duplicateCheck.matchingDocumentIds.length} other document record(s) for this business.`,
      });
    }

    if (
      business?.identifiers?.gstin &&
      entities.gstins.length > 0 &&
      !entities.gstins.includes(business.identifiers.gstin.toUpperCase())
    ) {
      consistencyWarnings.push({
        code: 'GSTIN_MISMATCH',
        severity: 'HIGH',
        message: `Extracted GSTIN (${entities.gstins.join(', ')}) differs from registered business GSTIN (${business.identifiers.gstin}).`,
      });
    }
    if (
      business?.identifiers?.pan &&
      entities.pans.length > 0 &&
      !entities.pans.includes(business.identifiers.pan.toUpperCase())
    ) {
      consistencyWarnings.push({
        code: 'PAN_MISMATCH',
        severity: 'HIGH',
        message: `Extracted PAN (${entities.pans.join(', ')}) differs from registered business PAN (${business.identifiers.pan}).`,
      });
    }
    if (
      business?.identifiers?.cin &&
      entities.cins.length > 0 &&
      !entities.cins.includes(business.identifiers.cin.toUpperCase())
    ) {
      consistencyWarnings.push({
        code: 'CIN_MISMATCH',
        severity: 'HIGH',
        message: `Extracted CIN (${entities.cins.join(', ')}) differs from registered business CIN (${business.identifiers.cin}).`,
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    for (const d of entities.dates) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > todayIso) {
        consistencyWarnings.push({
          code: 'FUTURE_DATED_DOCUMENT',
          severity: 'MODERATE',
          message: `Document contains future date (${d}) beyond current date (${todayIso}).`,
        });
      }
    }

    for (const finInc of financialExtraction.inconsistencies) {
      consistencyWarnings.push({
        code: finInc.code,
        severity: finInc.severity,
        message: finInc.message,
      });
    }

    // 5. Calibrated overall confidence score combining OCR/native confidence + classification + entities
    let confidence = 0.2;
    if (!extraction.unreadable) {
      const base = extraction.averageConfidence * 0.5 + classification.classificationConfidence * 0.35;
      const totalSignals =
        entities.gstins.length +
        entities.pans.length +
        entities.cins.length +
        entities.udyams.length +
        entities.dates.length +
        entities.financialAmountsInr.length +
        financialExtraction.extractedMetricCount;
      confidence = base + (totalSignals >= 1 ? 0.08 : 0) + (totalSignals >= 3 ? 0.07 : 0);
      if (consistencyWarnings.some((w) => w.severity === 'HIGH')) confidence -= 0.22;
    }
    const confidenceScore = Math.max(0.1, Math.min(0.96, Math.round(confidence * 100) / 100));

    // 6. Prompt-injection-safe AI document summary via MasterAiProviderService
    const aiSummary = await generateAiDocumentSummary({
      documentId: doc.id,
      logicalDocumentId: doc.logicalDocumentId,
      fileName: doc.originalFileName,
      version: doc.version,
      sha256Checksum: doc.sha256Checksum,
      documentCategory,
      classificationConfidence: classification.classificationConfidence,
      extractionMethod: extraction.extractionMethod,
      pageCount: extraction.pageCount,
      ocrApplied: extraction.ocrApplied,
      unreadable: extraction.unreadable,
      extractedText,
      entities,
      financialExtraction,
      consistencyWarnings,
      missingFields,
      providerService: params.providerService,
    });

    const humanReviewReasons: string[] = [];
    if (processingFailureMessage) {
      humanReviewReasons.push(processingFailureMessage);
    }
    if (extraction.unreadable) {
      humanReviewReasons.push(
        'Document could not be read reliably by native PDF text extraction or Tesseract OCR; manual inspection or clearer upload required.',
      );
    }
    if (classification.reviewRequired) {
      humanReviewReasons.push(
        `Document classification (${documentCategory}, confidence ${classification.classificationConfidence}) requires human verification.`,
      );
    }
    if (financialExtraction.uncertainFields.length > 0) {
      humanReviewReasons.push(
        `Uncertain extracted financial fields require review: ${financialExtraction.uncertainFields.join(', ')}.`,
      );
    }
    if (missingFields.length > 0) {
      humanReviewReasons.push(`Missing expected structured field(s): ${missingFields.join(', ')}.`);
    }
    if (confidenceScore < 0.7) {
      humanReviewReasons.push(`Extraction confidence (${confidenceScore}) is below the 0.70 threshold.`);
    }
    for (const w of consistencyWarnings) {
      humanReviewReasons.push(`${w.code}: ${w.message}`);
    }

    // All extracted documents remain subject to human review until explicitly approved by an authorized reviewer
    const requiresHumanReview =
      doc.verificationStatus !== 'approved' || humanReviewReasons.length > 0;
    const persistedManualCorrections: ManualDocumentCorrectionEntry[] = Array.isArray(
      existingRecord?.manualCorrections,
    )
      ? existingRecord.manualCorrections
      : [];

    const reviewStatus: DocumentReviewStatus =
      doc.verificationStatus === 'approved' && !requiresHumanReview
        ? 'REVIEWED'
        : persistedManualCorrections.length > 0
          ? 'CORRECTED_PENDING_REVIEW'
          : 'PENDING_HUMAN_REVIEW';

    const nextWorkflowStatus: DocumentWorkflowStatus =
      doc.verificationStatus === 'approved'
        ? 'APPROVED'
        : doc.verificationStatus === 'rejected'
          ? 'REJECTED'
          : 'PENDING_REVIEW';

    const summary = aiSummary.executiveSummary;
    const storedPages = buildStoredPages(extraction.pages);
    const analyzedAtDate = new Date();

    const historyEntry: DocumentReviewHistoryEntry = {
      action: 'ANALYZED',
      actorUserId: params.auth.userId,
      actorRole: params.auth.role,
      timestamp: analyzedAtDate.toISOString(),
      previousWorkflowStatus: prevWorkflowStatus,
      newWorkflowStatus: nextWorkflowStatus,
      comments: `Extraction completed via ${extraction.extractionMethod} (${extraction.pageCount} page(s), confidence ${confidenceScore}).`,
    };

    const updatedDoc = await DocumentIntelligenceRecordModel.findOneAndUpdate(
      { documentId: docObjId },
      {
        $set: {
          workflowStatus: nextWorkflowStatus,
          processingLockId: null,
          processingStartedAt: null,
          extractionMethod: extraction.extractionMethod,
          ocrApplied: extraction.ocrApplied,
          ocrEngine: extraction.ocrEngine,
          pageCount: extraction.pageCount,
          pages: storedPages,
          rotationDetectedDegrees: extraction.rotationDetectedDegrees,
          ocrWarnings: extraction.warnings,
          processingStatus,
          processingFailureMessage,
          ocrRequired: extraction.ocrRequired,
          extractedTextLength: extractedText.length,
          extractedTextPreview: extractedText.slice(0, 600),
          extractedFullText: extractedText.slice(0, 50_000),
          classifiedCategory,
          documentCategory,
          classificationConfidence: classification.classificationConfidence,
          classificationEvidence: classification.supportingEvidence,
          classificationReviewRequired: classification.reviewRequired,
          declaredDocumentType: doc.documentType,
          entities,
          financialExtraction,
          aiSummary,
          missingFields,
          consistencyWarnings,
          confidenceScore,
          requiresHumanReview,
          reviewStatus,
          humanReviewReasons,
          summary,
          analyzedByUserId: actorObjId,
          analyzedAt: analyzedAtDate,
        },
        $push: {
          reviewHistory: historyEntry,
        },
      },
      { new: true },
    ).lean();

    // Never log raw extracted document contents in SecurityEventModel metadata
    await SecurityEventModel.create({
      userId: actorObjId,
      actorUserId: actorObjId,
      actorRole: params.auth.role,
      eventType: 'DOCUMENT_ANALYZED',
      outcome: processingStatus === 'FAILED' ? 'FAILURE' : 'SUCCESS',
      requestId: params.requestId,
      ipAddress: params.ipAddress,
      metadata: {
        documentId: doc.id,
        businessId: doc.businessId,
        extractionMethod: extraction.extractionMethod,
        ocrApplied: extraction.ocrApplied,
        pageCount: extraction.pageCount,
        documentCategory,
        classifiedCategory,
        processingStatus,
        workflowStatus: nextWorkflowStatus,
        extractedFinancialMetricCount: financialExtraction.extractedMetricCount,
        confidenceScore,
        requiresHumanReview,
        duplicateDetected: duplicateCheck.duplicateDetected,
        missingFieldsCount: missingFields.length,
      },
    });

    return {
      documentId: doc.id,
      logicalDocumentId: doc.logicalDocumentId,
      businessId: doc.businessId,
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      sha256Checksum: doc.sha256Checksum,
      version: doc.version,
      workflowStatus: nextWorkflowStatus,
      extractionMethod: extraction.extractionMethod,
      ocrApplied: extraction.ocrApplied,
      ocrEngine: extraction.ocrEngine,
      pageCount: extraction.pageCount,
      pages: storedPages,
      rotationDetectedDegrees: extraction.rotationDetectedDegrees,
      ocrWarnings: extraction.warnings,
      processingStatus,
      processingFailureMessage,
      processingAttempts: updatedDoc?.processingAttempts ?? 1,
      reusedCachedResult: false,
      ocrRequired: extraction.ocrRequired,
      extractedTextLength: extractedText.length,
      extractedTextPreview: extractedText.slice(0, 600),
      classifiedCategory,
      documentCategory,
      classificationConfidence: classification.classificationConfidence,
      classificationEvidence: classification.supportingEvidence,
      classificationReviewRequired: classification.reviewRequired,
      declaredDocumentType: doc.documentType,
      entities,
      financialExtraction,
      aiSummary,
      missingFields,
      completenessCheck,
      duplicateCheck,
      consistencyWarnings,
      confidenceScore,
      requiresHumanReview,
      reviewStatus,
      humanReviewReasons,
      manualCorrections: persistedManualCorrections,
      reviewHistory: updatedDoc?.reviewHistory ?? [historyEntry],
      reviewerComments: updatedDoc?.reviewerComments,
      rejectionReason: updatedDoc?.rejectionReason,
      summary,
      sourceReferences: [
        {
          documentId: doc.id,
          fileName: doc.originalFileName,
          version: doc.version,
          sha256Prefix: doc.sha256Checksum.slice(0, 12),
          pageNumbers: financialExtraction.pageReferences,
        },
      ],
      safeguards: {
        autoApproved: false,
        financialRecordsModified: false,
        note: 'AI Document Intelligence is strictly advisory. Only an authorized Admin can approve business verification or documents.',
      },
      analyzedAt: analyzedAtDate.toISOString(),
    };
  } catch (error) {
    // Release processing lock safely on unexpected error so safe retries work
    await DocumentIntelligenceRecordModel.updateOne(
      { documentId: docObjId, processingLockId: lockId },
      {
        $set: {
          workflowStatus: prevWorkflowStatus === 'PROCESSING' ? 'UPLOADED' : prevWorkflowStatus,
          processingLockId: null,
          processingStartedAt: null,
          processingStatus: 'FAILED',
          processingFailureMessage: 'Document extraction encountered an unexpected error; safe retry is available.',
        },
      },
    ).catch(() => undefined);
    throw error;
  }
}

/**
 * Retrieves the latest persisted Document Intelligence record for an authorized document.
 */
export async function getPersistedDocumentIntelligence(params: {
  auth: SrinuAuthContext;
  documentId: string;
}): Promise<{
  documentId: string;
  businessId: string;
  workflowStatus: DocumentWorkflowStatus;
  record: Omit<DocumentIntelligenceRecordDocument, 'extractedFullText'> | null;
  safeguards: { autoApproved: false; financialRecordsModified: false; note: string };
}> {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const record = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  })
    .select('-extractedFullText')
    .lean();

  const workflowStatus = inferWorkflowStatus(
    meta.verificationStatus,
    record as DocumentIntelligenceRecordDocument | null,
  );

  return {
    documentId: meta.id,
    businessId: meta.businessId,
    workflowStatus,
    record: record as Omit<DocumentIntelligenceRecordDocument, 'extractedFullText'> | null,
    safeguards: {
      autoApproved: false,
      financialRecordsModified: false,
      note: 'Document intelligence records are advisory and require authorized human review.',
    },
  };
}

/**
 * Returns processing status & OCR runtime readiness for an authorized document.
 */
export async function getDocumentProcessingStatus(params: {
  auth: SrinuAuthContext;
  documentId: string;
}) {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const record = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  })
    .select(
      'workflowStatus processingStatus processingAttempts processingStartedAt processingFailureMessage extractionMethod ocrApplied ocrEngine ocrRequired pageCount confidenceScore reviewStatus analyzedAt',
    )
    .lean();

  const workflowStatus = inferWorkflowStatus(
    meta.verificationStatus,
    record as DocumentIntelligenceRecordDocument | null,
  );

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    verificationStatus: meta.verificationStatus,
    workflowStatus,
    processingStatus: record?.processingStatus ?? null,
    processingAttempts: record?.processingAttempts ?? 0,
    isProcessing: workflowStatus === 'PROCESSING',
    processingFailureMessage: record?.processingFailureMessage ?? null,
    extractionMethod: record?.extractionMethod ?? null,
    ocrApplied: record?.ocrApplied ?? false,
    ocrEngine: record?.ocrEngine ?? 'none',
    ocrRequired: record?.ocrRequired ?? false,
    pageCount: record?.pageCount ?? null,
    confidenceScore: record?.confidenceScore ?? null,
    reviewStatus: record?.reviewStatus ?? null,
    analyzedAt: record?.analyzedAt ? new Date(record.analyzedAt).toISOString() : null,
    ocrRuntime: getOcrRuntimeStatus(),
  };
}

/**
 * Returns OCR extraction results (per-page text previews, confidence, rotation, warnings).
 */
export async function getDocumentOcrResults(params: {
  auth: SrinuAuthContext;
  documentId: string;
}) {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const record = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  })
    .select(
      'workflowStatus processingStatus extractionMethod ocrApplied ocrEngine ocrRequired pageCount pages rotationDetectedDegrees ocrWarnings extractedTextLength extractedTextPreview confidenceScore processingFailureMessage analyzedAt',
    )
    .lean();

  if (!record) {
    throw new NotFoundError(
      'OCR extraction has not been run for this document yet. Call POST /api/v1/documents/:id/analyze first.',
      'DOCUMENT_NOT_ANALYZED',
    );
  }

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    originalFileName: meta.originalFileName,
    mimeType: meta.mimeType,
    workflowStatus: inferWorkflowStatus(meta.verificationStatus, record as DocumentIntelligenceRecordDocument),
    processingStatus: record.processingStatus,
    extractionMethod: record.extractionMethod,
    ocrApplied: record.ocrApplied,
    ocrEngine: record.ocrEngine,
    ocrRequired: record.ocrRequired,
    pageCount: record.pageCount,
    pages: record.pages ?? [],
    rotationDetectedDegrees: record.rotationDetectedDegrees ?? 0,
    warnings: record.ocrWarnings ?? [],
    extractedTextLength: record.extractedTextLength,
    extractedTextPreview: record.extractedTextPreview,
    confidenceScore: record.confidenceScore,
    processingFailureMessage: record.processingFailureMessage ?? null,
    analyzedAt: new Date(record.analyzedAt).toISOString(),
  };
}

/**
 * Returns 14-category classification result, confidence, supporting evidence, and review flag.
 */
export async function getDocumentClassification(params: {
  auth: SrinuAuthContext;
  documentId: string;
}) {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const record = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  })
    .select(
      'documentCategory classifiedCategory classificationConfidence classificationEvidence classificationReviewRequired declaredDocumentType manualCorrections reviewStatus analyzedAt',
    )
    .lean();

  if (!record) {
    throw new NotFoundError(
      'Classification has not been run for this document yet. Call POST /api/v1/documents/:id/analyze first.',
      'DOCUMENT_NOT_ANALYZED',
    );
  }

  return {
    documentId: meta.id,
    businessId: meta.businessId,
    version: meta.version,
    declaredDocumentType: record.declaredDocumentType,
    documentCategory: record.documentCategory ?? mapLegacyCategoryToPhase4(record.classifiedCategory),
    classifiedCategory: record.classifiedCategory,
    classificationConfidence: record.classificationConfidence ?? 0.5,
    supportingEvidence: record.classificationEvidence ?? [],
    reviewRequired: record.classificationReviewRequired ?? true,
    reviewStatus: record.reviewStatus,
    manualCorrectionsCount: Array.isArray(record.manualCorrections) ? record.manualCorrections.length : 0,
    analyzedAt: new Date(record.analyzedAt).toISOString(),
  };
}

/**
 * Returns structured 13-field financial extraction (always pending review; never mutates ledger).
 */
export async function getDocumentFinancialExtraction(params: {
  auth: SrinuAuthContext;
  documentId: string;
}) {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const record = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  })
    .select('financialExtraction entities documentCategory pageCount reviewStatus analyzedAt')
    .lean();

  if (!record || !record.financialExtraction) {
    throw new NotFoundError(
      'Financial extraction has not been run for this document yet. Call POST /api/v1/documents/:id/analyze first.',
      'DOCUMENT_NOT_ANALYZED',
    );
  }

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    originalFileName: meta.originalFileName,
    sha256Prefix: meta.sha256Checksum.slice(0, 12),
    documentCategory: record.documentCategory,
    reviewStatus: record.reviewStatus,
    financialExtraction: record.financialExtraction,
    entities: record.entities,
    analyzedAt: new Date(record.analyzedAt).toISOString(),
  };
}

/**
 * Retrieves or refreshes the prompt-injection-safe AI document summary.
 */
export async function getOrGenerateDocumentAiSummary(params: {
  auth: SrinuAuthContext;
  documentId: string;
  refresh?: boolean;
  providerService?: MasterAiProviderService;
  storage?: DocumentStorageProvider;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  documentId: string;
  businessId: string;
  version: number;
  aiSummary: DocumentAiSummaryBlock;
}> {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const existing = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  }).lean();

  if (!existing) {
    const fresh = await analyzeAuthorizedDocument({
      auth: params.auth,
      documentId: params.documentId,
      storage: params.storage,
      providerService: params.providerService,
      requestId: params.requestId,
      ipAddress: params.ipAddress,
    });
    return {
      documentId: meta.id,
      businessId: meta.businessId,
      version: meta.version,
      aiSummary: fresh.aiSummary,
    };
  }

  if (!params.refresh && existing.aiSummary) {
    return {
      documentId: meta.id,
      businessId: meta.businessId,
      version: meta.version,
      aiSummary: existing.aiSummary,
    };
  }

  const regenerated = await generateAiDocumentSummary({
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    fileName: meta.originalFileName,
    version: meta.version,
    sha256Checksum: meta.sha256Checksum,
    documentCategory: existing.documentCategory ?? mapLegacyCategoryToPhase4(existing.classifiedCategory),
    classificationConfidence: existing.classificationConfidence ?? existing.confidenceScore,
    extractionMethod: existing.extractionMethod,
    pageCount: existing.pageCount ?? 1,
    ocrApplied: existing.ocrApplied ?? false,
    unreadable: existing.ocrRequired && existing.extractedTextLength === 0,
    extractedText: existing.extractedFullText || existing.extractedTextPreview || '',
    entities: existing.entities,
    financialExtraction:
      existing.financialExtraction ??
      extractFinancialDataFromPages({
        pages: [],
        fullText: existing.extractedFullText || existing.extractedTextPreview || '',
      }),
    consistencyWarnings: existing.consistencyWarnings ?? [],
    missingFields: existing.missingFields ?? [],
    providerService: params.providerService,
  });

  await DocumentIntelligenceRecordModel.updateOne(
    { documentId: new Types.ObjectId(meta.id) },
    { $set: { aiSummary: regenerated, summary: regenerated.executiveSummary } },
  );

  return {
    documentId: meta.id,
    businessId: meta.businessId,
    version: meta.version,
    aiSummary: regenerated,
  };
}

/**
 * Records a manual user or admin correction for extracted document intelligence fields,
 * category (legacy or 14-category Phase 4), or financial metrics.
 * Never auto-approves the document or modifies business financial ledger records.
 */
export async function applyManualDocumentCorrection(params: {
  auth: SrinuAuthContext;
  documentId: string;
  correctedCategory?: ClassifiedDocumentCategory;
  correctedDocumentCategory?: Phase4DocumentCategory;
  correctedEntities?: Partial<ExtractedDocumentEntities>;
  correctedFinancialMetrics?: Partial<
    Record<FinancialMetricKey, ManualFinancialCorrectionOverride | null>
  >;
  correctedReportingPeriod?: string | null;
  correctedCurrency?: 'INR' | 'USD' | 'EUR' | 'GBP' | null;
  correctionNote: string;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  documentId: string;
  businessId: string;
  classifiedCategory: ClassifiedDocumentCategory;
  documentCategory: Phase4DocumentCategory;
  entities: ExtractedDocumentEntities;
  financialExtraction?: StructuredFinancialExtraction;
  workflowStatus: DocumentWorkflowStatus;
  reviewStatus: DocumentReviewStatus;
  requiresHumanReview: true;
  manualCorrectionsCount: number;
  latestCorrection: ManualDocumentCorrectionEntry;
  safeguards: {
    autoApproved: false;
    financialRecordsModified: false;
    note: string;
  };
}> {
  const allowedRoles = new Set([
    'BUSINESS_OWNER',
    'ADMIN',
    'SUPER_ADMIN',
    'BUSINESS_VERIFIER',
    'INVESTOR_VERIFIER',
    'COMPLIANCE_REVIEWER',
  ]);
  if (!allowedRoles.has(params.auth.role)) {
    throw new ForbiddenError(
      'Only the owning business or an authorized reviewer can submit manual document corrections',
      'DOCUMENT_CORRECTION_FORBIDDEN',
    );
  }

  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const existing = await DocumentIntelligenceRecordModel.findOne({
    documentId: new Types.ObjectId(meta.id),
  });

  const baseEntities: ExtractedDocumentEntities = existing?.entities ?? {
    gstins: [],
    pans: [],
    cins: [],
    udyams: [],
    dates: [],
    financialAmountsInr: [],
  };

  const mergedEntities: ExtractedDocumentEntities = {
    gstins: params.correctedEntities?.gstins ?? baseEntities.gstins,
    pans: params.correctedEntities?.pans ?? baseEntities.pans,
    cins: params.correctedEntities?.cins ?? baseEntities.cins,
    udyams: params.correctedEntities?.udyams ?? baseEntities.udyams,
    dates: params.correctedEntities?.dates ?? baseEntities.dates,
    financialAmountsInr:
      params.correctedEntities?.financialAmountsInr ?? baseEntities.financialAmountsInr,
  };

  const nextDocumentCategory: Phase4DocumentCategory =
    params.correctedDocumentCategory ??
    (params.correctedCategory
      ? mapLegacyCategoryToPhase4(params.correctedCategory)
      : existing?.documentCategory ?? 'other_document');

  const nextCategory: ClassifiedDocumentCategory =
    params.correctedCategory ??
    (params.correctedDocumentCategory
      ? mapPhase4CategoryToLegacy(params.correctedDocumentCategory, mergedEntities)
      : existing?.classifiedCategory ?? 'unknown');

  // Merge optional financial extraction overrides while keeping status pending review
  let nextFinancialExtraction: StructuredFinancialExtraction | undefined =
    existing?.financialExtraction
      ? JSON.parse(JSON.stringify(existing.financialExtraction))
      : undefined;

  if (
    params.correctedFinancialMetrics ||
    params.correctedReportingPeriod !== undefined ||
    params.correctedCurrency !== undefined
  ) {
    if (!nextFinancialExtraction) {
      nextFinancialExtraction = extractFinancialDataFromPages({ pages: [], fullText: '' });
    }
    if (params.correctedReportingPeriod !== undefined) {
      nextFinancialExtraction.financialReportingPeriod = params.correctedReportingPeriod;
    }
    if (params.correctedCurrency !== undefined) {
      nextFinancialExtraction.currency = params.correctedCurrency;
    }
    if (params.correctedFinancialMetrics) {
      for (const key of FINANCIAL_METRIC_KEYS) {
        if (key in params.correctedFinancialMetrics) {
          const override = params.correctedFinancialMetrics[key];
          if (override === null) {
            nextFinancialExtraction.metrics[key] = null;
          } else if (override) {
            const currency = override.currency ?? nextFinancialExtraction.currency ?? 'INR';
            nextFinancialExtraction.metrics[key] = {
              key,
              label: existing?.financialExtraction?.metrics?.[key]?.label ?? key,
              amountPaise: Math.round(override.amountPaise),
              numericValue: Math.round(override.amountPaise) / 100,
              rawMatch: `Manual correction: ${currency} ${(Math.round(override.amountPaise) / 100).toFixed(2)}`,
              unit: override.unit ?? currency,
              currency,
              pageNumber: override.pageNumber ?? existing?.financialExtraction?.metrics?.[key]?.pageNumber ?? null,
              confidence: 1,
              uncertain: false,
            };
          }
        }
      }
      let count = 0;
      const missing: string[] = [];
      const uncertain: string[] = [];
      for (const key of FINANCIAL_METRIC_KEYS) {
        const m = nextFinancialExtraction.metrics[key];
        if (!m) missing.push(key);
        else {
          count += 1;
          if (m.uncertain) uncertain.push(key);
        }
      }
      if (!nextFinancialExtraction.financialReportingPeriod) missing.push('financialReportingPeriod');
      if (!nextFinancialExtraction.currency) missing.push('currency');
      nextFinancialExtraction.extractedMetricCount = count;
      nextFinancialExtraction.missingFields = missing;
      nextFinancialExtraction.uncertainFields = uncertain;
    }
    nextFinancialExtraction.status = 'CORRECTED_PENDING_REVIEW';
  }

  const nowIso = new Date().toISOString();
  const prevWorkflowStatus = inferWorkflowStatus(meta.verificationStatus, existing);
  const nextWorkflowStatus: DocumentWorkflowStatus =
    prevWorkflowStatus === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW';

  const entry: ManualDocumentCorrectionEntry = {
    correctedByUserId: params.auth.userId,
    correctedByRole: params.auth.role,
    correctedAt: nowIso,
    correctedCategory: params.correctedCategory,
    correctedDocumentCategory: params.correctedDocumentCategory,
    correctedEntities: params.correctedEntities,
    correctedFinancialMetrics: params.correctedFinancialMetrics,
    correctedReportingPeriod: params.correctedReportingPeriod,
    correctedCurrency: params.correctedCurrency,
    correctionNote: params.correctionNote.trim(),
  };

  const historyEntry: DocumentReviewHistoryEntry = {
    action: 'CORRECTED',
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    timestamp: nowIso,
    previousWorkflowStatus: prevWorkflowStatus,
    newWorkflowStatus: nextWorkflowStatus,
    comments: params.correctionNote.trim(),
  };

  const updated = await DocumentIntelligenceRecordModel.findOneAndUpdate(
    { documentId: new Types.ObjectId(meta.id) },
    {
      $set: {
        documentId: new Types.ObjectId(meta.id),
        logicalDocumentId: meta.logicalDocumentId,
        businessId: new Types.ObjectId(meta.businessId),
        version: meta.version,
        sha256Checksum: meta.sha256Checksum,
        originalFileName: meta.originalFileName,
        mimeType: meta.mimeType,
        workflowStatus: nextWorkflowStatus,
        classifiedCategory: nextCategory,
        documentCategory: nextDocumentCategory,
        declaredDocumentType: meta.documentType,
        entities: mergedEntities,
        ...(nextFinancialExtraction ? { financialExtraction: nextFinancialExtraction } : {}),
        reviewStatus: 'CORRECTED_PENDING_REVIEW',
        requiresHumanReview: true,
      },
      $setOnInsert: {
        extractionMethod: meta.mimeType === 'application/pdf' ? 'pdf_text_stream' : 'image_ocr',
        ocrApplied: false,
        ocrEngine: 'none',
        pageCount: 1,
        pages: [],
        rotationDetectedDegrees: 0,
        ocrWarnings: [],
        processingAttempts: 0,
        processingStatus: 'COMPLETED',
        ocrRequired: false,
        extractedTextLength: 0,
        extractedTextPreview: '',
        classificationConfidence: 0.5,
        classificationEvidence: ['Manually specified category pending review.'],
        classificationReviewRequired: true,
        missingFields: [],
        consistencyWarnings: [],
        confidenceScore: 0.5,
        humanReviewReasons: ['Manually corrected metadata awaiting authorized Admin verification.'],
        summary: `Manual correction submitted for "${meta.originalFileName}" (v${meta.version}); pending human admin verification.`,
        analyzedAt: new Date(),
      },
      $push: {
        manualCorrections: entry,
        reviewHistory: historyEntry,
      },
    },
    { upsert: true, new: true },
  );

  const actorObjId = toActorObjectId(params.auth.userId);
  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'DOCUMENT_INTELLIGENCE_CORRECTED',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: meta.id,
      businessId: meta.businessId,
      documentCategory: nextDocumentCategory,
      classifiedCategory: nextCategory,
      correctionNote: entry.correctionNote.slice(0, 200),
      autoApproved: false,
      financialRecordsModified: false,
    },
  });

  return {
    documentId: meta.id,
    businessId: meta.businessId,
    classifiedCategory: nextCategory,
    documentCategory: nextDocumentCategory,
    entities: mergedEntities,
    financialExtraction: nextFinancialExtraction,
    workflowStatus: nextWorkflowStatus,
    reviewStatus: 'CORRECTED_PENDING_REVIEW',
    requiresHumanReview: true,
    manualCorrectionsCount: updated?.manualCorrections?.length ?? 1,
    latestCorrection: entry,
    safeguards: {
      autoApproved: false,
      financialRecordsModified: false,
      note: 'Manual correction recorded for human review. Document verification status and verified business financial records remain unchanged until approved by an authorized reviewer.',
    },
  };
}

/**
 * Task 6 — Submits an extracted/uploaded document for authorized human review (PENDING_REVIEW).
 */
export async function submitDocumentForReview(params: {
  auth: SrinuAuthContext;
  documentId: string;
  comments?: string;
  requestId?: string;
  ipAddress?: string;
}) {
  const allowedRoles = new Set([
    'BUSINESS_OWNER',
    'ADMIN',
    'SUPER_ADMIN',
    'BUSINESS_VERIFIER',
    'COMPLIANCE_REVIEWER',
  ]);
  if (!allowedRoles.has(params.auth.role)) {
    throw new ForbiddenError(
      'Only the business owner or an authorized reviewer can submit a document for review',
      'DOCUMENT_REVIEW_SUBMIT_FORBIDDEN',
    );
  }

  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  if (meta.verificationStatus === 'approved') {
    throw new ConflictError(
      'Document version is already approved. Upload a new version to submit updated records.',
      'DOCUMENT_ALREADY_APPROVED',
    );
  }

  const docObjId = new Types.ObjectId(meta.id);
  const existing = await DocumentIntelligenceRecordModel.findOne({ documentId: docObjId }).lean();
  const prevWorkflow = inferWorkflowStatus(meta.verificationStatus, existing);
  const now = new Date();

  const historyEntry: DocumentReviewHistoryEntry = {
    action: prevWorkflow === 'REJECTED' ? 'RESUBMITTED' : 'SUBMITTED_FOR_REVIEW',
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    timestamp: now.toISOString(),
    previousWorkflowStatus: prevWorkflow,
    newWorkflowStatus: 'PENDING_REVIEW',
    comments: params.comments?.trim(),
  };

  await Promise.all([
    BusinessDocumentRecordModel.updateOne(
      { _id: docObjId },
      {
        $set: {
          verificationStatus: 'under_review',
          'verification.remarks': params.comments?.trim() || meta.verification.remarks,
        },
      },
    ),
    DocumentIntelligenceRecordModel.findOneAndUpdate(
      { documentId: docObjId },
      {
        $set: {
          workflowStatus: 'PENDING_REVIEW',
          reviewStatus:
            (existing?.manualCorrections?.length ?? 0) > 0
              ? 'CORRECTED_PENDING_REVIEW'
              : 'PENDING_HUMAN_REVIEW',
          requiresHumanReview: true,
        },
        $setOnInsert: {
          documentId: docObjId,
          logicalDocumentId: meta.logicalDocumentId,
          businessId: new Types.ObjectId(meta.businessId),
          version: meta.version,
          sha256Checksum: meta.sha256Checksum,
          originalFileName: meta.originalFileName,
          mimeType: meta.mimeType,
          extractionMethod: meta.mimeType === 'application/pdf' ? 'pdf_text_stream' : 'image_ocr',
          ocrApplied: false,
          ocrEngine: 'none',
          pageCount: 1,
          pages: [],
          rotationDetectedDegrees: 0,
          ocrWarnings: [],
          processingAttempts: 0,
          processingStatus: 'COMPLETED',
          ocrRequired: false,
          extractedTextLength: 0,
          extractedTextPreview: '',
          classifiedCategory: 'unknown',
          documentCategory: 'other_document',
          classificationConfidence: 0.5,
          classificationEvidence: [],
          classificationReviewRequired: true,
          declaredDocumentType: meta.documentType,
          entities: { gstins: [], pans: [], cins: [], udyams: [], dates: [], financialAmountsInr: [] },
          missingFields: [],
          consistencyWarnings: [],
          confidenceScore: 0.5,
          humanReviewReasons: ['Submitted for human reviewer approval.'],
          manualCorrections: [],
          summary: `Document "${meta.originalFileName}" (v${meta.version}) submitted for authorized human review.`,
          analyzedAt: now,
        },
        $push: { reviewHistory: historyEntry },
      },
      { upsert: true },
    ),
  ]);

  const actorObjId = toActorObjectId(params.auth.userId);
  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'DOCUMENT_SUBMITTED_FOR_REVIEW',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: meta.id,
      businessId: meta.businessId,
      version: meta.version,
      previousWorkflowStatus: prevWorkflow,
      newWorkflowStatus: 'PENDING_REVIEW',
    },
  });

  return {
    documentId: meta.id,
    businessId: meta.businessId,
    version: meta.version,
    workflowStatus: 'PENDING_REVIEW' as const,
    verificationStatus: 'under_review',
    submittedAt: now.toISOString(),
    historyEntry,
  };
}

/**
 * Task 6 — Approves a document version. Strictly restricted to authorized Admin/Verifier reviewers.
 * Never silently overwrites verified business financial ledger records.
 */
export async function approveAuthorizedDocument(params: {
  auth: SrinuAuthContext;
  documentId: string;
  comments?: string;
  requestId?: string;
  ipAddress?: string;
}) {
  if (!AUTHORIZED_REVIEWER_ROLES.has(params.auth.role)) {
    throw new ForbiddenError(
      'Only authorized admin/verifier reviewers can approve documents',
      'DOCUMENT_APPROVAL_FORBIDDEN',
    );
  }

  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const docObjId = new Types.ObjectId(meta.id);
  const existing = await DocumentIntelligenceRecordModel.findOne({ documentId: docObjId }).lean();
  const prevWorkflow = inferWorkflowStatus(meta.verificationStatus, existing);
  const now = new Date();
  const actorObjId = toActorObjectId(params.auth.userId);

  const historyEntry: DocumentReviewHistoryEntry = {
    action: 'APPROVED',
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    timestamp: now.toISOString(),
    previousWorkflowStatus: prevWorkflow,
    newWorkflowStatus: 'APPROVED',
    comments: params.comments?.trim(),
  };

  await Promise.all([
    BusinessDocumentRecordModel.updateOne(
      { _id: docObjId },
      {
        $set: {
          verificationStatus: 'approved',
          verification: {
            reviewedBy: params.auth.userId,
            reviewedAt: now,
            remarks: params.comments?.trim() || 'Approved by authorized reviewer',
          },
        },
      },
    ),
    DocumentIntelligenceRecordModel.findOneAndUpdate(
      { documentId: docObjId },
      {
        $set: {
          workflowStatus: 'APPROVED',
          reviewStatus: 'REVIEWED',
          requiresHumanReview: false,
          reviewerComments: params.comments?.trim(),
          approvedByUserId: actorObjId,
          approvedAt: now,
          ...(existing?.financialExtraction
            ? { 'financialExtraction.status': 'REVIEWED' }
            : {}),
        },
        $setOnInsert: {
          documentId: docObjId,
          logicalDocumentId: meta.logicalDocumentId,
          businessId: new Types.ObjectId(meta.businessId),
          version: meta.version,
          sha256Checksum: meta.sha256Checksum,
          originalFileName: meta.originalFileName,
          mimeType: meta.mimeType,
          extractionMethod: meta.mimeType === 'application/pdf' ? 'pdf_text_stream' : 'image_ocr',
          ocrApplied: false,
          ocrEngine: 'none',
          pageCount: 1,
          pages: [],
          rotationDetectedDegrees: 0,
          ocrWarnings: [],
          processingAttempts: 0,
          processingStatus: 'COMPLETED',
          ocrRequired: false,
          extractedTextLength: 0,
          extractedTextPreview: '',
          classifiedCategory: 'unknown',
          documentCategory: 'other_document',
          classificationConfidence: 0.5,
          classificationEvidence: [],
          classificationReviewRequired: false,
          declaredDocumentType: meta.documentType,
          entities: { gstins: [], pans: [], cins: [], udyams: [], dates: [], financialAmountsInr: [] },
          missingFields: [],
          consistencyWarnings: [],
          confidenceScore: 0.5,
          humanReviewReasons: [],
          manualCorrections: [],
          summary: `Document "${meta.originalFileName}" (v${meta.version}) approved by authorized reviewer.`,
          analyzedAt: now,
        },
        $push: { reviewHistory: historyEntry },
      },
      { upsert: true },
    ),
  ]);

  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'DOCUMENT_APPROVED',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: meta.id,
      businessId: meta.businessId,
      version: meta.version,
      previousWorkflowStatus: prevWorkflow,
      newWorkflowStatus: 'APPROVED',
      financialRecordsModified: false,
    },
  });

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    workflowStatus: 'APPROVED' as const,
    verificationStatus: 'approved',
    reviewStatus: 'REVIEWED' as const,
    approvedByUserId: params.auth.userId,
    approvedByRole: params.auth.role,
    approvedAt: now.toISOString(),
    reviewerComments: params.comments?.trim() ?? null,
    historyEntry,
    safeguards: {
      financialRecordsModified: false,
      previousVersionsPreserved: true,
      note: 'Document approval recorded. Business financial ledger records remain untouched.',
    },
  };
}

/**
 * Task 6 — Rejects a document version with mandatory rejection reason.
 * Strictly restricted to authorized Admin/Verifier reviewers.
 */
export async function rejectAuthorizedDocument(params: {
  auth: SrinuAuthContext;
  documentId: string;
  rejectionReason: string;
  comments?: string;
  allowResubmission?: boolean;
  requestId?: string;
  ipAddress?: string;
}) {
  if (!AUTHORIZED_REVIEWER_ROLES.has(params.auth.role)) {
    throw new ForbiddenError(
      'Only authorized admin/verifier reviewers can reject documents',
      'DOCUMENT_REJECTION_FORBIDDEN',
    );
  }

  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const docObjId = new Types.ObjectId(meta.id);
  const existing = await DocumentIntelligenceRecordModel.findOne({ documentId: docObjId }).lean();
  const prevWorkflow = inferWorkflowStatus(meta.verificationStatus, existing);
  const now = new Date();
  const actorObjId = toActorObjectId(params.auth.userId);
  const nextVerifStatus = params.allowResubmission ? 'resubmission_required' : 'rejected';

  const historyEntry: DocumentReviewHistoryEntry = {
    action: 'REJECTED',
    actorUserId: params.auth.userId,
    actorRole: params.auth.role,
    timestamp: now.toISOString(),
    previousWorkflowStatus: prevWorkflow,
    newWorkflowStatus: 'REJECTED',
    comments: params.comments?.trim(),
    rejectionReason: params.rejectionReason.trim(),
  };

  await Promise.all([
    BusinessDocumentRecordModel.updateOne(
      { _id: docObjId },
      {
        $set: {
          verificationStatus: nextVerifStatus,
          verification: {
            reviewedBy: params.auth.userId,
            reviewedAt: now,
            remarks: params.rejectionReason.trim(),
          },
        },
      },
    ),
    DocumentIntelligenceRecordModel.findOneAndUpdate(
      { documentId: docObjId },
      {
        $set: {
          workflowStatus: 'REJECTED',
          reviewStatus: 'REVIEWED',
          requiresHumanReview: true,
          reviewerComments: params.comments?.trim(),
          rejectionReason: params.rejectionReason.trim(),
          rejectedByUserId: actorObjId,
          rejectedAt: now,
        },
        $setOnInsert: {
          documentId: docObjId,
          logicalDocumentId: meta.logicalDocumentId,
          businessId: new Types.ObjectId(meta.businessId),
          version: meta.version,
          sha256Checksum: meta.sha256Checksum,
          originalFileName: meta.originalFileName,
          mimeType: meta.mimeType,
          extractionMethod: meta.mimeType === 'application/pdf' ? 'pdf_text_stream' : 'image_ocr',
          ocrApplied: false,
          ocrEngine: 'none',
          pageCount: 1,
          pages: [],
          rotationDetectedDegrees: 0,
          ocrWarnings: [],
          processingAttempts: 0,
          processingStatus: 'COMPLETED',
          ocrRequired: false,
          extractedTextLength: 0,
          extractedTextPreview: '',
          classifiedCategory: 'unknown',
          documentCategory: 'other_document',
          classificationConfidence: 0.5,
          classificationEvidence: [],
          classificationReviewRequired: true,
          declaredDocumentType: meta.documentType,
          entities: { gstins: [], pans: [], cins: [], udyams: [], dates: [], financialAmountsInr: [] },
          missingFields: [],
          consistencyWarnings: [],
          confidenceScore: 0.5,
          humanReviewReasons: [params.rejectionReason.trim()],
          manualCorrections: [],
          summary: `Document "${meta.originalFileName}" (v${meta.version}) rejected by authorized reviewer.`,
          analyzedAt: now,
        },
        $push: { reviewHistory: historyEntry },
      },
      { upsert: true },
    ),
  ]);

  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'DOCUMENT_REJECTED',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: meta.id,
      businessId: meta.businessId,
      version: meta.version,
      previousWorkflowStatus: prevWorkflow,
      newWorkflowStatus: 'REJECTED',
      verificationStatus: nextVerifStatus,
    },
  });

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    workflowStatus: 'REJECTED' as const,
    verificationStatus: nextVerifStatus,
    rejectedByUserId: params.auth.userId,
    rejectedByRole: params.auth.role,
    rejectedAt: now.toISOString(),
    rejectionReason: params.rejectionReason.trim(),
    reviewerComments: params.comments?.trim() ?? null,
    resubmissionAllowed: Boolean(params.allowResubmission),
    historyEntry,
  };
}

/**
 * Task 6 — Returns complete review, approval, correction, and audit history for an authorized document.
 */
export async function getDocumentReviewHistory(params: {
  auth: SrinuAuthContext;
  documentId: string;
}) {
  const meta = await getCentralDocumentMetadata({
    auth: params.auth,
    documentId: params.documentId,
  });

  const [record, auditEvents] = await Promise.all([
    DocumentIntelligenceRecordModel.findOne({ documentId: new Types.ObjectId(meta.id) })
      .select(
        'workflowStatus reviewStatus reviewerComments rejectionReason approvedByUserId approvedAt rejectedByUserId rejectedAt manualCorrections reviewHistory',
      )
      .lean(),
    SecurityEventModel.find({ 'metadata.documentId': meta.id })
      .sort({ createdAt: -1 })
      .limit(30)
      .select('eventType outcome actorRole createdAt metadata.version metadata.workflowStatus')
      .lean(),
  ]);

  const reviewHistory = Array.isArray(record?.reviewHistory) ? record.reviewHistory : [];
  const approvalHistory = reviewHistory.filter(
    (h) => h.action === 'APPROVED' || h.action === 'REJECTED',
  );

  return {
    documentId: meta.id,
    logicalDocumentId: meta.logicalDocumentId,
    businessId: meta.businessId,
    version: meta.version,
    workflowStatus: inferWorkflowStatus(
      meta.verificationStatus,
      record as DocumentIntelligenceRecordDocument | null,
    ),
    verificationStatus: meta.verificationStatus,
    reviewStatus: record?.reviewStatus ?? null,
    reviewerComments: record?.reviewerComments ?? meta.verification.remarks ?? null,
    rejectionReason: record?.rejectionReason ?? null,
    approvedAt: record?.approvedAt ? new Date(record.approvedAt).toISOString() : null,
    rejectedAt: record?.rejectedAt ? new Date(record.rejectedAt).toISOString() : null,
    manualCorrections: record?.manualCorrections ?? [],
    reviewHistory,
    approvalHistory,
    auditHistory: auditEvents.map((e) => ({
      eventType: e.eventType,
      outcome: e.outcome,
      actorRole: e.actorRole,
      timestamp: e.createdAt.toISOString(),
    })),
  };
}

/**
 * Task 7 — Document Version Intelligence:
 * Compares two versions of an authorized logical document (defaults to previous vs latest).
 * Preserves all previous versions and never overwrites approved documents.
 */
export async function compareAuthorizedDocumentVersions(params: {
  auth: SrinuAuthContext;
  documentId: string;
  fromVersion?: number;
  toVersion?: number;
  storage?: DocumentStorageProvider;
  providerService?: MasterAiProviderService;
  requestId?: string;
  ipAddress?: string;
}): Promise<DocumentVersionComparisonResult> {
  const history = await listCentralDocumentVersions({
    auth: params.auth,
    documentId: params.documentId,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  if (history.versions.length < 2) {
    throw new BadRequestError(
      'At least two document versions are required to compare versions.',
      'INSUFFICIENT_DOCUMENT_VERSIONS',
    );
  }

  // Versions returned newest-first
  const sortedAsc = [...history.versions].sort((a, b) => a.version - b.version);
  const targetTo =
    params.toVersion !== undefined
      ? sortedAsc.find((v) => v.version === params.toVersion)
      : sortedAsc[sortedAsc.length - 1];
  const targetFrom =
    params.fromVersion !== undefined
      ? sortedAsc.find((v) => v.version === params.fromVersion)
      : sortedAsc[sortedAsc.length - 2];

  if (!targetFrom || !targetTo) {
    throw new NotFoundError(
      'Requested document version number was not found in version history.',
      'DOCUMENT_VERSION_NOT_FOUND',
    );
  }
  if (targetFrom.version === targetTo.version) {
    throw new BadRequestError(
      'fromVersion and toVersion must be distinct version numbers.',
      'SAME_VERSION_COMPARISON',
    );
  }

  const [olderDoc, newerDoc] =
    targetFrom.version < targetTo.version ? [targetFrom, targetTo] : [targetTo, targetFrom];

  // Ensure both versions have intelligence extraction records (non-destructive, read-through)
  let [olderIntel, newerIntel] = await Promise.all([
    DocumentIntelligenceRecordModel.findOne({ documentId: new Types.ObjectId(olderDoc.id) }).lean(),
    DocumentIntelligenceRecordModel.findOne({ documentId: new Types.ObjectId(newerDoc.id) }).lean(),
  ]);

  if (!olderIntel) {
    await analyzeAuthorizedDocument({
      auth: params.auth,
      documentId: olderDoc.id,
      storage: params.storage,
      providerService: params.providerService,
      requestId: params.requestId,
      ipAddress: params.ipAddress,
    });
    olderIntel = await DocumentIntelligenceRecordModel.findOne({
      documentId: new Types.ObjectId(olderDoc.id),
    }).lean();
  }

  if (!newerIntel) {
    await analyzeAuthorizedDocument({
      auth: params.auth,
      documentId: newerDoc.id,
      storage: params.storage,
      providerService: params.providerService,
      requestId: params.requestId,
      ipAddress: params.ipAddress,
    });
    newerIntel = await DocumentIntelligenceRecordModel.findOne({
      documentId: new Types.ObjectId(newerDoc.id),
    }).lean();
  }

  return computeDocumentVersionDiff({
    logicalDocumentId: history.logicalDocumentId,
    businessId: newerDoc.businessId,
    older: {
      documentId: olderDoc.id,
      version: olderDoc.version,
      fileName: olderDoc.originalFileName,
      sha256Checksum: olderDoc.sha256Checksum,
      verificationStatus: olderDoc.verificationStatus,
      workflowStatus: inferWorkflowStatus(olderDoc.verificationStatus, olderIntel),
      documentCategory: olderIntel?.documentCategory ?? 'other_document',
      confidenceScore: olderIntel?.confidenceScore ?? 0,
      pageCount: olderIntel?.pageCount ?? 1,
      extractionMethod: olderIntel?.extractionMethod ?? 'unreadable',
      uploadedAt: olderDoc.createdAt,
      extractedText: olderIntel?.extractedFullText || olderIntel?.extractedTextPreview || '',
      entities: olderIntel?.entities ?? {
        gstins: [],
        pans: [],
        cins: [],
        udyams: [],
        dates: [],
        financialAmountsInr: [],
      },
      financialExtraction: olderIntel?.financialExtraction ?? null,
    },
    newer: {
      documentId: newerDoc.id,
      version: newerDoc.version,
      fileName: newerDoc.originalFileName,
      sha256Checksum: newerDoc.sha256Checksum,
      verificationStatus: newerDoc.verificationStatus,
      workflowStatus: inferWorkflowStatus(newerDoc.verificationStatus, newerIntel),
      documentCategory: newerIntel?.documentCategory ?? 'other_document',
      confidenceScore: newerIntel?.confidenceScore ?? 0,
      pageCount: newerIntel?.pageCount ?? 1,
      extractionMethod: newerIntel?.extractionMethod ?? 'unreadable',
      uploadedAt: newerDoc.createdAt,
      extractedText: newerIntel?.extractedFullText || newerIntel?.extractedTextPreview || '',
      entities: newerIntel?.entities ?? {
        gstins: [],
        pans: [],
        cins: [],
        udyams: [],
        dates: [],
        financialAmountsInr: [],
      },
      financialExtraction: newerIntel?.financialExtraction ?? null,
    },
  });
}

/**
 * Portfolio-level document completeness, due-diligence checklist & duplicate audit
 * across an authorized business's documents.
 */
export async function summarizeAuthorizedBusinessDocuments(params: {
  businessId: string;
}): Promise<{
  businessId: string;
  totalActiveDocuments: number;
  verifiedCount: number;
  pendingCount: number;
  rejectedCount: number;
  completenessPercent: number;
  missingDocumentTypes: string[];
  missingDueDiligenceCategories: string[];
  duplicateGroups: number;
  inconsistencyCount: number;
  extractedFinancialHighlights: Array<{
    documentId: string;
    fileName: string;
    version: number;
    documentCategory: string;
    reportingPeriod: string | null;
    revenuePaise: number | null;
    netProfitPaise: number | null;
    inconsistencyCount: number;
  }>;
  sourceDocumentIds: string[];
}> {
  if (!/^[0-9a-fA-F]{24}$/.test(params.businessId)) {
    throw new BadRequestError('Invalid businessId', 'INVALID_IDENTIFIER');
  }
  const bizObjId = new Types.ObjectId(params.businessId);
  const [docs, intelRecords] = await Promise.all([
    BusinessDocumentRecordModel.find({
      businessId: bizObjId,
      documentScope: 'BUSINESS',
      isActive: true,
      archivedAt: { $exists: false },
    })
      .select('_id documentType verificationStatus fileMetadata.sha256Checksum')
      .lean(),
    DocumentIntelligenceRecordModel.find({ businessId: bizObjId })
      .sort({ updatedAt: -1 })
      .limit(30)
      .select(
        'documentId originalFileName version documentCategory financialExtraction consistencyWarnings',
      )
      .lean(),
  ]);

  const present = new Set(docs.map((d) => String(d.documentType)));
  const missing = REQUIRED_CORE_BUSINESS_DOCS.filter((t) => !present.has(t));
  const hashCounts = new Map<string, number>();
  for (const d of docs) {
    const h = d.fileMetadata.sha256Checksum;
    hashCounts.set(h, (hashCounts.get(h) ?? 0) + 1);
  }
  const duplicateGroups = Array.from(hashCounts.values()).filter((c) => c > 1).length;

  const presentCategories = new Set(intelRecords.map((r) => String(r.documentCategory)));
  const expectedDdCategories = [
    'financial_statement',
    'gst_document',
    'business_registration_certificate',
    'bank_statement',
  ];
  const missingDueDiligenceCategories = expectedDdCategories.filter(
    (cat) =>
      !presentCategories.has(cat) &&
      !(
        cat === 'financial_statement' &&
        (presentCategories.has('profit_and_loss_statement') ||
          presentCategories.has('balance_sheet') ||
          presentCategories.has('cash_flow_statement'))
      ),
  );

  let inconsistencyCount = 0;
  const extractedFinancialHighlights = intelRecords
    .filter((r) => r.financialExtraction && r.financialExtraction.extractedMetricCount > 0)
    .slice(0, 10)
    .map((r) => {
      const incCount =
        (r.consistencyWarnings?.length ?? 0) +
        (r.financialExtraction?.inconsistencies?.length ?? 0);
      inconsistencyCount += incCount;
      return {
        documentId: r.documentId.toString(),
        fileName: r.originalFileName,
        version: r.version,
        documentCategory: r.documentCategory,
        reportingPeriod: r.financialExtraction?.financialReportingPeriod ?? null,
        revenuePaise: r.financialExtraction?.metrics?.revenue?.amountPaise ?? null,
        netProfitPaise: r.financialExtraction?.metrics?.netProfit?.amountPaise ?? null,
        inconsistencyCount: incCount,
      };
    });

  return {
    businessId: params.businessId,
    totalActiveDocuments: docs.length,
    verifiedCount: docs.filter((d) => d.verificationStatus === 'approved').length,
    pendingCount: docs.filter(
      (d) => d.verificationStatus === 'pending' || d.verificationStatus === 'under_review',
    ).length,
    rejectedCount: docs.filter(
      (d) => d.verificationStatus === 'rejected' || d.verificationStatus === 'resubmission_required',
    ).length,
    completenessPercent: Math.round(
      ((REQUIRED_CORE_BUSINESS_DOCS.length - missing.length) / REQUIRED_CORE_BUSINESS_DOCS.length) *
        100,
    ),
    missingDocumentTypes: [...missing],
    missingDueDiligenceCategories,
    duplicateGroups,
    inconsistencyCount,
    extractedFinancialHighlights,
    sourceDocumentIds: docs.map((d) => d._id.toString()),
  };
}
