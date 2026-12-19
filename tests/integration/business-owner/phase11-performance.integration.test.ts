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
  ExpenseRecordModel,
  LedgerTransactionModel,
  LocalDocumentStorageProvider,
  NotificationModel,
  RevenueRecordModel,
  StockMovementModel,
} from '../../../src/modules/business-owner';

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

const OWNER_A = {
  'x-test-user-id': 'p11-perf-owner',
  'x-test-user-role': 'business_owner',
};

describe('Phase 11 Performance & Index Explain Benchmarks (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createApp>;
  let businessId: string;
  let accounts: Record<string, string>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-p11-perf-'));

    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
      },
    });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
        businessName: 'Perf Manufacturing Co',
        description: 'Bounded workload benchmark entity',
        businessType: 'manufacturing',
        industry: 'Industrial',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 101, MIDC',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411026',
        },
        contact: { email: 'perf@example.test', phone: '+919876543210' },
        identifiers: {
          pan: 'AAACP9999P',
          cin: 'U29100MH2021PTC999999',
          gstin: '27AAACP9999P1Z1',
        },
      });
    expect(bizRes.status).toBe(201);
    businessId = bizRes.body.data.business._id;

    accounts = {};
    for (const acc of [
      { accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank', isCashEquivalent: true },
      { accountCode: 'INV-1300', name: 'Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'EQ-3000', name: 'Equity', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5000', name: 'Expenses', accountType: 'expense', subType: 'operating_expense' },
    ]) {
      const r = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    // Seed bounded workload: 15 revenues, 15 expenses, 10 inventory items + stock-in, 25 notifications
    for (let i = 1; i <= 15; i += 1) {
      const day = String(i).padStart(2, '0');
      await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/revenues`)
        .set(OWNER_A)
        .send({
          source: 'product_sales',
          category: 'direct_sales',
          amount: '10000.00',
          revenueDate: `2026-04-${day}T10:00:00.000Z`,
          paymentMethod: 'bank_transfer',
          revenueAccountId: accounts['REV-4000'],
          settlementAccountId: accounts['BANK-1010'],
          referenceNumber: `PERF-REV-${i}`,
        });

      await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/expenses`)
        .set(OWNER_A)
        .send({
          category: 'utilities',
          payeeName: `Vendor ${i}`,
          amount: '4000.00',
          expenseDate: `2026-04-${day}T11:00:00.000Z`,
          paymentMethod: 'bank_transfer',
          paymentStatus: 'paid',
          expenseAccountId: accounts['EXP-5000'],
          settlementAccountId: accounts['BANK-1010'],
          referenceNumber: `PERF-EXP-${i}`,
        });
    }

    for (let i = 1; i <= 10; i += 1) {
      const itemRes = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/inventory/items`)
        .set(OWNER_A)
        .send({
          itemCode: `PERF-ITEM-${i}`,
          name: `Benchmark Material ${i}`,
          itemType: 'raw_material',
          category: 'metals_and_alloys',
          unitOfMeasure: 'kg',
          minimumStockQuantity: '10.000',
          inventoryAccountId: accounts['INV-1300'],
        });
      expect(itemRes.status).toBe(201);
      await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/inventory/items/${itemRes.body.data.id}/movements`)
        .set(OWNER_A)
        .send({
          movementType: 'stock_in',
          quantity: '50.000',
          unitCost: '120.00',
          movementDate: '2026-04-05T10:00:00.000Z',
          reason: 'Benchmark stock-in',
        });
    }

    const notifDocs = Array.from({ length: 25 }, (_, idx) => ({
      businessId: new mongoose.Types.ObjectId(businessId),
      ownerId: 'p11-perf-owner',
      recipientUserId: 'p11-perf-owner',
      createdBy: 'p11-perf-owner',
      category: 'financial_reminder',
      severity: 'info',
      title: `Benchmark notification ${idx + 1}`,
      message: `Notification body ${idx + 1}`,
      isRead: idx % 2 === 0,
    }));
    await NotificationModel.insertMany(notifDocs);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('executes analytics, statements, ledger, inventory, notifications, and PDF generation within bounded latency and uses indexes', async () => {
    const measure = async (fn: () => Promise<request.Response>) => {
      const start = performance.now();
      const res = await fn();
      return { res, elapsedMs: Number((performance.now() - start).toFixed(2)) };
    };

    const [dash, pnl, ledger, invSummary, prodAnalytics, notifs, pdfGen] = await Promise.all([
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/dashboard/overview`)
          .set(OWNER_A)
          .query({ financialYear: 'FY2026-27' })
      ),
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/financials/statements/profit-and-loss`)
          .set(OWNER_A)
          .query({ financialYear: 'FY2026-27' })
      ),
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/ledger/transactions`)
          .set(OWNER_A)
          .query({ page: 1, limit: 20 })
      ),
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/inventory/reports/stock-summary`)
          .set(OWNER_A)
      ),
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/analytics/production`)
          .set(OWNER_A)
          .query({ financialYear: 'FY2026-27' })
      ),
      measure(() =>
        request(app)
          .get(`/api/v1/business-owner/businesses/${businessId}/notifications`)
          .set(OWNER_A)
          .query({ page: 1, limit: 20 })
      ),
      measure(() =>
        request(app)
          .post(`/api/v1/business-owner/businesses/${businessId}/reports/generate`)
          .set(OWNER_A)
          .send({ reportType: 'profit_and_loss', financialYear: 'FY2026-27' })
      ),
    ]);

    expect(dash.res.status).toBe(200);
    expect(pnl.res.status).toBe(200);
    expect(ledger.res.status).toBe(200);
    expect(invSummary.res.status).toBe(200);
    expect(prodAnalytics.res.status).toBe(200);
    expect(notifs.res.status).toBe(200);
    expect(pdfGen.res.status).toBe(201);

    // Bounded latency sanity (generous upper bound for CI/Windows local replset)
    for (const m of [dash, pnl, ledger, invSummary, prodAnalytics, notifs, pdfGen]) {
      expect(m.elapsedMs).toBeLessThan(5000);
    }

    // Verify MongoDB index usage via explain('executionStats')
    const bizObjId = new mongoose.Types.ObjectId(businessId);
    const [ledgerExplain, revExplain, expExplain, stockExplain, notifExplain] = await Promise.all([
      LedgerTransactionModel.find({ businessId: bizObjId, status: 'posted' })
        .sort({ transactionDate: -1 })
        .limit(20)
        .explain('executionStats'),
      RevenueRecordModel.find({ businessId: bizObjId, status: 'posted' })
        .sort({ revenueDate: -1 })
        .explain('executionStats'),
      ExpenseRecordModel.find({ businessId: bizObjId, status: 'posted' })
        .sort({ expenseDate: -1 })
        .explain('executionStats'),
      StockMovementModel.find({ businessId: bizObjId })
        .sort({ movementDate: -1 })
        .explain('executionStats'),
      NotificationModel.find({ businessId: bizObjId, recipientUserId: 'p11-perf-owner' })
        .sort({ createdAt: -1 })
        .limit(20)
        .explain('executionStats'),
    ]);

    for (const plan of [ledgerExplain, revExplain, expExplain, stockExplain, notifExplain]) {
      const planJson = JSON.stringify(plan);
      expect(planJson).toContain('IXSCAN');
    }
  });
});
