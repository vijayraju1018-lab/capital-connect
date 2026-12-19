import { ConflictError, NotFoundError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import {
  BusinessDocumentModel,
  BusinessModel,
  BusinessOwnerProfileDocument,
  BusinessOwnerProfileModel,
} from '../models';
import {
  AddAuthorizedRepresentativeInput,
  UpdateAuthorizedRepresentativeInput,
  UpsertOwnerProfileInput,
} from '../validators/business-owner.validators';
import { recordAuditEvent } from './audit-log.service';

export interface OwnerProfileView {
  profile: BusinessOwnerProfileDocument | null;
  associatedBusinesses: Array<{
    id: string;
    businessName: string;
    category: string;
    ownershipStructure: string;
    verificationStatus: string;
  }>;
  profileCompleted: boolean;
  missingProfileFields: string[];
}

function summarizeProfileCompleteness(profile: BusinessOwnerProfileDocument | null): {
  profileCompleted: boolean;
  missingProfileFields: string[];
} {
  const missing: string[] = [];
  if (!profile?.fullName) missing.push('fullName');
  if (!profile?.contact?.primaryEmail) missing.push('contact.primaryEmail');
  if (!profile?.contact?.primaryPhone) missing.push('contact.primaryPhone');
  if (!profile?.address?.pinCode) missing.push('address');

  return {
    profileCompleted: missing.filter((f) => f !== 'address').length === 0,
    missingProfileFields: missing,
  };
}

export async function getOwnerProfile(ownerId: string): Promise<OwnerProfileView> {
  const [profile, businesses] = await Promise.all([
    BusinessOwnerProfileModel.findOne({ ownerId }),
    BusinessModel.find({ ownerId, isActive: true })
      .select('businessName category ownershipStructure verificationStatus')
      .sort({ createdAt: -1 }),
  ]);

  const { profileCompleted, missingProfileFields } = summarizeProfileCompleteness(profile);

  return {
    profile,
    associatedBusinesses: businesses.map((b: BusinessDocumentModel) => ({
      id: b._id.toString(),
      businessName: b.businessName,
      category: b.category,
      ownershipStructure: b.ownershipStructure,
      verificationStatus: b.verificationStatus,
    })),
    profileCompleted,
    missingProfileFields,
  };
}

export async function upsertOwnerProfile(
  ownerId: string,
  input: UpsertOwnerProfileInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessOwnerProfileDocument> {
  const existing = await BusinessOwnerProfileModel.findOne({ ownerId });

  if (!existing) {
    const created = await BusinessOwnerProfileModel.create({
      ownerId,
      fullName: input.fullName,
      dateOfBirth: input.dateOfBirth,
      designation: input.designation,
      bio: input.bio,
      contact: input.contact,
      address: input.address,
    });

    await recordAuditEvent({
      ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'OWNER_PROFILE_CREATED',
      entityType: 'owner_profile',
      entityId: created._id.toString(),
      newState: { fullName: created.fullName, primaryEmail: created.contact.primaryEmail },
      requestId,
    });

    return created;
  }

  const previousState = {
    fullName: existing.fullName,
    primaryEmail: existing.contact.primaryEmail,
    primaryPhone: existing.contact.primaryPhone,
  };

  existing.fullName = input.fullName;
  existing.dateOfBirth = input.dateOfBirth;
  existing.designation = input.designation;
  existing.bio = input.bio;
  existing.contact = input.contact;
  if (input.address) {
    existing.address = input.address;
  }

  await existing.save();

  await recordAuditEvent({
    ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'OWNER_PROFILE_UPDATED',
    entityType: 'owner_profile',
    entityId: existing._id.toString(),
    previousState,
    newState: {
      fullName: existing.fullName,
      primaryEmail: existing.contact.primaryEmail,
      primaryPhone: existing.contact.primaryPhone,
    },
    requestId,
  });

  return existing;
}

export async function addAuthorizedRepresentative(
  ownerId: string,
  input: AddAuthorizedRepresentativeInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessOwnerProfileDocument> {
  const profile = await BusinessOwnerProfileModel.findOne({ ownerId });
  if (!profile) {
    throw new NotFoundError(
      'Owner profile must be created before adding authorized representatives',
      'OWNER_PROFILE_NOT_FOUND'
    );
  }

  const duplicate = profile.authorizedRepresentatives.find(
    (rep) => rep.isActive && rep.email.toLowerCase() === input.email.toLowerCase()
  );

  if (duplicate) {
    throw new ConflictError(
      'An active authorized representative with this email already exists',
      'DUPLICATE_REPRESENTATIVE'
    );
  }

  profile.authorizedRepresentatives.push({
    fullName: input.fullName,
    designation: input.designation,
    email: input.email,
    phone: input.phone,
    userId: input.userId,
    permissions: input.permissions,
    isActive: true,
    addedAt: new Date(),
  });

  await profile.save();

  const added = profile.authorizedRepresentatives[profile.authorizedRepresentatives.length - 1];

  await recordAuditEvent({
    ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'REPRESENTATIVE_ADDED',
    entityType: 'owner_profile',
    entityId: added._id.toString(),
    newState: { email: added.email, permissions: added.permissions },
    requestId,
  });

  return profile;
}

export async function updateAuthorizedRepresentative(
  ownerId: string,
  representativeId: string,
  input: UpdateAuthorizedRepresentativeInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessOwnerProfileDocument> {
  const profile = await BusinessOwnerProfileModel.findOne({ ownerId });
  if (!profile) {
    throw new NotFoundError('Owner profile not found', 'OWNER_PROFILE_NOT_FOUND');
  }

  const rep = profile.authorizedRepresentatives.id(representativeId);
  if (!rep) {
    throw new NotFoundError('Authorized representative not found', 'REPRESENTATIVE_NOT_FOUND');
  }

  const previousState = {
    designation: rep.designation,
    permissions: [...rep.permissions],
    isActive: rep.isActive,
  };

  if (input.fullName !== undefined) rep.fullName = input.fullName;
  if (input.designation !== undefined) rep.designation = input.designation;
  if (input.phone !== undefined) rep.phone = input.phone;
  if (input.userId !== undefined) rep.userId = input.userId;
  if (input.permissions !== undefined) rep.permissions = input.permissions;
  if (input.isActive !== undefined) rep.isActive = input.isActive;

  await profile.save();

  await recordAuditEvent({
    ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'REPRESENTATIVE_UPDATED',
    entityType: 'owner_profile',
    entityId: rep._id.toString(),
    previousState,
    newState: {
      designation: rep.designation,
      permissions: rep.permissions,
      isActive: rep.isActive,
    },
    requestId,
  });

  return profile;
}

export async function removeAuthorizedRepresentative(
  ownerId: string,
  representativeId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<BusinessOwnerProfileDocument> {
  const profile = await BusinessOwnerProfileModel.findOne({ ownerId });
  if (!profile) {
    throw new NotFoundError('Owner profile not found', 'OWNER_PROFILE_NOT_FOUND');
  }

  const rep = profile.authorizedRepresentatives.id(representativeId);
  if (!rep || !rep.isActive) {
    throw new NotFoundError('Authorized representative not found', 'REPRESENTATIVE_NOT_FOUND');
  }

  rep.isActive = false;
  await profile.save();

  await recordAuditEvent({
    ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'REPRESENTATIVE_REMOVED',
    entityType: 'owner_profile',
    entityId: rep._id.toString(),
    previousState: { isActive: true, email: rep.email },
    newState: { isActive: false },
    requestId,
  });

  return profile;
}
