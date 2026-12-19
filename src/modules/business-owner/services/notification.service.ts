import { env } from '../../../config';
import { ConflictError, NotFoundError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import {
  NOTIFICATION_CATEGORIES,
  NotificationCategory,
  NotificationSeverity,
} from '../constants/phase10-reports-notifications.constants';
import {
  BusinessModel,
  NotificationDocument,
  NotificationModel,
  NotificationPreferenceDocument,
  NotificationPreferenceModel,
} from '../models';
import { NotificationDeliveryProvider } from '../notifications/notification-delivery.interface';
import {
  CreateNotificationInput,
  ListNotificationsQueryInput,
  UpdateNotificationPreferencesInput,
} from '../validators/phase10-reports-notifications.validators';
import { recordAuditEvent } from './audit-log.service';

export interface NotificationDto {
  id: string;
  businessId: string;
  ownerId: string;
  recipientUserId: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  isRead: boolean;
  readAt?: Date;
  dedupeKey?: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  emailDelivery: {
    status: string;
    provider?: string;
    attemptedAt?: Date;
    failureReason?: string;
  };
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationPreferenceDto {
  id: string;
  businessId: string;
  userId: string;
  timezone: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  emailAddress?: string;
  enabledCategories: NotificationCategory[];
  reminderLeadDays: {
    supplierPaymentDays: number;
    projectMilestoneDays: number;
    machineryMaintenanceDays: number;
    financialPeriodDays: number;
  };
  updatedAt: Date;
}

export function toNotificationDto(doc: NotificationDocument): NotificationDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    recipientUserId: doc.recipientUserId,
    category: doc.category,
    severity: doc.severity,
    title: doc.title,
    message: doc.message,
    isRead: doc.isRead,
    readAt: doc.readAt,
    dedupeKey: doc.dedupeKey,
    entityType: doc.entityType,
    entityId: doc.entityId,
    metadata: doc.metadata,
    emailDelivery: {
      status: doc.emailDelivery.status,
      provider: doc.emailDelivery.provider,
      attemptedAt: doc.emailDelivery.attemptedAt,
      failureReason: doc.emailDelivery.failureReason,
    },
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toNotificationPreferenceDto(
  doc: NotificationPreferenceDocument
): NotificationPreferenceDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    userId: doc.userId,
    timezone: doc.timezone,
    inAppEnabled: doc.inAppEnabled,
    emailEnabled: doc.emailEnabled,
    emailAddress: doc.emailAddress,
    enabledCategories: doc.enabledCategories,
    reminderLeadDays: {
      supplierPaymentDays: doc.reminderLeadDays.supplierPaymentDays,
      projectMilestoneDays: doc.reminderLeadDays.projectMilestoneDays,
      machineryMaintenanceDays: doc.reminderLeadDays.machineryMaintenanceDays,
      financialPeriodDays: doc.reminderLeadDays.financialPeriodDays,
    },
    updatedAt: doc.updatedAt,
  };
}

export async function getOrCreateNotificationPreferences(
  businessId: string,
  userId: string
): Promise<NotificationPreferenceDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  let pref = await NotificationPreferenceModel.findOne({ businessId, userId });
  if (!pref) {
    pref = await NotificationPreferenceModel.create({
      businessId: business._id,
      ownerId: business.ownerId,
      userId,
      timezone: env.DEFAULT_BUSINESS_TIMEZONE,
      inAppEnabled: true,
      emailEnabled: false,
      enabledCategories: [...NOTIFICATION_CATEGORIES],
      reminderLeadDays: {
        supplierPaymentDays: 7,
        projectMilestoneDays: 7,
        machineryMaintenanceDays: 14,
        financialPeriodDays: 15,
      },
      updatedBy: userId,
    });
  }

  return toNotificationPreferenceDto(pref);
}

export async function updateNotificationPreferences(
  businessId: string,
  userId: string,
  input: UpdateNotificationPreferencesInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<NotificationPreferenceDto> {
  await getOrCreateNotificationPreferences(businessId, userId);

  const pref = await NotificationPreferenceModel.findOne({ businessId, userId });
  if (!pref) {
    throw new NotFoundError('Notification preferences not found', 'PREFERENCES_NOT_FOUND');
  }

  if (input.timezone !== undefined) pref.timezone = input.timezone;
  if (input.inAppEnabled !== undefined) pref.inAppEnabled = input.inAppEnabled;
  if (input.emailEnabled !== undefined) pref.emailEnabled = input.emailEnabled;
  if (input.emailAddress !== undefined) pref.emailAddress = input.emailAddress;
  if (input.enabledCategories !== undefined) pref.enabledCategories = input.enabledCategories;
  if (input.reminderLeadDays) {
    if (input.reminderLeadDays.supplierPaymentDays !== undefined) {
      pref.reminderLeadDays.supplierPaymentDays = input.reminderLeadDays.supplierPaymentDays;
    }
    if (input.reminderLeadDays.projectMilestoneDays !== undefined) {
      pref.reminderLeadDays.projectMilestoneDays = input.reminderLeadDays.projectMilestoneDays;
    }
    if (input.reminderLeadDays.machineryMaintenanceDays !== undefined) {
      pref.reminderLeadDays.machineryMaintenanceDays =
        input.reminderLeadDays.machineryMaintenanceDays;
    }
    if (input.reminderLeadDays.financialPeriodDays !== undefined) {
      pref.reminderLeadDays.financialPeriodDays = input.reminderLeadDays.financialPeriodDays;
    }
  }
  pref.updatedBy = actor.userId;
  await pref.save();

  await recordAuditEvent({
    businessId: pref.businessId,
    ownerId: pref.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'NOTIFICATION_PREFERENCES_UPDATED',
    entityType: 'notification_preference',
    entityId: pref._id.toString(),
    newState: {
      timezone: pref.timezone,
      inAppEnabled: pref.inAppEnabled,
      emailEnabled: pref.emailEnabled,
    },
    requestId,
  });

  return toNotificationPreferenceDto(pref);
}

/**
 * Creates a business- & user-scoped in-app notification with duplicate prevention and
 * honest optional email delivery tracking.
 */
export async function createNotification(
  businessId: string,
  input: CreateNotificationInput,
  actor: AuthenticatedUser,
  emailProvider: NotificationDeliveryProvider,
  requestId?: string
): Promise<NotificationDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId contact.email'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const recipientUserId = input.recipientUserId ?? actor.userId;

  if (input.dedupeKey) {
    const existing = await NotificationModel.findOne({
      businessId,
      recipientUserId,
      dedupeKey: input.dedupeKey,
    }).select('_id');
    if (existing) {
      throw new ConflictError(
        `Notification with dedupeKey "${input.dedupeKey}" already exists`,
        'DUPLICATE_NOTIFICATION'
      );
    }
  }

  const pref = await NotificationPreferenceModel.findOne({
    businessId,
    userId: recipientUserId,
  });

  const shouldAttemptEmail =
    input.sendEmail ||
    Boolean(pref?.emailEnabled && pref.enabledCategories.includes(input.category));

  let emailDelivery: NotificationDocument['emailDelivery'] = {
    status: 'not_requested',
  };

  if (shouldAttemptEmail) {
    const recipientEmail = pref?.emailAddress ?? business.contact?.email;
    if (!emailProvider.isConfigured() || !recipientEmail) {
      emailDelivery = {
        status: 'unconfigured',
        provider: emailProvider.providerName,
        attemptedAt: new Date(),
        failureReason: !emailProvider.isConfigured()
          ? 'Email delivery provider is not configured'
          : 'No recipient email address configured',
      };
    } else {
      const result = await emailProvider.sendEmail({
        to: recipientEmail,
        subject: `[LBI] ${input.title}`,
        textBody: input.message,
        businessId,
        category: input.category,
        referenceId: input.entityId,
      });
      emailDelivery = {
        status: result.status,
        provider: result.provider,
        attemptedAt: new Date(),
        failureReason: result.reason,
      };
    }
  }

  const doc = await NotificationModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    recipientUserId,
    category: input.category,
    severity: input.severity,
    title: input.title,
    message: input.message,
    isRead: false,
    dedupeKey: input.dedupeKey,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: input.metadata,
    emailDelivery,
    createdBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'NOTIFICATION_CREATED',
    entityType: 'notification',
    entityId: doc._id.toString(),
    newState: {
      category: doc.category,
      severity: doc.severity,
      emailStatus: doc.emailDelivery.status,
    },
    requestId,
  });

  return toNotificationDto(doc);
}

/**
 * Idempotent helper for scheduled reminders: creates notification only if dedupeKey is unseen.
 */
export async function createNotificationIfNotExists(
  businessId: string,
  input: CreateNotificationInput,
  actor: AuthenticatedUser,
  emailProvider: NotificationDeliveryProvider,
  requestId?: string
): Promise<{ created: boolean; notification?: NotificationDto }> {
  if (input.dedupeKey) {
    const recipientUserId = input.recipientUserId ?? actor.userId;
    const existing = await NotificationModel.findOne({
      businessId,
      recipientUserId,
      dedupeKey: input.dedupeKey,
    }).select('_id');
    if (existing) {
      return { created: false };
    }
  }

  try {
    const notification = await createNotification(
      businessId,
      input,
      actor,
      emailProvider,
      requestId
    );
    return { created: true, notification };
  } catch (err) {
    if (err instanceof ConflictError && err.code === 'DUPLICATE_NOTIFICATION') {
      return { created: false };
    }
    throw err;
  }
}

export async function listNotifications(
  businessId: string,
  userId: string,
  query: ListNotificationsQueryInput
): Promise<{ items: NotificationDto[]; total: number; unreadCount: number }> {
  const filter: Record<string, unknown> = {
    businessId,
    recipientUserId: userId,
  };
  if (query.category) filter.category = query.category;
  if (query.severity) filter.severity = query.severity;
  if (query.isRead !== undefined) filter.isRead = query.isRead;

  const skip = (query.page - 1) * query.limit;
  const [docs, total, unreadCount] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    NotificationModel.countDocuments(filter),
    NotificationModel.countDocuments({
      businessId,
      recipientUserId: userId,
      isRead: false,
    }),
  ]);

  return {
    items: docs.map(toNotificationDto),
    total,
    unreadCount,
  };
}

export async function markNotificationAsRead(
  businessId: string,
  userId: string,
  notificationId: string
): Promise<NotificationDto> {
  const doc = await NotificationModel.findOneAndUpdate(
    {
      _id: notificationId,
      businessId,
      recipientUserId: userId,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!doc) {
    throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
  }

  return toNotificationDto(doc);
}

export async function markAllNotificationsAsRead(
  businessId: string,
  userId: string
): Promise<{ modifiedCount: number }> {
  const res = await NotificationModel.updateMany(
    {
      businessId,
      recipientUserId: userId,
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );

  return { modifiedCount: res.modifiedCount };
}
