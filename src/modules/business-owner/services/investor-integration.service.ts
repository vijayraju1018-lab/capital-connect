import { runInTransaction } from '../../../config';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../core/errors';
import {
  AuthenticatedUser,
  BusinessFinancialSummaryContract,
  CurrencyCode,
} from '../../../core/types';
import { INVESTOR_DISCLOSABLE_DOCUMENT_TYPES } from '../constants/business.constants';
import {
  BusinessAuditLogModel,
  BusinessDocumentRecordModel,
  BusinessModel,
  BusinessUploadedDocument,
} from '../models';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import { recordAuditEvent } from './audit-log.service';
import { getFinancialSummary } from './financial-summary.service';

export interface InvestorBusinessProfileDto {
  businessId: string;
  businessName: string;
  description: string;
  businessType: string;
  industry: string;
  category: string;
  verificationStatus: 'approved';
  location: {
    city: string;
    district: string;
    state: string;
  };
}

export interface OwnerInvestorDisclosureDto {
  profileDiscoverable: boolean;
  financialSummaryEnabled: boolean;
}

export interface InvestorDisclosureHistoryEntryDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  previousState?: Record<string, unknown>;
  newState?: Record<string, unknown>;
  createdAt: Date;
}

export interface InvestorDocumentMetadataDto {
  documentId: string;
  documentType: string;
  title: string;
  description?: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  approvedAt: Date;
}

export interface InvestorDocumentContentDto extends InvestorDocumentMetadataDto {
  buffer: Buffer;
}

function assertBusinessOwner(actor: AuthenticatedUser): void {
  if (actor.role !== 'business_owner') {
    throw new ForbiddenError('Only a business owner can manage disclosure settings', 'FORBIDDEN_ROLE');
  }
}

function assertInvestor(actor: AuthenticatedUser): void {
  if (actor.role !== 'investor') {
    throw new ForbiddenError('Investor authentication is required', 'FORBIDDEN_ROLE');
  }
}

function getDisclosureSettings(business: {
  investorDisclosure?: OwnerInvestorDisclosureDto;
}): OwnerInvestorDisclosureDto {
  return {
    profileDiscoverable: business.investorDisclosure?.profileDiscoverable ?? false,
    financialSummaryEnabled: business.investorDisclosure?.financialSummaryEnabled ?? false,
  };
}

function findDiscoverableBusiness(businessId: string) {
  return BusinessModel.findOne({
    _id: businessId,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  });
}

function toInvestorDocumentMetadata(doc: BusinessUploadedDocument): InvestorDocumentMetadataDto {
  return {
    documentId: doc._id.toString(),
    documentType: doc.documentType,
    title: doc.title,
    description: doc.description,
    mimeType: doc.fileMetadata.mimeType,
    sizeBytes: doc.fileMetadata.sizeBytes,
    sha256Checksum: doc.fileMetadata.sha256Checksum,
    approvedAt: doc.investorDisclosure.approvedAt!,
  };
}

export async function getOwnerInvestorDisclosure(
  businessId: string,
  actor: AuthenticatedUser
): Promise<OwnerInvestorDisclosureDto> {
  assertBusinessOwner(actor);
  const business = await BusinessModel.findOne({
    _id: businessId,
    ownerId: actor.userId,
    isActive: true,
  }).select('investorDisclosure');

  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  return getDisclosureSettings(business);
}

export async function listOwnerInvestorDisclosureHistory(params: {
  businessId: string;
  actor: AuthenticatedUser;
  page: number;
  limit: number;
}): Promise<{ items: InvestorDisclosureHistoryEntryDto[]; total: number }> {
  const { businessId, actor, page, limit } = params;
  assertBusinessOwner(actor);
  const business = await BusinessModel.findOne({
    _id: businessId,
    ownerId: actor.userId,
    isActive: true,
  }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
  const filter = {
    businessId: business._id,
    action: {
      $in: ['INVESTOR_DISCLOSURE_SETTINGS_UPDATED', 'INVESTOR_DOCUMENT_DISCLOSURE_UPDATED'],
    },
  };
  const [records, total] = await Promise.all([
    BusinessAuditLogModel.find(filter)
      .select('action entityType entityId previousState newState createdAt')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    BusinessAuditLogModel.countDocuments(filter),
  ]);
  return {
    items: records.map((record) => ({
      id: record._id.toString(),
      action: record.action,
      entityType: record.entityType,
      entityId: record.entityId,
      previousState: record.previousState,
      newState: record.newState,
      createdAt: record.createdAt,
    })),
    total,
  };
}

export async function updateOwnerInvestorDisclosure(params: {
  businessId: string;
  actor: AuthenticatedUser;
  updates: Partial<OwnerInvestorDisclosureDto>;
  requestId?: string;
}): Promise<OwnerInvestorDisclosureDto> {
  const { businessId, actor, updates, requestId } = params;
  assertBusinessOwner(actor);

  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({
      _id: businessId,
      ownerId: actor.userId,
      isActive: true,
    }).session(session ?? null);

    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    const previousState = getDisclosureSettings(business);
    business.investorDisclosure = {
      ...previousState,
      ...updates,
    };
    await business.save(session ? { session } : undefined);

    const newState = getDisclosureSettings(business);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'INVESTOR_DISCLOSURE_SETTINGS_UPDATED',
      entityType: 'investor_disclosure',
      entityId: business._id.toString(),
      previousState: { ...previousState },
      newState: { ...newState },
      requestId,
      session,
    });

    return newState;
  });
}

export async function updateInvestorDocumentDisclosure(params: {
  businessId: string;
  documentId: string;
  approved: boolean;
  actor: AuthenticatedUser;
  requestId?: string;
}): Promise<InvestorDocumentMetadataDto | { documentId: string; approved: false }> {
  const { businessId, documentId, approved, actor, requestId } = params;
  assertBusinessOwner(actor);

  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({
      _id: businessId,
      ownerId: actor.userId,
      isActive: true,
    }).session(session ?? null);

    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    const doc = await BusinessDocumentRecordModel.findOne({
      _id: documentId,
      businessId: business._id,
      ownerId: actor.userId,
      isActive: true,
    }).session(session ?? null);

    if (!doc) {
      throw new NotFoundError('Business document not found', 'DOCUMENT_NOT_FOUND');
    }

    if (
      approved &&
      !INVESTOR_DISCLOSABLE_DOCUMENT_TYPES.some((type) => type === doc.documentType)
    ) {
      throw new ForbiddenError(
        'This document type is never eligible for investor disclosure',
        'DOCUMENT_NOT_DISCLOSABLE'
      );
    }

    if (
      approved &&
      (business.verificationStatus !== 'approved' || doc.verificationStatus !== 'approved')
    ) {
      throw new ConflictError(
        'Only verified documents for approved businesses can be disclosed',
        'DOCUMENT_NOT_VERIFIED_FOR_DISCLOSURE'
      );
    }

    const previousState = { approved: doc.investorDisclosure?.approved ?? false };
    doc.investorDisclosure = approved
      ? { approved: true, approvedAt: new Date(), approvedBy: actor.userId }
      : { approved: false };
    await doc.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'INVESTOR_DOCUMENT_DISCLOSURE_UPDATED',
      entityType: 'document',
      entityId: doc._id.toString(),
      previousState,
      newState: { approved },
      requestId,
      session,
    });

    return approved
      ? toInvestorDocumentMetadata(doc)
      : { documentId: doc._id.toString(), approved: false };
  });
}

export async function getDiscoverableBusinessSummary(
  businessId: string
): Promise<InvestorBusinessProfileDto | null> {
  const business = await findDiscoverableBusiness(businessId).select(
    'businessName description businessType industry category address.city address.district address.state verificationStatus'
  );
  if (!business) {
    return null;
  }

  return {
    businessId: business._id.toString(),
    businessName: business.businessName,
    description: business.description,
    businessType: business.businessType,
    industry: business.industry,
    category: business.category,
    verificationStatus: 'approved',
    location: {
      city: business.address.city,
      district: business.address.district,
      state: business.address.state,
    },
  };
}

export async function getInvestorFinancialSummary(params: {
  businessId: string;
  actor: AuthenticatedUser;
  options?: { currency?: CurrencyCode; fromDate?: Date; toDate?: Date };
}): Promise<BusinessFinancialSummaryContract> {
  const { businessId, actor, options = {} } = params;
  assertInvestor(actor);

  const business = await findDiscoverableBusiness(businessId).select(
    'investorDisclosure.financialSummaryEnabled'
  );
  if (!business || !business.investorDisclosure?.financialSummaryEnabled) {
    throw new NotFoundError('Investor-disclosed business financials not found', 'BUSINESS_NOT_FOUND');
  }

  return getFinancialSummary(businessId, {
    currency: options.currency ?? 'INR',
    fromDate: options.fromDate,
    toDate: options.toDate,
  });
}

export async function listInvestorApprovedDocuments(params: {
  businessId: string;
  actor: AuthenticatedUser;
}): Promise<InvestorDocumentMetadataDto[]> {
  const { businessId, actor } = params;
  assertInvestor(actor);

  const business = await findDiscoverableBusiness(businessId).select('_id');
  if (!business) {
    throw new NotFoundError('Investor-disclosed business not found', 'BUSINESS_NOT_FOUND');
  }

  const docs = await BusinessDocumentRecordModel.find({
    businessId: business._id,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.approved': true,
    'investorDisclosure.approvedAt': { $type: 'date' },
    documentType: { $in: INVESTOR_DISCLOSABLE_DOCUMENT_TYPES },
  }).sort({ createdAt: -1 });

  return docs.map(toInvestorDocumentMetadata);
}

export async function readInvestorApprovedDocument(params: {
  businessId: string;
  documentId: string;
  actor: AuthenticatedUser;
  storage: DocumentStorageProvider;
}): Promise<InvestorDocumentContentDto> {
  const { businessId, documentId, actor, storage } = params;
  assertInvestor(actor);

  const business = await findDiscoverableBusiness(businessId).select('_id');
  if (!business) {
    throw new NotFoundError('Investor-disclosed business not found', 'BUSINESS_NOT_FOUND');
  }

  const doc = await BusinessDocumentRecordModel.findOne({
    _id: documentId,
    businessId: business._id,
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.approved': true,
    'investorDisclosure.approvedAt': { $type: 'date' },
    documentType: { $in: INVESTOR_DISCLOSABLE_DOCUMENT_TYPES },
  });

  if (!doc) {
    throw new NotFoundError('Investor-approved document not found', 'DOCUMENT_NOT_FOUND');
  }

  const metadata = toInvestorDocumentMetadata(doc);
  const buffer = await storage.readBuffer(doc.fileMetadata.storageKey);
  return { ...metadata, buffer };
}
