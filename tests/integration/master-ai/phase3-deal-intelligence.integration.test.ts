import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import { InMemoryAuthEmailAdapter, loadSharedAuthConfig, SecurityEventModel } from '../../../src/modules/auth';
import { BusinessModel, LocalDocumentStorageProvider } from '../../../src/modules/business-owner';
import { DealModel } from '../../../src/modules/deals/deals.module';
import { seedCompleteLbiDemoEnvironment } from '../../../src/scripts/seed-demo-complete';

describe('Phase 3 Deal Intelligence AI & Investment Decision Engine (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase3-deals-'));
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

  it('executes Deal Intelligence AI, Term-Sheet Version Comparison, Milestone Intelligence, Investor Opportunity Analysis, Multi-Opportunity Comparison, and enforces strict RBAC/cross-account isolation', async () => {
    const [inv1Login, inv2Login, owner1Login, owner2Login, custLogin] = await Promise.all([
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
        .send({ email: 'owner.agriculture@lbi.demo', password: 'LbiDemoAgri#2026!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'demo.customer@lbi.demo', password: 'LbiDemoCust#2026!' }),
    ]);

    const inv1Token = inv1Login.body.data.accessToken as string;
    const inv2Token = inv2Login.body.data.accessToken as string;
    const owner1Token = owner1Login.body.data.accessToken as string;
    const owner2Token = owner2Login.body.data.accessToken as string;
    const custToken = custLogin.body.data.accessToken as string;

    // Fetch Investor 1's multi-version deal (DEAL-2026-IND-01 or DEAL-2026-IND-02 with 2 term sheets & 3 milestones)
    const dealsRes = await request(app)
      .get('/api/v1/deals')
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(dealsRes.status).toBe(200);
    const multiTsDeal = (dealsRes.body.data.deals as Array<{ _id: string; dealCode: string; termSheets: unknown[]; status: string }>).find(
      (d) => (d.termSheets?.length ?? 0) >= 2,
    );
    expect(multiTsDeal).toBeTruthy();
    const dealId = String(multiTsDeal!._id);
    const originalStatus = multiTsDeal!.status;

    // 1. TASK 2 — Complete Deal Intelligence AI (via BOTH /api/v1/deals/:id/ai-analysis and /api/v1/ai/master/deals/analyze)
    const dealAiGet = await request(app)
      .get(`/api/v1/deals/${dealId}/ai-analysis`)
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(dealAiGet.status).toBe(200);
    const d2 = dealAiGet.body.data;
    expect(d2.calculatedMetrics.dealAttractivenessScore).toBeGreaterThanOrEqual(0);
    expect(d2.calculatedMetrics.dealAttractivenessScore).toBeLessThanOrEqual(100);
    expect(d2.calculatedMetrics.investmentReadiness.band).toMatch(/READY|CONDITIONAL|EARLY_STAGE|NEEDS_REMEDIATION/);
    expect(d2.calculatedMetrics.financialHealthAssessment.monthsAnalyzed).toBeGreaterThanOrEqual(12);
    expect(d2.calculatedMetrics.expectedReturnScenarios.guaranteed).toBe(false);
    expect(d2.calculatedMetrics.expectedReturnScenarios.illustrativeOnly).toBe(true);
    expect(d2.calculatedMetrics.expectedReturnScenarios.scenarios).toHaveLength(3);
    expect(d2.safeguards.autoAccepted).toBe(false);
    expect(d2.safeguards.autoApproved).toBe(false);
    expect(d2.safeguards.guaranteedReturns).toBe(false);
    expect(Array.isArray(d2.unavailableInformation)).toBe(true);
    expect(d2.chartData.length).toBeGreaterThanOrEqual(2);

    const dealAiMaster = await request(app)
      .post('/api/v1/ai/master/deals/analyze')
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ dealId });
    expect(dealAiMaster.status).toBe(200);
    expect(dealAiMaster.body.data.dealId).toBe(dealId);

    // Cross-account isolation: Investor 2, Owner 2, and Customer MUST receive 403
    expect(
      (await request(app).get(`/api/v1/deals/${dealId}/ai-analysis`).set('Authorization', `Bearer ${inv2Token}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/deals/${dealId}/ai-analysis`).set('Authorization', `Bearer ${owner2Token}`)).status,
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/ai/master/deals/analyze').set('Authorization', `Bearer ${custToken}`).send({ dealId })).status,
    ).toBe(403);

    // 2. TASK 5 — Term-Sheet Version Comparison & Intelligence (v1 vs v2, draft-only, never mutates deal status)
    const tsIntelRes = await request(app)
      .get(`/api/v1/deals/${dealId}/term-sheet/intelligence?fromVersion=1&toVersion=2`)
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(tsIntelRes.status).toBe(200);
    expect(tsIntelRes.body.data.totalVersions).toBeGreaterThanOrEqual(2);
    expect(tsIntelRes.body.data.versionComparison.fromVersion).toBe(1);
    expect(tsIntelRes.body.data.versionComparison.toVersion).toBe(2);
    expect(tsIntelRes.body.data.changedTerms.length).toBeGreaterThanOrEqual(1);
    expect(tsIntelRes.body.data.approvalStatus.isLegallyExecuted).toBe(false);
    expect(tsIntelRes.body.data.safeguards.draftOnly).toBe(true);
    expect(tsIntelRes.body.data.safeguards.autoExecuted).toBe(false);

    // Confirm deal status was NOT automatically mutated by AI analysis
    const dealAfterTs = await DealModel.findById(dealId).lean();
    expect(dealAfterTs?.status).toBe(originalStatus);

    // Cross-investor 403 on term-sheet intelligence
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/deals/term-sheet-intelligence')
          .set('Authorization', `Bearer ${inv2Token}`)
          .send({ dealId })
      ).status,
    ).toBe(403);

    // 3. TASK 6 — Milestone Intelligence (force milestone #1 DELAYED in test DB to verify overdue + dependency blockage)
    await DealModel.updateOne(
      { _id: dealId },
      { $set: { 'milestones.0.status': 'DELAYED', 'milestones.0.dueDate': new Date('2025-01-01T00:00:00.000Z') } },
    );

    const msIntelRes = await request(app)
      .get(`/api/v1/deals/${dealId}/milestones/intelligence`)
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(msIntelRes.status).toBe(200);
    expect(msIntelRes.body.data.overdueMilestones.length).toBeGreaterThanOrEqual(1);
    expect(msIntelRes.body.data.delayedDependencies.length).toBeGreaterThanOrEqual(1);
    expect(msIntelRes.body.data.fundingReleaseConditions.length).toBeGreaterThanOrEqual(3);
    expect(msIntelRes.body.data.safeguards.lifecyclePreserved).toBe(true);
    expect(msIntelRes.body.data.chartData).toHaveLength(1);

    // 4. TASK 3 & TASK 4 — Investor Opportunity Analysis & Multi-Opportunity Comparison
    const approvedBusinesses = await BusinessModel.find({
      verificationStatus: 'approved',
      'investorDisclosure.profileDiscoverable': true,
    })
      .select('_id')
      .limit(3)
      .lean();
    expect(approvedBusinesses.length).toBe(3);
    const approvedIds = approvedBusinesses.map((b) => b._id.toString());

    const unapprovedBiz = await BusinessModel.findOne({
      verificationStatus: { $ne: 'approved' },
    })
      .select('_id')
      .lean();
    expect(unapprovedBiz).toBeTruthy();

    const oppAnalysis = await request(app)
      .post('/api/v1/ai/master/deals/opportunity-analysis')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({ businessId: approvedIds[0], financialYear: 'FY2025-26' });
    expect(oppAnalysis.status).toBe(200);
    expect(oppAnalysis.body.data.businessOverview.businessId).toBe(approvedIds[0]);
    expect(oppAnalysis.body.data.dueDiligenceChecklist.length).toBe(5);
    expect(oppAnalysis.body.data.dealRecommendation.guaranteed).toBe(false);
    expect(oppAnalysis.body.data.supportingFinancialEvidence.length).toBe(5);

    // Investor CANNOT analyze unapproved/private business (403)
    const blockedOpp = await request(app)
      .post('/api/v1/ai/master/deals/opportunity-analysis')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({ businessId: unapprovedBiz!._id.toString() });
    expect(blockedOpp.status).toBe(403);

    // Customer CANNOT run investor opportunity analysis (403)
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/deals/opportunity-analysis')
          .set('Authorization', `Bearer ${custToken}`)
          .send({ businessId: approvedIds[0] })
      ).status,
    ).toBe(403);

    // Compare 3 authorized opportunities
    const compareRes = await request(app)
      .post('/api/v1/ai/master/deals/compare')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({ businessIds: approvedIds, financialYear: 'FY2025-26' });
    expect(compareRes.status).toBe(200);
    expect(compareRes.body.data.comparedCount).toBe(3);
    expect(compareRes.body.data.comparisonRows).toHaveLength(3);
    expect(compareRes.body.data.comparisonRows[0].rank).toBe(1);
    expect(compareRes.body.data.comparisonRows[0].rankingScore).toBeGreaterThanOrEqual(
      compareRes.body.data.comparisonRows[1].rankingScore,
    );
    expect(compareRes.body.data.comparisonRows[0].rankingReasons.length).toBeGreaterThan(0);
    expect(compareRes.body.data.chartData).toHaveLength(2);

    // Comparison containing any unapproved business MUST fail with 403
    const blockedCompare = await request(app)
      .post('/api/v1/ai/master/deals/compare')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({ businessIds: [approvedIds[0], unapprovedBiz!._id.toString()] });
    expect(blockedCompare.status).toBe(403);

    // 5. TASK 7 — Multi-agent Master AI Plan coordination for DEAL_ANALYSIS & Audit Logs written
    const planRes = await request(app)
      .post('/api/v1/ai/master/plan')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({
        query: 'Review my active deal pipeline and term sheet risks',
        businessId: approvedIds[0],
      });
    expect(planRes.status).toBe(200);
    expect(planRes.body.data.classification.primaryIntent).toBe('DEAL_ANALYSIS');
    const plannedAgents = (planRes.body.data.plan.steps as Array<{ agentId: string }>).map(
      (s) => s.agentId,
    );
    expect(plannedAgents).toEqual(
      expect.arrayContaining([
        'deal_intelligence_agent',
        'investor_intelligence_agent',
        'financial_analysis_agent',
        'risk_assessment_agent',
      ]),
    );

    const auditCount = await SecurityEventModel.countDocuments({
      eventType: {
        $in: [
          'DEAL_AI_ANALYZED',
          'TERM_SHEET_INTELLIGENCE_VIEWED',
          'DEAL_MILESTONE_INTELLIGENCE_VIEWED',
          'INVESTOR_OPPORTUNITY_AI_ANALYZED',
          'DEAL_OPPORTUNITIES_COMPARED',
        ],
      },
    });
    expect(auditCount).toBeGreaterThanOrEqual(5);
  });
});
