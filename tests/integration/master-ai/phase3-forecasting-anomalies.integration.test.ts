import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import {
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
} from '../../../src/modules/auth';
import {
  AiProviderContract,
  BusinessModel,
  LocalDocumentStorageProvider,
} from '../../../src/modules/business-owner';
import { MasterAiProviderService } from '../../../src/modules/master-ai';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

class FailingPrimaryProvider implements AiProviderContract {
  public readonly providerName = 'openai' as const;
  public readonly modelName = 'gpt-4o-mini';
  isConfigured(): boolean {
    return true;
  }
  async generateCompletion(): Promise<never> {
    throw Object.assign(new Error('Simulated external AI outage'), {
      statusCode: 503,
      code: 'AI_PROVIDER_TIMEOUT',
    });
  }
}

describe('Phase 3 Master AI — Explainable Forecasting, Anomaly Detection & Deccan Fixture (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'Phase3Secure#2026!';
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

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase3-ai-'));
    emailAdapter = new InMemoryAuthEmailAdapter();

    // Inject a failing external AI provider to prove deterministic fallback works end-to-end
    const failingGateway = new MasterAiProviderService({
      primary: new FailingPrimaryProvider(),
      secondary: null,
      timeoutMs: 500,
      maxRetries: 0,
    });

    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig(),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        masterAiProviderService: failingGateway,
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

  it('executes all 5 Phase 3 Deccan industrial prompts, enforces RBAC/ownership isolation, and falls back deterministically on provider outage', async () => {
    const ownerA = await registerVerifyLogin('deccan.p3@lbi.test', 'Deccan MD', 'BUSINESS_OWNER');
    const ownerB = await registerVerifyLogin('other.p3@lbi.test', 'Other Owner', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('investor.p3@lbi.test', 'Investor P3', 'INVESTOR');

    const deccanBiz = await BusinessModel.create({
      ownerId: ownerA.userId,
      businessName: 'Deccan Industrial Engineering Pvt Ltd',
      businessType: 'manufacturing',
      industry: 'Mechanical Engineering',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      description: '[DEMO] Synthetic demo precision CNC and hydraulic manufacturing plant in Vijayawada.',
      address: {
        line1: 'Plot 14, Autonagar Industrial Estate',
        city: 'Vijayawada',
        district: 'NTR',
        state: 'Andhra Pradesh',
        pinCode: '520007',
      },
      contact: { email: 'ops@deccan-demo.test', phone: '+919848001122' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: {
        profileDiscoverable: true,
        financialSummaryEnabled: true,
      },
    });

    const bizId = deccanBiz._id.toString();
    const base = `/api/v1/business-owner/businesses/${bizId}`;
    const authA = { Authorization: `Bearer ${ownerA.token}` };

    // Seed COA accounts via real API
    const accounts: Record<string, string> = {};
    for (const acc of [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5200', name: 'Operating Expenses', accountType: 'expense', subType: 'operating_expense' },
    ]) {
      const r = await request(app).post(`${base}/financial-accounts`).set(authA).send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    // Seed 6 consecutive monthly revenue & expense records (Apr–Sep 2026) via real double-entry APIs
    const monthlyFixture = [
      { date: '2026-04-15T10:00:00.000Z', rev: '420000.00', exp: '310000.00' },
      { date: '2026-05-15T10:00:00.000Z', rev: '445000.00', exp: '320000.00' },
      { date: '2026-06-15T10:00:00.000Z', rev: '470000.00', exp: '335000.00' },
      { date: '2026-07-15T10:00:00.000Z', rev: '490000.00', exp: '345000.00' },
      { date: '2026-08-15T10:00:00.000Z', rev: '520000.00', exp: '360000.00' },
      { date: '2026-09-15T10:00:00.000Z', rev: '545000.00', exp: '485000.00' }, // Expense spike in Sep
    ];

    for (const row of monthlyFixture) {
      const rRes = await request(app).post(`${base}/revenues`).set(authA).send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: `Hydraulic delivery ${row.date.slice(0, 7)}`,
        amount: row.rev,
        revenueDate: row.date,
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
      expect(rRes.status).toBe(201);

      const eRes = await request(app).post(`${base}/expenses`).set(authA).send({
        category: 'raw_materials',
        vendorName: 'Vizag Alloy Metals Pvt Ltd',
        description: `Steel & power costs ${row.date.slice(0, 7)}`,
        amount: row.exp,
        expenseDate: row.date,
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5200'],
        paymentAccountId: accounts['BANK-1010'],
      });
      expect(eRes.status).toBe(201);
    }

    // Seed inventory item, supplier, and 4 POs with unusual steel price spike (₹78 -> ₹80 -> ₹81 -> ₹108/kg)
    const steelRes = await request(app).post(`${base}/inventory/items`).set(authA).send({
      itemCode: 'STL-MS-10MM',
      name: 'MS Steel Plate 10mm',
      itemType: 'raw_material',
      category: 'metals_and_alloys',
      unitOfMeasure: 'kg',
      minimumStockQuantity: '500.000',
      inventoryAccountId: accounts['INV-RM'],
    });
    expect(steelRes.status).toBe(201);
    const steelId = steelRes.body.data.id as string;

    const supRes = await request(app).post(`${base}/suppliers`).set(authA).send({
      supplierCode: 'SUP-VIZAG-01',
      name: 'Vizag Alloy Metals Pvt Ltd',
      contact: { contactPerson: 'Ramesh Rao', email: 'sales@vizagalloy.test', phone: '+919900112233' },
      address: {
        line1: 'Plot 5, Autonagar',
        city: 'Visakhapatnam',
        district: 'Visakhapatnam',
        state: 'Andhra Pradesh',
        pinCode: '530012',
      },
    });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.id as string;

    const poFixtures = [
      { num: 'PO-2026-101', date: '2026-04-10T09:00:00.000Z', price: '78.00' },
      { num: 'PO-2026-102', date: '2026-05-10T09:00:00.000Z', price: '80.00' },
      { num: 'PO-2026-103', date: '2026-06-10T09:00:00.000Z', price: '81.00' },
      { num: 'PO-2026-104', date: '2026-09-10T09:00:00.000Z', price: '108.00' },
    ];
    for (const p of poFixtures) {
      const poRes = await request(app).post(`${base}/purchase-orders`).set(authA).send({
        poNumber: p.num,
        supplierId,
        orderDate: p.date,
        lines: [{ itemId: steelId, orderedQuantity: '500.000', unitPrice: p.price }],
      });
      expect(poRes.status).toBe(201);
    }

    // Seed over-budget project + work-order cost via real APIs
    const projRes = await request(app).post(`${base}/projects`).set(authA).send({
      projectCode: 'PRJ-HYD-01',
      name: 'Port Crane Hydraulic Cylinder Line',
      budgetAmount: '300000.00',
      startDate: '2026-04-01T00:00:00.000Z',
      targetEndDate: '2026-08-30T00:00:00.000Z',
      milestones: [
        { title: 'CNC Roughing', dueDate: '2026-06-01T00:00:00.000Z', weightPercent: 50 },
        { title: 'Pressure Testing', dueDate: '2026-08-30T00:00:00.000Z', weightPercent: 50 },
      ],
    });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.id as string;
    await request(app).post(`${base}/projects/${projectId}/status`).set(authA).send({ status: 'active' });

    const woRes = await request(app).post(`${base}/work-orders`).set(authA).send({
      workOrderNumber: 'WO-HYD-101',
      projectId,
      title: 'Hydraulic Cylinder Heavy Machining',
      dueDate: '2026-08-25T00:00:00.000Z',
      plannedQuantity: '10.000',
    });
    expect(woRes.status).toBe(201);
    const woId = woRes.body.data.id as string;
    await request(app).post(`${base}/work-orders/${woId}/approve`).set(authA);
    await request(app).post(`${base}/work-orders/${woId}/start`).set(authA);
    const woCost = await request(app).post(`${base}/work-orders/${woId}/costs`).set(authA).send({
      costType: 'labour',
      description: 'CNC machining overtime labour',
      amount: '385000.00',
      incurredDate: '2026-08-20T00:00:00.000Z',
      expenseAccountId: accounts['EXP-5200'],
      paymentOrPayableAccountId: accounts['BANK-1010'],
    });
    expect(woCost.status).toBe(201);

    // 1. Prompt: "Forecast my revenue for the next three months." (also tests failing AI provider -> deterministic fallback!)
    const revForecast = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Forecast my revenue for the next three months.', businessId: bizId });
    expect(revForecast.status).toBe(200);
    expect(revForecast.body.data.intent).toBe('REVENUE_FORECAST');
    expect(revForecast.body.data.status).toBe('SUCCESS');
    expect(revForecast.body.data.provider).toBe('deterministic_fallback');
    expect(revForecast.body.data.dataQuality.syntheticData).toBe(true);
    expect(revForecast.body.data.chartData).toHaveLength(1);
    expect(revForecast.body.data.chartData[0].labels.some((l: string) => l.includes('(Actual)'))).toBe(true);
    expect(revForecast.body.data.chartData[0].labels.some((l: string) => l.includes('(Forecast)'))).toBe(true);
    expect(revForecast.body.data.metrics.some((m: { key: string }) => m.key === 'evaluation_baseline_rmse')).toBe(true);
    expect(revForecast.body.data.metrics.some((m: { key: string }) => m.key === 'evaluation_selected_mae')).toBe(true);
    expect(revForecast.body.data.sourceRecordIds.length).toBeGreaterThanOrEqual(6);

    // 2. Prompt: "What is my expected profit next quarter?"
    const profitForecast = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'What is my expected profit next quarter?', businessId: bizId });
    expect(profitForecast.status).toBe(200);
    expect(profitForecast.body.data.intent).toBe('PROFIT_FORECAST');
    expect(profitForecast.body.data.status).toBe('SUCCESS');
    expect(profitForecast.body.data.chartData).toHaveLength(1);
    expect(profitForecast.body.data.metrics.some((m: { key: string }) => m.key === 'forecast_profit_total')).toBe(true);

    // 3. Prompt: "Which material prices increased unusually?"
    const matPrices = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Which material prices increased unusually?', businessId: bizId });
    expect(matPrices.status).toBe(200);
    expect(matPrices.body.data.intent).toBe('SUPPLIER_ANALYSIS');
    expect(matPrices.body.data.status).toBe('SUCCESS');
    const steelFinding = matPrices.body.data.findings.find(
      (f: { category: string; title: string }) =>
        f.category === 'material_price_escalation' && f.title.includes('MS Steel Plate 10mm'),
    );
    expect(steelFinding).toBeTruthy();
    expect(steelFinding.observedValue).toBeTruthy();
    expect(steelFinding.comparisonBaseline).toBeTruthy();
    expect(steelFinding.methodOrRule).toBeTruthy();
    expect(steelFinding.isProvenRootCause).toBe(false);
    expect(steelFinding.evidenceRefs.length).toBeGreaterThanOrEqual(4);

    // 4. Prompt: "Which projects are over budget?"
    const overBudget = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Which projects are over budget?', businessId: bizId });
    expect(overBudget.status).toBe(200);
    expect(overBudget.body.data.intent).toBe('PROJECT_ANALYSIS');
    expect(overBudget.body.data.status).toBe('SUCCESS');
    const projFinding = overBudget.body.data.findings.find(
      (f: { category: string }) => f.category === 'project_overrun',
    );
    expect(projFinding).toBeTruthy();
    expect(projFinding.observedValue).toContain('385000.00');
    expect(projFinding.comparisonBaseline).toContain('300000.00');
    expect(projFinding.evidenceRefs).toContain(projectId);

    // 5. Prompt: "Is there enough data to forecast annual revenue?" (only 6 months < 12 required!)
    const annualCheck = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Is there enough data to forecast annual revenue?', businessId: bizId });
    expect(annualCheck.status).toBe(200);
    expect(annualCheck.body.data.intent).toBe('REVENUE_FORECAST');
    expect(annualCheck.body.data.status).toBe('INSUFFICIENT_DATA');
    expect(annualCheck.body.data.summary).toMatch(/12 consecutive monthly observations/i);

    // 6. RBAC Isolation: Investor MUST NOT access private financial forecasting!
    const investorForecastAttempt = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({ query: 'Forecast my revenue for the next three months.', businessId: bizId });
    expect(investorForecastAttempt.status).toBe(403);
    expect(investorForecastAttempt.body.data.status).toBe('UNAUTHORIZED');

    // 7. Cross-business isolation: Owner B MUST NOT forecast Owner A's business!
    const crossOwnerAttempt = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ query: 'Forecast my revenue for the next three months.', businessId: bizId });
    expect(crossOwnerAttempt.status).toBe(403);
  }, 45000);
});
