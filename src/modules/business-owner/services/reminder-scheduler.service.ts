import crypto from 'node:crypto';
import { AuthenticatedUser } from '../../../core/types';
import { logger } from '../../../core/utils';
import {
  REMINDER_WORKFLOW_TYPES,
  ReminderWorkflowType,
} from '../constants/phase10-reports-notifications.constants';
import {
  BusinessModel,
  LedgerTransactionModel,
  ProjectModel,
  PurchaseOrderModel,
  SchedulerLockModel,
} from '../models';
import { NotificationDeliveryProvider } from '../notifications/notification-delivery.interface';
import { getFinancialYearForDate, parseFinancialYear } from '../utils/financial-year.util';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';
import { RunRemindersInput } from '../validators/phase10-reports-notifications.validators';
import { recordAuditEvent } from './audit-log.service';
import { getFinancialPeriodStatus } from './financial-period.service';
import { getLowStockAlertsReport } from './industrial-reports.service';
import {
  createNotificationIfNotExists,
  getOrCreateNotificationPreferences,
  NotificationDto,
} from './notification.service';
import { getMaintenanceHistoryAndUpcomingReport } from './phase7-reports.service';

/**
 * Formats YYYY-MM-DD in the explicit business IANA timezone so daily reminder dedupe keys
 * align with the business owner's local calendar day.
 */
export function formatDateKeyInTimezone(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

const DEFAULT_DISTRIBUTED_LOCK_LEASE_MS = 5 * 60 * 1000;
const MAX_DISTRIBUTED_LOCK_LEASE_MS = 15 * 60 * 1000;
let lockIndexVerified = false;

async function ensureDistributedLockIndex(): Promise<void> {
  if (lockIndexVerified) {
    return;
  }

  const indexes = await SchedulerLockModel.collection.indexes();
  const uniqueLockNameIndex = indexes.some(
    (index) => index.unique === true && index.key.lockName === 1
  );
  if (!uniqueLockNameIndex) {
    throw new Error(
      'Distributed scheduler lock requires the unique background_job_locks.lockName index'
    );
  }

  lockIndexVerified = true;
}

/**
 * Runs one job under a MongoDB lease lock. The unique lockName index is required;
 * a duplicate-key race means another process currently owns the lease.
 */
export async function runWithDistributedJobLock(
  lockName: string,
  task: () => Promise<void>,
  leaseMs = DEFAULT_DISTRIBUTED_LOCK_LEASE_MS
): Promise<boolean> {
  if (!lockName.trim() || lockName.length > 128) {
    throw new Error('Distributed scheduler lock name must be between 1 and 128 characters');
  }
  if (!Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > MAX_DISTRIBUTED_LOCK_LEASE_MS) {
    throw new Error('Distributed scheduler lock lease must be between 1000 and 900000 ms');
  }

  await ensureDistributedLockIndex();

  const ownerToken = crypto.randomUUID();
  const now = new Date();
  try {
    await SchedulerLockModel.findOneAndUpdate(
      { lockName, expiresAt: { $lte: now } },
      {
        $set: {
          ownerToken,
          expiresAt: new Date(now.getTime() + leaseMs),
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      return false;
    }
    throw error;
  }

  let taskFailed = false;
  try {
    await task();
    return true;
  } catch (error) {
    taskFailed = true;
    throw error;
  } finally {
    try {
      await SchedulerLockModel.deleteOne({ lockName, ownerToken });
    } catch (releaseError) {
      logger.error('Failed to release distributed scheduler lock', {
        lockName,
        errorName:
          releaseError instanceof Error ? releaseError.name : 'UnknownError',
      });
      if (!taskFailed) {
        throw releaseError;
      }
    }
  }
}

/**
 * Evaluates up to 5 reminder workflows strictly for one business, deduplicated per
 * entity and business-timezone calendar date so re-running is completely idempotent.
 */
export async function runBusinessReminders(
  businessId: string,
  input: RunRemindersInput,
  actor: AuthenticatedUser,
  emailProvider: NotificationDeliveryProvider,
  requestId?: string
): Promise<{
  businessId: string;
  timezone: string;
  runDateKey: string;
  workflowsExecuted: ReminderWorkflowType[];
  createdCount: number;
  skippedDuplicateCount: number;
  notifications: NotificationDto[];
}> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId businessName'
  );
  if (!business) {
    throw new (await import('../../../core/errors')).NotFoundError(
      'Business not found',
      'BUSINESS_NOT_FOUND'
    );
  }

  const pref = await getOrCreateNotificationPreferences(businessId, actor.userId);
  const timezone = pref.timezone;
  const now = new Date();
  const runDateKey = formatDateKeyInTimezone(now, timezone);
  const workflows = input.workflows ?? [...REMINDER_WORKFLOW_TYPES];
  const enabledCats = new Set(pref.enabledCategories);

  const candidateNotifications: Array<Parameters<typeof createNotificationIfNotExists>[1]> = [];

  // 1. Upcoming / Outstanding Supplier Payments
  if (
    workflows.includes('supplier_payments') &&
    enabledCats.has('supplier_payment_reminder')
  ) {
    const pos = await PurchaseOrderModel.find({
      businessId,
      currency: input.currency,
      status: { $in: ['partially_received', 'received'] },
    }).select('_id poNumber outstandingPayableAmount');

    for (const po of pos) {
      const outMinor = decimal128ToMinorUnits(po.outstandingPayableAmount);
      if (outMinor <= 0n) continue;
      const outStr = minorUnitsToDecimalString(outMinor);
      candidateNotifications.push({
        category: 'supplier_payment_reminder',
        severity: 'warning',
        title: `Supplier payable due for PO ${po.poNumber}`,
        message: `Purchase Order ${po.poNumber} has ${outStr} ${input.currency} in outstanding supplier payables.`,
        dedupeKey: `rem-supplier-pay:${po._id.toString()}:${runDateKey}`,
        entityType: 'purchase_order',
        entityId: po._id.toString(),
        sendEmail: false,
      });
    }
  }

  // 2. Financial Period Deadlines
  if (
    workflows.includes('financial_period_deadlines') &&
    enabledCats.has('financial_reminder')
  ) {
    const targetFy = input.financialYear ?? getFinancialYearForDate(now);
    const parsedFy = parseFinancialYear(targetFy);
    const [periodStatus, draftCount] = await Promise.all([
      getFinancialPeriodStatus(businessId, targetFy),
      LedgerTransactionModel.countDocuments({
        businessId,
        status: 'draft',
        transactionDate: { $gte: parsedFy.startDate, $lte: parsedFy.endDate },
      }),
    ]);

    const msUntilFyEnd = parsedFy.endDate.getTime() - now.getTime();
    const daysUntilFyEnd = Math.ceil(msUntilFyEnd / (24 * 60 * 60 * 1000));

    if (
      periodStatus.status === 'open' &&
      (draftCount > 0 || daysUntilFyEnd <= pref.reminderLeadDays.financialPeriodDays)
    ) {
      candidateNotifications.push({
        category: 'financial_reminder',
        severity: daysUntilFyEnd <= 7 ? 'warning' : 'info',
        title: `Financial Period ${targetFy} Review Reminder`,
        message: `${targetFy} is currently open (${daysUntilFyEnd} day(s) relative to Mar 31 close) with ${draftCount} draft transaction(s) pending posting or voiding.`,
        dedupeKey: `rem-fy-deadline:${targetFy}:${runDateKey}`,
        entityType: 'financial_period',
        entityId: targetFy,
        sendEmail: false,
      });
    }
  }

  // 3. Project Milestones Approaching / Overdue
  if (
    workflows.includes('project_milestones') &&
    enabledCats.has('project_milestone_reminder')
  ) {
    const leadCutoff = new Date(
      now.getTime() + pref.reminderLeadDays.projectMilestoneDays * 24 * 60 * 60 * 1000
    );
    const projects = await ProjectModel.find({
      businessId,
      status: { $in: ['planning', 'active', 'on_hold'] },
    }).select('_id projectCode milestones');

    for (const proj of projects) {
      for (const ms of proj.milestones) {
        if (ms.status === 'completed') continue;
        if (ms.dueDate.getTime() <= leadCutoff.getTime()) {
          const isOverdue = ms.dueDate.getTime() < now.getTime();
          candidateNotifications.push({
            category: 'project_milestone_reminder',
            severity: isOverdue ? 'critical' : 'warning',
            title: `Milestone ${isOverdue ? 'Overdue' : 'Upcoming'}: ${proj.projectCode}`,
            message: `Milestone "${ms.title}" on project ${proj.projectCode} is due on ${ms.dueDate.toISOString().slice(0, 10)}.`,
            dedupeKey: `rem-milestone:${proj._id.toString()}:${ms._id.toString()}:${runDateKey}`,
            entityType: 'project',
            entityId: proj._id.toString(),
            sendEmail: false,
          });
        }
      }
    }
  }

  // 4. Machinery Maintenance (Overdue & Upcoming)
  if (
    workflows.includes('machinery_maintenance') &&
    enabledCats.has('machinery_maintenance_reminder')
  ) {
    const maint = await getMaintenanceHistoryAndUpcomingReport(businessId, {
      upcomingDays: pref.reminderLeadDays.machineryMaintenanceDays,
    });

    for (const eq of maint.overdueMaintenance) {
      candidateNotifications.push({
        category: 'machinery_maintenance_reminder',
        severity: 'critical',
        title: `Overdue Maintenance: ${eq.equipmentCode}`,
        message: `Equipment ${eq.name} (${eq.equipmentCode}) maintenance was due on ${eq.nextMaintenanceDueDate.toISOString().slice(0, 10)}.`,
        dedupeKey: `rem-maint:${eq.machineryId}:${runDateKey}`,
        entityType: 'machinery',
        entityId: eq.machineryId,
        sendEmail: false,
      });
    }

    for (const eq of maint.upcomingMaintenance) {
      candidateNotifications.push({
        category: 'machinery_maintenance_reminder',
        severity: 'warning',
        title: `Upcoming Maintenance: ${eq.equipmentCode}`,
        message: `Equipment ${eq.name} (${eq.equipmentCode}) has scheduled maintenance on ${eq.nextMaintenanceDueDate.toISOString().slice(0, 10)}.`,
        dedupeKey: `rem-maint:${eq.machineryId}:${runDateKey}`,
        entityType: 'machinery',
        entityId: eq.machineryId,
        sendEmail: false,
      });
    }
  }

  // 5. Low Inventory Thresholds
  if (workflows.includes('low_inventory') && enabledCats.has('low_stock_alert')) {
    const lowStock = await getLowStockAlertsReport(businessId);
    for (const item of lowStock.items) {
      candidateNotifications.push({
        category: 'low_stock_alert',
        severity: item.availableQuantity === '0.000' ? 'critical' : 'warning',
        title: `Low Stock Alert: ${item.itemCode}`,
        message: `${item.name} (${item.itemCode}) available stock is ${item.availableQuantity} ${item.unitOfMeasure} (minimum: ${item.minimumStockQuantity}).`,
        dedupeKey: `rem-low-stock:${item.id}:${runDateKey}`,
        entityType: 'inventory_item',
        entityId: item.id,
        sendEmail: false,
      });
    }
  }

  let createdCount = 0;
  let skippedDuplicateCount = 0;
  const createdNotifications: NotificationDto[] = [];

  for (const candidate of candidateNotifications) {
    const result = await createNotificationIfNotExists(
      businessId,
      candidate,
      actor,
      emailProvider,
      requestId
    );
    if (result.created && result.notification) {
      createdCount += 1;
      createdNotifications.push(result.notification);
    } else {
      skippedDuplicateCount += 1;
    }
  }

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'REMINDER_WORKFLOWS_EXECUTED',
    entityType: 'reminder_run',
    entityId: `${businessId}:${runDateKey}`,
    newState: {
      timezone,
      workflows,
      createdCount,
      skippedDuplicateCount,
    },
    requestId,
  });

  return {
    businessId,
    timezone,
    runDateKey,
    workflowsExecuted: workflows,
    createdCount,
    skippedDuplicateCount,
    notifications: createdNotifications,
  };
}

/**
 * Single guarded scheduler helper so production startups never register duplicate interval timers.
 */
export class SingleBackgroundScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  public start(intervalMs: number, task: () => Promise<void>): boolean {
    if (this.timer) {
      return false;
    }
    this.timer = setInterval(() => {
      if (this.isRunning) return;
      this.isRunning = true;
      void task()
        .catch((err) => {
          logger.error('Scheduled background task failed', {
            error: err instanceof Error ? err.message : 'Unknown error',
          });
        })
        .finally(() => {
          this.isRunning = false;
        });
    }, intervalMs);
    this.timer.unref?.();
    return true;
  }

  public startDistributed(
    intervalMs: number,
    lockName: string,
    task: () => Promise<void>,
    leaseMs = DEFAULT_DISTRIBUTED_LOCK_LEASE_MS
  ): boolean {
    if (this.timer) {
      return false;
    }
    this.timer = setInterval(() => {
      if (this.isRunning) return;
      this.isRunning = true;
      void runWithDistributedJobLock(lockName, task, leaseMs)
        .catch((err) => {
          logger.error('Distributed scheduled task failed', {
            lockName,
            errorName: err instanceof Error ? err.name : 'UnknownError',
          });
        })
        .finally(() => {
          this.isRunning = false;
        });
    }, intervalMs);
    this.timer.unref?.();
    return true;
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
