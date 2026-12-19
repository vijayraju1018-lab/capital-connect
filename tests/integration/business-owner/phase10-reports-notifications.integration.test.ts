import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  BusinessAuditLogModel,
  DocumentStorageProvider,
  GeneratedReportModel,
  LocalDocumentStorageProvider,
  NotificationDeliveryProvider,
  SaveDocumentInput,
  StoredDocumentResult,
  UnconfiguredAiProvider,
  UnconfiguredEmailDeliveryProvider,
} from '../../../src/modules/business-owner';
import { SchedulerLockModel } from '../../../src/modules/business-owner/models';
import { EmailDeliveryRequest } from '../../../src/modules/business-owner/notifications/notification-delivery.interface';
import { runWithDistributedJobLock } from '../../../src/modules/business-owner/services/reminder-scheduler.service';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function createTestAuthMiddleware(): AuthMiddlewareContract {
  return {
    authenticate: (req, _res, next) => {
      const userId = req.header('x-test-user-id');
      const role = req.header('x-test-user-role') as UserRole | undefined;
      if (!userId || !role) {
        next(new UnauthorizedError('Missing test auth headers', 'UNAUTHORIZED'));
        return;
      }
      req.user = { userId, role, email: `${userId}@example.test` };
      next();
    },
    authorizeRoles: (...roles) => (req, _res, next) => {
      if (!req.user) {
        next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
        return;
      }
      if (!roles.includes(req.user.role)) {
        next(new ForbiddenError('Insufficient role permissions', 'FORBIDDEN_ROLE'));
        return;
      }
      next();
    },
  };
}

class FailingStorageProvider implements DocumentStorageProvider {
  public readonly providerName = 'failing_test_storage';
  async save(_input: SaveDocumentInput): Promise<StoredDocumentResult> {
    throw new Error('Simulated disk write failure');
  }
  async readBuffer(_storageKey: string): Promise<Buffer> {
    throw new Error('Not readable');
  }
  async delete(_storageKey: string): Promise<void> {}
}

class MockEmailProvider implements NotificationDeliveryProvider {
  public readonly providerName = 'mock_smtp';
  public sentCount = 0;
  public failuresRemaining = 0;
  public idempotencyKeys: string[] = [];

  isConfigured(): boolean {
    return true;
  }

  async sendEmail(input: EmailDeliveryRequest) {
    this.sentCount += 1;
    this.idempotencyKeys.push(input.idempotencyKey);
    if (this.failuresRemaining > 0) {
      this.failuresRemaining -= 1;
      throw new Error('Simulated transient email failure');
    }

    return {
      delivered: true,
      status: 'delivered' as const,
      provider: this.providerName,
      messageId: `msg-${this.sentCount}`,
    };
  }
}

const OWNER_A = {
  'x-test-user-id': 'p10-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p10-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 10 PDF Reports, Scheduling & Notifications Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempUploadDir: string;
  let storageProvider: LocalDocumentStorageProvider;
  let app: ReturnType<typeof createApp>;
  let appWithMockEmail: ReturnType<typeof createApp>;
  let appWithFailingStorage: ReturnType<typeof createApp>;
  let mockEmailProvider: MockEmailProvider;
  let businessAId: string;
  let accounts: Record<string, string>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');

    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-p10-reports-'));
    storageProvider = new LocalDocumentStorageProvider(tempUploadDir);
    mockEmailProvider = new MockEmailProvider();

    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: storageProvider,
        aiProvider: new UnconfiguredAiProvider(),
        emailProvider: new UnconfiguredEmailDeliveryProvider(),
      },
    });

    appWithMockEmail = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: storageProvider,
        aiProvider: new UnconfiguredAiProvider(),
        emailProvider: mockEmailProvider,
      },
    });

    appWithFailingStorage = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: new FailingStorageProvider(),
        aiProvider: new UnconfiguredAiProvider(),
      },
    });
  });

  beforeEach(async () => {
    mockEmailProvider.sentCount = 0;
    mockEmailProvider.failuresRemaining = 0;
    mockEmailProvider.idempotencyKeys = [];
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
        businessName: 'Narmada Engineering Works',
        description: 'Cast iron pumps and CNC industrial fasteners.',
        businessType: 'manufacturing',
        industry: 'Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'proprietorship',
        address: {
          line1: 'Plot 9, Sanathnagar Industrial Estate',
          city: 'Hyderabad',
          district: 'Hyderabad',
          state: 'Telangana',
          pinCode: '500018',
        },
        contact: {
          email: 'reports@narmadaeng.in',
          phone: '+919848054321',
        },
      });
    expect(bizRes.status).toBe(201);
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Product Sales', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5200', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'MNT-5300', name: 'Maintenance Expense', accountType: 'expense', subType: 'operating_expense' },
    ];

    accounts = {};
    for (const acc of chart) {
      const r = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    // Capital + Revenue + Expense
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Capital injection',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '100000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '100000.00' },
        ],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'direct_sales',
        category: 'product_sales',
        description: 'Pump order batch 1',
        amount: '35000.00',
        revenueDate: '2026-05-01T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'Industrial Power Co',
        description: 'Electricity charges',
        amount: '5000.00',
        expenseDate: '2026-05-05T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5200'],
        paymentAccountId: accounts['BANK-1010'],
      });

    // Inventory + Supplier + Unpaid PO + Low Stock
    const rmRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'IRON-INGOT',
        name: 'Pig Iron Ingot',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '50.000',
        inventoryAccountId: accounts['INV-RM'],
      });
    const rmId = rmRes.body.data.id;

    const supRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/suppliers`)
      .set(OWNER_A)
      .send({
        supplierCode: 'SUP-101',
        name: 'Deccan Foundry Supply',
        contact: {
          contactPerson: 'Rajesh Sharma',
          email: 'sales@deccanfoundry.in',
          phone: '+919848011223',
        },
        address: {
          line1: 'Plot 5, Kukatpally',
          city: 'Hyderabad',
          district: 'Medchal-Malkajgiri',
          state: 'Telangana',
          pinCode: '500072',
        },
      });
    const poRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders`)
      .set(OWNER_A)
      .send({
        poNumber: 'PO-1001',
        supplierId: supRes.body.data.id,
        orderDate: '2026-05-02T10:00:00.000Z',
        lines: [{ itemId: rmId, orderedQuantity: '40.000', unitPrice: '100.00' }],
      });
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poRes.body.data.id}/approve`)
      .set(OWNER_A);
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poRes.body.data.id}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-05-04T10:00:00.000Z',
        supplierInvoiceNumber: 'DF-1001',
        inventoryAccountId: accounts['INV-RM'],
        payableAccountId: accounts['AP-2000'],
        lines: [{ poLineId: poRes.body.data.lines[0].id, receivedQuantity: '40.000' }],
      });

    // Project with overdue milestone + Machinery with upcoming maintenance
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-1001',
        name: 'Submersible Pump Run',
        budgetAmount: '60000.00',
        startDate: '2026-05-01T00:00:00.000Z',
        targetEndDate: '2026-12-30T00:00:00.000Z',
        milestones: [
          { title: 'Casing Pouring', dueDate: '2026-10-01T00:00:00.000Z', weightPercent: 50 },
        ],
      });

    const machRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery`)
      .set(OWNER_A)
      .send({
        equipmentCode: 'FURNACE-01',
        name: 'Induction Melting Furnace',
        category: 'other',
        location: 'Foundry Bay',
      });
    const dueSoon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machRes.body.data.id}/maintenance`)
      .set(OWNER_A)
      .send({
        maintenanceType: 'preventive',
        performedDate: '2026-05-10T10:00:00.000Z',
        description: 'Refractory lining inspection',
        technicianOrVendor: 'Foundry Care',
        downtimeMinutes: 90,
        cost: '1200.00',
        nextScheduledDate: dueSoon,
        expenseAccountId: accounts['MNT-5300'],
        paymentOrPayableAccountId: accounts['BANK-1010'],
      });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('generates, lists, downloads, deletes, and cleans up expired PDF reports across Financial, Operations, and AI domains without exposing storage paths', async () => {
    const typesToTest = [
      'profit_and_loss',
      'balance_sheet',
      'cash_flow',
      'financial_reconciliation',
      'inventory_valuation',
      'project_progress',
      'machinery_maintenance',
      'ai_business_insights',
      'ai_root_cause_analysis',
    ] as const;

    const generatedIds: string[] = [];

    for (const reportType of typesToTest) {
      const genRes = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/reports/generate`)
        .set(OWNER_A)
        .send({
          reportType,
          financialYear: 'FY2026-27',
          currency: 'INR',
        });

      expect(genRes.status).toBe(201);
      expect(genRes.body.data.status).toBe('completed');
      expect(genRes.body.data.mimeType).toBe('application/pdf');
      expect(genRes.body.data.pageCount).toBeGreaterThanOrEqual(1);
      // Must never expose filesystem paths or internal storageKey
      expect(genRes.body.data.storageKey).toBeUndefined();
      expect(JSON.stringify(genRes.body.data)).not.toContain(tempUploadDir);
      generatedIds.push(genRes.body.data.id);
    }

    // Download binary P&L PDF and inspect valid PDF 1.4 contents
    const pnlReportId = generatedIds[0];
    const dlRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/reports/${pnlReportId}/download`)
      .set(OWNER_A)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    const pdfText = (dlRes.body as Buffer).toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('Narmada Engineering Works');
    expect(pdfText).toContain('35000.00');

    // List & Metadata
    const listRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/reports`)
      .set(OWNER_A)
      .query({ page: 1, limit: 5 });
    expect(listRes.status).toBe(200);
    expect(listRes.body.meta.pagination.total).toBe(typesToTest.length);

    const metaRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/reports/${pnlReportId}`)
      .set(OWNER_A);
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.data.id).toBe(pnlReportId);

    // Cross-business access & unauthenticated download rejected
    expect(
      (
        await request(app).get(
          `/api/v1/business-owner/businesses/${businessAId}/reports/${pnlReportId}/download`
        )
      ).status
    ).toBe(401);
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${businessAId}/reports/${pnlReportId}/download`)
          .set(OWNER_B)
      ).status
    ).toBe(403);

    // Expiry & Cleanup policy
    const secondReportId = generatedIds[1];
    await GeneratedReportModel.updateOne(
      { _id: secondReportId },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } }
    );
    const expiredDl = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/reports/${secondReportId}/download`)
      .set(OWNER_A);
    expect(expiredDl.status).toBe(404);
    expect(expiredDl.body.error.code).toBe('REPORT_EXPIRED');

    // Simulate another expired report cleaned via cleanup-expired
    const thirdReportId = generatedIds[2];
    await GeneratedReportModel.updateOne(
      { _id: thirdReportId },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } }
    );
    const cleanupRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reports/cleanup-expired`)
      .set(OWNER_A);
    expect(cleanupRes.status).toBe(200);
    expect(cleanupRes.body.data.cleanedCount).toBe(1);

    // Delete report
    const delRes = await request(app)
      .delete(`/api/v1/business-owner/businesses/${businessAId}/reports/${pnlReportId}`)
      .set(OWNER_A);
    expect(delRes.status).toBe(200);

    // Failed generation persistence test
    const failRes = await request(appWithFailingStorage)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reports/generate`)
      .set(OWNER_A)
      .send({ reportType: 'financial_year_summary', financialYear: 'FY2026-27' });
    expect(failRes.status).toBe(500);
    expect(failRes.body.error.code).toBe('REPORT_GENERATION_FAILED');
    const failedDoc = await GeneratedReportModel.findOne({
      businessId: businessAId,
      status: 'failed',
    });
    expect(failedDoc).not.toBeNull();
    expect(failedDoc?.failureReason).toBeDefined();
  });

  it('manages in-app notifications, duplicate prevention, preferences, honest email status, and idempotent reminders with cross-business isolation', async () => {
    // 1. In-app works independently when email is unconfigured (status stays "unconfigured")
    const notif1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send({
        category: 'financial_reminder',
        severity: 'warning',
        title: 'Quarterly GST Filing Prep',
        message: 'Verify Q1 sales and expense vouchers before GST return.',
        dedupeKey: 'manual-gst-q1',
        sendEmail: true,
      });
    expect(notif1.status).toBe(201);
    expect(notif1.body.data.emailDelivery.status).toBe('unconfigured');

    // Duplicate dedupeKey rejected
    const dupNotif = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send({
        category: 'financial_reminder',
        title: 'Duplicate',
        message: 'Should reject',
        dedupeKey: 'manual-gst-q1',
      });
    expect(dupNotif.status).toBe(409);
    expect(dupNotif.body.error.code).toBe('DUPLICATE_NOTIFICATION');

    // With configured email provider -> delivered cleanly
    const notifDelivered = await request(appWithMockEmail)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send({
        category: 'ai_business_insight',
        severity: 'info',
        title: 'Monthly Revenue Milestone',
        message: 'Revenue crossed 35,000.00 INR.',
        dedupeKey: 'monthly-revenue-milestone',
        sendEmail: true,
      });
    expect(notifDelivered.status).toBe(201);
    expect(notifDelivered.body.data.emailDelivery.status).toBe('delivered');
    expect(mockEmailProvider.sentCount).toBe(1);
    expect(notifDelivered.body.data.emailDelivery.attemptCount).toBe(1);

    mockEmailProvider.sentCount = 0;
    mockEmailProvider.idempotencyKeys = [];
    mockEmailProvider.failuresRemaining = 1;
    const retryableEmailBody = {
      category: 'ai_business_insight',
      title: 'Retryable Insight',
      message: 'This message retries with the same provider idempotency key.',
      dedupeKey: 'retryable-insight',
      sendEmail: true,
    };
    const retriedEmail = await request(appWithMockEmail)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send(retryableEmailBody);
    expect(retriedEmail.status).toBe(201);
    expect(retriedEmail.body.data.emailDelivery.status).toBe('delivered');
    expect(retriedEmail.body.data.emailDelivery.attemptCount).toBe(2);
    expect(mockEmailProvider.sentCount).toBe(2);
    expect(mockEmailProvider.idempotencyKeys[0]).toBe(mockEmailProvider.idempotencyKeys[1]);

    const duplicateEmail = await request(appWithMockEmail)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send(retryableEmailBody);
    expect(duplicateEmail.status).toBe(409);
    expect(duplicateEmail.body.error.code).toBe('DUPLICATE_NOTIFICATION');
    expect(mockEmailProvider.sentCount).toBe(2);

    mockEmailProvider.sentCount = 0;
    mockEmailProvider.failuresRemaining = 5;
    const failedEmail = await request(appWithMockEmail)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .send({
        ...retryableEmailBody,
        title: 'Email failure must not block in-app notification',
        dedupeKey: 'persistent-email-failure',
      });
    expect(failedEmail.status).toBe(201);
    expect(failedEmail.body.data.emailDelivery.status).toBe('failed');
    expect(failedEmail.body.data.emailDelivery.attemptCount).toBe(3);
    expect(mockEmailProvider.sentCount).toBe(3);

    const inAppAfterEmailFailure = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A);
    expect(inAppAfterEmailFailure.status).toBe(200);
    expect(
      inAppAfterEmailFailure.body.data.items.some(
        (notification: { title: string }) =>
          notification.title === 'Email failure must not block in-app notification'
      )
    ).toBe(true);

    // Preferences + Invalid timezone validation
    const badTz = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/notifications/preferences`)
      .set(OWNER_A)
      .send({ timezone: 'Invalid/Zone_123' });
    expect(badTz.status).toBe(422);

    const prefRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/notifications/preferences`)
      .set(OWNER_A)
      .send({
        timezone: 'Asia/Kolkata',
        reminderLeadDays: { machineryMaintenanceDays: 10 },
      });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.timezone).toBe('Asia/Kolkata');

    // 2. Idempotent Scheduled Reminder Workflows (supplier payment + project milestone + maintenance + low inventory)
    const run1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reminders/run`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });
    expect(run1.status).toBe(200);
    expect(run1.body.data.timezone).toBe('Asia/Kolkata');
    expect(run1.body.data.createdCount).toBeGreaterThanOrEqual(4);
    expect(run1.body.data.skippedDuplicateCount).toBe(0);

    // Second run same day -> 0 created, all skipped (strict idempotency!)
    const run2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reminders/run`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });
    expect(run2.status).toBe(200);
    expect(run2.body.data.createdCount).toBe(0);
    expect(run2.body.data.skippedDuplicateCount).toBe(run1.body.data.createdCount);

    // List, mark single read, mark all read
    const listNotifs = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .query({ page: 1, limit: 20 });
    expect(listNotifs.status).toBe(200);
    expect(listNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(6);

    const firstId = listNotifs.body.data.items[0].id;
    const readOne = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/notifications/${firstId}/read`)
      .set(OWNER_A);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.isRead).toBe(true);

    const readAll = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/notifications/read-all`)
      .set(OWNER_A);
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.modifiedCount).toBeGreaterThanOrEqual(5);

    const afterReadAll = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A);
    expect(afterReadAll.body.data.unreadCount).toBe(0);

    // Cross-business isolation on notifications & reminders
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
          .set(OWNER_B)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/business-owner/businesses/${businessAId}/reminders/run`)
          .set(OWNER_B)
          .send({})
      ).status
    ).toBe(403);

    // Audit trail verification
    const auditCount = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: {
        $in: ['generated_report', 'notification', 'notification_preference', 'reminder_run'],
      },
    });
    expect(auditCount).toBeGreaterThanOrEqual(8);
  });

  it('uses an atomic MongoDB lease to prevent concurrent job execution and releases failed jobs', async () => {
    await SchedulerLockModel.init();

    let firstJobRuns = 0;
    let secondJobRuns = 0;
    let resolveStarted: () => void = () => undefined;
    let releaseFirstJob: () => void = () => undefined;
    const firstStarted = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    const firstJobGate = new Promise<void>((resolve) => {
      releaseFirstJob = resolve;
    });

    const firstJob = runWithDistributedJobLock(
      'test-reminder-job',
      async () => {
        firstJobRuns += 1;
        resolveStarted();
        await firstJobGate;
      },
      5000
    );
    await firstStarted;

    const secondAcquired = await runWithDistributedJobLock(
      'test-reminder-job',
      async () => {
        secondJobRuns += 1;
      },
      5000
    );
    expect(secondAcquired).toBe(false);
    expect(firstJobRuns).toBe(1);
    expect(secondJobRuns).toBe(0);

    releaseFirstJob();
    await expect(firstJob).resolves.toBe(true);

    const acquiredAfterRelease = await runWithDistributedJobLock(
      'test-reminder-job',
      async () => {
        secondJobRuns += 1;
      },
      5000
    );
    expect(acquiredAfterRelease).toBe(true);
    expect(secondJobRuns).toBe(1);

    const jobError = new Error('simulated scheduler task failure');
    await expect(
      runWithDistributedJobLock(
        'test-reminder-job',
        async () => {
          throw jobError;
        },
        5000
      )
    ).rejects.toBe(jobError);

    await expect(
      runWithDistributedJobLock('test-reminder-job', async () => undefined, 5000)
    ).resolves.toBe(true);
  });
});
