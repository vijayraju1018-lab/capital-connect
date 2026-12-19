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

describe('Post-Merge Admin Governance Portal — Full Real-DB Verification (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function seedUserAndLogin(
    email: string,
    fullName: string,
    role: 'SUPER_ADMIN' | 'ADMIN' | 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'StrongGovernance#2026!';
    const user = await UserModel.create({
      email,
      fullName,
      passwordHash: await hashPassword(password),
      role,
      status: 'ACTIVE',
      emailVerified: true,
    });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    return {
      userId: user._id.toString(),
      token: login.body.data.accessToken as string,
      sessionId: login.body.data.sessionId as string,
    };
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-admin-gov-'));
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

  it('executes complete Admin Portal governance workflows with strict RBAC, integer-paise BI analytics, and immutable audit logs', async () => {
    const superAdmin = await seedUserAndLogin('sa@lbi.test', 'Super Admin', 'SUPER_ADMIN');
    const regularAdmin = await seedUserAndLogin('admin@lbi.test', 'Regular Admin', 'ADMIN');
    const owner = await seedUserAndLogin('owner@lbi.test', 'Kiran Machinery', 'BUSINESS_OWNER');
    const investor = await seedUserAndLogin('investor@lbi.test', 'Priya Investor', 'INVESTOR');

    // 1. Auth compatibility: resend-verification & currentSessionId in /sessions
    const unverifiedReg = await request(app).post('/api/v1/auth/register').send({
      email: 'pending.user@lbi.test',
      fullName: 'Pending Customer',
      password: 'StrongGovernance#2026!',
      role: 'CUSTOMER',
    });
    expect(unverifiedReg.status).toBe(201);
    const resend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'pending.user@lbi.test' });
    expect(resend.status).toBe(200);
    expect(emailAdapter.verificationEmails.length).toBeGreaterThanOrEqual(2);

    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.currentSessionId).toBe(owner.sessionId);

    // 2. RBAC boundary enforcement: non-admin blocked; ADMIN cannot suspend SUPER_ADMIN
    expect(
      (await request(app).get('/api/v1/admin/dashboard').set('Authorization', `Bearer ${owner.token}`))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/users/${superAdmin.userId}/suspend`)
          .set('Authorization', `Bearer ${regularAdmin.token}`)
          .send({ reason: 'Unauthorized attempt to suspend super admin' })
      ).status,
    ).toBe(403);

    // 3. User Directory, RBAC Matrix, Session Revocation, Suspend & Reactivate
    const matrix = await request(app)
      .get('/api/v1/admin/rbac/matrix')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(matrix.status).toBe(200);
    expect(matrix.body.data.roles).toContain('SUPER_ADMIN');

    const userDir = await request(app)
      .get('/api/v1/admin/users/directory?q=kiran')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(userDir.status).toBe(200);
    expect(userDir.body.data.users).toHaveLength(1);

    const revokeRes = await request(app)
      .post(`/api/v1/admin/users/${investor.userId}/sessions/revoke`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ reason: 'Routine security credential rotation check' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.revokedSessions).toBe(1);

    // Revoked investor token must immediately fail
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${investor.token}`)).status,
    ).toBe(401);

    // 4. Business creation, Document upload, Admin Business & Document Verification, Suspend & Reactivate
    await request(app)
      .put('/api/v1/business-owner/profile')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        fullName: 'Kiran Machinery',
        contact: { primaryEmail: 'owner@lbi.test', primaryPhone: '+919848055566' },
        address: {
          line1: 'Plot 22, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
      });

    const bizCreate = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        businessName: 'Krishna Precision Gears Pvt Ltd',
        description: 'Industrial helical and bevel gear manufacturing plant',
        businessType: 'manufacturing',
        industry: 'Precision CNC Machining',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 22, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
        contact: { email: 'ops@krishnagears.in', phone: '+919848055566' },
        identifiers: { pan: 'AABCK1234D', cin: 'U29100AP2024PTC112233', gstin: '37AABCK1234D1Z5' },
      });
    expect(bizCreate.status).toBe(201);
    const bizId = bizCreate.body.data.business._id as string;
    const bizBase = `/api/v1/business-owner/businesses/${bizId}`;

    const docUpload = await request(app)
      .post(`${bizBase}/documents`)
      .set('Authorization', `Bearer ${owner.token}`)
      .field('documentType', 'gst_certificate')
      .field('title', 'GST Certificate')
      .attach('file', VALID_PDF_BUFFER, { filename: 'gst.pdf', contentType: 'application/pdf' });
    expect(docUpload.status).toBe(201);
    const docId = docUpload.body.data.id as string;

    // Opportunity cannot be published before business verification
    const oppCreate = await request(app)
      .post('/api/v1/admin/opportunities')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        businessId: bizId,
        title: 'CNC Gear Grinding Expansion',
        summary: 'Expand helical gear production capacity in Vijayawada Autonagar.',
        targetAmountPaise: 50000000,
        fundingPurpose: 'Purchase 5-axis CNC gear grinding machine',
        businessStage: 'GROWTH',
      });
    expect(oppCreate.status).toBe(201);
    const oppId = oppCreate.body.data.opportunity._id as string;

    const blockedPublish = await request(app)
      .post(`/api/v1/admin/opportunities/${oppId}/review`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ decision: 'PUBLISHED', reason: 'Attempt publish before verification' });
    expect(blockedPublish.status).toBe(409);

    // Admin lists businesses & verifies business via Admin Portal endpoint
    const bizList = await request(app)
      .get('/api/v1/admin/businesses?q=Krishna')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(bizList.status).toBe(200);
    expect(bizList.body.data.businesses).toHaveLength(1);

    const bizApprove = await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        decision: 'VERIFIED',
        reason: 'All corporate filings and premises verified manually',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(bizApprove.status).toBe(200);
    expect(bizApprove.body.data.verificationStatus).toBe('VERIFIED');

    // Now opportunity publication succeeds
    const allowPublish = await request(app)
      .post(`/api/v1/admin/opportunities/${oppId}/review`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ decision: 'PUBLISHED', reason: 'Underlying business verified and disclosure eligible' });
    expect(allowPublish.status).toBe(200);
    expect(allowPublish.body.data.opportunity.publicationStatus).toBe('PUBLISHED');

    // Admin Document list, review, and audited download
    const docList = await request(app)
      .get('/api/v1/admin/documents')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(docList.status).toBe(200);
    expect(docList.body.data.businessDocuments).toHaveLength(1);

    const docApprove = await request(app)
      .post(`/api/v1/admin/documents/business/${docId}/review`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ status: 'APPROVED', comment: 'GST document verified legible and consistent' });
    expect(docApprove.status).toBe(200);
    expect(docApprove.body.data.status).toBe('APPROVED');

    const docDl = await request(app)
      .get(`/api/v1/admin/documents/business/${docId}/download`)
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(docDl.status).toBe(200);
    expect(docDl.body.data.auditLogged).toBe(true);

    // Business Suspend & Reactivate
    const bizSuspend = await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ reason: 'Temporary governance hold for inspection' });
    expect(bizSuspend.status).toBe(200);
    expect(bizSuspend.body.data.status).toBe('SUSPENDED');

    const bizReactivate = await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/reactivate`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ reason: 'Inspection cleared and business restored' });
    expect(bizReactivate.status).toBe(200);
    expect(bizReactivate.body.data.status).toBe('ACTIVE');

    // 5. Investor Directory, KYC Review & Compliance Flag
    const invDir = await request(app)
      .get('/api/v1/admin/investors')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(invDir.status).toBe(200);
    expect(invDir.body.data.investors).toHaveLength(1);

    const invFlag = await request(app)
      .post(`/api/v1/admin/investors/${investor.userId}/compliance-flags`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        flagType: 'ADDRESS_MISMATCH',
        severity: 'MEDIUM',
        note: 'Request fresh address confirmation during KYC review',
      });
    expect(invFlag.status).toBe(201);
    expect(invFlag.body.data.complianceFlagCount).toBe(1);

    // 6. Post real double-entry revenue (120,000.00 INR = 12,000,000 paise) & verify Platform BI Analytics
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
        description: 'Helical gear export batch',
        amount: '120000.00',
        currency: 'INR',
        revenueDate: '2026-07-10T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: bankAcc.body.data.id,
        revenueAccountId: revAcc.body.data.id,
      });
    expect(revPost.status).toBe(201);

    const analytics = await request(app)
      .get('/api/v1/admin/analytics')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.businessPerformanceDistribution.businessesWithFinancials).toBe(1);
    expect(analytics.body.data.businessPerformanceDistribution.totalRecordedRevenuePaise).toBe(12000000);
    expect(analytics.body.data.industryDistribution[0].category).toBe('Precision CNC Machining');

    // 7. Compliance Case lifecycle + Immutable Audit Stream
    const ccCreate = await request(app)
      .post('/api/v1/admin/compliance/cases')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        caseType: 'DOCUMENT_ANOMALY',
        severity: 'HIGH',
        businessId: bizId,
        title: 'Verify GST state code prefix',
        description: 'Confirm prefix 37 matches Andhra Pradesh premises address.',
      });
    expect(ccCreate.status).toBe(201);
    const caseId = ccCreate.body.data.complianceCase._id as string;

    const ccPatch = await request(app)
      .patch(`/api/v1/admin/compliance/cases/${caseId}`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ status: 'RESOLVED', note: 'Prefix 37 confirmed valid for Andhra Pradesh.' });
    expect(ccPatch.status).toBe(200);
    expect(ccPatch.body.data.complianceCase.status).toBe('RESOLVED');

    const auditStream = await request(app)
      .get('/api/v1/admin/compliance/audit-stream')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(auditStream.status).toBe(200);
    expect(auditStream.body.data.adminActions.length).toBeGreaterThanOrEqual(7);
    expect(auditStream.body.data.documentAccesses.length).toBeGreaterThanOrEqual(2);

    // 8. Admin AI Analyst (Advisory-only deterministic fallback when API keys absent)
    const aiRes = await request(app)
      .post('/api/v1/admin/ai-analyst')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ mode: 'PLATFORM_SUMMARY' });
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.data.advisoryOnly).toBe(true);
    expect(aiRes.body.data.autonomousActionsPermitted).toBe(false);
    expect(aiRes.body.data.deterministicFindings.length).toBeGreaterThanOrEqual(4);

    // 9. Platform Config Read & Update (Zero secrets exposed)
    const cfgPatch = await request(app)
      .patch('/api/v1/admin/config')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        announcement: {
          title: 'Q3 Verification Schedule',
          message: 'Manual governance verification runs Mon-Sat IST.',
          audience: 'ALL',
          active: true,
        },
        reason: 'Published platform operational notice',
      });
    expect(cfgPatch.status).toBe(200);
    expect(cfgPatch.body.data.config.announcements).toHaveLength(1);
    expect(JSON.stringify(cfgPatch.body)).not.toContain('JWT_');
    expect(JSON.stringify(cfgPatch.body)).not.toContain('MONGODB_URI');

    // 10. Full Admin Dashboard payload matches Frontend AdminDashboardData contract
    const dash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.totalUsers).toBe(5);
    expect(dash.body.data.kpis.verifiedBusinesses).toBe(1);
    expect(dash.body.data.kpis.activeOpportunities).toBe(1);
    expect(Array.isArray(dash.body.data.platformGrowthMonthly)).toBe(true);
    expect(dash.body.data.recentActivity.length).toBeGreaterThanOrEqual(5);
  });
});
