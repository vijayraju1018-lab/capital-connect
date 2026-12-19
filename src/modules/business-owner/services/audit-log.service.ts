import { ClientSession, Types } from 'mongoose';
import {
  AuditEntityType,
  BusinessAuditLogDocument,
  BusinessAuditLogModel,
} from '../models';

export interface RecordAuditEventInput {
  businessId?: string | Types.ObjectId;
  ownerId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  previousState?: Record<string, unknown>;
  newState?: Record<string, unknown>;
  notes?: string;
  requestId?: string;
  session?: ClientSession;
}

/**
 * Records an immutable audit trail entry for business registration, profile, document, verification, and financial actions.
 */
export async function recordAuditEvent(
  input: RecordAuditEventInput
): Promise<BusinessAuditLogDocument> {
  const [created] = await BusinessAuditLogModel.create(
    [
      {
        businessId: input.businessId ? new Types.ObjectId(input.businessId.toString()) : undefined,
        ownerId: input.ownerId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        previousState: input.previousState,
        newState: input.newState,
        notes: input.notes,
        requestId: input.requestId,
      },
    ],
    input.session ? { session: input.session } : undefined
  );

  return created;
}

export async function listBusinessAuditLogs(
  businessId: string,
  options: { page: number; limit: number }
): Promise<{ items: BusinessAuditLogDocument[]; total: number }> {
  const filter = { businessId: new Types.ObjectId(businessId) };
  const skip = (options.page - 1) * options.limit;

  const [items, total] = await Promise.all([
    BusinessAuditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(options.limit),
    BusinessAuditLogModel.countDocuments(filter),
  ]);

  return { items, total };
}
