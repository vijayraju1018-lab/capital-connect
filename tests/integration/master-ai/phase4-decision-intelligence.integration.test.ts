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
import { InvestorWatchlistModel } from '../../../src/modules/investor/investor-foundation.module';
import { MasterAiProviderService } from '../../../src/modules/master-ai';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

class OutageAiProvider implements AiProviderContract {
  public readonly providerName = 'openai' as const;
  public readonly modelName = 'gpt-4o-mini';
  isConfigured(): boolean {
    return true;
  }
  async generateCompletion(): Promise<never> {
    throw Object.assign(new Error('Simulated external provider outage'), {
      statusCode: 503,
      code: 'AI_PROVIDER_TIMEOUT',
    });
  }
}

describe('Phase 4 Master AI — Decision Intelligence, 10-Domain Risk, Business Health & Investor Research (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'Phase4Decision#2026!';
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
    const password = 'Phase4Admin#2026!';
    await UserModel.create({
      email,
      fullName: 'Phase 4 Super Admin',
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase4-ai-'));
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

  it('evaluates 10-category risk, 0-100 business health with history & insufficient-data handling, investor research/comparison, RBAC isolation, validation, and deterministic fallback', async () => {
    const ownerA = await registerVerifyLogin('ownerA.p4@lbi.test', 'Owner Deccan', 'BUSINESS_OWNER');
    const ownerB = await registerVerifyLogin('ownerB.p4@lbi.test', 'Owner Peer', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('inv.p4@lbi.test', 'Investor P4', 'INVESTOR');
    const customer = await registerVerifyLogin('cust.p4@lbi.test', 'Customer P4', 'CUSTOMER');
    const adminToken = await seedAdminLogin('admin.p4@lbi.test');

    // Business 1: Deccan Industrial (approved, discoverable, 4 months of financials + project + inventory)
    const biz1 = await BusinessModel.create({
      ownerId: ownerA.userId,
      businessName: 'Deccan Industrial Engineering Pvt Ltd',
      businessType: 'manufacturing',
      industry: 'Mechanical Engineering',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      description: '[DEMO] Synthetic industrial plant fixture for Phase 4 verification.',
      address: {
        line1: 'Plot 14, Autonagar',
        city: 'Vijayawada',
        district: 'NTR',
        state: 'Andhra Pradesh',
        pinCode: '520007',
      },
      contact: { email: 'ops@deccan.test', phone: '+919848001122' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: { profileDiscoverable: true, financialSummaryEnabled: true },
    });

    // Business 2: Approved peer discoverable business (for comparison)
    const biz2 = await BusinessModel.create({
      ownerId: ownerB.userId,
      businessName: 'Godavari Precision Valves Pvt Ltd',
      businessType: 'manufacturing',
      industry: 'Mechanical Engineering',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      description: 'Approved peer business for investor comparison testing.',
      address: {
        line1: 'Plot 8, IDA',
        city: 'Rajahmundry',
        district: 'East Godavari',
        state: 'Andhra Pradesh',
        pinCode: '533101',
      },
      contact: { email: 'ops@godavari.test', phone: '+919848009988' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: { profileDiscoverable: true, financialSummaryEnabled: true },
    });

    // Business 3: Brand-new empty & private business (for INSUFFICIENT_DATA and investor access denial)
    const bizEmptyPrivate = await BusinessModel.create({
      ownerId: ownerB.userId,
      businessName: 'Private Undisclosed Workshop',
      businessType: 'manufacturing',
      industry: 'Manufacturing',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      description: 'Empty private business with zero transactions.',
      address: {
        line1: 'Plot 1, Guntur',
        city: 'Guntur',
        district: 'Guntur',
        state: 'Andhra Pradesh',
        pinCode: '522001',
      },
      contact: { email: 'priv@lbi.test', phone: '+919848005566' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: { profileDiscoverable: false, financialSummaryEnabled: false },
    });

    const biz1Id = biz1._id.toString();
    const biz2Id = biz2._id.toString();
    const bizPrivateId = bizEmptyPrivate._id.toString();
    const authA = { Authorization: `Bearer ${ownerA.token}` };
    const authB = { Authorization: `Bearer ${ownerB.token}` };
    const authInv = { Authorization: `Bearer ${investor.token}` };

    // Seed COA + 4 consecutive months of financial records for Deccan via real APIs
    const base1 = `/api/v1/business-owner/businesses/${biz1Id}`;
    const accounts: Record<string, string> = {};
    for (const acc of [
      { accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5200', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
    ]) {
      const r = await request(app).post(`${base1}/financial-accounts`).set(authA).send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    for (const row of [
      { date: '2026-04-15T10:00:00.000Z', rev: '400000.00', exp: '300000.00' },
      { date: '2026-05-15T10:00:00.000Z', rev: '430000.00', exp: '310000.00' },
      { date: '2026-06-15T10:00:00.000Z', rev: '460000.00', exp: '325000.00' },
      { date: '2026-07-15T10:00:00.000Z', rev: '490000.00', exp: '440000.00' }, // Expense spike
    ]) {
      expect(
        (
          await request(app).post(`${base1}/revenues`).set(authA).send({
            source: 'b2b_contract',
            category: 'product_sales',
            description: `Sales ${row.date.slice(0, 7)}`,
            amount: row.rev,
            revenueDate: row.date,
            paymentMethod: 'bank_transfer',
            debitAccountId: accounts['BANK-1010'],
            revenueAccountId: accounts['REV-4000'],
          })
        ).status,
      ).toBe(201);

      expect(
        (
          await request(app).post(`${base1}/expenses`).set(authA).send({
            category: 'raw_materials',
            vendorName: 'Vizag Alloys',
            description: `Materials ${row.date.slice(0, 7)}`,
            amount: row.exp,
            expenseDate: row.date,
            paymentMethod: 'bank_transfer',
            paymentStatus: 'paid',
            expenseAccountId: accounts['EXP-5200'],
            paymentAccountId: accounts['BANK-1010'],
          })
        ).status,
      ).toBe(201);
    }

    // Seed low-stock inventory item & overdue project on Deccan
    expect(
      (
        await request(app).post(`${base1}/inventory/items`).set(authA).send({
          itemCode: 'STL-10',
          name: 'MS Steel Plate 10mm',
          itemType: 'raw_material',
          category: 'metals_and_alloys',
          unitOfMeasure: 'kg',
          minimumStockQuantity: '500.000',
          inventoryAccountId: accounts['INV-RM'],
        })
      ).status,
    ).toBe(201);

    // 1. POST /api/v1/ai/master/risk-analysis (10 categories + Sahithi UNAVAILABLE + deterministic fallback)
    const riskRes = await request(app)
      .post('/api/v1/ai/master/risk-analysis')
      .set(authA)
      .send({ businessId: biz1Id, financialYear: 'FY2026-27' });
    expect(riskRes.status).toBe(200);
    const riskData = riskRes.body.data;
    expect(riskData.risks).toHaveLength(10);
    expect(riskData.overallRiskScore).toBeGreaterThanOrEqual(0);
    expect(riskData.overallRiskScore).toBeLessThanOrEqual(100);
    expect(riskData.aiInterpretation.provider).toBe('deterministic_fallback');
    expect(
      riskData.agentCoordination.some(
        (a: { agentId: string; status: string }) =>
          a.agentId === 'document_intelligence_agent' && a.status === 'UNAVAILABLE',
      ),
    ).toBe(true);
    expect(
      riskData.risks.every(
        (r: { explanation: { whatDetected: string }; analyzedAt: string }) =>
          Boolean(r.explanation.whatDetected) && Boolean(r.analyzedAt),
      ),
    ).toBe(true);

    // 2. POST /api/v1/ai/master/business-health (0-100 + re-normalized weights + historical comparison)
    const health1 = await request(app)
      .post('/api/v1/ai/master/business-health')
      .set(authA)
      .send({ businessId: biz1Id, financialYear: 'FY2026-27' });
    expect(health1.status).toBe(200);
    expect(health1.body.data.status).toBe('SUCCESS');
    expect(health1.body.data.overallScore).toBeGreaterThanOrEqual(0);
    expect(health1.body.data.overallScore).toBeLessThanOrEqual(100);
    expect(health1.body.data.missingDataWarnings.length).toBeGreaterThan(0);
    expect(health1.body.data.historicalComparison.hasPreviousSnapshot).toBe(false);
    // Verify missing components have score: null (never 0!)
    const missingComps = health1.body.data.componentScores.filter(
      (c: { available: boolean }) => !c.available,
    );
    expect(missingComps.every((c: { score: number | null }) => c.score === null)).toBe(true);

    // Call again -> historical comparison must find snapshot #1
    const health2 = await request(app)
      .post('/api/v1/ai/master/business-health')
      .set(authA)
      .send({ businessId: biz1Id, financialYear: 'FY2026-27' });
    expect(health2.status).toBe(200);
    expect(health2.body.data.historicalComparison.hasPreviousSnapshot).toBe(true);
    expect(health2.body.data.historicalComparison.previousScore).toBe(health1.body.data.overallScore);
    expect(health2.body.data.historicalComparison.scoreDelta).toBe(0);

    // 3. Insufficient data on empty business -> INSUFFICIENT_DATA, overallScore: null (never misleading score!)
    const emptyHealth = await request(app)
      .post('/api/v1/ai/master/business-health')
      .set(authB)
      .send({ businessId: bizPrivateId, financialYear: 'FY2026-27' });
    expect(emptyHealth.status).toBe(200);
    expect(emptyHealth.body.data.status).toBe('INSUFFICIENT_DATA');
    expect(emptyHealth.body.data.overallScore).toBeNull();

    // 4. Cross-business & cross-role ownership isolation
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/risk-analysis')
          .set(authB)
          .send({ businessId: biz1Id })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/business-health')
          .set(authInv)
          .send({ businessId: biz1Id })
      ).status,
    ).toBe(403);

    // 5. Investor Research Dossier & Watchlist + Side-by-Side Comparison
    await InvestorWatchlistModel.create({
      investorUserId: investor.userId,
      businessId: biz1._id,
      folderName: 'Industrial Core',
    });

    const invResearch = await request(app)
      .post('/api/v1/ai/master/investor-research')
      .set(authInv)
      .send({ businessId: biz1Id, financialYear: 'FY2026-27' });
    expect(invResearch.status).toBe(200);
    expect(invResearch.body.data.factualRecords.isWatchlisted).toBe(true);
    expect(invResearch.body.data.factualRecords.disclosedRevenuePaise).toBe(178000000);
    expect(invResearch.body.data.calculatedMetrics.growthPotential.classification).toBe('OBSERVED_GROWTH');
    expect(invResearch.body.data.calculatedMetrics.dueDiligenceReadiness.score).toBeGreaterThanOrEqual(50);
    expect(invResearch.body.data.disclaimer).toMatch(/does not execute investments/i);

    // Investor blocked from private business
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/investor-research')
          .set(authInv)
          .send({ businessId: bizPrivateId })
      ).status,
    ).toBe(403);

    // Compare 2 approved businesses -> 200 OK
    const cmpOk = await request(app)
      .post('/api/v1/ai/master/compare-businesses')
      .set(authInv)
      .send({ businessIds: [biz1Id, biz2Id], financialYear: 'FY2026-27' });
    expect(cmpOk.status).toBe(200);
    expect(cmpOk.body.data.comparedCount).toBe(2);
    expect(cmpOk.body.data.comparisonMatrix).toHaveLength(2);

    // Compare including private business -> 403 FORBIDDEN_INVESTOR_COMPARISON
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/compare-businesses')
          .set(authInv)
          .send({ businessIds: [biz1Id, bizPrivateId] })
      ).status,
    ).toBe(403);

    // Validation check: < 2 businesses -> 400
    expect(
      (
        await request(app)
          .post('/api/v1/ai/master/compare-businesses')
          .set(authInv)
          .send({ businessIds: [biz1Id] })
      ).status,
    ).toBe(400);

    // 6. GET /api/v1/ai/master/insights across roles
    const ownerInsights = await request(app)
      .get('/api/v1/ai/master/insights')
      .set(authA)
      .query({ businessId: biz1Id });
    expect(ownerInsights.status).toBe(200);
    expect(ownerInsights.body.data.health.overallScore).not.toBeNull();
    expect(ownerInsights.body.data.riskAnalysis.risks).toHaveLength(10);

    const invInsights = await request(app).get('/api/v1/ai/master/insights').set(authInv);
    expect(invInsights.status).toBe(200);
    expect(invInsights.body.data.watchlistedDossiersCount).toBe(1);

    const adminInsights = await request(app)
      .get('/api/v1/ai/master/insights')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminInsights.status).toBe(200);
    expect(adminInsights.body.data.kpis.registeredBusinesses).toBe(3);

    const customerInsights = await request(app)
      .get('/api/v1/ai/master/insights')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(customerInsights.status).toBe(403);
  }, 45000);
});
