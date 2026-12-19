import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../src/app';
import {
  InMemoryAuthEmailAdapter,
  UserModel,
} from '../../src/modules/auth';
import { LocalDocumentStorageProvider } from '../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function makePdfBuffer(label: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% ${label}\n%%EOF\n`,
    'utf8',
  );
}

describe('HackWithAditya Phase 2 — Full 17-Point End-to-End Acceptance Suite (lbi_test)', () => {
  const emailAdapter = new InMemoryAuthEmailAdapter();
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    fullName: string,
    email: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ): Promise<{ token: string; userId: string }> {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName,
      email,
      password: 'SecurePhase2#Password99',
      role,
    });
    expect(reg.status).toBe(201);

    const mail = [...emailAdapter.verificationEmails]
      .reverse()
      .find((m) => m.toEmail === email.toLowerCase());
    expect(mail?.verificationToken).toBeTruthy();

    const verify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: mail!.verificationToken });
    expect(verify.status).toBe(200);

    const login = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'SecurePhase2#Password99',
    });
    expect(login.status).toBe(200);
    return {
      token: login.body.data.accessToken as string,
      userId: login.body.data.user.id as string,
    };
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, dbName: 'lbi_test' },
    });
    await mongoose.connect(replSet.getUri('lbi_test'));
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase2-docs-'));
    app = createIntegratedApp({
      routerOptions: {
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        aiRateLimitMaxPerMinute: 120,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('verifies all 17 HackWithAditya Phase 2 acceptance targets end-to-end', async () => {
    // Seed verified Admin user in lbi_test
    const adminAuth = await registerVerifyLogin('LBI Admin', 'admin.phase2@lbi.test', 'CUSTOMER');
    await UserModel.updateOne({ _id: adminAuth.userId }, { $set: { role: 'SUPER_ADMIN' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin.phase2@lbi.test',
      password: 'SecurePhase2#Password99',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const owner = await registerVerifyLogin('Ramesh Industrial', 'owner.phase2@lbi.test', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('Anita Capital', 'investor.phase2@lbi.test', 'INVESTOR');
    const otherInvestor = await registerVerifyLogin('Other Investor', 'other.inv@lbi.test', 'INVESTOR');
    const customer = await registerVerifyLogin('Local Customer', 'customer.phase2@lbi.test', 'CUSTOMER');

    // (1 & 17) Business Registration — NO business verification-token field returned or required
    const ownerProfile = await request(app)
      .put('/api/v1/business-owner/profile')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        fullName: 'Ramesh Industrial',
        contact: { primaryEmail: 'owner.phase2@lbi.test', primaryPhone: '+919848011223' },
        address: {
          line1: 'Plot 14, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
      });
    expect([200, 201]).toContain(ownerProfile.status);

    const bizCreate = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        businessName: 'Krishna Precision Gears Pvt Ltd',
        description: 'Industrial CNC machining and hydraulic valve manufacturing unit in Vijayawada.',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 14, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
        contact: { email: 'ops@krishnagears.in', phone: '+919848011223' },
        identifiers: {
          gstin: '37AABCK1234M1Z5',
          pan: 'AABCK1234M',
          cin: 'U28110AP2020PTC112233',
        },
      });
    expect(bizCreate.status).toBe(201);
    const bizObj = bizCreate.body.data.business ?? bizCreate.body.data;
    const businessId = (bizObj._id ?? bizObj.id) as string;
    expect(bizObj.verificationToken).toBeUndefined();
    expect(bizObj.businessVerificationToken).toBeUndefined();

    // (2 & 12) Document Submission + Business Document Version History (v1 -> v2)
    const uploadRequiredDoc = async (documentType: string, title: string, contentLabel: string) => {
      const res = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
        .set('Authorization', `Bearer ${owner.token}`)
        .field('documentType', documentType)
        .field('title', title)
        .attach('file', makePdfBuffer(contentLabel), {
          filename: `${documentType}.pdf`,
          contentType: 'application/pdf',
        });
      expect(res.status).toBe(201);
      return res.body.data;
    };

    const regV1 = await uploadRequiredDoc('business_registration_certificate', 'Incorporation Cert v1', 'reg-v1');
    expect(regV1.version).toBe(1);
    const regV2 = await uploadRequiredDoc('business_registration_certificate', 'Incorporation Cert v2 Updated', 'reg-v2');
    expect(regV2.version).toBe(2);
    await uploadRequiredDoc('pan_card', 'Company PAN', 'pan-v1');
    await uploadRequiredDoc('owner_identity_proof', 'Director Aadhaar', 'id-v1');
    await uploadRequiredDoc('address_proof', 'Factory Electricity Bill', 'addr-v1');
    const gstDoc = await uploadRequiredDoc('gst_certificate', 'GST Registration', 'gst-v1');

    const bizDocVersions = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}/documents/versions?documentType=business_registration_certificate`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(bizDocVersions.status).toBe(200);
    expect(bizDocVersions.body.data.totalVersions).toBe(2);
    expect(bizDocVersions.body.data.versions[0].version).toBe(2);
    expect(bizDocVersions.body.data.versions[0].isLatest).toBe(true);
    expect(bizDocVersions.body.data.versions[1].version).toBe(1);
    expect(bizDocVersions.body.data.versions[1].isLatest).toBe(false);

    // (3) Admin Verifies Business & Document -> Verified Status/Badge
    const adminApprove = await request(app)
      .post(`/api/v1/admin/businesses/${businessId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Statutory filings and documents reviewed and verified',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(adminApprove.status).toBe(200);

    await request(app)
      .post(`/api/v1/admin/documents/business/${gstDoc.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED', comment: 'GST verified and investor disclosable' });

    const disclose = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/investor-disclosure`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ profileDiscoverable: true, financialSummaryEnabled: true });
    expect(disclose.status).toBe(200);

    // Seed real double-entry financial records for R2 risk engine
    const bankAcc = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/financial-accounts`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank' });
    const revAcc = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/financial-accounts`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' });

    const revRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/revenues`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Hydraulic valve batch sales',
        amount: '250000.00',
        currency: 'INR',
        revenueDate: '2026-05-15T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: bankAcc.body.data.id,
        revenueAccountId: revAcc.body.data.id,
      });
    expect(revRes.status).toBe(201);

    // (4) Investor Business Discovery
    const discover = await request(app)
      .get('/api/v1/investor/opportunities?search=Krishna')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(discover.status).toBe(200);
    const discoveredList = discover.body.data.opportunities ?? [];
    expect(
      discoveredList.some((b: { id?: string; _id?: string; businessId?: string }) =>
        (b.id ?? b._id ?? b.businessId) === businessId,
      ),
    ).toBe(true);

    // (5) R2 Explainable Business Risk Score (0-100, Top 3 Reasons, Metrics, Red Flags, Mitigations)
    const riskScore = await request(app)
      .post('/api/v1/ai/master/risk-score')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({ businessId });
    expect(riskScore.status).toBe(200);
    expect(riskScore.body.data.score).toBeGreaterThanOrEqual(0);
    expect(riskScore.body.data.score).toBeLessThanOrEqual(100);
    expect(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']).toContain(riskScore.body.data.riskCategory);
    expect(riskScore.body.data.topThreeReasons.length).toBeGreaterThanOrEqual(3);
    expect(riskScore.body.data.methodology.modelVersion).toBe('2.0.0-deterministic-explainable');
    expect(Array.isArray(riskScore.body.data.detectedRedFlags)).toBe(true);
    expect(Array.isArray(riskScore.body.data.mitigationRecommendations)).toBe(true);

    // (6) R2 100-Business Synthetic Validation Metrics (Actual ROC-AUC, Precision, Recall, Confusion Matrix)
    const validation = await request(app)
      .get('/api/v1/ai/master/risk-validation')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(validation.status).toBe(200);
    const val = validation.body.data;
    console.info(
      '[R2-VALIDATION-METRICS]',
      JSON.stringify({
        sampleSize: val.sampleSize,
        rocAuc: val.rocAuc,
        meetsRocAucTarget: val.meetsRocAucTarget,
        precision: val.precision,
        recall: val.recall,
        f1Score: val.f1Score,
        accuracy: val.accuracy,
        confusionMatrix: val.confusionMatrix,
      }),
    );
    expect(val.syntheticOnly).toBe(true);
    expect(val.databaseModified).toBe(false);
    expect(val.sampleSize).toBe(100);
    expect(val.confusionMatrix.tp + val.confusionMatrix.fp + val.confusionMatrix.tn + val.confusionMatrix.fn).toBe(100);
    expect(val.rocAuc).toBeGreaterThanOrEqual(0.75);
    expect(val.meetsRocAucTarget).toBe(true);
    expect(val.precision).toBeGreaterThan(0);
    expect(val.recall).toBeGreaterThan(0);

    // (7) Investor-Business Communication (EOI + Two-Way Messaging)
    const eoi = await request(app)
      .post('/api/v1/investor/interests')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        businessId,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: 50000000,
        note: 'Interested in funding CNC expansion tranche.',
      });
    expect(eoi.status).toBe(201);
    const interestId = eoi.body.data.interest._id as string;

    const ownerAccept = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/investor-interests/${interestId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        status: 'ACCEPTED',
        ownerResponseNote: 'Accepted! Ready to proceed to structured deal and term sheet.',
      });
    expect(ownerAccept.status).toBe(200);

    const invMsg = await request(app)
      .post(`/api/v1/investor/interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${investor.token}`)
      .send({ body: 'Could you share your Q1 order book breakdown?' });
    expect(invMsg.status).toBe(201);

    const ownerReply = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/investor-interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ body: 'Yes, uploaded in deal room and ready for term sheet.' });
    expect(ownerReply.status).toBe(201);

    // (8 & 10) Deal Creation — rejects < 3 milestones, succeeds with 3 dated milestones
    const invalidDeal = await request(app)
      .post('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        businessId,
        title: 'CNC Expansion Tranche',
        instrumentType: 'EQUITY',
        investmentAmountPaise: 50000000,
        milestones: [
          { title: 'Only one milestone', dueDate: '2026-07-01', trancheAmountPaise: 50000000 },
        ],
      });
    expect(invalidDeal.status).toBe(400);

    const dealCreate = await request(app)
      .post('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        businessId,
        interestId,
        title: 'Krishna Precision Gears — Series Seed Equipment Tranche',
        instrumentType: 'EQUITY',
        investmentAmountPaise: 50000000,
        preMoneyValuationPaise: 450000000,
        equityPercentage: 10,
        milestones: [
          { title: 'Legal & Statutory Due Diligence Sign-off', dueDate: '2026-06-30', trancheAmountPaise: 15000000 },
          { title: '5-Axis CNC Machine Delivery & Installation', dueDate: '2026-08-31', trancheAmountPaise: 20000000 },
          { title: 'Q3 Commercial Production & Revenue Audit', dueDate: '2026-11-30', trancheAmountPaise: 15000000 },
        ],
      });
    expect(dealCreate.status).toBe(201);
    const dealId = dealCreate.body.data.deal._id as string;
    const firstMilestoneId = dealCreate.body.data.deal.milestones[0].milestoneId as string;
    expect(dealCreate.body.data.deal.milestones).toHaveLength(3);

    // (9) Term-Sheet Generation (v1 + real %PDF-1.4 download with SHA-256)
    const tsGen = await request(app)
      .post(`/api/v1/deals/${dealId}/term-sheet`)
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        governingLaw: 'Laws of India (Jurisdiction: Vijayawada, Andhra Pradesh)',
      });
    expect(tsGen.status).toBe(201);
    expect(tsGen.body.data.termSheet.version).toBe(1);
    expect(tsGen.body.data.termSheet.sha256Checksum).toHaveLength(64);

    const tsPdf = await request(app)
      .get(`/api/v1/deals/${dealId}/term-sheet/pdf`)
      .set('Authorization', `Bearer ${owner.token}`)
      .buffer(true);
    expect(tsPdf.status).toBe(200);
    expect(tsPdf.headers['content-type']).toContain('application/pdf');
    expect(tsPdf.headers['x-lbi-termsheet-sha256']).toHaveLength(64);
    expect(tsPdf.body.toString('utf8', 0, 8)).toBe('%PDF-1.4');

    // (11) Milestone Update & Persisted Counterparty Notification
    const msUpdate = await request(app)
      .patch(`/api/v1/deals/${dealId}/milestones/${firstMilestoneId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        status: 'COMPLETED',
        evidenceNote: 'GST, CIN, and statutory diligence packet signed off by CA.',
      });
    expect(msUpdate.status).toBe(200);
    expect(msUpdate.body.data.milestone.status).toBe('COMPLETED');
    expect(msUpdate.body.data.milestone.history.length).toBe(2);

    const invNotifs = await request(app)
      .get('/api/v1/deals/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(invNotifs.status).toBe(200);
    expect(
      invNotifs.body.data.notifications.some(
        (n: { eventType: string }) => n.eventType === 'MILESTONE_UPDATED',
      ),
    ).toBe(true);

    // (12) Deal Document Version History (v1 -> v2)
    const docV1 = await request(app)
      .post(`/api/v1/deals/${dealId}/documents`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        documentKey: 'sha_draft',
        documentType: 'SHA',
        title: 'Shareholders Agreement Draft',
        fileName: 'sha-v1.pdf',
        contentText: 'SHA Draft v1 clauses',
        changeSummary: 'Initial draft uploaded by business owner',
      });
    expect(docV1.status).toBe(201);
    expect(docV1.body.data.document.version).toBe(1);

    const docV2 = await request(app)
      .post(`/api/v1/deals/${dealId}/documents`)
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        documentKey: 'sha_draft',
        documentType: 'SHA',
        title: 'Shareholders Agreement Draft',
        fileName: 'sha-v2.pdf',
        contentText: 'SHA Draft v2 with milestone governance clauses',
        changeSummary: 'Added milestone tranche release conditions',
      });
    expect(docV2.status).toBe(201);
    expect(docV2.body.data.document.version).toBe(2);

    const dealDocHistory = await request(app)
      .get(`/api/v1/deals/${dealId}/documents/versions?documentKey=sha_draft`)
      .set('Authorization', `Bearer ${investor.token}`);
    expect(dealDocHistory.status).toBe(200);
    expect(dealDocHistory.body.data.totalVersions).toBe(2);
    expect(dealDocHistory.body.data.versions[0].version).toBe(2);
    expect(dealDocHistory.body.data.versions[0].isLatest).toBe(true);
    expect(dealDocHistory.body.data.versions[1].version).toBe(1);
    expect(dealDocHistory.body.data.versions[1].isLatest).toBe(false);

    // (13) RBAC & HTTP 403 Enforcement
    const custDealForbidden = await request(app)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(custDealForbidden.status).toBe(403);

    const custRiskForbidden = await request(app)
      .post('/api/v1/ai/master/risk-score')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ businessId });
    expect(custRiskForbidden.status).toBe(403);

    const thirdPartyDealForbidden = await request(app)
      .get(`/api/v1/deals/${dealId}`)
      .set('Authorization', `Bearer ${otherInvestor.token}`);
    expect(thirdPartyDealForbidden.status).toBe(403);

    const nonAdminAuditForbidden = await request(app)
      .get('/api/v1/admin/compliance/audit-stream')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(nonAdminAuditForbidden.status).toBe(403);

    // (14) Rate Limiting & HTTP 429 Enforcement
    const rateLimitedApp = createIntegratedApp({
      apiRateLimitMaxPerMinute: 2,
      routerOptions: { authEmailAdapter: emailAdapter },
    });
    const r1 = await request(rateLimitedApp)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`);
    const r2 = await request(rateLimitedApp)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`);
    const r3 = await request(rateLimitedApp)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('API_RATE_LIMIT_EXCEEDED');

    // (15) Admin Audit Logs
    const auditLogs = await request(app)
      .get('/api/v1/admin/compliance/audit-stream')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditLogs.status).toBe(200);
    const adminActions = auditLogs.body.data.adminActions ?? [];
    expect(adminActions.some((a: { action: string }) => a.action === 'DEAL_CREATED')).toBe(true);
    expect(adminActions.some((a: { action: string }) => a.action === 'TERM_SHEET_GENERATED')).toBe(true);
    expect(adminActions.some((a: { action: string }) => a.action === 'DEAL_MILESTONE_UPDATED')).toBe(true);

    // (16) Functional Role-Aware Master AI Agent (Persistent Conversation)
    const conv = await request(app)
      .post('/api/v1/ai/master/conversations')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ portalType: 'BUSINESS_OWNER', businessId });
    expect(conv.status).toBe(201);
    const convId = conv.body.data.conversation.conversationId as string;

    const aiTurn = await request(app)
      .post(`/api/v1/ai/master/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ query: 'Analyze my business performance and risk signals' });
    expect(aiTurn.status).toBe(200);
    expect(aiTurn.body.data.assistantMessageId).toBeTruthy();
    expect(aiTurn.body.data.response.answer.length).toBeGreaterThan(20);

    // Verify clean DB isolation (never touched lbi_dev)
    expect(mongoose.connection.db?.databaseName).toBe('lbi_test');
  }, 60_000);
});
