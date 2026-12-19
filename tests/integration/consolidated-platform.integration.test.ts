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
import { LocalDocumentStorageProvider } from '../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

describe('Consolidated Authoritative Backend — Model Registry, Cross-Portal Auth & Full Platform E2E (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'StrongPassword#2026!';
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, fullName, password, role });
    expect(reg.status).toBe(201);
    const mail = emailAdapter.verificationEmails.find((e) => e.toEmail === email.toLowerCase());
    expect(mail).toBeTruthy();
    const ver = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: mail!.verificationToken });
    expect(ver.status).toBe(200);
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    return {
      userId: login.body.data.user.id as string,
      token: login.body.data.accessToken as string,
    };
  }

  async function seedAdminLogin(email: string) {
    const password = 'AdminStrongPassword#2026!';
    await UserModel.create({
      email,
      fullName: 'Consolidated Admin',
      passwordHash: await hashPassword(password),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    return login.body.data.accessToken as string;
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-consolidated-'));
    emailAdapter = new InMemoryAuthEmailAdapter();
    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 500 }),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
      },
    });
  }, 60000);

  beforeEach(async () => {
    emailAdapter.verificationEmails.length = 0;
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('registers all consolidated Mongoose models with zero OverwriteModelError and unique collection names', () => {
    const modelNames = mongoose.modelNames();
    expect(modelNames.length).toBeGreaterThanOrEqual(48);

    const requiredCanonicalModels = [
      'User',
      'Session',
      'Business',
      'BusinessDocument',
      'FinancialAccount',
      'LedgerTransaction',
      'Supplier',
      'PurchaseOrder',
      'StockMovement',
      'Project',
      'WorkOrder',
      'AgreementTemplate',
      'AgreementVersion',
      'UserAgreement',
      'ConsentRecord',
      'SupportTicket',
      'BusinessWebsite',
      'WebsiteVisitEvent',
      'CustomerActivity',
      'CustomerEnquiry',
      'InvestorProfile',
      'InvestorVerification',
      'InvestorPreferences',
      'InvestorFinancialProfile',
      'InvestorWatchlist',
      'InvestorBusinessInterest',
      'InvestorDueDiligenceNote',
      'InvestorComparison',
      'InvestorOwnerMessage',
      'InvestorNotification',
      'InvestorResearchReport',
      'DocumentReviewAudit',
      'ComplianceCase',
      'InvestmentOpportunity',
      'PlatformConfig',
    ];
    for (const name of requiredCanonicalModels) {
      expect(modelNames).toContain(name);
    }

    // Confirm no two distinct Mongoose models share the same MongoDB collection
    const collectionToModel = new Map<string, string>();
    for (const name of modelNames) {
      const col = mongoose.model(name).collection.collectionName;
      expect(collectionToModel.has(col)).toBe(false);
      collectionToModel.set(col, name);
    }
  });

  it('verifies consolidated Agreements, Support Isolation, Public Websites, Investor Foundation, and Admin Governance on ONE canonical Business schema', async () => {
    const adminToken = await seedAdminLogin('admin.cons@lbi.test');
    const owner = await registerVerifyLogin('owner.cons@lbi.test', 'Ramesh Owner', 'BUSINESS_OWNER');
    const investor1 = await registerVerifyLogin('inv1.cons@lbi.test', 'Vijay One', 'INVESTOR');
    const investor2 = await registerVerifyLogin('inv2.cons@lbi.test', 'Vijay Two', 'INVESTOR');
    const cust1 = await registerVerifyLogin('cust1.cons@lbi.test', 'Sita One', 'CUSTOMER');
    const cust2 = await registerVerifyLogin('cust2.cons@lbi.test', 'Sita Two', 'CUSTOMER');

    // 1. Agreements & Revocable Consent
    const agrPub = await request(app)
      .post('/api/v1/agreements/versions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OWNER_DISCLOSURE_CONSENT',
        category: 'FINANCIAL_DISCLOSURE_CONSENT',
        title: 'Owner Financial Disclosure Consent',
        applicableRoles: ['BUSINESS_OWNER'],
        isMandatory: false,
        revocable: true,
        versionNumber: '1.0.0',
        effectiveDate: '2026-04-01T00:00:00.000Z',
        contentMarkdown: '# Disclosure Consent\nOwner authorizes curated disclosure to verified investors.',
      });
    expect(agrPub.status).toBe(201);

    const agrAccept = await request(app)
      .post('/api/v1/agreements/accept')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        versionId: agrPub.body.data.versionId,
        consentPurpose: 'Enable financial disclosure to verified investors',
      });
    expect(agrAccept.status).toBe(201);

    // 2. Support Ticket Isolation & Internal Note Privacy
    const tktRes = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${cust1.token}`)
      .send({
        category: 'VERIFICATION',
        subject: 'Directory listing question',
        description: 'How do verified badges appear on local businesses?',
        priority: 'MEDIUM',
      });
    expect(tktRes.status).toBe(201);
    const ticketId = tktRes.body.data.ticket.id as string;

    expect(
      (
        await request(app)
          .get(`/api/v1/support/tickets/${ticketId}`)
          .set('Authorization', `Bearer ${cust2.token}`)
      ).status,
    ).toBe(403);

    await request(app)
      .post(`/api/v1/admin/support/tickets/${ticketId}/responses`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ visibility: 'INTERNAL_NOTE', message: 'Internal admin check only' });
    await request(app)
      .post(`/api/v1/admin/support/tickets/${ticketId}/responses`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ visibility: 'USER_VISIBLE', message: 'Verified badges appear after manual review.' });

    const cust1Ticket = await request(app)
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${cust1.token}`);
    expect(cust1Ticket.status).toBe(200);
    expect(cust1Ticket.body.data.ticket.responses).toHaveLength(1);
    expect(cust1Ticket.body.data.ticket.responses[0].visibility).toBe('USER_VISIBLE');

    // 3. Canonical Business -> Verification -> Double-Entry Revenue -> Public Website -> Customer Enquiry
    await request(app)
      .put('/api/v1/business-owner/profile')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        fullName: 'Ramesh Owner',
        contact: { primaryEmail: 'owner.cons@lbi.test', primaryPhone: '+919848011122' },
        address: {
          line1: 'Plot 10, Autonagar',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530012',
        },
      });

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        businessName: 'Coastal Hydraulics Pvt Ltd',
        description: 'Industrial hydraulic cylinder manufacturing unit',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 10, Autonagar',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530012',
        },
        contact: { email: 'sales@coastalhydraulics.in', phone: '+919848011122' },
        identifiers: { pan: 'AAACC9999K', cin: 'U29100AP2023PTC654321', gstin: '37AAACC9999K1Z2' },
      });
    expect(bizRes.status).toBe(201);
    const bizId = bizRes.body.data.business._id as string;
    const bizBase = `/api/v1/business-owner/businesses/${bizId}`;

    let gstDocId = '';
    for (const docType of ['cin_certificate', 'owner_identity_proof', 'address_proof'] as const) {
      const up = await request(app)
        .post(`${bizBase}/documents`)
        .set('Authorization', `Bearer ${owner.token}`)
        .field('documentType', docType)
        .field('title', `${docType} doc`)
        .attach('file', VALID_PDF_BUFFER, { filename: `${docType}.pdf`, contentType: 'application/pdf' });
      expect(up.status).toBe(201);
      if (docType === 'cin_certificate') gstDocId = up.body.data.id as string;
    }

    await request(app).post(`${bizBase}/verification/submit`).set('Authorization', `Bearer ${owner.token}`);
    await request(app)
      .patch(`${bizBase}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'under_review' });
    const appBiz = await request(app)
      .patch(`${bizBase}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' });
    expect(appBiz.status).toBe(200);

    // Admin audits document access
    const docAudit = await request(app)
      .post(`/api/v1/admin/documents/business/${gstDocId}/audit-access`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(docAudit.status).toBe(200);

    // Post private double-entry revenue (120,000.00 INR)
    const bankAcc = await request(app)
      .post(`${bizBase}/financial-accounts`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank' });
    const revAcc = await request(app)
      .post(`${bizBase}/financial-accounts`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' });

    const revPost = await request(app)
      .post(`${bizBase}/revenues`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Hydraulic cylinder order',
        amount: '120000.00',
        currency: 'INR',
        revenueDate: '2026-06-15T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: bankAcc.body.data.id,
        revenueAccountId: revAcc.body.data.id,
      });
    expect(revPost.status).toBe(201);

    // Publish Public Website & confirm ZERO financial leakage
    await request(app)
      .put(`${bizBase}/website`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        slug: 'coastal-hydraulics-vizag',
        displayName: 'Coastal Hydraulics Pvt Ltd',
        tagline: 'Industrial Hydraulic Cylinders',
        services: [{ name: 'Hydraulic Cylinder Honing' }],
      });
    const pubSite = await request(app)
      .post(`${bizBase}/website/publish`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(pubSite.status).toBe(200);

    const publicSite = await request(app).get('/api/v1/public/businesses/coastal-hydraulics-vizag');
    expect(publicSite.status).toBe(200);
    expect(publicSite.body.data.website.isVerified).toBe(true);
    expect(JSON.stringify(publicSite.body)).not.toContain('120000');

    const sitemap = await request(app).get('/api/v1/public/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.text).toContain('/b/coastal-hydraulics-vizag');

    // Customer submits enquiry -> Owner replies
    const custEnq = await request(app)
      .post('/api/v1/customer/enquiries')
      .set('Authorization', `Bearer ${cust1.token}`)
      .send({
        businessId: bizId,
        enquiryType: 'QUOTE_REQUEST',
        subject: 'Cylinder batch quote',
        message: 'Need 20 hydraulic cylinders in Visakhapatnam.',
      });
    expect(custEnq.status).toBe(201);
    const enqId = custEnq.body.data.enquiry._id as string;

    expect(
      (
        await request(app)
          .get(`/api/v1/customer/enquiries/${enqId}`)
          .set('Authorization', `Bearer ${cust2.token}`)
      ).status,
    ).toBe(403);

    const ownerResp = await request(app)
      .post(`${bizBase}/enquiries/${enqId}/respond`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ body: 'We can supply within 12 days.', status: 'RESPONDED' });
    expect(ownerResp.status).toBe(200);

    // 4. Consolidated Investor Foundation consuming Lasya's Business & Financial Read Services
    await request(app)
      .post('/api/v1/investor/kyc')
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({ pan: 'ABCDE1234F', documentStorageKeys: ['private/kyc/pan.pdf'] });
    const kycOk = await request(app)
      .post(`/api/v1/admin/investors/${investor1.userId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED', reason: 'Manual investor KYC passed' });
    expect(kycOk.status).toBe(200);

    await request(app)
      .patch(`${bizBase}/investor-disclosure`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ profileDiscoverable: true, financialSummaryEnabled: true });

    const invOpps = await request(app)
      .get('/api/v1/investor/opportunities')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(invOpps.status).toBe(200);
    expect(invOpps.body.data.opportunities).toHaveLength(1);

    const invFin = await request(app)
      .get(`/api/v1/investor/opportunities/${bizId}/financial-summary`)
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(invFin.status).toBe(200);
    expect(invFin.body.data.summary.profitAndLoss.totalRevenue).toBe('120000.00');

    // Investor due diligence isolation
    await request(app)
      .post('/api/v1/investor/due-diligence')
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({ businessId: bizId, title: 'Private Memo', content: 'Strong operating margin' });
    const inv2Dd = await request(app)
      .get('/api/v1/investor/due-diligence')
      .set('Authorization', `Bearer ${investor2.token}`);
    expect(inv2Dd.status).toBe(200);
    expect(inv2Dd.body.data.notes).toHaveLength(0);

    // 5. Consolidated Admin Dashboard KPIs match persisted DB records
    const dash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.totalUsers).toBe(6);
    expect(dash.body.data.kpis.registeredBusinesses).toBe(1);
    expect(dash.body.data.kpis.verifiedBusinesses).toBe(1);
    expect(dash.body.data.kpis.openSupportTickets).toBe(1);
  });
});
