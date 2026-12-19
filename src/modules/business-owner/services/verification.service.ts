import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import {
  ADMIN_ALLOWED_TRANSITIONS,
  OWNER_ALLOWED_TRANSITIONS,
} from '../constants/business.constants';
import {
  BusinessDocumentModel,
  BusinessDocumentRecordModel,
  BusinessModel,
  BusinessOwnerProfileModel,
} from '../models';
import {
  AdminVerifyBusinessInput,
  AdminVerifyDocumentInput,
} from '../validators/business-owner.validators';
import { recordAuditEvent } from './audit-log.service';
import { SafeDocumentDto, toSafeDocumentDto } from './document.service';
import {
  BusinessReadinessSummary,
  calculateBusinessReadiness,
} from './profile-completion.service';

export interface VerificationOverview {
  businessId: string;
  verificationStatus: string;
  verification: BusinessDocumentModel['verification'];
  documents: Array<{
    id: string;
    documentType: string;
    title: string;
    verificationStatus: string;
    remarks?: string;
    version: number;
  }>;
  readiness: BusinessReadinessSummary;
}

function assertAdminIsNotBusinessOwner(
  business: BusinessDocumentModel,
  actor: AuthenticatedUser
): void {
  if (business.ownerId === actor.userId) {
    throw new ForbiddenError(
      'A business owner cannot review or verify their own business',
      'SELF_VERIFICATION_FORBIDDEN'
    );
  }
}

export async function getVerificationStatus(businessId: string): Promise<VerificationOverview> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const [ownerProfile, documents] = await Promise.all([
    BusinessOwnerProfileModel.findOne({ ownerId: business.ownerId }),
    BusinessDocumentRecordModel.find({ businessId: business._id, isActive: true }).sort({
      createdAt: -1,
    }),
  ]);

  const readiness = calculateBusinessReadiness({
    business,
    ownerProfile,
    documents,
  });

  return {
    businessId: business._id.toString(),
    verificationStatus: business.verificationStatus,
    verification: business.verification,
    documents: documents.map((doc) => ({
      id: doc._id.toString(),
      documentType: doc.documentType,
      title: doc.title,
      verificationStatus: doc.verificationStatus,
      remarks: doc.verification?.remarks,
      version: doc.version,
    })),
    readiness,
  };
}

export async function submitForVerification(
  businessId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessDocumentModel> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const allowedTargets = OWNER_ALLOWED_TRANSITIONS[business.verificationStatus];
  if (!allowedTargets.includes('submitted')) {
    throw new ConflictError(
      `Business in "${business.verificationStatus}" status cannot be submitted for verification`,
      'INVALID_VERIFICATION_TRANSITION'
    );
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

  if (!readiness.isReadyForSubmission) {
    throw new ValidationError(
      'Business registration is incomplete for verification submission',
      'INCOMPLETE_SUBMISSION',
      {
        completionPercentage: readiness.completionPercentage,
        missingRequirements: readiness.missingRequirements.filter((item) => item.required),
      }
    );
  }

  const previousStatus = business.verificationStatus;
  business.verificationStatus = 'submitted';
  business.verification = {
    ...business.verification,
    submittedAt: new Date(),
    rejectionReason: undefined,
    resubmissionNotes: undefined,
    requiredActions: [],
  };

  await business.save();

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'VERIFICATION_SUBMITTED',
    entityType: 'verification',
    entityId: business._id.toString(),
    previousState: { verificationStatus: previousStatus },
    newState: { verificationStatus: business.verificationStatus },
    requestId,
  });

  return business;
}

export async function adminUpdateBusinessVerification(
  businessId: string,
  input: AdminVerifyBusinessInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessDocumentModel> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
  assertAdminIsNotBusinessOwner(business, actor);

  const allowedTargets = ADMIN_ALLOWED_TRANSITIONS[business.verificationStatus];
  if (!allowedTargets.includes(input.status)) {
    throw new ConflictError(
      `Invalid admin transition from "${business.verificationStatus}" to "${input.status}"`,
      'INVALID_VERIFICATION_TRANSITION'
    );
  }

  const previousStatus = business.verificationStatus;
  business.verificationStatus = input.status;
  business.verification = {
    ...business.verification,
    reviewedAt: new Date(),
    reviewedBy: actor.userId,
    rejectionReason: input.status === 'rejected' ? input.rejectionReason : undefined,
    resubmissionNotes:
      input.status === 'resubmission_required' ? input.resubmissionNotes : undefined,
    requiredActions:
      input.status === 'resubmission_required' ? input.requiredActions ?? [] : [],
  };

  await business.save();

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: `VERIFICATION_${input.status.toUpperCase()}`,
    entityType: 'verification',
    entityId: business._id.toString(),
    previousState: { verificationStatus: previousStatus },
    newState: {
      verificationStatus: business.verificationStatus,
      rejectionReason: business.verification.rejectionReason,
      resubmissionNotes: business.verification.resubmissionNotes,
      requiredActions: business.verification.requiredActions,
    },
    notes: input.rejectionReason ?? input.resubmissionNotes,
    requestId,
  });

  return business;
}

export async function adminVerifyDocument(
  businessId: string,
  documentId: string,
  input: AdminVerifyDocumentInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<SafeDocumentDto> {
  const [business, doc] = await Promise.all([
    BusinessModel.findOne({ _id: businessId, isActive: true }),
    BusinessDocumentRecordModel.findOne({ _id: documentId, businessId, isActive: true }),
  ]);

  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  assertAdminIsNotBusinessOwner(business, actor);
  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const previousStatus = doc.verificationStatus;
  doc.verificationStatus = input.status;
  doc.verification = {
    reviewedBy: actor.userId,
    reviewedAt: new Date(),
    remarks: input.remarks,
  };

  await doc.save();

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: `DOCUMENT_VERIFICATION_${input.status.toUpperCase()}`,
    entityType: 'document',
    entityId: doc._id.toString(),
    previousState: { verificationStatus: previousStatus },
    newState: {
      verificationStatus: doc.verificationStatus,
      remarks: doc.verification.remarks,
    },
    notes: input.remarks,
    requestId,
  });

  return toSafeDocumentDto(doc);
}
