import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  EMAIL_DELIVERY_STATUSES,
  EmailDeliveryStatus,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_SEVERITIES,
  NotificationCategory,
  NotificationSeverity,
} from '../constants/phase10-reports-notifications.constants';

export interface NotificationEmailDeliveryMeta {
  status: EmailDeliveryStatus;
  provider?: string;
  attemptedAt?: Date;
  attemptCount?: number;
  failureReason?: string;
}

export interface NotificationDocument extends Document {
  businessId: Types.ObjectId;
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
  emailDelivery: NotificationEmailDeliveryMeta;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    recipientUserId: { type: String, required: true, trim: true },
    category: { type: String, enum: NOTIFICATION_CATEGORIES, required: true },
    severity: { type: String, enum: NOTIFICATION_SEVERITIES, default: 'info', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    message: { type: String, required: true, trim: true, maxlength: 1500 },
    isRead: { type: Boolean, default: false, required: true },
    readAt: { type: Date },
    dedupeKey: { type: String, trim: true, maxlength: 160 },
    entityType: { type: String, trim: true, maxlength: 80 },
    entityId: { type: String, trim: true, maxlength: 80 },
    metadata: { type: Schema.Types.Mixed },
    emailDelivery: {
      status: {
        type: String,
        enum: EMAIL_DELIVERY_STATUSES,
        default: 'not_requested',
        required: true,
      },
      provider: { type: String, trim: true },
      attemptedAt: { type: Date },
      attemptCount: { type: Number, min: 0, default: 0 },
      failureReason: { type: String, trim: true, maxlength: 300 },
    },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'business_notifications',
    timestamps: true,
  }
);

notificationSchema.index({ businessId: 1, recipientUserId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index(
  { businessId: 1, recipientUserId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  }
);

export const NotificationModel: Model<NotificationDocument> = model<NotificationDocument>(
  'Notification',
  notificationSchema
);
