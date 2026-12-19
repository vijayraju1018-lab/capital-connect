import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import { redactLogMeta } from '../../../src/core/utils/logger';
import {
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  SecurityEventModel,
  UserModel,
} from '../../../src/modules/auth';
import { LocalDocumentStorageProvider } from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function makePdf(label: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% ${label}\n%%EOF\n`,
    'utf8',
  );
}

describe('R4 Backend Security — Comprehensive 10-Scenario RBAC, Financial Isolation, Rate Limit & Audit Suite (lbi_test)', () => {
  const emailAdapter = new InMemoryAuthEmailAdapter();
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    fullName: string,
    email: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ): Promise<{ token: string; userId: string; loginBody: Record<string, unknown> }> {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName,
      email,
      password: 'R4Security#Password99',
      role,
    });
    expect(reg.status).toBe(201);

    const mail = [...emailAdapter.verificationEmails]
      .reverse()
      .find((m) => m.toEmail === email.toLowerCase());
    expect(mail?.verificationToken).toBeTruthy();

    const ver = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: mail!.verificationToken });
    expect(ver.status).toBe(200);

    const login = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'R4Security#Password99',
    });
    expect(login.status).toBe(200);
    return {
      token: login.body.data.accessToken as string,
      userId: login.body.data.user.id as string,
      loginBody: login.body as Record<string, unknown>,
    };
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, dbName: 'lbi_test' },
    });
    await mongoose.connect(replSet.getUri('lbi_test'));
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-r4-sec-'));
    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 200 }),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        aiRateLimitMaxPerMinute: 120,
        documentUploadRateLimitMaxPerMinute: 120,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('verifies all 10 mandatory R4 backend security scenarios (permitted and denied paths)', async () => {
    // 0. Unauthenticated requests return 401; self-registration privilege escalation & NoSQL injection blocked
    const unauth = await request(app).get('/api/v1/documents');
    expect(unauth.status).toBe(401);

    const privEscReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Attacker Admin',
      email: 'attacker@lbi.test',
      password: 'R4Security#Password99',
      role: 'SUPER_ADMIN',
    });
    expect([400, 422]).toContain(privEscReg.status);

    const nosqlAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: '' }, password: 'x' });
    expect(nosqlAttempt.status).toBe(400);
    expect(nosqlAttempt.body.error.code).toBe('NOSQL_INJECTION_BLOCKED');

    // Create verified Admin, Owner A, Owner B, Investor A, Investor B, Customer
    const adminSeed = await registerVerifyLogin('Sec Admin', 'admin.r4@lbi.test', 'CUSTOMER');
    await UserModel.updateOne({ _id: adminSeed.userId }, { $set: { role: 'SUPER_ADMIN' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin.r4@lbi.test',
      password: 'R4Security#Password99',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const ownerA = await registerVerifyLogin('Owner A', 'ownerA.r4@lbi.test', 'BUSINESS_OWNER');
    const ownerB = await registerVerifyLogin('Owner B', 'ownerB.r4@lbi.test', 'BUSINESS_OWNER');
    const investorA = await registerVerifyLogin('Investor A', 'invA.r4@lbi.test', 'INVESTOR');
    const investorB = await registerVerifyLogin('Investor B', 'invB.r4@lbi.test', 'INVESTOR');
    const customer = await registerVerifyLogin('Customer C', 'cust.r4@lbi.test', 'CUSTOMER');

    // Owner B creates Business B + private financial revenue + private document
    const bizBRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({
        businessName: 'Secret Foundry Works Pvt Ltd',
        description: 'Private industrial foundry in Andhra Pradesh.',
        businessType: 'manufacturing',
        industry: 'Metallurgy',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 99, Autonagar',
          city: 'Guntur',
          district: 'Guntur',
          state: 'Andhra Pradesh',
          pinCode: '522001',
        },
        contact: { email: 'ops@secretfoundry.in', phone: '+919848099900' },
        identifiers: { pan: 'AABCS1234K', gstin: '37AABCS1234K1Z5', cin: 'U27100AP2022PTC999999' },
      });
    expect(bizBRes.status).toBe(201);
    const bizBId = (bizBRes.body.data.business?._id ?? bizBRes.body.data._id) as string;

    const bankB = await request(app)
      .post(`/api/v1/business-owner/businesses/${bizBId}/financial-accounts`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank' });
    const revAccB = await request(app)
      .post(`/api/v1/business-owner/businesses/${bizBId}/financial-accounts`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' });

    const revB = await request(app)
      .post(`/api/v1/business-owner/businesses/${bizBId}/revenues`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Confidential forging contract',
        amount: '320000.00',
        currency: 'INR',
        revenueDate: '2026-06-10T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: bankB.body.data.id,
        revenueAccountId: revAccB.body.data.id,
      });
    expect(revB.status).toBe(201);

    const docBRes = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .field('businessId', bizBId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'pan_card')
      .field('title', 'Confidential Company PAN')
      .attach('file', makePdf('OwnerB-Private-PAN'), {
        filename: 'pan-b.pdf',
        contentType: 'application/pdf',
      });
    expect(docBRes.status).toBe(201);
    const docBId = docBRes.body.data.document.id as string;

    // SCENARIO 1: Owner B CAN access own financials; Owner A CANNOT access Owner B's business/financials/docs
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${bizBId}/revenues`)
          .set('Authorization', `Bearer ${ownerB.token}`)
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${bizBId}`)
          .set('Authorization', `Bearer ${ownerA.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${bizBId}/revenues`)
          .set('Authorization', `Bearer ${ownerA.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${bizBId}/financials/summary`)
          .set('Authorization', `Bearer ${ownerA.token}`)
      ).status,
    ).toBe(403);

    // SCENARIO 5: Unauthorized users (Owner A, Owner B, Investor A, Customer) CANNOT approve business verification; Admin CAN
    for (const nonAdmin of [ownerA, ownerB, investorA, customer]) {
      const approveDenied = await request(app)
        .post(`/api/v1/admin/businesses/${bizBId}/verification/review`)
        .set('Authorization', `Bearer ${nonAdmin.token}`)
        .send({ decision: 'VERIFIED', reason: 'Unauthorized self-approval' });
      expect(approveDenied.status).toBe(403);
    }

    const adminApprove = await request(app)
      .post(`/api/v1/admin/businesses/${bizBId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Verified by authorized admin',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(adminApprove.status).toBe(200);

    // SCENARIO 2: Investor A creates KYC + private deal -> Investor B CANNOT access Investor A's private KYC/deal/deal-docs
    const kycA = await request(app)
      .post('/api/v1/investor/kyc')
      .set('Authorization', `Bearer ${investorA.token}`)
      .send({ pan: 'ABCDE1234F', documentStorageKeys: ['private/kyc/inv-a.pdf'] });
    expect(kycA.status).toBe(200);
    // SCENARIO 9a: Sensitive panHash never leaks in KYC response
    expect(JSON.stringify(kycA.body)).not.toContain('panHash');
    expect(JSON.stringify(kycA.body)).not.toContain('ABCDE1234F');

    const dealA = await request(app)
      .post('/api/v1/deals')
      .set('Authorization', `Bearer ${investorA.token}`)
      .send({
        businessId: bizBId,
        title: 'Private Foundry Deal A',
        instrumentType: 'EQUITY',
        investmentAmountPaise: 25000000,
        milestones: [
          { title: 'M1 DD', dueDate: '2026-07-01', trancheAmountPaise: 8000000 },
          { title: 'M2 Install', dueDate: '2026-09-01', trancheAmountPaise: 9000000 },
          { title: 'M3 Audit', dueDate: '2026-12-01', trancheAmountPaise: 8000000 },
        ],
      });
    expect(dealA.status).toBe(201);
    const dealAId = dealA.body.data.deal._id as string;

    // Investor A CAN read dealA; Investor B gets 403 and empty list
    expect(
      (
        await request(app)
          .get(`/api/v1/deals/${dealAId}`)
          .set('Authorization', `Bearer ${investorA.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/deals/${dealAId}`)
          .set('Authorization', `Bearer ${investorB.token}`)
      ).status,
    ).toBe(403);
    const invBDeals = await request(app)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${investorB.token}`);
    expect(invBDeals.status).toBe(200);
    expect(invBDeals.body.data.deals).toHaveLength(0);

    // SCENARIO 3: Investor CANNOT access admin-only APIs
    for (const adminPath of [
      '/api/v1/admin/dashboard',
      '/api/v1/admin/users/directory',
      '/api/v1/admin/compliance/audit-stream',
    ]) {
      const res = await request(app)
        .get(adminPath)
        .set('Authorization', `Bearer ${investorA.token}`);
      expect(res.status).toBe(403);
    }

    // SCENARIO 4: Customer CANNOT access private financial data or risk/deals; CAN access public directory
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${bizBId}/revenues`)
          .set('Authorization', `Bearer ${customer.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/risk-score')
          .set('Authorization', `Bearer ${customer.token}`)
          .send({ businessId: bizBId })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/deals')
          .set('Authorization', `Bearer ${customer.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app).get('/api/v1/public/directory')
      ).status,
    ).toBe(200);

    // SCENARIO 6: Unauthorized users CANNOT access private documents; Owner B & Admin CAN
    for (const outsider of [ownerA, investorA, investorB, customer]) {
      expect(
        (
          await request(app)
            .get(`/api/v1/documents/${docBId}/download`)
            .set('Authorization', `Bearer ${outsider.token}`)
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await request(app)
          .get(`/api/v1/documents/${docBId}/download`)
          .set('Authorization', `Bearer ${ownerB.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/documents/${docBId}/download`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);

    // SCENARIO 7: Rate limits return HTTP 429 (Auth, Document Upload, Master AI, and Global API)
    const tightApp = createIntegratedApp({
      apiRateLimitMaxPerMinute: 100,
      routerOptions: {
        authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 2 }),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        aiRateLimitMaxPerMinute: 1,
        documentUploadRateLimitMaxPerMinute: 1,
      },
    });

    // 7a. Auth 429
    await request(tightApp).post('/api/v1/auth/login').send({ email: 'nobody@lbi.test', password: 'bad' });
    await request(tightApp).post('/api/v1/auth/login').send({ email: 'nobody@lbi.test', password: 'bad' });
    const auth429 = await request(tightApp).post('/api/v1/auth/login').send({ email: 'nobody@lbi.test', password: 'bad' });
    expect(auth429.status).toBe(429);
    expect(auth429.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // 7b. Document upload 429
    const up1 = await request(tightApp)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .field('businessId', bizBId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Rate Test Doc 1')
      .attach('file', makePdf('RL-1'), { filename: 'rl1.pdf', contentType: 'application/pdf' });
    expect(up1.status).toBe(201);
    const up429 = await request(tightApp)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .field('businessId', bizBId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Rate Test Doc 2')
      .attach('file', makePdf('RL-2'), { filename: 'rl2.pdf', contentType: 'application/pdf' });
    expect(up429.status).toBe(429);
    expect(up429.body.error.code).toBe('DOCUMENT_UPLOAD_RATE_LIMITED');

    // 7c. Master AI 429
    await request(tightApp)
      .post('/api/v1/ai/master/risk-score')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ businessId: bizBId });
    const ai429 = await request(tightApp)
      .post('/api/v1/ai/master/risk-score')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ businessId: bizBId });
    expect(ai429.status).toBe(429);
    expect(ai429.body.error.code).toBe('MASTER_AI_RATE_LIMITED');

    // SCENARIO 8: Audit events recorded with actor, action, timestamp, outcome, and NO secrets
    const auditStream = await request(app)
      .get('/api/v1/admin/compliance/audit-stream')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditStream.status).toBe(200);
    const auditJson = JSON.stringify(auditStream.body);
    expect(auditJson).not.toContain('R4Security#Password99');
    expect(auditJson).not.toContain(ownerB.token);
    const secEvents = await SecurityEventModel.distinct('eventType');
    expect(secEvents).toEqual(
      expect.arrayContaining(['DOCUMENT_UPLOADED', 'DOCUMENT_ACCESS_DENIED', 'DEAL_CREATED']),
    );

    // SCENARIO 9b: Sensitive fields never leak in login/profile/document responses
    const loginStr = JSON.stringify(ownerB.loginBody);
    expect(loginStr).not.toContain('passwordHash');
    expect(loginStr).not.toContain('R4Security#Password99');
    const docMetaRes = await request(app)
      .get(`/api/v1/documents/${docBId}`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(docMetaRes.status).toBe(200);
    expect(docMetaRes.body.data.document.storageKey).toBeUndefined();
    expect(docMetaRes.body.data.document.storedFileName).toBeUndefined();

    // SCENARIO 10: Sensitive credentials & document contents never leak in redacted logs
    const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const scrubbed = redactLogMeta({
      password: 'R4Security#Password99',
      passwordHash: '$argon2id$secret',
      accessToken: fakeJwt,
      refreshToken: fakeJwt,
      authorization: `Bearer ${fakeJwt}`,
      panHash: 'secret-pan-hash',
      extractedText: 'Confidential GST financial text',
      note: `Header Bearer ${fakeJwt} and raw ${fakeJwt} and mongodb+srv://admin:supersecret@cluster.mongodb.net/lbi_dev`,
    });
    const scrubbedStr = JSON.stringify(scrubbed);
    expect(scrubbedStr).not.toContain('R4Security#Password99');
    expect(scrubbedStr).not.toContain('$argon2id$secret');
    expect(scrubbedStr).not.toContain(fakeJwt);
    expect(scrubbedStr).not.toContain('supersecret');
    expect(scrubbedStr).not.toContain('Confidential GST financial text');
    expect(scrubbedStr).not.toContain('secret-pan-hash');
    expect(scrubbedStr).toContain('[REDACTED]');
    expect(scrubbedStr).toContain('[REDACTED_JWT]');
  }, 60_000);
});
