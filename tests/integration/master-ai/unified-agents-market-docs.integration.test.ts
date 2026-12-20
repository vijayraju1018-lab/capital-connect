import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import { InMemoryAuthEmailAdapter, loadSharedAuthConfig } from '../../../src/modules/auth';
import { LocalDocumentStorageProvider } from '../../../src/modules/business-owner';
import { DocumentIntelligenceRecordModel } from '../../../src/modules/documents/document-intelligence.service';
import { seedCompleteLbiDemoEnvironment } from '../../../src/scripts/seed-demo-complete';

describe('Unified Master AI (9 Agents), Document Persistence & Correction, Investor Virtual Market (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-unified-v2-'));
    const storage = new LocalDocumentStorageProvider(path.join(tempDir, 'docs'));

    await seedCompleteLbiDemoEnvironment(storage, { allowIsolatedTestDb: true });

    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 200, requireEmailVerification: false }),
        authEmailAdapter: new InMemoryAuthEmailAdapter(),
        documentStorage: storage,
      },
    });
  }, 90_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('registers all 9 Master AI agents, coordinates workspace analysis, persists history, and enforces cross-owner 403', async () => {
    const [adminLogin, owner1Login, owner2Login] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'demo.admin@lbi.demo', password: 'LbiDemoAdmin#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner.manufacturing@lbi.demo', password: 'LbiDemoMfg#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner.agriculture@lbi.demo', password: 'LbiDemoAgri#2026!' }),
    ]);

    const adminToken = adminLogin.body.data.accessToken as string;
    const owner1Token = owner1Login.body.data.accessToken as string;
    const owner2Token = owner2Login.body.data.accessToken as string;

    // 1. Verify all 10 agents (8 core specialist incl. Deal Intelligence + Admin + Customer) are registered
    const agentsRes = await request(app)
      .get('/api/v1/ai/master/agents')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(agentsRes.status).toBe(200);
    expect(agentsRes.body.data.totalAgents).toBe(10);
    const agentIds = (agentsRes.body.data.agents as Array<{ agentId: string }>).map((a) => a.agentId);
    expect(agentIds).toEqual(
      expect.arrayContaining([
        'business_intelligence_agent',
        'investor_intelligence_agent',
        'financial_analysis_agent',
        'risk_assessment_agent',
        'document_intelligence_agent',
        'opportunity_matching_agent',
        'decision_intelligence_agent',
        'deal_intelligence_agent',
        'admin_intelligence_agent',
        'customer_intelligence_agent',
      ]),
    );

    // 1b. Verify non-sensitive Provider Status endpoint (no leaked API keys)
    const provStatus = await request(app)
      .get('/api/v1/ai/master/providers/status')
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(provStatus.status).toBe(200);
    expect(provStatus.body.data.deterministicFallbackAvailable).toBe(true);
    expect(provStatus.body.data.providers.gemini.model).toBeTruthy();
    expect(JSON.stringify(provStatus.body)).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);

    // 2. Owner 1 runs comprehensive Master AI Workspace analysis
    const bizRes = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner1Token}`);
    const bizId = String(bizRes.body.data[0]._id);

    const wsRes = await request(app)
      .post('/api/v1/ai/master/workspace/analyze')
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({
        question: 'Analyze my business financial health and operational risks',
        businessId: bizId,
        analysisType: 'COMPREHENSIVE',
      });
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.data.agentExecutionTrace.length).toBeGreaterThanOrEqual(4);
    expect(wsRes.body.data.riskProfile).toBeTruthy();
    expect(typeof wsRes.body.data.riskProfile.overallRiskScore).toBe('number');
    expect(typeof wsRes.body.data.riskProfile.financialRiskScore).toBe('number');
    expect(typeof wsRes.body.data.riskProfile.operationalRiskScore).toBe('number');
    expect(typeof wsRes.body.data.riskProfile.documentationRiskScore).toBe('number');
    expect(typeof wsRes.body.data.riskProfile.businessStabilityScore).toBe('number');
    expect(wsRes.body.data.verifiedFacts.length).toBeGreaterThan(0);

    // 3. Report history persisted for Owner 1
    const histRes = await request(app)
      .get('/api/v1/ai/master/workspace/history')
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.reports.length).toBeGreaterThanOrEqual(1);

    // 4. Cross-owner isolation: Owner 2 cannot analyze Owner 1's business (403)
    const crossRes = await request(app)
      .post('/api/v1/ai/master/workspace/analyze')
      .set('Authorization', `Bearer ${owner2Token}`)
      .send({
        question: 'Analyze private financial records',
        businessId: bizId,
        analysisType: 'FINANCIAL_HEALTH',
      });
    expect(crossRes.status).toBe(403);

    // 5. Structured AI Analytics endpoint (Task 7: executiveSummary, keyFindings, financialInsights, riskIndicators, recommendedActions, supportingDataReferences, chartData)
    const structRes = await request(app)
      .post('/api/v1/ai/master/analytics/structured')
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ businessId: bizId, reportingPeriod: 'FY2025-26', focus: 'OVERVIEW' });
    expect(structRes.status).toBe(200);
    expect(structRes.body.data.businessId).toBe(bizId);
    expect(structRes.body.data.reportingPeriod).toBe('FY2025-26');
    expect(structRes.body.data.executiveSummary).toBeTruthy();
    expect(structRes.body.data.keyFindings.length).toBeGreaterThanOrEqual(2);
    expect(structRes.body.data.financialInsights.length).toBeGreaterThanOrEqual(4);
    expect(structRes.body.data.riskIndicators.length).toBe(5);
    expect(structRes.body.data.supportingDataReferences.length).toBeGreaterThanOrEqual(2);
    expect(structRes.body.data.chartData.length).toBeGreaterThanOrEqual(1);

    // Cross-owner 403 on structured analytics
    const crossStruct = await request(app)
      .post('/api/v1/ai/master/analytics/structured')
      .set('Authorization', `Bearer ${owner2Token}`)
      .send({ businessId: bizId, reportingPeriod: 'FY2025-26' });
    expect(crossStruct.status).toBe(403);

    // 6. Deal Intelligence workspace mode & Conversation persistence CRUD (create, message, paginate, cross-user isolation, delete)
    const dealWs = await request(app)
      .post('/api/v1/ai/master/workspace/analyze')
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({
        question: 'Review my active deals, term sheets, and milestone readiness',
        businessId: bizId,
        analysisType: 'DEAL_INTELLIGENCE',
      });
    expect(dealWs.status).toBe(200);
    expect(
      (dealWs.body.data.agentExecutionTrace as Array<{ agentId: string }>).some(
        (t) => t.agentId === 'deal_intelligence_agent',
      ),
    ).toBe(true);

    const convCreate = await request(app)
      .post('/api/v1/ai/master/conversations')
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ title: 'Phase 2 Deal & Financial Thread', businessId: bizId });
    expect(convCreate.status).toBe(201);
    const convId = String(convCreate.body.data.conversation.conversationId);

    const convMsg = await request(app)
      .post(`/api/v1/ai/master/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ query: 'Check deal readiness and milestone slippage' });
    expect(convMsg.status).toBe(200);

    const convList = await request(app)
      .get('/api/v1/ai/master/conversations?page=1&limit=10')
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(convList.status).toBe(200);
    expect(convList.body.data.conversations.length).toBeGreaterThanOrEqual(1);

    // Owner 2 cannot read or delete Owner 1's conversation
    const crossConvGet = await request(app)
      .get(`/api/v1/ai/master/conversations/${convId}`)
      .set('Authorization', `Bearer ${owner2Token}`);
    expect([403, 404]).toContain(crossConvGet.status);

    const convDel = await request(app)
      .delete(`/api/v1/ai/master/conversations/${convId}`)
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(convDel.status).toBe(200);
  });

  it('persists Document Intelligence records, supports manual correction (never auto-approving), and blocks unauthorized users', async () => {
    const [owner1Login, owner2Login, invLogin] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner.manufacturing@lbi.demo', password: 'LbiDemoMfg#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner.agriculture@lbi.demo', password: 'LbiDemoAgri#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'investor.industrial@lbi.demo', password: 'LbiDemoInvInd#2026!' }),
    ]);

    const owner1Token = owner1Login.body.data.accessToken as string;
    const owner2Token = owner2Login.body.data.accessToken as string;
    const invToken = invLogin.body.data.accessToken as string;

    const bizRes = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner1Token}`);
    const bizId = String(bizRes.body.data[0]._id);

    const docsRes = await request(app)
      .get(`/api/v1/documents?businessId=${bizId}`)
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.data.items.length).toBeGreaterThan(0);
    const docId = String(docsRes.body.data.items[0].id);

    // 1. Analyze document & confirm persisted record in document_intelligence_records
    const analyzeRes = await request(app)
      .post(`/api/v1/documents/${docId}/analyze`)
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(analyzeRes.status).toBe(200);
    expect(['COMPLETED', 'OCR_REQUIRED', 'FAILED']).toContain(
      analyzeRes.body.data.analysis.processingStatus,
    );
    expect(analyzeRes.body.data.analysis.safeguards.autoApproved).toBe(false);

    const persistedCount = await DocumentIntelligenceRecordModel.countDocuments({
      documentId: new mongoose.Types.ObjectId(docId),
    });
    expect(persistedCount).toBe(1);

    // 2. Owner submits manual correction -> saved as CORRECTED_PENDING_REVIEW, autoApproved: false
    const corrRes = await request(app)
      .patch(`/api/v1/documents/${docId}/intelligence/correction`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({
        correctedCategory: 'gst_certificate',
        correctedEntities: { gstins: ['37AABCV1001M1Z2'] },
        correctionNote: 'Confirmed GSTIN from printed registration certificate copy.',
      });
    expect(corrRes.status).toBe(200);
    expect(corrRes.body.data.reviewStatus).toBe('CORRECTED_PENDING_REVIEW');
    expect(corrRes.body.data.requiresHumanReview).toBe(true);
    expect(corrRes.body.data.safeguards.autoApproved).toBe(false);
    expect(corrRes.body.data.manualCorrectionsCount).toBeGreaterThanOrEqual(1);

    // 3. GET persisted intelligence reflects correction
    const getIntelRes = await request(app)
      .get(`/api/v1/documents/${docId}/intelligence`)
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(getIntelRes.status).toBe(200);
    expect(getIntelRes.body.data.record.reviewStatus).toBe('CORRECTED_PENDING_REVIEW');

    // 4. Unauthorized Owner 2 and Investor receive 403 on manual correction
    const crossCorr = await request(app)
      .patch(`/api/v1/documents/${docId}/intelligence/correction`)
      .set('Authorization', `Bearer ${owner2Token}`)
      .send({ correctionNote: 'Unauthorized cross-owner edit attempt' });
    expect(crossCorr.status).toBe(403);

    const invCorr = await request(app)
      .patch(`/api/v1/documents/${docId}/intelligence/correction`)
      .set('Authorization', `Bearer ${invToken}`)
      .send({ correctionNote: 'Investor should not edit owner documents' });
    expect(invCorr.status).toBe(403);
  });

  it('operates Investor Virtual Market (₹10,00,000 paper wallet, BUY/SELL orders, isolation & non-investor 403)', async () => {
    const [inv1Login, inv2Login, ownerLogin, custLogin] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'investor.industrial@lbi.demo', password: 'LbiDemoInvInd#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'investor.agri@lbi.demo', password: 'LbiDemoInvAgri#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner.manufacturing@lbi.demo', password: 'LbiDemoMfg#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'demo.customer@lbi.demo', password: 'LbiDemoCust#2026!' }),
    ]);

    const inv1Token = inv1Login.body.data.accessToken as string;
    const inv2Token = inv2Login.body.data.accessToken as string;
    const ownerToken = ownerLogin.body.data.accessToken as string;
    const custToken = custLogin.body.data.accessToken as string;

    // 1. Non-investors receive 403
    expect(
      (await request(app).get('/api/v1/investor/market/wallet').set('Authorization', `Bearer ${ownerToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/investor/market/wallet').set('Authorization', `Bearer ${custToken}`)).status,
    ).toBe(403);

    // 2. Investor 1 has seeded virtual wallet with PAPER_TRADE_VIRTUAL_INVESTMENT & isRealMoney: false
    const walletRes = await request(app)
      .get('/api/v1/investor/market/wallet')
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.simulationMode).toBe('PAPER_TRADE_VIRTUAL_INVESTMENT');
    expect(walletRes.body.data.isRealMoney).toBe(false);
    expect(walletRes.body.data.wallet.initialBalancePaise).toBe(100_000_000);
    expect(walletRes.body.data.holdings.length).toBeGreaterThanOrEqual(2);

    // 3. Companies directory lists approved businesses
    const compRes = await request(app)
      .get('/api/v1/investor/market/companies')
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.companies.length).toBeGreaterThanOrEqual(5);
    const targetCompany = compRes.body.data.companies[0];

    // 4. Reset Investor 2 wallet to exact ₹10,00,000 then execute BUY -> SELL -> Overspend Rejection
    const resetRes = await request(app)
      .post('/api/v1/investor/market/wallet/reset')
      .set('Authorization', `Bearer ${inv2Token}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.cashBalancePaise).toBe(100_000_000);

    const buyRes = await request(app)
      .post('/api/v1/investor/market/orders')
      .set('Authorization', `Bearer ${inv2Token}`)
      .send({
        businessId: targetCompany.businessId,
        side: 'BUY',
        units: 10,
        note: 'Automated paper-trade test BUY',
      });
    expect(buyRes.status).toBe(201);
    expect(buyRes.body.data.isRealMoney).toBe(false);
    expect(buyRes.body.data.order.simulationMode).toBe('PAPER_TRADE_VIRTUAL_INVESTMENT');
    expect(buyRes.body.data.holdingUnitsRemaining).toBe(10);
    expect(buyRes.body.data.cashBalancePaise).toBe(
      100_000_000 - targetCompany.simulatedUnitPricePaise * 10,
    );

    // Sell 4 units back
    const sellRes = await request(app)
      .post('/api/v1/investor/market/orders')
      .set('Authorization', `Bearer ${inv2Token}`)
      .send({
        businessId: targetCompany.businessId,
        side: 'SELL',
        units: 4,
        note: 'Partial simulated paper SELL',
      });
    expect(sellRes.status).toBe(201);
    expect(sellRes.body.data.holdingUnitsRemaining).toBe(6);

    // Attempt to sell more units than held -> 400
    const overSellRes = await request(app)
      .post('/api/v1/investor/market/orders')
      .set('Authorization', `Bearer ${inv2Token}`)
      .send({
        businessId: targetCompany.businessId,
        side: 'SELL',
        units: 999,
      });
    expect(overSellRes.status).toBe(400);

    // Verify Investor 2's order history has exactly 2 orders (isolated from Investor 1's seeded orders)
    const inv2Orders = await request(app)
      .get('/api/v1/investor/market/orders')
      .set('Authorization', `Bearer ${inv2Token}`);
    expect(inv2Orders.status).toBe(200);
    expect(inv2Orders.body.data.orders).toHaveLength(2);
  });
});
