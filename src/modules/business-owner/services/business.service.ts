import { z } from 'zod/v3';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import { BusinessCategory, VerificationStatus } from '../constants/business.constants';
import {
  BusinessDocumentModel,
  BusinessDocumentRecordModel,
  BusinessIdentifiers,
  BusinessModel,
  BusinessOwnerProfileModel,
} from '../models';
import {
  RegisterBusinessInput,
  UpdateBusinessInput,
  validateConditionalIdentifiers,
} from '../validators/business-owner.validators';
import { recordAuditEvent } from './audit-log.service';
import {
  BusinessReadinessSummary,
  calculateBusinessReadiness,
} from './profile-completion.service';

const UNIQUE_IDENTIFIER_FIELDS: Array<keyof BusinessIdentifiers> = [
  'gstin',
  'cin',
  'llpin',
  'udyamNumber',
  'pan',
];

async function assertNoDuplicateIdentifiers(
  identifiers: Partial<BusinessIdentifiers> | undefined,
  excludeBusinessId?: string
): Promise<void> {
  if (!identifiers) {
    return;
  }

  for (const field of UNIQUE_IDENTIFIER_FIELDS) {
    const value = identifiers[field];
    if (!value) {
      continue;
    }

    const filter: Record<string, unknown> = {
      [`identifiers.${field}`]: value,
      isActive: true,
    };

    if (excludeBusinessId) {
      filter._id = { $ne: excludeBusinessId };
    }

    const existing = await BusinessModel.findOne(filter).select('_id');
    if (existing) {
      throw new ConflictError(
        `A business with the provided ${field.toUpperCase()} is already registered`,
        'DUPLICATE_BUSINESS_IDENTIFIER',
        { field }
      );
    }
  }
}

async function assertNoDuplicateOwnerBusiness(
  ownerId: string,
  businessName: string,
  pinCode: string,
  excludeBusinessId?: string
): Promise<void> {
  const normalizedBusinessName = businessName.trim().toLowerCase().replace(/\s+/g, ' ');
  const filter: Record<string, unknown> = {
    ownerId,
    normalizedBusinessName,
    'address.pinCode': pinCode,
    isActive: true,
  };

  if (excludeBusinessId) {
    filter._id = { $ne: excludeBusinessId };
  }

  const existing = await BusinessModel.findOne(filter).select('_id');
  if (existing) {
    throw new ConflictError(
      'You have already registered a business with this name and PIN code',
      'DUPLICATE_BUSINESS_REGISTRATION'
    );
  }
}

function validateMergedIdentifiers(
  ownershipStructure: BusinessDocumentModel['ownershipStructure'],
  identifiers: BusinessIdentifiers
): void {
  const schema = z.object({}).superRefine((_val, ctx) => {
    validateConditionalIdentifiers(ownershipStructure, identifiers, ctx);
  });

  const result = schema.safeParse({});
  if (!result.success) {
    throw new ValidationError(
      'Business identifier validation failed for the selected ownership structure',
      'VALIDATION_ERROR',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
}

export async function registerBusiness(
  ownerId: string,
  input: RegisterBusinessInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ business: BusinessDocumentModel; readiness: BusinessReadinessSummary }> {
  await assertNoDuplicateOwnerBusiness(ownerId, input.businessName, input.address.pinCode);
  await assertNoDuplicateIdentifiers(input.identifiers);

  const business = await BusinessModel.create({
    ownerId,
    businessName: input.businessName,
    description: input.description,
    businessType: input.businessType,
    industry: input.industry,
    category: input.category,
    ownershipStructure: input.ownershipStructure,
    address: input.address,
    contact: input.contact,
    identifiers: input.identifiers ?? {},
    verificationStatus: 'draft',
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'BUSINESS_REGISTERED',
    entityType: 'business',
    entityId: business._id.toString(),
    newState: {
      businessName: business.businessName,
      category: business.category,
      ownershipStructure: business.ownershipStructure,
      verificationStatus: business.verificationStatus,
    },
    requestId,
  });

  const ownerProfile = await BusinessOwnerProfileModel.findOne({ ownerId });
  const readiness = calculateBusinessReadiness({
    business,
    ownerProfile,
    documents: [],
  });

  return { business, readiness };
}

export async function listOwnerBusinesses(
  ownerId: string,
  query: {
    page: number;
    limit: number;
    verificationStatus?: VerificationStatus;
    category?: BusinessCategory;
  }
): Promise<{ items: BusinessDocumentModel[]; total: number }> {
  const filter: Record<string, unknown> = { ownerId, isActive: true };
  if (query.verificationStatus) {
    filter.verificationStatus = query.verificationStatus;
  }
  if (query.category) {
    filter.category = query.category;
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    BusinessModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    BusinessModel.countDocuments(filter),
  ]);

  return { items, total };
}

export async function getBusinessWithReadiness(
  businessId: string
): Promise<{ business: BusinessDocumentModel; readiness: BusinessReadinessSummary }> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const [ownerProfile, documents] = await Promise.all([
    BusinessOwnerProfileModel.findOne({ ownerId: business.ownerId }),
    BusinessDocumentRecordModel.find({ businessId: business._id, isActive: true }),
  ]);

  const readiness = calculateBusinessReadiness({
    business,
    ownerProfile,
    documents,
  });

  return { business, readiness };
}

export async function updateBusiness(
  businessId: string,
  input: UpdateBusinessInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ business: BusinessDocumentModel; readiness: BusinessReadinessSummary }> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  if (business.verificationStatus === 'under_review') {
    throw new ConflictError(
      'Business details cannot be modified while verification is under review',
      'BUSINESS_UNDER_REVIEW'
    );
  }
  const nextStructure = input.ownershipStructure ?? business.ownershipStructure;
  const nextIdentifiers: BusinessIdentifiers = {
    ...(business.identifiers ?? {}),
    ...(input.identifiers ?? {}),
  };
  if (input.ownershipStructure !== undefined || input.identifiers !== undefined) {
    validateMergedIdentifiers(nextStructure, nextIdentifiers);
  }

  const nextName = input.businessName ?? business.businessName;
  const nextPin = input.address?.pinCode ?? business.address.pinCode;

  if (input.businessName !== undefined || input.address?.pinCode !== undefined) {
    await assertNoDuplicateOwnerBusiness(business.ownerId, nextName, nextPin, businessId);
  }

  if (input.identifiers) {
    await assertNoDuplicateIdentifiers(input.identifiers, businessId);
  }

  const previousSnapshot = {
    businessName: business.businessName,
    category: business.category,
    ownershipStructure: business.ownershipStructure,
    verificationStatus: business.verificationStatus,
  };

  if (input.businessName !== undefined) business.businessName = input.businessName;
  if (input.description !== undefined) business.description = input.description;
  if (input.businessType !== undefined) business.businessType = input.businessType;
  if (input.industry !== undefined) business.industry = input.industry;
  if (input.category !== undefined) business.category = input.category;
  if (input.ownershipStructure !== undefined) business.ownershipStructure = input.ownershipStructure;
  if (input.address) {
    business.address = { ...business.address, ...input.address };
  }
  if (input.contact) {
    business.contact = { ...business.contact, ...input.contact };
  }
  if (input.identifiers) {
    business.identifiers = nextIdentifiers;
  }

  if (
    business.verificationStatus === 'submitted' ||
    business.verificationStatus === 'rejected' ||
    business.verificationStatus === 'approved'
  ) {
    business.verificationStatus = 'draft';
    business.verification = {
      ...business.verification,
      submittedAt: undefined,
      reviewedAt: undefined,
      reviewedBy: undefined,
      rejectionReason: undefined,
      resubmissionNotes: undefined,
      requiredActions: [],
    };
  }

  await business.save();

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'BUSINESS_UPDATED',
    entityType: 'business',
    entityId: business._id.toString(),
    previousState: previousSnapshot,
    newState: {
      businessName: business.businessName,
      category: business.category,
      ownershipStructure: business.ownershipStructure,
      verificationStatus: business.verificationStatus,
    },
    requestId,
  });

  const [ownerProfile, documents] = await Promise.all([
    BusinessOwnerProfileModel.findOne({ ownerId: business.ownerId }),
    BusinessDocumentRecordModel.find({ businessId: business._id, isActive: true }),
  ]);

  const readiness = calculateBusinessReadiness({
    business,
    ownerProfile,
    documents,
  });

  return { business, readiness };
}
