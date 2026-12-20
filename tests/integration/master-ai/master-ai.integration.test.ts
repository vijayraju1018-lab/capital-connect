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
  BusinessModel,
  LocalDocumentStorageProvider,
} from '../../../src/modules/business-owner';
import { BusinessWebsiteModel } from '../../../src/modules/public-website/public-website.module';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

describe('Master AI Phase 2 — End-to-End Integration, RBAC Isolation & Industrial Demo Validation (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ) {
    const password = 'MasterAiSecure#2026!';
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
    const password = 'MasterAiAdmin#2026!';
    await UserModel.create({
      email,
      fullName: 'Master AI Super Admin',
      passwordHash: await hashPassword(password),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-master-ai-'));
    emailAdapter = new InMemoryAuthEmailAdapter();
    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig(),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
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

  it('validates 4-portal routing, RBAC boundaries, cross-business/user isolation, Sahithi unavailability, insufficient data, and Deccan Industrial synthetic fixture', async () => {
    const ownerA = await registerVerifyLogin('owner.deccan@lbi.test', 'Deccan Director', 'BUSINESS_OWNER');
    const ownerB = await registerVerifyLogin('owner.other@lbi.test', 'Other Owner', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('investor.one@lbi.test', 'Investor One', 'INVESTOR');
    const customer = await registerVerifyLogin('customer.one@lbi.test', 'Customer One', 'CUSTOMER');
    const admin = await seedAdminLogin('admin.masterai@lbi.test');

    // 1. Capabilities & Agents endpoints enforce role scoping without exposing credentials
    const custCaps = await request(app)
      .get('/api/v1/ai/master/capabilities')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(custCaps.status).toBe(200);
    expect(custCaps.body.data.agents.map((a: { agentId: string }) => a.agentId)).toEqual([
      'customer_intelligence_agent',
    ]);
    expect(custCaps.body.data.providerAvailability.deterministicFallbackAvailable).toBe(true);

    const adminAgents = await request(app)
      .get('/api/v1/ai/master/agents')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminAgents.status).toBe(200);
    expect(adminAgents.body.data.totalAgents).toBe(10);

    // 2. Seed synthetic Deccan Industrial Engineering Pvt Ltd fixture strictly in isolated lbi_test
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
      contact: {
        email: 'ops@deccan-demo.test',
        phone: '+919848001122',
      },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: {
        profileDiscoverable: true,
        financialSummaryEnabled: true,
      },
    });

    const otherBiz = await BusinessModel.create({
      ownerId: ownerB.userId,
      businessName: 'Empty Startup Workshop',
      description: 'Empty workshop fixture for insufficient-data and cross-business isolation tests.',
      businessType: 'manufacturing',
      industry: 'Manufacturing',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      address: {
        line1: 'Plot 2, Guntur Road',
        city: 'Guntur',
        district: 'Guntur',
        state: 'Andhra Pradesh',
        pinCode: '522001',
      },
      contact: { email: 'other@lbi.test', phone: '+919848003344' },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: {
        profileDiscoverable: false,
        financialSummaryEnabled: false,
      },
    });

    const base = `/api/v1/business-owner/businesses/${deccanBiz._id.toString()}`;
    const authA = { Authorization: `Bearer ${ownerA.token}` };

    // Seed real double-entry financial accounts via real API
    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5200', name: 'Operating & Material Expenses', accountType: 'expense', subType: 'operating_expense' },
    ];
    const accounts: Record<string, string> = {};
    for (const acc of chart) {
      const r = await request(app).post(`${base}/financial-accounts`).set(authA).send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    const now = new Date();
    const twoMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 15));
    const oneMonthAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));

    // Post real revenues (770,000.00 INR) and expenses (860,000.00 INR -> operating loss!) via real double-entry APIs
    const rev1 = await request(app).post(`${base}/revenues`).set(authA).send({
      source: 'b2b_contract',
      category: 'product_sales',
      description: 'Hydraulic Assemblies batch delivery',
      amount: '450000.00',
      revenueDate: twoMonthsAgo.toISOString(),
      paymentMethod: 'bank_transfer',
      debitAccountId: accounts['BANK-1010'],
      revenueAccountId: accounts['REV-4000'],
    });
    expect(rev1.status).toBe(201);

    const rev2 = await request(app).post(`${base}/revenues`).set(authA).send({
      source: 'service_contract',
      category: 'service_revenue',
      description: 'CNC Machining contract billing',
      amount: '320000.00',
      revenueDate: oneMonthAgo.toISOString(),
      paymentMethod: 'bank_transfer',
      debitAccountId: accounts['BANK-1010'],
      revenueAccountId: accounts['REV-4000'],
    });
    expect(rev2.status).toBe(201);

    const exp1 = await request(app).post(`${base}/expenses`).set(authA).send({
      category: 'raw_materials',
      vendorName: 'Vizag Alloy Metals Pvt Ltd',
      description: 'Alloy steel plates & hydraulic billets',
      amount: '620000.00',
      expenseDate: twoMonthsAgo.toISOString(),
      paymentMethod: 'bank_transfer',
      paymentStatus: 'paid',
      expenseAccountId: accounts['EXP-5200'],
      paymentAccountId: accounts['BANK-1010'],
    });
    expect(exp1.status).toBe(201);

    const exp2 = await request(app).post(`${base}/expenses`).set(authA).send({
      category: 'rent_and_utilities',
      vendorName: 'AP Industrial Power Utility',
      description: 'CNC shop floor power & compressed air',
      amount: '240000.00',
      expenseDate: oneMonthAgo.toISOString(),
      paymentMethod: 'bank_transfer',
      paymentStatus: 'paid',
      expenseAccountId: accounts['EXP-5200'],
      paymentAccountId: accounts['BANK-1010'],
    });
    expect(exp2.status).toBe(201);

    // Seed real inventory item, supplier, and two POs showing +23.08% steel unit-price escalation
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

    const po1 = await request(app).post(`${base}/purchase-orders`).set(authA).send({
      poNumber: 'PO-2026-001',
      supplierId,
      orderDate: twoMonthsAgo.toISOString(),
      lines: [{ itemId: steelId, orderedQuantity: '1000.000', unitPrice: '78.00' }],
    });
    expect(po1.status).toBe(201);

    const po2 = await request(app).post(`${base}/purchase-orders`).set(authA).send({
      poNumber: 'PO-2026-002',
      supplierId,
      orderDate: oneMonthAgo.toISOString(),
      lines: [{ itemId: steelId, orderedQuantity: '1000.000', unitPrice: '96.00' }],
    });
    expect(po2.status).toBe(201);

    // Seed an over-budget & overdue project + work order cost through real APIs
    const projRes = await request(app).post(`${base}/projects`).set(authA).send({
      projectCode: 'PRJ-HYD-01',
      name: 'Port Crane Hydraulic Cylinder Line',
      budgetAmount: '300000.00',
      startDate: twoMonthsAgo.toISOString(),
      targetEndDate: oneMonthAgo.toISOString(),
      milestones: [
        { title: 'CNC Roughing', dueDate: twoMonthsAgo.toISOString(), weightPercent: 50 },
        { title: 'Pressure Testing', dueDate: oneMonthAgo.toISOString(), weightPercent: 50 },
      ],
    });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.id as string;
    await request(app).post(`${base}/projects/${projectId}/status`).set(authA).send({ status: 'active' });

    const woRes = await request(app).post(`${base}/work-orders`).set(authA).send({
      workOrderNumber: 'WO-HYD-01',
      projectId,
      title: 'Hydraulic Cylinder Heavy Machining',
      dueDate: oneMonthAgo.toISOString(),
      plannedQuantity: '10.000',
    });
    expect(woRes.status).toBe(201);
    const woId = woRes.body.data.id as string;
    await request(app).post(`${base}/work-orders/${woId}/approve`).set(authA);
    await request(app).post(`${base}/work-orders/${woId}/start`).set(authA);
    const woCostRes = await request(app).post(`${base}/work-orders/${woId}/costs`).set(authA).send({
      costType: 'labour',
      description: 'Overtime CNC & hydraulic testing labour',
      amount: '385000.00',
      incurredDate: oneMonthAgo.toISOString(),
      expenseAccountId: accounts['EXP-5200'],
      paymentOrPayableAccountId: accounts['BANK-1010'],
    });
    expect(woCostRes.status).toBe(201);

    await BusinessWebsiteModel.create({
      businessId: deccanBiz._id,
      ownerId: ownerA.userId,
      slug: 'deccan-industrial-engineering',
      displayName: 'Deccan Industrial Engineering Pvt Ltd',
      tagline: 'Precision CNC & Hydraulic Assemblies',
      city: 'Vijayawada',
      district: 'NTR',
      state: 'Andhra Pradesh',
      status: 'PUBLISHED',
      publishedAt: now,
      services: [{ name: 'CNC Turning & Milling', description: 'Industrial machining' }],
    });

    // 3. Test Section 17 industrial prompt: "Analyze Deccan Industrial Engineering for the past 12 months."
    const planRes = await request(app)
      .post('/api/v1/ai/master/plan')
      .set(authA)
      .send({ query: 'Analyze Deccan Industrial Engineering for the past 12 months.' });
    expect(planRes.status).toBe(200);
    expect(planRes.body.data.classification.primaryIntent).toBe('BUSINESS_ANALYSIS');
    expect(planRes.body.data.context.authorizedBusinessId).toBe(deccanBiz._id.toString());
    expect(planRes.body.data.plan.steps.length).toBe(4);

    const deccanChat = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Analyze Deccan Industrial Engineering for the past 12 months.' });
    expect(deccanChat.status).toBe(200);
    const body = deccanChat.body.data;
    expect(body.intent).toBe('BUSINESS_ANALYSIS');
    expect(['SUCCESS', 'PARTIAL_SUCCESS']).toContain(body.status);
    expect(body.agentNames).toContain('Business Intelligence Agent');
    expect(body.dataQuality.syntheticData).toBe(true);
    expect(body.dataQuality.level).toBe('SYNTHETIC_DEMO');
    expect(body.metrics.length).toBeGreaterThanOrEqual(5);
    expect(body.findings.some((f: { category: string }) => f.category === 'material_price_escalation')).toBe(true);
    expect(body.findings.some((f: { category: string }) => f.category === 'project_overrun')).toBe(true);
    expect(body.risks.length).toBeGreaterThan(0);
    expect(body.evidence.length).toBeGreaterThan(0);
    expect(body.sourceRecordIds).toContain(deccanBiz._id.toString());
    expect(body.executionId).toBeTruthy();

    // 4. Execution tracking retrieval: owner can read own execution; other user is blocked (403); admin can audit
    const ownExec = await request(app)
      .get(`/api/v1/ai/master/executions/${body.executionId}`)
      .set(authA);
    expect(ownExec.status).toBe(200);
    expect(ownExec.body.data.execution.intent).toBe('BUSINESS_ANALYSIS');

    const crossUserExec = await request(app)
      .get(`/api/v1/ai/master/executions/${body.executionId}`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossUserExec.status).toBe(403);

    const adminAuditExec = await request(app)
      .get(`/api/v1/ai/master/executions/${body.executionId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminAuditExec.status).toBe(200);

    // 5. Cross-business isolation: Owner B cannot query Owner A's businessId
    const crossBiz = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({
        query: 'Show financial analysis for this business',
        businessId: deccanBiz._id.toString(),
      });
    expect(crossBiz.status).toBe(403);

    // 6. Insufficient data on Owner B's empty business (never fabricates financial metrics)
    const emptyBizRes = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({
        query: 'Show my financial summary',
        businessId: otherBiz._id.toString(),
      });
    expect(emptyBizRes.status).toBe(200);
    expect(emptyBizRes.body.data.status).toBe('INSUFFICIENT_DATA');

    // 7. Srinu Document Intelligence Agent is ACTIVE and returns honest INSUFFICIENT_DATA when no docs exist (never fake extraction)
    const docRes = await request(app)
      .post('/api/v1/ai/master/chat')
      .set(authA)
      .send({ query: 'Analyze this agreement.' });
    expect(docRes.status).toBe(200);
    expect(docRes.body.data.intent).toBe('DOCUMENT_ANALYSIS');
    expect(['SUCCESS', 'INSUFFICIENT_DATA']).toContain(docRes.body.data.status);
    expect(docRes.body.data.summary).toMatch(/document/i);

    // 8. Investor routing & cross-business disclosure isolation
    const investorBlocked = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        query: 'Analyze this opportunity',
        businessId: otherBiz._id.toString(),
      });
    expect(investorBlocked.status).toBe(403);

    const investorOk = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        query: 'Analyze this opportunity',
        businessId: deccanBiz._id.toString(),
      });
    expect(investorOk.status).toBe(200);
    expect(investorOk.body.data.agentNames).toContain('Investor Intelligence Agent');
    expect(investorOk.body.data.status).toBe('SUCCESS');

    // 9. Admin routing & unauthorized role denial for non-admins
    const customerAdminAttempt = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ query: 'How many businesses registered this month?' });
    expect(customerAdminAttempt.status).toBe(403);
    expect(customerAdminAttempt.body.data.status).toBe('UNAUTHORIZED');

    const adminOk = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ query: 'How many businesses registered this month?' });
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.data.intent).toBe('ADMIN_ANALYTICS');
    expect(adminOk.body.data.status).toBe('SUCCESS');
    expect(adminOk.body.data.agentNames).toContain('Admin Intelligence Agent');

    // 10. Customer routing: strictly published public business discovery only (never leaks financials)
    const customerDiscovery = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ query: 'Show me nearby businesses in Vijayawada' });
    expect(customerDiscovery.status).toBe(200);
    expect(customerDiscovery.body.data.intent).toBe('BUSINESS_DISCOVERY');
    expect(customerDiscovery.body.data.status).toBe('SUCCESS');
    expect(customerDiscovery.body.data.agentNames).toEqual(['Customer Intelligence Agent']);
    expect(customerDiscovery.body.data.summary).toContain('Deccan Industrial Engineering Pvt Ltd');
    expect(JSON.stringify(customerDiscovery.body.data)).not.toContain('620000');
  }, 45000);
});
