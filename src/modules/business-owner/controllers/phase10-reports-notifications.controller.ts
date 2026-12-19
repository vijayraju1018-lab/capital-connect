import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import { AiProviderContract } from '../ai/ai-provider.interface';
import { NotificationDeliveryProvider } from '../notifications/notification-delivery.interface';
import {
  createNotification,
  getOrCreateNotificationPreferences,
  listNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  updateNotificationPreferences,
} from '../services/notification.service';
import {
  cleanupExpiredReports,
  deleteGeneratedReport,
  downloadGeneratedReport,
  generateBusinessPdfReport,
  getGeneratedReportMetadata,
  listGeneratedReports,
} from '../services/pdf-report.service';
import { runBusinessReminders } from '../services/reminder-scheduler.service';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  createNotificationSchema,
  generateReportSchema,
  listNotificationsQuerySchema,
  listReportsQuerySchema,
  runRemindersSchema,
  updateNotificationPreferencesSchema,
} from '../validators/phase10-reports-notifications.validators';

function parseParamId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

function sanitizeDispositionFilename(filename: string): string {
  return filename.replace(/[\r\n"\\]/g, '_');
}

export function createPhase10Controllers(deps: {
  storage: DocumentStorageProvider;
  aiProvider: AiProviderContract;
  emailProvider: NotificationDeliveryProvider;
}) {
  return {
    // ==========================================
    // PDF Reports Management
    // ==========================================

    generateReportHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = generateReportSchema.parse(req.body);
      const data = await generateBusinessPdfReport(
        req.params.businessId,
        input,
        req.user,
        { storage: deps.storage, aiProvider: deps.aiProvider },
        req.requestId
      );
      sendSuccess(res, {
        statusCode: 201,
        message: 'PDF report generated successfully',
        data,
      });
    }),

    listReportsHandler: asyncHandler(async (req: Request, res: Response) => {
      const query = listReportsQuerySchema.parse(req.query);
      const { items, total } = await listGeneratedReports(req.params.businessId, query);
      sendPaginated(res, {
        message: 'Generated reports retrieved successfully',
        data: items,
        page: query.page,
        limit: query.limit,
        total,
      });
    }),

    getReportMetadataHandler: asyncHandler(async (req: Request, res: Response) => {
      const reportId = parseParamId(req.params.reportId, 'reportId');
      const data = await getGeneratedReportMetadata(req.params.businessId, reportId);
      sendSuccess(res, { message: 'Report metadata retrieved successfully', data });
    }),

    downloadReportHandler: asyncHandler(async (req: Request, res: Response) => {
      const reportId = parseParamId(req.params.reportId, 'reportId');
      const fileData = await downloadGeneratedReport(
        req.params.businessId,
        reportId,
        deps.storage
      );
      const safeName = sanitizeDispositionFilename(fileData.fileName);
      res.setHeader('Content-Type', fileData.mimeType);
      res.setHeader('Content-Length', String(fileData.sizeBytes));
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(fileData.buffer);
    }),

    deleteReportHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const reportId = parseParamId(req.params.reportId, 'reportId');
      const data = await deleteGeneratedReport(
        req.params.businessId,
        reportId,
        req.user,
        deps.storage,
        req.requestId
      );
      sendSuccess(res, { message: 'Report deleted successfully', data });
    }),

    cleanupExpiredReportsHandler: asyncHandler(async (req: Request, res: Response) => {
      const data = await cleanupExpiredReports(deps.storage, req.params.businessId);
      sendSuccess(res, { message: 'Expired reports cleanup completed', data });
    }),

    // ==========================================
    // Notifications & Preferences
    // ==========================================

    createNotificationHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = createNotificationSchema.parse(req.body);
      const data = await createNotification(
        req.params.businessId,
        input,
        req.user,
        deps.emailProvider,
        req.requestId
      );
      sendSuccess(res, { statusCode: 201, message: 'Notification created successfully', data });
    }),

    listNotificationsHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const query = listNotificationsQuerySchema.parse(req.query);
      const { items, total, unreadCount } = await listNotifications(
        req.params.businessId,
        req.user.userId,
        query
      );
      sendSuccess(res, {
        message: 'Notifications retrieved successfully',
        data: { items, unreadCount },
        meta: {
          pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
            hasNextPage: query.page * query.limit < total,
            hasPrevPage: query.page > 1,
          },
        },
      });
    }),

    markNotificationReadHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const notificationId = parseParamId(req.params.notificationId, 'notificationId');
      const data = await markNotificationAsRead(
        req.params.businessId,
        req.user.userId,
        notificationId
      );
      sendSuccess(res, { message: 'Notification marked as read', data });
    }),

    markAllNotificationsReadHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const data = await markAllNotificationsAsRead(req.params.businessId, req.user.userId);
      sendSuccess(res, { message: 'All notifications marked as read', data });
    }),

    getNotificationPreferencesHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const data = await getOrCreateNotificationPreferences(
        req.params.businessId,
        req.user.userId
      );
      sendSuccess(res, { message: 'Notification preferences retrieved', data });
    }),

    updateNotificationPreferencesHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = updateNotificationPreferencesSchema.parse(req.body);
      const data = await updateNotificationPreferences(
        req.params.businessId,
        req.user.userId,
        input,
        req.user,
        req.requestId
      );
      sendSuccess(res, { message: 'Notification preferences updated', data });
    }),

    // ==========================================
    // Reminders Workflow
    // ==========================================

    runBusinessRemindersHandler: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      const input = runRemindersSchema.parse(req.body ?? {});
      const data = await runBusinessReminders(
        req.params.businessId,
        input,
        req.user,
        deps.emailProvider,
        req.requestId
      );
      sendSuccess(res, { message: 'Scheduled reminders evaluated successfully', data });
    }),
  };
}
