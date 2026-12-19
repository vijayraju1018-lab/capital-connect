import zlib from 'node:zlib';
import { Types } from 'mongoose';
import { BadRequestError } from '../../core/errors';
import { SecurityEventModel, SrinuAuthContext } from '../auth';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
} from '../business-owner/models';
import { DocumentStorageProvider } from '../business-owner/storage/document-storage.interface';
import { LocalDocumentStorageProvider } from '../business-owner/storage/local-document-storage';
import { readCentralDocumentBinary } from './central-document.service';

export type ClassifiedDocumentCategory =
  | 'gst_certificate'
  | 'pan_card'
  | 'cin_certificate'
  | 'udyam_certificate'
  | 'invoice'
  | 'financial_statement'
  | 'term_sheet_or_agreement'
  | 'identity_or_address_proof'
  | 'unknown';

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

export interface DocumentIntelligenceResult {
  documentId: string;
  logicalDocumentId: string;
  businessId: string;
  originalFileName: string;
  mimeType: string;
  sha256Checksum: string;
  version: number;
  extractionMethod: 'pdf_text_stream' | 'image_ocr_unavailable';
  ocrRequired: boolean;
  extractedTextLength: number;
  extractedTextPreview: string;
  classifiedCategory: ClassifiedDocumentCategory;
  declaredDocumentType: string;
  entities: ExtractedDocumentEntities;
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
  humanReviewReasons: string[];
  summary: string;
  sourceReferences: Array<{ documentId: string; fileName: string; version: number; sha256Prefix: string }>;
  safeguards: {
    autoApproved: false;
    financialRecordsModified: false;
    note: string;
  };
  analyzedAt: string;
}

const REQUIRED_CORE_BUSINESS_DOCS = [
  'business_registration_certificate',
  'pan_card',
  'gst_certificate',
  'owner_identity_proof',
  'address_proof',
] as const;

function decodePdfLiteralStrings(rawContent: string): string[] {
  const chunks: string[] = [];
  let i = 0;
  while (i < rawContent.length) {
    if (rawContent[i] === '(') {
      let depth = 1;
      let buf = '';
      i += 1;
      while (i < rawContent.length && depth > 0) {
        const ch = rawContent[i]!;
        if (ch === '\\' && i + 1 < rawContent.length) {
          const next = rawContent[i + 1]!;
          if (next === 'n') buf += '\n';
          else if (next === 'r') buf += '\r';
          else if (next === 't') buf += '\t';
          else buf += next;
          i += 2;
          continue;
        }
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0) {
            i += 1;
            break;
          }
        }
        buf += ch;
        i += 1;
      }
      const cleaned = buf.replace(/[^\x20-\x7E\n\r\t]/g, ' ').trim();
      if (cleaned.length > 0) chunks.push(cleaned);
    } else {
      i += 1;
    }
  }
  return chunks;
}

/**
 * Extracts readable text from uncompressed and FlateDecode-compressed PDF streams
 * using Node's native zlib. Never invents text for scanned image-only PDFs.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const latin1 = buffer.toString('latin1');
  const extractedParts: string[] = [];

  // 1. Decompress any FlateDecode streams safely
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match !== null) {
    const rawStreamStr = match[1] ?? '';
    const rawBytes = Buffer.from(rawStreamStr, 'latin1');
    let decodedStream = rawStreamStr;
    try {
      const inflated = zlib.inflateSync(rawBytes);
      decodedStream = inflated.toString('latin1');
    } catch {
      // Not FlateDecode compressed — use raw stream content directly
    }
    const literals = decodePdfLiteralStrings(decodedStream);
    if (literals.length > 0) {
      extractedParts.push(literals.join(' '));
    }
    match = streamRegex.exec(latin1);
  }

  // 2. Also inspect top-level PDF literal strings and comment lines (excluding structural boilerplate)
  if (extractedParts.length === 0) {
    const topLiterals = decodePdfLiteralStrings(latin1);
    if (topLiterals.length > 0) {
      extractedParts.push(topLiterals.join(' '));
    }
  }

  // 3. Extract readable text comments if simple test/text PDFs carry structured metadata
  const commentLines = latin1
    .split(/\r?\n/)
    .filter((l) => l.startsWith('%') && !l.startsWith('%PDF-') && !l.startsWith('%%EOF'))
    .map((l) => l.slice(1).trim())
    .filter((l) => l.length >= 4);
  if (extractedParts.length === 0 && commentLines.length > 0) {
    extractedParts.push(commentLines.join('\n'));
  }

  return extractedParts.join('\n').replace(/\s{2,}/g, ' ').trim();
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
  const lower = text.toLowerCase();
  if (entities.gstins.length > 0 || lower.includes('goods and services tax') || lower.includes('gstin')) {
    return 'gst_certificate';
  }
  if (entities.cins.length > 0 || lower.includes('certificate of incorporation') || lower.includes('ministry of corporate affairs')) {
    return 'cin_certificate';
  }
  if (entities.udyams.length > 0 || lower.includes('udyam registration')) {
    return 'udyam_certificate';
  }
  if (lower.includes('term sheet') || lower.includes('shareholders agreement') || lower.includes('conditions precedent')) {
    return 'term_sheet_or_agreement';
  }
  if (lower.includes('tax invoice') || lower.includes('invoice no') || lower.includes('bill to')) {
    return 'invoice';
  }
  if (
    lower.includes('profit and loss') ||
    lower.includes('balance sheet') ||
    lower.includes('trial balance') ||
    lower.includes('audited financial')
  ) {
    return 'financial_statement';
  }
  if (entities.pans.length > 0 || lower.includes('income tax department') || lower.includes('permanent account number')) {
    return 'pan_card';
  }
  if (lower.includes('aadhaar') || lower.includes('passport') || lower.includes('electricity bill') || lower.includes('address proof')) {
    return 'identity_or_address_proof';
  }

  if (text.length === 0) return 'unknown';
  if (declaredDocumentType === 'gst_certificate') return 'gst_certificate';
  if (declaredDocumentType === 'pan_card') return 'pan_card';
  return 'unknown';
}

/**
 * Performs authorized, evidence-backed Document Intelligence analysis on a stored document.
 * Enforces document-level RBAC and SHA-256 verification via readCentralDocumentBinary().
 */
export async function analyzeAuthorizedDocument(params: {
  auth: SrinuAuthContext;
  documentId: string;
  storage?: DocumentStorageProvider;
  requestId?: string;
  ipAddress?: string;
}): Promise<DocumentIntelligenceResult> {
  const storage = params.storage ?? new LocalDocumentStorageProvider();
  const { buffer, doc } = await readCentralDocumentBinary({
    auth: params.auth,
    documentId: params.documentId,
    mode: 'download',
    storage,
    requestId: params.requestId,
    ipAddress: params.ipAddress,
  });

  const isPdf = doc.mimeType === 'application/pdf';
  const extractedText = isPdf ? extractTextFromPdfBuffer(buffer) : '';
  const ocrRequired = !isPdf || extractedText.length < 10;
  const extractionMethod: DocumentIntelligenceResult['extractionMethod'] = isPdf
    ? 'pdf_text_stream'
    : 'image_ocr_unavailable';

  const entities = extractEntitiesFromText(extractedText);
  const classifiedCategory = classifyDocumentText(extractedText, entities, doc.documentType);

  // Completeness & duplicate checks from persisted MongoDB records for this business
  const bizObjId = new Types.ObjectId(doc.businessId);
  const [business, activeBizDocs, duplicateDocs] = await Promise.all([
    BusinessModel.findById(bizObjId).select('identifiers businessName').lean(),
    BusinessDocumentRecordModel.find({
      businessId: bizObjId,
      documentScope: 'BUSINESS',
      isActive: true,
      archivedAt: { $exists: false },
    })
      .select('documentType')
      .lean(),
    BusinessDocumentRecordModel.find({
      businessId: bizObjId,
      'fileMetadata.sha256Checksum': doc.sha256Checksum,
      _id: { $ne: new Types.ObjectId(doc.id) },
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
  const duplicateDetected = duplicateIds.length > 0;

  const consistencyWarnings: DocumentConsistencyWarning[] = [];
  if (duplicateDetected) {
    consistencyWarnings.push({
      code: 'DUPLICATE_DOCUMENT_SHA256',
      severity: 'MODERATE',
      message: `Identical SHA-256 file content already exists on ${duplicateIds.length} other document record(s) for this business.`,
    });
  }

  // Identifier consistency check against BusinessModel.identifiers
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

  // Future date consistency check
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

  // Transparent calibrated confidence score
  let confidence = 0.25;
  if (!ocrRequired) {
    confidence = 0.55;
    const totalEntities =
      entities.gstins.length +
      entities.pans.length +
      entities.cins.length +
      entities.udyams.length +
      entities.dates.length +
      entities.financialAmountsInr.length;
    if (classifiedCategory !== 'unknown') confidence += 0.2;
    if (totalEntities >= 1) confidence += 0.12;
    if (totalEntities >= 3) confidence += 0.08;
    if (consistencyWarnings.some((w) => w.severity === 'HIGH')) confidence -= 0.25;
  }
  const confidenceScore = Math.max(0.1, Math.min(0.95, Math.round(confidence * 100) / 100));

  const humanReviewReasons: string[] = [];
  if (ocrRequired) {
    humanReviewReasons.push(
      isPdf
        ? 'PDF contains minimal/no extractable text stream (likely scanned image); OCR or manual inspection required.'
        : 'Image document requires OCR or manual human review; no text was invented.',
    );
  }
  if (confidenceScore < 0.7) {
    humanReviewReasons.push(`Extraction confidence (${confidenceScore}) is below the 0.70 threshold.`);
  }
  for (const w of consistencyWarnings) {
    humanReviewReasons.push(`${w.code}: ${w.message}`);
  }
  const requiresHumanReview = humanReviewReasons.length > 0;

  const summary = ocrRequired
    ? `Document "${doc.originalFileName}" (v${doc.version}) could not be text-extracted reliably (${extractionMethod}); flagged for mandatory human review. Business statutory completeness is ${completenessPercent}%.`
    : `Classified "${doc.originalFileName}" (v${doc.version}) as ${classifiedCategory} (confidence ${confidenceScore}). Extracted ${entities.gstins.length} GSTIN, ${entities.pans.length} PAN, ${entities.cins.length} CIN, ${entities.dates.length} date(s), and ${entities.financialAmountsInr.length} INR amount(s). Business document completeness: ${completenessPercent}%.`;

  const actorObjId = /^[0-9a-fA-F]{24}$/.test(params.auth.userId)
    ? new Types.ObjectId(params.auth.userId)
    : undefined;
  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'DOCUMENT_ANALYZED',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      documentId: doc.id,
      businessId: doc.businessId,
      classifiedCategory,
      confidenceScore,
      requiresHumanReview,
      duplicateDetected,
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
    extractionMethod,
    ocrRequired,
    extractedTextLength: extractedText.length,
    extractedTextPreview: extractedText.slice(0, 400),
    classifiedCategory,
    declaredDocumentType: doc.documentType,
    entities,
    completenessCheck: {
      requiredDocumentTypes: [...REQUIRED_CORE_BUSINESS_DOCS],
      presentDocumentTypes: presentTypes,
      missingDocumentTypes: [...missingTypes],
      completenessPercent,
    },
    duplicateCheck: {
      duplicateDetected,
      matchingDocumentIds: duplicateIds,
    },
    consistencyWarnings,
    confidenceScore,
    requiresHumanReview,
    humanReviewReasons,
    summary,
    sourceReferences: [
      {
        documentId: doc.id,
        fileName: doc.originalFileName,
        version: doc.version,
        sha256Prefix: doc.sha256Checksum.slice(0, 12),
      },
    ],
    safeguards: {
      autoApproved: false,
      financialRecordsModified: false,
      note: 'AI Document Intelligence is strictly advisory. Only an authorized Admin can approve business verification or documents.',
    },
    analyzedAt: new Date().toISOString(),
  };
}

/**
 * Portfolio-level document completeness & duplicate audit across an authorized business's documents.
 */
export async function summarizeAuthorizedBusinessDocuments(params: {
  businessId: string;
}): Promise<{
  businessId: string;
  totalActiveDocuments: number;
  verifiedCount: number;
  pendingCount: number;
  completenessPercent: number;
  missingDocumentTypes: string[];
  duplicateGroups: number;
  sourceDocumentIds: string[];
}> {
  if (!/^[0-9a-fA-F]{24}$/.test(params.businessId)) {
    throw new BadRequestError('Invalid businessId', 'INVALID_IDENTIFIER');
  }
  const docs = await BusinessDocumentRecordModel.find({
    businessId: new Types.ObjectId(params.businessId),
    documentScope: 'BUSINESS',
    isActive: true,
    archivedAt: { $exists: false },
  })
    .select('_id documentType verificationStatus fileMetadata.sha256Checksum')
    .lean();

  const present = new Set(docs.map((d) => String(d.documentType)));
  const missing = REQUIRED_CORE_BUSINESS_DOCS.filter((t) => !present.has(t));
  const hashCounts = new Map<string, number>();
  for (const d of docs) {
    const h = d.fileMetadata.sha256Checksum;
    hashCounts.set(h, (hashCounts.get(h) ?? 0) + 1);
  }
  const duplicateGroups = Array.from(hashCounts.values()).filter((c) => c > 1).length;

  return {
    businessId: params.businessId,
    totalActiveDocuments: docs.length,
    verifiedCount: docs.filter((d) => d.verificationStatus === 'approved').length,
    pendingCount: docs.filter((d) => d.verificationStatus !== 'approved').length,
    completenessPercent: Math.round(
      ((REQUIRED_CORE_BUSINESS_DOCS.length - missing.length) / REQUIRED_CORE_BUSINESS_DOCS.length) *
        100,
    ),
    missingDocumentTypes: [...missing],
    duplicateGroups,
    sourceDocumentIds: docs.map((d) => d._id.toString()),
  };
}
