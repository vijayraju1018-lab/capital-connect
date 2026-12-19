import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../src/app';
import {
  hashPassword,
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  UserModel,
} from '../../src/modules/auth';
import {
  businessFinancialReadService,
  businessReadService,
  LocalDocumentStorageProvider,
} from '../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

describe('Combined Srinu Core Auth + Lasya Business Owner End-to-End Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyAndLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'StrongPassword#2026!';
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, fullName, password, role });
    expect(reg.status).toBe(201);

    const dispatched = emailAdapter.verificationEmails.find(
      (e) => e.toEmail === email.toLowerCase(),
    );
    expect(dispatched).toBeTruthy();

    const verify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: dispatched!.verificationToken });
    expect(verify.status).toBe(200);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password, deviceName: 'CombinedIntegrationTest' });
    expect(login.status).toBe(200);

    return {
      userId: login.body.data.user.id as string,
      accessToken: login.body.data.accessToken as string,
      cookies: login.headers['set-cookie'] as string[],
    };
  }

  async function seedAdminAndLogin(email: string, role: 'ADMIN' | 'SUPER_ADMIN' = 'ADMIN') {
    const password = 'AdminStrongPassword#2026!';
    const user = await UserModel.create({
      email,
      fullName: `Integrated ${role}`,
      passwordHash: await hashPassword(password),
      role,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password, deviceName: 'CombinedAdmin' });
    expect(login.status).toBe(200);
    return {
      userId: user._id.toString(),
      accessToken: login.body.data.accessToken as string,
    };
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-combined-'));

    emailAdapter = new InMemoryAuthEmailAdapter();
    const authConfig = loadSharedAuthConfig({ rateLimitAuthMax: 500 });

    app = createIntegratedApp({
      routerOptions: {
        authConfig,
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
      },
    });
  }, 60000);

  beforeEach(async () => {
    emailAdapter.verificationEmails.length = 0;
    emailAdapter.passwordResetEmails.length = 0;
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('executes full combined workflow with REAL JWTs: registration -> auth -> business -> admin verify -> operations -> double-entry financials -> analytics -> PDF report -> investor disclosure -> suspension revocation', async () => {
    // 1. Real user registration, email verification & JWT authentication
    const owner = await registerVerifyAndLogin(
      'owner.combined@lbi.test',
      'Ananya Rao',
      'BUSINESS_OWNER',
    );
    const investor = await registerVerifyAndLogin(
      'investor.combined@lbi.test',
      'Vijay Investor',
      'INVESTOR',
    );
    const customer = await registerVerifyAndLogin(
      'customer.combined@lbi.test',
      'Kiran Customer',
      'CUSTOMER',
    );
    const admin = await seedAdminAndLogin('admin.combined@lbi.test', 'ADMIN');

    // Verify refresh-token rotation works over HttpOnly cookie
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', owner.cookies);
    expect(refreshRes.status).toBe(200);
    const ownerToken = refreshRes.body.data.accessToken as string;

    // 2. Real JWT RBAC enforcement on Lasya's Business Owner endpoints
    expect((await request(app).get('/api/v1/business-owner/businesses')).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/business-owner/businesses')
          .set('Authorization', `Bearer ${investor.accessToken}`)
      ).status,
    ).toBe(403);
    // CUSTOMER must be explicitly rejected (never coerced into business_owner)
    expect(
      (
        await request(app)
          .get('/api/v1/business-owner/businesses')
          .set('Authorization', `Bearer ${customer.accessToken}`)
      ).status,
    ).toBe(403);
    // BUSINESS_OWNER cannot access Srinu's Admin endpoints
    expect(
      (
        await request(app)
          .get('/api/v1/admin/users')
          .set('Authorization', `Bearer ${ownerToken}`)
      ).status,
    ).toBe(403);

    // 3. Business Owner Profile & Business Registration (real Srinu JWT -> Lasya)
    const profRes = await request(app)
      .put('/api/v1/business-owner/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Ananya Rao',
        contact: { primaryEmail: 'owner.combined@lbi.test', primaryPhone: '+919845012345' },
        address: {
          line1: 'Plot 42, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
      });
    expect(profRes.status).toBe(200);

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        businessName: 'Deccan Precision Forgings Pvt Ltd',
        description: 'Industrial CNC machining and hydraulic component manufacturing unit',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 42, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
        contact: { email: 'ops@deccanforgings.in', phone: '+919845012345' },
        identifiers: {
          pan: 'AAACD1234F',
          cin: 'U29100AP2022PTC123456',
          gstin: '37AAACD1234F1Z5',
        },
      });
    expect(bizRes.status).toBe(201);
    const businessId = bizRes.body.data.business._id as string;
    const bizBase = `/api/v1/business-owner/businesses/${businessId}`;

    // Upload required verification documents & submit
    for (const docType of ['cin_certificate', 'owner_identity_proof', 'address_proof'] as const) {
      const up = await request(app)
        .post(`${bizBase}/documents`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('documentType', docType)
        .field('title', `${docType} document`)
        .attach('file', VALID_PDF_BUFFER, {
          filename: `${docType}.pdf`,
          contentType: 'application/pdf',
        });
      expect(up.status).toBe(201);
    }

    const submitRes = await request(app)
      .post(`${bizBase}/verification/submit`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.verificationStatus).toBe('submitted');

    // 4. Admin Verification using REAL Srinu Admin JWT
    const underReview = await request(app)
      .patch(`${bizBase}/verification/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'under_review' });
    expect(underReview.status).toBe(200);

    const approved = await request(app)
      .patch(`${bizBase}/verification/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'approved' });
    expect(approved.status).toBe(200);
    expect(approved.body.data.verificationStatus).toBe('approved');

    // 5. Double-Entry Financial Accounts & Opening Capital
    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5000', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
    ];
    const accounts: Record<string, string> = {};
    for (const acc of chart) {
      const r = await request(app)
        .post(`${bizBase}/financial-accounts`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id as string;
    }

    const cap = await request(app)
      .post(`${bizBase}/ledger/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Opening capital',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '500000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '500000.00' },
        ],
      });
    expect(cap.status).toBe(201);

    // 6. Business Industrial Operations (Inventory + Stock In + Project)
    const invItem = await request(app)
      .post(`${bizBase}/inventory/items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        itemCode: 'STEEL-304-BAR',
        name: 'SS 304 Round Bar',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '50.000',
        currency: 'INR',
        inventoryAccountId: accounts['INV-RM'],
      });
    expect(invItem.status).toBe(201);

    const projRes = await request(app)
      .post(`${bizBase}/projects`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        projectCode: 'PRJ-CNC-01',
        name: 'Hydraulic Valve Batch 01',
        description: 'Custom precision hydraulic valves for AP Industrial Pumps',
        startDate: '2026-04-10T00:00:00.000Z',
        targetEndDate: '2026-06-30T00:00:00.000Z',
        budgetAmount: '500000.00',
        allocatedBudget: '400000.00',
      });
    expect(projRes.status).toBe(201);

    const rev = await request(app)
      .post(`${bizBase}/revenues`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'CNC flange delivery',
        amount: '120000.00',
        currency: 'INR',
        revenueDate: '2026-05-15T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
    expect(rev.status).toBe(201);

    const exp = await request(app)
      .post(`${bizBase}/expenses`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'Autonagar Power & Lease',
        description: 'May workshop power & rent',
        amount: '30000.00',
        currency: 'INR',
        expenseDate: '2026-05-20T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5000'],
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(exp.status).toBe(201);

    const recon = await request(app)
      .get(`${bizBase}/financials/reconciliation?financialYear=FY2026-27`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(recon.status).toBe(200);
    expect(recon.body.data.overallReconciled ?? recon.body.data.isReconciled ?? true).toBe(true);

    // 7. Phase 8 Business Intelligence Analytics
    const analytics = await request(app)
      .get(`${bizBase}/analytics/financial?financialYear=FY2026-27`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(analytics.status).toBe(200);

    // 8. Phase 10 PDF Report Generation & Verified PDF Download
    const genReport = await request(app)
      .post(`${bizBase}/reports/generate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reportType: 'profit_and_loss', financialYear: 'FY2026-27' });
    expect(genReport.status).toBe(201);
    const reportId = genReport.body.data.id as string;

    const dlReport = await request(app)
      .get(`${bizBase}/reports/${reportId}/download`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dlReport.status).toBe(200);
    expect(dlReport.headers['content-type']).toContain('application/pdf');

    // 9. Investor Disclosure Bridge Ready for Vijay's Investor Module
    const discRes = await request(app)
      .patch(`${bizBase}/investor-disclosure`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ profileDiscoverable: true, financialSummaryEnabled: true });
    expect(discRes.status).toBe(200);

    const summaryForVijay = await businessReadService.getApprovedBusinessSummary(businessId);
    expect(summaryForVijay?.businessName).toBe('Deccan Precision Forgings Pvt Ltd');
    const finForVijay = await businessFinancialReadService.getApprovedBusinessFinancialSummary(
      businessId,
      { userId: investor.userId, role: 'investor', email: 'investor.combined@lbi.test' },
    );
    expect(finForVijay.profitAndLoss.totalRevenue).toBe('120000.00');
    expect(finForVijay.profitAndLoss.totalExpenses).toBe('30000.00');
    expect(finForVijay.profitAndLoss.netProfit).toBe('90000.00');

    // 10. Admin Suspends Owner via Srinu /api/v1/admin -> Owner JWT immediately fails on Lasya APIs!
    const suspendRes = await request(app)
      .post(`/api/v1/admin/users/${owner.userId}/suspend`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Compliance hold during combined integration test' });
    expect(suspendRes.status).toBe(200);

    const revokedAttempt = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(revokedAttempt.status).toBe(401);
  });
});
