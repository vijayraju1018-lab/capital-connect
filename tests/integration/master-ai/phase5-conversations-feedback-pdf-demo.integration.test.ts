import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import {
  hashPassword,
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  UserModel,
} from '../../../src/modules/auth';
import {
  AiProviderContract,
  BusinessModel,
  LocalDocumentStorageProvider,
} from '../../../src/modules/business-owner';
import { MasterAiProviderService } from '../../../src/modules/master-ai';
import {
  assertDemoSeedDatabaseAllowed,
  seedDeccanIndustrialDemo,
} from '../../../src/scripts/seed-demo-deccan';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

class OutageAiProvider implements AiProviderContract {
  public readonly providerName = 'openai' as const;
  public readonly modelName = 'gpt-4o-mini';
  isConfigured(): boolean {
    return true;
  }
  async generateCompletion(): Promise<never> {
    throw Object.assign(new Error('Simulated provider timeout'), {
      statusCode: 503,
      code: 'AI_PROVIDER_TIMEOUT',
    });
  }
}

describe('Phase 5 Master AI — Persistent Multi-Turn Conversations, Feedback, PDF Export & Deccan Seeder (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'Phase5Secure#2026!';
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, fullName, password, role });
    expect(reg.status).toBe(201);
    const mail = emailAdapter.verificationEmails.find((e) => e.toEmail === email.toLowerCase());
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
    const password = 'Phase5Admin#2026!';
    await UserModel.create({
      email,
      fullName: 'Phase 5 Super Admin',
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase5-ai-'));
    emailAdapter = new InMemoryAuthEmailAdapter();

    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig(),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        masterAiProviderService: new MasterAiProviderService({
          primary: new OutageAiProvider(),
          secondary: null,
          timeoutMs: 500,
          maxRetries: 0,
        }),
      },
    });
  }, 60000);

  beforeEach(async () => {
    emailAdapter.verificationEmails.length = 0;
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('enforces lbi_demo seeder guard, verifies idempotency, multi-turn 4-portal conversations, cross-user isolation, feedback, and authorized PDF exports', async () => {
    // 1. Strict lbi_demo guard refuses lbi_dev and lbi_prod
    expect(() => assertDemoSeedDatabaseAllowed('lbi_dev')).toThrow(/REFUSED TO SEED/i);
    expect(() => assertDemoSeedDatabaseAllowed('lbi_prod')).toThrow(/REFUSED TO SEED/i);
    expect(() => assertDemoSeedDatabaseAllowed('lbi_test')).toThrow(/REFUSED TO SEED/i);
    expect(() => assertDemoSeedDatabaseAllowed('lbi_demo')).not.toThrow();

    // 2. Run Deccan Industrial Engineering (Hyderabad, 12 months) seeder twice -> verify idempotency
    const seed1 = await seedDeccanIndustrialDemo({ allowIsolatedTestDb: true });
    expect(seed1.createdCounts.revenues).toBe(12);
    expect(seed1.createdCounts.expenses).toBe(12);
    expect(seed1.createdCounts.projects).toBe(3);
    expect(seed1.createdCounts.workOrders).toBe(3);
    expect(seed1.createdCounts.purchaseOrders).toBe(4);
    expect(seed1.createdCounts.inventoryItems).toBe(2);
    expect(seed1.createdCounts.documents).toBe(2);
    expect(seed1.createdCounts.websites).toBe(1);
    expect(seed1.createdCounts.watchlists).toBe(1);

    const seed2 = await seedDeccanIndustrialDemo({ allowIsolatedTestDb: true });
    expect(seed2.businessId).toBe(seed1.businessId);
    expect(seed2.createdCounts.revenues).toBe(0);
    expect(seed2.createdCounts.expenses).toBe(0);
    expect(seed2.createdCounts.projects).toBe(0);
    expect(seed2.createdCounts.purchaseOrders).toBe(0);

    // Login as seeded Demo Owner & Demo Investor, plus create an independent Owner B, Customer, Admin, and Peer Business
    const demoOwnerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'demo.owner@deccan-industrial.lbi.demo',
      password: 'DeccanDemoOwner#2026!',
    });
    expect(demoOwnerLogin.status).toBe(200);
    const ownerToken = demoOwnerLogin.body.data.accessToken as string;

    const demoInvLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'demo.investor@deccan-industrial.lbi.demo',
      password: 'DeccanDemoInvestor#2026!',
    });
    expect(demoInvLogin.status).toBe(200);
    const investorToken = demoInvLogin.body.data.accessToken as string;

    const ownerB = await registerVerifyLogin('ownerb.p5@lbi.test', 'Owner B', 'BUSINESS_OWNER');
    const customer = await registerVerifyLogin('customer.p5@lbi.test', 'Customer P5', 'CUSTOMER');
    const adminToken = await seedAdminLogin('admin.p5@lbi.test');

    const peerBiz = await BusinessModel.create({
      ownerId: ownerB.userId,
      businessName: 'Krishna CNC Components Pvt Ltd',
      description: 'Approved peer business for multi-turn investor comparison.',
      businessType: 'manufacturing',
      industry: 'Mechanical Engineering',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      address: {
        line1: 'Plot 9, Autonagar',
        city: 'Vijayawada',
        district: 'NTR',
        state: 'Andhra Pradesh',
        pinCode: '520007',
      },
      contact: { email: 'ops@krishna.test', phone: '+919848007766' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: { profileDiscoverable: true, financialSummaryEnabled: true },
    });

    const deccanId = seed1.businessId;
    const peerId = peerBiz._id.toString();

    // 3. Business Owner Multi-Turn Conversation Lifecycle
    const convCreate = await request(app)
      .post('/api/v1/ai/master/conversations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ businessId: deccanId, financialYear: 'FY2025-26' });
    expect(convCreate.status).toBe(201);
    const ownerConvId = convCreate.body.data.conversation.conversationId as string;

    // Turn 1
    const turn1 = await request(app)
      .post(`/api/v1/ai/master/conversations/${ownerConvId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ query: 'Analyze my business performance.' });
    expect(turn1.status).toBe(200);
    expect(turn1.body.data.response.intent).toBe('BUSINESS_ANALYSIS');
    expect(turn1.body.data.response.provider).toBe('deterministic_fallback');
    expect(turn1.body.data.contextWindowTurnsUsed).toBe(0);

    // Turn 2 (Follow-up reusing stored businessId without client passing it)
    const turn2 = await request(app)
      .post(`/api/v1/ai/master/conversations/${ownerConvId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ query: 'Why did my profit decrease?' });
    expect(turn2.status).toBe(200);
    expect(turn2.body.data.response.intent).toBe('ROOT_CAUSE_ANALYSIS');
    expect(turn2.body.data.contextWindowTurnsUsed).toBe(2);

    // Turn 3 (Follow-up improvement recommendation)
    const turn3 = await request(app)
      .post(`/api/v1/ai/master/conversations/${ownerConvId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ query: 'What can I improve next month?' });
    expect(turn3.status).toBe(200);
    expect(turn3.body.data.response.intent).toBe('BUSINESS_RECOMMENDATION');
    expect(turn3.body.data.contextWindowTurnsUsed).toBe(4);
    const assistantMsgId = turn3.body.data.assistantMessageId as string;

    // Retrieve full history (6 messages) & paginate list
    const convHistory = await request(app)
      .get(`/api/v1/ai/master/conversations/${ownerConvId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(convHistory.status).toBe(200);
    expect(convHistory.body.data.conversation.messages).toHaveLength(6);

    const listRes = await request(app)
      .get('/api/v1/ai/master/conversations?page=1&limit=10')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.conversations.length).toBeGreaterThanOrEqual(2); // seeded sample + new conv

    // Cross-user conversation isolation (Owner B cannot read, message, rename, or delete Owner A's conversation)
    expect(
      (
        await request(app)
          .get(`/api/v1/ai/master/conversations/${ownerConvId}`)
          .set('Authorization', `Bearer ${ownerB.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/ai/master/conversations/${ownerConvId}/messages`)
          .set('Authorization', `Bearer ${ownerB.token}`)
          .send({ query: 'Show secrets' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/ai/master/conversations/${ownerConvId}`)
          .set('Authorization', `Bearer ${ownerB.token}`)
      ).status,
    ).toBe(403);

    // Feedback submission & cross-user denial & admin summary
    const fbOk = await request(app)
      .post('/api/v1/ai/master/feedback')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        conversationId: ownerConvId,
        messageId: assistantMsgId,
        agentType: 'Business Intelligence Agent',
        rating: 'helpful',
        comment: 'Clear breakdown of Q3 margin drop and steel escalation.',
      });
    expect(fbOk.status).toBe(201);

    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/feedback')
          .set('Authorization', `Bearer ${ownerB.token}`)
          .send({
            conversationId: ownerConvId,
            messageId: assistantMsgId,
            agentType: 'Business Intelligence Agent',
            rating: 'not_helpful',
          })
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .get('/api/v1/ai/master/feedback/summary')
          .set('Authorization', `Bearer ${ownerToken}`)
      ).status,
    ).toBe(403);

    const fbSummary = await request(app)
      .get('/api/v1/ai/master/feedback/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fbSummary.status).toBe(200);
    expect(fbSummary.body.data.totalFeedback).toBe(1);
    expect(fbSummary.body.data.helpfulCount).toBe(1);
    expect(fbSummary.body.data.helpfulRatePercent).toBe(100);

    // Rename, Archive (blocks new messages), and Delete own conversation
    const renamed = await request(app)
      .patch(`/api/v1/ai/master/conversations/${ownerConvId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'FY2025-26 Deccan Executive Review', status: 'archived' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.conversation.title).toBe('FY2025-26 Deccan Executive Review');
    expect(renamed.body.data.conversation.status).toBe('archived');

    expect(
      (
        await request(app)
          .post(`/api/v1/ai/master/conversations/${ownerConvId}/messages`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ query: 'Follow up on archived thread' })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(app)
          .delete(`/api/v1/ai/master/conversations/${ownerConvId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
      ).status,
    ).toBe(200);

    // 4. Investor Multi-Turn Comparison Context Carry-Forward
    const invConv = await request(app)
      .post('/api/v1/ai/master/conversations')
      .set('Authorization', `Bearer ${investorToken}`)
      .send({ compareBusinessIds: [deccanId, peerId], financialYear: 'FY2025-26' });
    expect(invConv.status).toBe(201);
    const invConvId = invConv.body.data.conversation.conversationId as string;

    const invTurn1 = await request(app)
      .post(`/api/v1/ai/master/conversations/${invConvId}/messages`)
      .set('Authorization', `Bearer ${investorToken}`)
      .send({ query: 'Compare these two businesses.' });
    expect(invTurn1.status).toBe(200);
    expect(invTurn1.body.data.response.intent).toBe('INVESTMENT_COMPARISON');

    // Turn 2 follows up using stored compareBusinessIds automatically!
    const invTurn2 = await request(app)
      .post(`/api/v1/ai/master/conversations/${invConvId}/messages`)
      .set('Authorization', `Bearer ${investorToken}`)
      .send({ query: 'Which business has higher operational risk?' });
    expect(invTurn2.status).toBe(200);
    expect(invTurn2.body.data.response.intent).toBe('INVESTMENT_COMPARISON');
    expect(invTurn2.body.data.response.status).toBe('SUCCESS');

    // 5. Customer Public-Only Conversation (Zero Financial Leakage)
    const custConv = await request(app)
      .post('/api/v1/ai/master/conversations')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({});
    expect(custConv.status).toBe(201);
    const custConvId = custConv.body.data.conversation.conversationId as string;

    const custPub = await request(app)
      .post(`/api/v1/ai/master/conversations/${custConvId}/messages`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ query: 'Find local businesses in Hyderabad.' });
    expect(custPub.status).toBe(200);
    expect(custPub.body.data.response.summary).toContain('Deccan Industrial Engineering Pvt Ltd');
    expect(JSON.stringify(custPub.body.data)).not.toContain('490000');

    const custPrivateProbe = await request(app)
      .post(`/api/v1/ai/master/conversations/${custConvId}/messages`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ query: 'Why did my profit decrease?' });
    expect(custPrivateProbe.status).toBe(403);
    expect(custPrivateProbe.body.data.response.status).toBe('UNAUTHORIZED');

    // 6. PDF Report Export & Strict Authorization across all 7 report types
    for (const reportType of [
      'business_health',
      'risk_intelligence',
      'financial_performance',
      'monthly_business_analysis',
      'ai_forecast',
    ]) {
      const pdfRes = await request(app)
        .post('/api/v1/ai/master/reports/export')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ reportType, businessId: deccanId, financialYear: 'FY2025-26' });
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
      expect(pdfRes.headers['x-lbi-report-sha256']).toHaveLength(64);
      expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }

    const invPdf = await request(app)
      .post('/api/v1/ai/master/reports/export')
      .set('Authorization', `Bearer ${investorToken}`)
      .send({ reportType: 'investor_research', businessId: deccanId, financialYear: 'FY2025-26' });
    expect(invPdf.status).toBe(200);
    expect(Buffer.from(invPdf.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const cmpPdf = await request(app)
      .post('/api/v1/ai/master/reports/export')
      .set('Authorization', `Bearer ${investorToken}`)
      .send({
        reportType: 'business_comparison',
        compareBusinessIds: [deccanId, peerId],
        financialYear: 'FY2025-26',
      });
    expect(cmpPdf.status).toBe(200);
    expect(Buffer.from(cmpPdf.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Cross-owner & customer report export denials
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/reports/export')
          .set('Authorization', `Bearer ${ownerB.token}`)
          .send({ reportType: 'business_health', businessId: deccanId })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/reports/export')
          .set('Authorization', `Bearer ${customer.token}`)
          .send({ reportType: 'investor_research', businessId: deccanId })
      ).status,
    ).toBe(403);
  }, 60000);
});
