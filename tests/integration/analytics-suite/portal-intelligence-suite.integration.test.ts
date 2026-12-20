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
import { seedCompleteLbiDemoEnvironment } from '../../../src/scripts/seed-demo-complete';

describe('Portal Intelligence Suite — Owner 17-Chart, Investor 20-Chart, AI & R4 Isolation (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-intel-suite-'));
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

  it('returns all 17 Business Owner charts over 24 months (Dec 2024 – Nov 2026), AI explanation, and enforces cross-owner 403', async () => {
    const owner1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner.manufacturing@lbi.demo', password: 'LbiDemoMfg#2026!' });
    expect(owner1Login.status).toBe(200);
    const owner1Token = owner1Login.body.data.accessToken as string;

    const owner2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner.agriculture@lbi.demo', password: 'LbiDemoAgri#2026!' });
    expect(owner2Login.status).toBe(200);
    const owner2Token = owner2Login.body.data.accessToken as string;

    const biz1List = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(biz1List.status).toBe(200);
    const biz1Id = String(biz1List.body.data[0]._id);

    const suiteRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${biz1Id}/intelligence-suite?fy=ALL`)
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(suiteRes.status).toBe(200);
    const d = suiteRes.body.data;
    expect(d.provenance.monthsIncluded).toBe(24);
    expect(d.charts.monthlyRevenueTrend[0].month).toBe('2024-12');
    expect(d.charts.monthlyRevenueTrend[23].month).toBe('2026-11');
    expect(Object.keys(d.charts)).toHaveLength(17);
    expect(d.charts.expenseCategoryDistribution.length).toBeGreaterThanOrEqual(4);
    expect(d.charts.projectBudgetVsActual.length).toBeGreaterThanOrEqual(2);
    expect(d.charts.purchaseOrderCostTrends.length).toBeGreaterThanOrEqual(4);

    // Owner AI explanation
    const askRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${biz1Id}/intelligence-suite/ask`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ question: 'Why did my expenses increase?' });
    expect(askRes.status).toBe(200);
    expect(askRes.body.data.actualDataSummary.length).toBeGreaterThan(0);
    expect(askRes.body.data.aiInterpretation).toBeTruthy();

    // Cross-owner isolation MUST return 403
    const crossRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${biz1Id}/intelligence-suite`)
      .set('Authorization', `Bearer ${owner2Token}`);
    expect(crossRes.status).toBe(403);
  });

  it('returns all 20 Investor charts over authorized approved businesses only, Investor AI Q&A, and blocks non-investors', async () => {
    const inv1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'investor.industrial@lbi.demo', password: 'LbiDemoInvInd#2026!' });
    expect(inv1Login.status).toBe(200);
    const inv1Token = inv1Login.body.data.accessToken as string;

    const custLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'demo.customer@lbi.demo', password: 'LbiDemoCust#2026!' });
    expect(custLogin.status).toBe(200);
    const custToken = custLogin.body.data.accessToken as string;

    const invSuite = await request(app)
      .get('/api/v1/investor/intelligence-suite?fy=ALL')
      .set('Authorization', `Bearer ${inv1Token}`);
    expect(invSuite.status).toBe(200);
    const d = invSuite.body.data;
    expect(d.provenance.authorizedBusinessesCount).toBe(10); // Only approved discoverable businesses (non-approved hidden!)
    expect(Object.keys(d.charts)).toHaveLength(20);
    expect(d.charts.twoYearRevenueTrends.months).toHaveLength(24);
    expect(d.charts.dealPipelineByStage.length).toBeGreaterThanOrEqual(2);
    expect(d.charts.watchlistAnalytics).toHaveLength(3);

    // Investor AI Q&A
    const askRes = await request(app)
      .post('/api/v1/investor/intelligence-suite/ask')
      .set('Authorization', `Bearer ${inv1Token}`)
      .send({ question: 'Which businesses have the strongest revenue growth?' });
    expect(askRes.status).toBe(200);
    expect(askRes.body.data.actualDataSummary.length).toBeGreaterThan(0);
    expect(askRes.body.data.aiInterpretation).toBeTruthy();

    // Customer MUST be denied 403
    const deniedCust = await request(app)
      .get('/api/v1/investor/intelligence-suite')
      .set('Authorization', `Bearer ${custToken}`);
    expect(deniedCust.status).toBe(403);
  });
});
