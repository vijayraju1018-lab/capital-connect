import { ClientSession, Types } from 'mongoose';
import { runInTransaction } from '../../../config';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  ADMIN_FUNDING_TRANSITIONS,
  FundingRequirementStatus,
  OWNER_FUNDING_TRANSITIONS,
} from '../constants/funding.constants';
import {
  BusinessModel,
  FundingRequirementDocument,
  FundingRequirementModel,
} from '../models';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  CreateFundingRequirementInput,
  ListFundingRequirementsQuery,
  UpdateFundingRequirementInput,
} from '../validators/funding-requirement.validators';
import { recordAuditEvent } from './audit-log.service';

export interface FundingRequirementDto {
  id: string;
  businessId: string;
  ownerId: string;
  fundingAmount: string;
  currency: CurrencyCode;
  purpose: string;
  intendedUse: string;
  supportingBusinessInformation?: string;
  status: FundingRequirementStatus;
  statusHistory: Array<{
    fromStatus: FundingRequirementStatus | null;
    toStatus: FundingRequirementStatus;
    changedBy: string;
    changedAt: Date;
    note?: string;
  }>;
  submittedAt?: Date;
  openedAt?: Date;
  closedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvestorFundingRequirementDto {
  id: string;
  businessId: string;
  fundingAmount: string;
  currency: CurrencyCode;
  purpose: string;
  intendedUse: string;
  supportingBusinessInformation?: string;
  submittedAt?: Date;
  openedAt: Date;
}

function assertRole(actor: AuthenticatedUser, role: 'business_owner' | 'investor' | 'admin'): void {
  const allowed =
    role === 'admin'
      ? actor.role === 'admin' || actor.role === 'super_admin'
      : actor.role === role;
  if (!allowed) {
    throw new ForbiddenError(
      role === 'investor' ? 'Investor authentication is required' : 'Insufficient role permissions',
      'FORBIDDEN_ROLE'
    );
  }
}

function parseBusinessId(businessId: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(businessId)) {
    throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER', {
      field: 'businessId',
    });
  }
  return new Types.ObjectId(businessId);
}

function parseRequirementId(requirementId: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(requirementId)) {
    throw new BadRequestError('Invalid funding requirement identifier', 'INVALID_IDENTIFIER', {
      field: 'fundingRequirementId',
    });
  }
  return new Types.ObjectId(requirementId);
}

function toFundingRequirementDto(doc: FundingRequirementDocument): FundingRequirementDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    fundingAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.fundingAmount)),
    currency: doc.currency,
    purpose: doc.purpose,
    intendedUse: doc.intendedUse,
    supportingBusinessInformation: doc.supportingBusinessInformation,
    status: doc.status,
    statusHistory: doc.statusHistory.map((entry) => ({
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      changedBy: entry.changedBy,
      changedAt: entry.changedAt,
      note: entry.note,
    })),
    submittedAt: doc.submittedAt,
    openedAt: doc.openedAt,
    closedAt: doc.closedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function findOwnedBusiness(
  businessId: string,
  actor: AuthenticatedUser,
  session?: ClientSession
) {
  const business = await BusinessModel.findOne({
    _id: parseBusinessId(businessId),
    ownerId: actor.userId,
    isActive: true,
  }).session(session ?? null);
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
  return business;
}

async function findOwnedRequirement(
  businessId: string,
  requirementId: string,
  actor: AuthenticatedUser,
  session?: ClientSession
): Promise<FundingRequirementDocument> {
  const requirement = await FundingRequirementModel.findOne({
    _id: parseRequirementId(requirementId),
    businessId: parseBusinessId(businessId),
    ownerId: actor.userId,
  }).session(session ?? null);
  if (!requirement) {
    throw new NotFoundError('Funding requirement not found', 'FUNDING_REQUIREMENT_NOT_FOUND');
  }
  return requirement;
}

function changeStatus(
  requirement: FundingRequirementDocument,
  nextStatus: FundingRequirementStatus,
  actor: AuthenticatedUser,
  note?: string
): { previousStatus: FundingRequirementStatus; changedAt: Date } {
  const previousStatus = requirement.status;
  const transitions =
    actor.role === 'business_owner' ? OWNER_FUNDING_TRANSITIONS : ADMIN_FUNDING_TRANSITIONS;
  if (!transitions[previousStatus].includes(nextStatus)) {
    throw new ConflictError(
      `Funding requirement cannot transition from ${previousStatus} to ${nextStatus}`,
      'INVALID_FUNDING_STATUS_TRANSITION'
    );
  }
  const changedAt = new Date();
  requirement.status = nextStatus;
  requirement.updatedBy = actor.userId;
  requirement.statusHistory.push({
    fromStatus: previousStatus,
    toStatus: nextStatus,
    changedBy: actor.userId,
    changedAt,
    note,
  });
  if (nextStatus === 'SUBMITTED') requirement.submittedAt = changedAt;
  if (nextStatus === 'OPEN') requirement.openedAt = changedAt;
  if (nextStatus === 'CLOSED') requirement.closedAt = changedAt;
  return { previousStatus, changedAt };
}

export async function createFundingRequirement(
  businessId: string,
  input: CreateFundingRequirementInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FundingRequirementDto> {
  assertRole(actor, 'business_owner');
  return runInTransaction(async (session) => {
    const business = await findOwnedBusiness(businessId, actor, session);
    const requirement = new FundingRequirementModel({
      businessId: business._id,
      ownerId: business.ownerId,
      fundingAmount: minorUnitsToDecimal128(parseMoneyToMinorUnits(input.fundingAmount)),
      currency: input.currency,
      purpose: input.purpose,
      intendedUse: input.intendedUse,
      supportingBusinessInformation: input.supportingBusinessInformation,
      status: 'DRAFT',
      statusHistory: [
        {
          fromStatus: null,
          toStatus: 'DRAFT',
          changedBy: actor.userId,
          changedAt: new Date(),
        },
      ],
      createdBy: actor.userId,
      updatedBy: actor.userId,
    });
    await requirement.save(session ? { session } : undefined);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FUNDING_REQUIREMENT_CREATED',
      entityType: 'funding_requirement',
      entityId: requirement._id.toString(),
      newState: {
        status: requirement.status,
        fundingAmount: minorUnitsToDecimalString(parseMoneyToMinorUnits(input.fundingAmount)),
        currency: requirement.currency,
        purpose: requirement.purpose,
        intendedUse: requirement.intendedUse,
        supportingBusinessInformation: requirement.supportingBusinessInformation,
      },
      requestId,
      session,
    });
    return toFundingRequirementDto(requirement);
  });
}

export async function updateDraftFundingRequirement(params: {
  businessId: string;
  requirementId: string;
  updates: UpdateFundingRequirementInput;
  actor: AuthenticatedUser;
  requestId?: string;
}): Promise<FundingRequirementDto> {
  const { businessId, requirementId, updates, actor, requestId } = params;
  assertRole(actor, 'business_owner');
  return runInTransaction(async (session) => {
    const business = await findOwnedBusiness(businessId, actor, session);
    const requirement = await findOwnedRequirement(businessId, requirementId, actor, session);
    if (requirement.status !== 'DRAFT') {
      throw new ConflictError('Only draft funding requirements can be updated', 'DRAFT_REQUIRED');
    }
    const previousState = {
      fundingAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(requirement.fundingAmount)),
      currency: requirement.currency,
      purpose: requirement.purpose,
      intendedUse: requirement.intendedUse,
      supportingBusinessInformation: requirement.supportingBusinessInformation,
    };
    if (updates.fundingAmount !== undefined) {
      requirement.fundingAmount = minorUnitsToDecimal128(parseMoneyToMinorUnits(updates.fundingAmount));
    }
    if (updates.currency !== undefined) requirement.currency = updates.currency;
    if (updates.purpose !== undefined) requirement.purpose = updates.purpose;
    if (updates.intendedUse !== undefined) requirement.intendedUse = updates.intendedUse;
    if (updates.supportingBusinessInformation !== undefined) {
      requirement.supportingBusinessInformation = updates.supportingBusinessInformation ?? undefined;
    }
    requirement.updatedBy = actor.userId;
    await requirement.save(session ? { session } : undefined);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FUNDING_REQUIREMENT_DRAFT_UPDATED',
      entityType: 'funding_requirement',
      entityId: requirement._id.toString(),
      previousState,
      newState: {
        fundingAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(requirement.fundingAmount)),
        currency: requirement.currency,
        purpose: requirement.purpose,
        intendedUse: requirement.intendedUse,
        supportingBusinessInformation: requirement.supportingBusinessInformation,
      },
      requestId,
      session,
    });
    return toFundingRequirementDto(requirement);
  });
}

export async function submitFundingRequirement(params: {
  businessId: string;
  requirementId: string;
  actor: AuthenticatedUser;
  requestId?: string;
}): Promise<FundingRequirementDto> {
  const { businessId, requirementId, actor, requestId } = params;
  assertRole(actor, 'business_owner');
  return runInTransaction(async (session) => {
    const business = await findOwnedBusiness(businessId, actor, session);
    if (business.verificationStatus !== 'approved') {
      throw new ConflictError(
        'Business verification must be approved before submitting a funding request',
        'BUSINESS_NOT_VERIFIED'
      );
    }
    const requirement = await findOwnedRequirement(businessId, requirementId, actor, session);
    const { previousStatus } = changeStatus(requirement, 'SUBMITTED', actor);
    await requirement.save(session ? { session } : undefined);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FUNDING_REQUIREMENT_SUBMITTED',
      entityType: 'funding_requirement',
      entityId: requirement._id.toString(),
      previousState: { status: previousStatus },
      newState: { status: requirement.status },
      requestId,
      session,
    });
    return toFundingRequirementDto(requirement);
  });
}

export async function cancelFundingRequirement(params: {
  businessId: string;
  requirementId: string;
  actor: AuthenticatedUser;
  requestId?: string;
}): Promise<FundingRequirementDto> {
  const { businessId, requirementId, actor, requestId } = params;
  assertRole(actor, 'business_owner');
  return runInTransaction(async (session) => {
    const business = await findOwnedBusiness(businessId, actor, session);
    const requirement = await findOwnedRequirement(businessId, requirementId, actor, session);
    const { previousStatus } = changeStatus(requirement, 'CANCELLED', actor);
    await requirement.save(session ? { session } : undefined);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FUNDING_REQUIREMENT_STATUS_CHANGED',
      entityType: 'funding_requirement',
      entityId: requirement._id.toString(),
      previousState: { status: previousStatus },
      newState: { status: requirement.status },
      requestId,
      session,
    });
    return toFundingRequirementDto(requirement);
  });
}

export async function changeFundingRequirementStatus(params: {
  businessId: string;
  requirementId: string;
  status: FundingRequirementStatus;
  note?: string;
  actor: AuthenticatedUser;
  requestId?: string;
}): Promise<FundingRequirementDto> {
  const { businessId, requirementId, status, note, actor, requestId } = params;
  assertRole(actor, 'admin');
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({
      _id: parseBusinessId(businessId),
      isActive: true,
    }).session(session ?? null);
    if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    const requirement = await FundingRequirementModel.findOne({
      _id: parseRequirementId(requirementId),
      businessId: business._id,
    }).session(session ?? null);
    if (!requirement) {
      throw new NotFoundError('Funding requirement not found', 'FUNDING_REQUIREMENT_NOT_FOUND');
    }
    const { previousStatus } = changeStatus(requirement, status, actor, note);
    await requirement.save(session ? { session } : undefined);
    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FUNDING_REQUIREMENT_STATUS_CHANGED',
      entityType: 'funding_requirement',
      entityId: requirement._id.toString(),
      previousState: { status: previousStatus },
      newState: { status: requirement.status, note },
      notes: note,
      requestId,
      session,
    });
    return toFundingRequirementDto(requirement);
  });
}

export async function getFundingRequirement(
  businessId: string,
  requirementId: string,
  actor: AuthenticatedUser
): Promise<FundingRequirementDto> {
  assertRole(actor, 'business_owner');
  await findOwnedBusiness(businessId, actor);
  const requirement = await findOwnedRequirement(businessId, requirementId, actor);
  return toFundingRequirementDto(requirement);
}

export async function listFundingRequirements(
  businessId: string,
  query: ListFundingRequirementsQuery,
  actor: AuthenticatedUser
): Promise<{ items: FundingRequirementDto[]; total: number }> {
  assertRole(actor, 'business_owner');
  const business = await findOwnedBusiness(businessId, actor);
  const filter = {
    businessId: business._id,
    ownerId: actor.userId,
    ...(query.status ? { status: query.status } : {}),
  };
  const [records, total] = await Promise.all([
    FundingRequirementModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    FundingRequirementModel.countDocuments(filter),
  ]);
  return { items: records.map(toFundingRequirementDto), total };
}

export async function listInvestorOpenFundingRequirements(params: {
  businessId: string;
  actor: AuthenticatedUser;
}): Promise<InvestorFundingRequirementDto[]> {
  const { businessId, actor } = params;
  assertRole(actor, 'investor');
  const business = await BusinessModel.findOne({
    _id: parseBusinessId(businessId),
    isActive: true,
    verificationStatus: 'approved',
    'investorDisclosure.profileDiscoverable': true,
  }).select('_id');
  if (!business) {
    throw new NotFoundError('Investor-disclosed business not found', 'BUSINESS_NOT_FOUND');
  }
  const requirements = await FundingRequirementModel.find({
    businessId: business._id,
    status: 'OPEN',
    openedAt: { $type: 'date' },
  }).sort({ openedAt: -1 });
  return requirements.map((requirement) => ({
    id: requirement._id.toString(),
    businessId: requirement.businessId.toString(),
    fundingAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(requirement.fundingAmount)),
    currency: requirement.currency,
    purpose: requirement.purpose,
    intendedUse: requirement.intendedUse,
    supportingBusinessInformation: requirement.supportingBusinessInformation,
    submittedAt: requirement.submittedAt,
    openedAt: requirement.openedAt!,
  }));
}
