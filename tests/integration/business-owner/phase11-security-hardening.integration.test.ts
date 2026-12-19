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
import { redactLogMeta } from '../../../src/core/utils/logger';
import {
  LocalDocumentStorageProvider,
  NotificationModel,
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
  'x-test-user-id': 'p11-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p11-owner-b',
  'x-test-user-role': 'business_owner',
};

const INVESTOR_USER = {
  'x-test-user-id': 'p11-investor-1',
  'x-test-user-role': 'investor',
};

describe('Phase 11 Security, Data Integrity & Concurrency Hardening (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let businessBId: string;
  let accountsA: Record<string, string>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-p11-sec-'));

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

    const resA = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
        businessName: 'Alpha Precision Works',
        description: 'Industrial precision components manufacturer',
        businessType: 'manufacturing',
        industry: 'Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 12, Industrial Estate',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411026',
        },
        contact: { email: 'alpha@example.test', phone: '+919876543210' },
        identifiers: {
          pan: 'AAACA1111A',
          cin: 'U29100MH2020PTC111111',
          gstin: '27AAACA1111A1Z5',
        },
      });
    expect(resA.status).toBe(201);
    businessAId = resA.body.data.business._id;

    const resB = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_B)
      .send({
        businessName: 'Beta Textiles Pvt Ltd',
        description: 'Industrial textile processing plant',
        businessType: 'manufacturing',
        industry: 'Textiles',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 44, Textile Park',
          city: 'Surat',
          district: 'Surat',
          state: 'Gujarat',
          pinCode: '395003',
        },
        contact: { email: 'beta@example.test', phone: '+919876501234' },
        identifiers: {
          pan: 'AAACB2222B',
          cin: 'U17100GJ2020PTC222222',
          gstin: '24AAACB2222B1Z2',
        },
      });
    expect(resB.status).toBe(201);
    businessBId = resB.body.data.business._id;

    accountsA = {};
    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank', isCashEquivalent: true },
      { accountCode: 'INV-1300', name: 'Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Equity', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5000', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
    ];
    for (const acc of chart) {
      const r = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(r.status).toBe(201);
      accountsA[acc.accountCode] = r.body.data.id;
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('fails closed when auth middleware is not injected and enforces auth, RBAC, and security headers', async () => {
    const defaultApp = createApp();
    const failClosed = await request(defaultApp).get('/api/v1/business-owner/businesses');
    expect(failClosed.status).toBe(503);
    expect(failClosed.body.error.code).toBe('AUTH_DEPENDENCY_MISSING');

    const unauth = await request(app).get('/api/v1/business-owner/businesses');
    expect(unauth.status).toBe(401);

    const investorAttempt = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}`)
      .set(INVESTOR_USER);
    expect(investorAttempt.status).toBe(403);

    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['x-frame-options']).toBe('DENY');
    expect(healthRes.headers['referrer-policy']).toBe('no-referrer');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
  });

  it('blocks cross-business IDOR across documents, reports, notifications, financials, inventory, projects, and AI', async () => {
    const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const docRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/documents`)
      .set(OWNER_A)
      .field('documentType', 'gst_certificate')
      .field('title', 'GST Certificate')
      .attach('file', validPdfBuffer, { filename: 'gst.pdf', contentType: 'application/pdf' });
    expect(docRes.status).toBe(201);
    const docId = docRes.body.data.id;

    const reportRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reports/generate`)
      .set(OWNER_A)
      .send({ reportType: 'profit_and_loss', financialYear: 'FY2026-27' });
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data.id;

    const [crossBiz, crossDoc, crossReport, crossFin, crossInv, crossProj, crossAi] = await Promise.all([
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/documents/${docId}/download`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/reports/${reportId}/download`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/projects`).set(OWNER_B),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/ai/insights`).set(OWNER_B),
    ]);

    for (const r of [crossBiz, crossDoc, crossReport, crossFin, crossInv, crossProj, crossAi]) {
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');
    }

    // Even if businessBId is in URL, passing a docId belonging to businessA must return 404 (isolated)
    const mismatchedDoc = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessBId}/documents/${docId}/download`)
      .set(OWNER_B);
    expect(mismatchedDoc.status).toBe(404);
  });

  it('blocks NoSQL operator injection, prototype pollution, pagination abuse, and invalid file uploads', async () => {
    const nosqlBody = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({ name: { $gt: '' }, projectCode: 'PRJ-1' });
    expect(nosqlBody.status).toBe(400);
    expect(nosqlBody.body.error.code).toBe('NOSQL_INJECTION_BLOCKED');

    const nosqlQuery = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .query({ status: { $ne: 'voided' } as unknown as string });
    expect(nosqlQuery.status).toBe(400);
    expect(nosqlQuery.body.error.code).toBe('NOSQL_INJECTION_BLOCKED');

    const protoPollute = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .set('Content-Type', 'application/json')
      .send('{"constructor":{"prototype":{"polluted":true}}}');
    expect(protoPollute.status).toBe(400);
    expect(protoPollute.body.error.code).toBe('NOSQL_INJECTION_BLOCKED');

    const badPagination = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/notifications`)
      .set(OWNER_A)
      .query({ page: 1, limit: 500 });
    expect(badPagination.status).toBe(422);

    // Mismatched extension vs MIME type
    const validPdf = Buffer.from('%PDF-1.4\n%%EOF');
    const badExt = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/documents`)
      .set(OWNER_A)
      .field('documentType', 'pan_card')
      .field('title', 'PAN')
      .attach('file', validPdf, { filename: 'malicious.exe', contentType: 'application/pdf' });
    expect(badExt.status).toBe(400);
    expect(badExt.body.error.code).toBe('UNSUPPORTED_FILE_EXTENSION');

    // Magic bytes spoofed (text disguised as PDF)
    const spoofedPdf = Buffer.from('#!/bin/sh\nrm -rf /');
    const badMagic = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/documents`)
      .set(OWNER_A)
      .field('documentType', 'pan_card')
      .field('title', 'PAN')
      .attach('file', spoofedPdf, { filename: 'pan.pdf', contentType: 'application/pdf' });
    expect(badMagic.status).toBe(400);
    expect(badMagic.body.error.code).toBe('INVALID_FILE_CONTENT');

    // Path traversal blocked by LocalDocumentStorageProvider
    const storage = new LocalDocumentStorageProvider(path.join(tempDir, 'docs'));
    await expect(storage.readBuffer('../../etc/passwd')).rejects.toThrow();
  });

  it('redacts secrets in logger metadata, enforces AI rate limits, and prevents duplicate ledger/inventory/reminder mutations', async () => {
    const redacted = redactLogMeta({
      authorization: 'Bearer secret-jwt-token',
      apiKey: 'sk-1234567890abcdef',
      nested: {
        password: 'super-secret-password',
        uri: 'mongodb+srv://admin:myPass123@cluster.mongodb.net/lbi_prod',
        message: 'Using Bearer abc.def.ghi and xai-1234567890abcdef',
      },
    });
    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.apiKey).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).password).toBe('[REDACTED]');
    expect(String((redacted.nested as Record<string, unknown>).uri)).toContain('[REDACTED]:[REDACTED]@');
    expect(String((redacted.nested as Record<string, unknown>).message)).not.toContain('abc.def.ghi');
    expect(String((redacted.nested as Record<string, unknown>).message)).not.toContain('xai-1234567890abcdef');

    // AI rate limiting (default AI_RATE_LIMIT_MAX_PER_MINUTE = 20)
    const aiRequests = Array.from({ length: 21 }, () =>
      request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/ai/chat`)
        .set(OWNER_A)
        .send({ message: 'Summarize cash flow' })
    );
    const aiResponses = await Promise.all(aiRequests);
    expect(aiResponses.some((r) => r.status === 429)).toBe(true);

    // Concurrent stock-out cannot drive negative stock
    const itemRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'ALU-BAR-5',
        name: 'Aluminum Bar 5mm',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '5.000',
        inventoryAccountId: accountsA['INV-1300'],
      });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id;

    const stockIn = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        quantity: '10.000',
        unitCost: '100.00',
        movementDate: '2026-04-05T10:00:00.000Z',
        reason: 'Opening stock',
      });
    expect(stockIn.status).toBe(201);

    // Fire 3 concurrent stock-outs of 6.000 kg each (only 1 can succeed cleanly, others must fail or never go negative)
    const stockOutResults = await Promise.all(
      [1, 2, 3].map((n) =>
        request(app)
          .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
          .set(OWNER_A)
          .send({
            movementType: 'stock_out',
            quantity: '6.000',
            movementDate: '2026-04-06T10:00:00.000Z',
            reason: `Concurrent issue ${n}`,
          })
      )
    );
    const successes = stockOutResults.filter((r) => r.status === 201);
    expect(successes.length).toBe(1);

    const itemAfter = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}`)
      .set(OWNER_A);
    expect(itemAfter.status).toBe(200);
    expect(itemAfter.body.data.availableQuantity).toBe('4.000');

    // Reminder sweep idempotency via API (ALU-BAR-5 is at 4.000 < 5.000 min stock; second run creates 0 duplicates)
    await NotificationModel.deleteMany({});
    const firstSweep = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reminders/run`)
      .set(OWNER_A)
      .send({});
    expect(firstSweep.status).toBe(200);
    expect(firstSweep.body.data.createdCount).toBeGreaterThanOrEqual(1);

    const secondSweep = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/reminders/run`)
      .set(OWNER_A)
      .send({});
    expect(secondSweep.status).toBe(200);
    expect(secondSweep.body.data.createdCount).toBe(0);
    expect(secondSweep.body.data.skippedDuplicateCount).toBeGreaterThanOrEqual(1);
  });
});
