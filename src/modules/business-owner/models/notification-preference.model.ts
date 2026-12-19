import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  NOTIFICATION_CATEGORIES,
  NotificationCategory,
} from '../constants/phase10-reports-notifications.constants';

export interface ReminderLeadDaysConfig {
  supplierPaymentDays: number;
  projectMilestoneDays: number;
  machineryMaintenanceDays: number;
  financialPeriodDays: number;
}

export interface NotificationPreferenceDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  userId: string;
  timezone: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  emailAddress?: string;
  enabledCategories: NotificationCategory[];
  reminderLeadDays: ReminderLeadDaysConfig;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const notificationPreferenceSchema = new Schema<NotificationPreferenceDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    userId: { type: String, required: true, trim: true },
    timezone: { type: String, required: true, trim: true, default: 'Asia/Kolkata' },
    inAppEnabled: { type: Boolean, required: true, default: true },
    emailEnabled: { type: Boolean, required: true, default: false },
    emailAddress: { type: String, trim: true, lowercase: true },
    enabledCategories: {
      type: [String],
      enum: NOTIFICATION_CATEGORIES,
      default: [...NOTIFICATION_CATEGORIES],
    },
    reminderLeadDays: {
      supplierPaymentDays: { type: Number, required: true, default: 7, min: 1, max: 90 },
      projectMilestoneDays: { type: Number, required: true, default: 7, min: 1, max: 90 },
      machineryMaintenanceDays: { type: Number, required: true, default: 14, min: 1, max: 90 },
      financialPeriodDays: { type: Number, required: true, default: 15, min: 1, max: 90 },
    },
    updatedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'notification_preferences',
    timestamps: true,
  }
);

notificationPreferenceSchema.index({ businessId: 1, userId: 1 }, { unique: true });

export const NotificationPreferenceModel: Model<NotificationPreferenceDocument> =
  model<NotificationPreferenceDocument>('NotificationPreference', notificationPreferenceSchema);
