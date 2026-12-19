import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_SEVERITIES,
  PDF_REPORT_TYPES,
  REMINDER_WORKFLOW_TYPES,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
} from '../constants/phase10-reports-notifications.constants';
import { MONTH_KEY_REGEX } from '../utils/chart-response.util';
import { FY_QUARTERS } from '../utils/financial-year.util';
import { financialYearStringSchema } from './phase5-financial.validators';

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' });

const monthSchema = z
  .string()
  .trim()
  .refine((val) => MONTH_KEY_REGEX.test(val), {
    message: 'month must be in format "YYYY-MM"',
  });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const generateReportSchema = z
  .object({
    reportType: z.enum(PDF_REPORT_TYPES),
    financialYear: financialYearStringSchema.optional(),
    quarter: z.enum(FY_QUARTERS).optional(),
    month: monthSchema.optional(),
    fromDate: anyValidDateSchema.optional(),
    toDate: anyValidDateSchema.optional(),
    currency: currencySchema,
    upcomingDays: z.coerce.number().int().min(1).max(365).default(30),
    expiryHours: z.coerce.number().int().min(1).max(720).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.quarter && !data.financialYear) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quarter'],
        message: 'financialYear is required when filtering by quarter',
      });
    }
    if (data.month && data.quarter) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['month'],
        message: 'Cannot specify both month and quarter',
      });
    }
    if (data.fromDate && data.toDate && data.fromDate.getTime() > data.toDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toDate'],
        message: 'toDate must be greater than or equal to fromDate',
      });
    }
  });

export type GenerateReportInput = z.infer<typeof generateReportSchema>;

export const listReportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  reportType: z.enum(PDF_REPORT_TYPES).optional(),
  reportCategory: z.enum(REPORT_CATEGORIES).optional(),
  status: z.enum(REPORT_STATUSES).optional(),
});

export type ListReportsQueryInput = z.infer<typeof listReportsQuerySchema>;

export const createNotificationSchema = z.object({
  recipientUserId: z.string().trim().min(2).max(120).optional(),
  category: z.enum(NOTIFICATION_CATEGORIES),
  severity: z.enum(NOTIFICATION_SEVERITIES).default('info'),
  title: z.string().trim().min(2).max(180),
  message: z.string().trim().min(2).max(1500),
  dedupeKey: z.string().trim().min(4).max(160).optional(),
  entityType: z.string().trim().max(80).optional(),
  entityId: z.string().trim().max(80).optional(),
  metadata: z.record(z.unknown()).optional(),
  sendEmail: z.boolean().default(false),
});

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.enum(NOTIFICATION_CATEGORIES).optional(),
  severity: z.enum(NOTIFICATION_SEVERITIES).optional(),
  isRead: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export type ListNotificationsQueryInput = z.infer<typeof listNotificationsQuerySchema>;

export const updateNotificationPreferencesSchema = z
  .object({
    timezone: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .refine(isValidIanaTimezone, { message: 'Invalid IANA timezone identifier' })
      .optional(),
    inAppEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
    emailAddress: z.string().trim().toLowerCase().email().optional(),
    enabledCategories: z.array(z.enum(NOTIFICATION_CATEGORIES)).max(9).optional(),
    reminderLeadDays: z
      .object({
        supplierPaymentDays: z.coerce.number().int().min(1).max(90).optional(),
        projectMilestoneDays: z.coerce.number().int().min(1).max(90).optional(),
        machineryMaintenanceDays: z.coerce.number().int().min(1).max(90).optional(),
        financialPeriodDays: z.coerce.number().int().min(1).max(90).optional(),
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one notification preference field must be provided',
  });

export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;

export const runRemindersSchema = z.object({
  workflows: z.array(z.enum(REMINDER_WORKFLOW_TYPES)).min(1).max(5).optional(),
  financialYear: financialYearStringSchema.optional(),
  currency: currencySchema,
});

export type RunRemindersInput = z.infer<typeof runRemindersSchema>;
