import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import { LocalDocumentStorageProvider } from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function createTestAuthMiddleware(): AuthMiddlewareContract {
  return {
    authenticate: (req, _res, next) => {
      const userId = req.header('x-test-user-id');
      const role = req.header('x-test-user-role') as UserRole | undefined;
      if (!userId || !role) {
        next(new UnauthorizedError('Missing test auth headers', 'UNAUTHORIZED'));
        return;
      }
      req.user = { userId, role, email: `${userId}@example.test` };
      next();
    },
    authorizeRoles: (...roles) => (req, _res, next) => {
      if (!req.user) {
        next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
        return;
      }
      if (!roles.includes(req.user.role)) {
        next(new ForbiddenError('Insufficient role permissions', 'FORBIDDEN_ROLE'));
        return;
      }
      next();
    },
  };
}

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

const OWNER_A = { 'x-test-user-id': 'e2e-owner-a', 'x-test-user-role': 'business_owner' };
const OWNER_B = { 'x-test-user-id': 'e2e-owner-b', 'x-test-user-role': 'business_owner' };
const ADMIN = { 'x-test-user-id': 'e2e-admin-1', 'x-test-user-role': 'admin' };
const INVESTOR = { 'x-test-user-id': 'e2e-investor-1', 'x-test-user-role': 'investor' };

// Same business payload shape as Phase 2 integration tests.
const phase2BusinessPayload = {
  businessName: 'Deccan Precision Tools',
  description: 'CNC machining and precision industrial component manufacturing unit.',
  businessType: 'manufacturing',
  industry: 'Precision Engineering',
  category: 'manufacturing_and_industrial',
  ownershipStructure: 'private_limited',
  address: {
    line1: 'Plot 42, Peenya Industrial Area',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pinCode: '560058',
  },
  contact: { email: 'info@deccanprecision.in', phone: '+919845012345' },
  identifiers: {
    cin: 'U29200KA2020PTC134567',
    gstin: '29AABCD1234E1Z5',
    pan: 'AABCD1234E',
    udyamNumber: 'UDYAM-KA-03-0045678',
  },
};

// Same business payload shape as Phase 7/8 integration tests.
const phase8BusinessPayload = {
  businessName: 'Deccan Precision Industries',
  description: 'Industrial castings, machined housings, and valve assemblies.',
  businessType: 'manufacturing',
  industry: 'Industrial Manufacturing',
  category: 'manufacturing_and_industrial',
  ownershipStructure: 'proprietorship',
  address: {
    line1: 'Plot 8, Jeedimetla Industrial Area',
    city: 'Hyderabad',
    district: 'Medchal-Malkajgiri',
    state: 'Telangana',
    pinCode: '500055',
  },
  contact: { email: 'bi@deccanprecision.in', phone: '+919849012345' },
};

describe('Phase 12 End-to-End Business Owner Workflows (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createApp>;
  let businessId: string;
  let accounts: Record<string, string>;
  const base = () => `/api/v1/business-owner/businesses/${businessId}`;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-p12-e2e-'));

    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
      },
    });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send(phase8BusinessPayload);
    expect(bizRes.status).toBe(201);
    businessId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'INV-FG', name: 'Finished Goods Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'WIP-5100', name: 'Work Order / WIP Consumption', accountType: 'expense', subType: 'cost_of_goods_sold' },
      { accountCode: 'LAB-5200', name: 'Direct Labour & Ops Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'EXP-5000', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
    ];
    accounts = {};
    for (const acc of chart) {
      const r = await request(app).post(`${base()}/financial-accounts`).set(OWNER_A).send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    const cap = await request(app)
      .post(`${base()}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Share capital contribution',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '1000000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '1000000.00' },
        ],
      });
    expect(cap.status).toBe(201);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('E2E-1 auth: fail-closed default app, 401, role denial, and cross-business isolation', async () => {
    const defaultApp = createApp();
    const failClosed = await request(defaultApp).get('/api/v1/business-owner/businesses');
    expect(failClosed.status).toBe(503);
    expect(failClosed.body.error.code).toBe('AUTH_DEPENDENCY_MISSING');

    expect((await request(app).get('/api/v1/business-owner/businesses')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/business-owner/businesses').set(INVESTOR)).status
    ).toBe(403);
    expect((await request(app).get(base()).set(OWNER_B)).status).toBe(403);
    expect((await request(app).get(`${base()}/notifications`).set(OWNER_B)).status).toBe(403);
  });

  it('E2E-2 onboarding: owner profile -> business -> documents -> submit -> admin review', async () => {
    const createRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_B)
      .send(phase2BusinessPayload);
    expect(createRes.status).toBe(201);
    const bizId = createRes.body.data.business._id;

    const incomplete = await request(app)
      .post(`/api/v1/business-owner/businesses/${bizId}/verification/submit`)
      .set(OWNER_B);
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error.code).toBe('INCOMPLETE_SUBMISSION');

    const profile = await request(app)
      .put('/api/v1/business-owner/profile')
      .set(OWNER_B)
      .send({
        fullName: 'Ananya Rao',
        contact: { primaryEmail: 'ananya@deccanprecision.in', primaryPhone: '+919845012345' },
        address: phase2BusinessPayload.address,
      });
    expect(profile.status).toBe(200);

    for (const docType of ['cin_certificate', 'owner_identity_proof', 'address_proof'] as const) {
      const up = await request(app)
        .post(`/api/v1/business-owner/businesses/${bizId}/documents`)
        .set(OWNER_B)
        .field('documentType', docType)
        .field('title', `${docType} file`)
        .attach('file', VALID_PDF_BUFFER, { filename: `${docType}.pdf`, contentType: 'application/pdf' });
      expect(up.status).toBe(201);
    }

    const completion = await request(app)
      .get(`/api/v1/business-owner/businesses/${bizId}/completion`)
      .set(OWNER_B);
    expect(completion.status).toBe(200);
    expect(completion.body.data.completionPercentage).toBe(100);

    const submit = await request(app)
      .post(`/api/v1/business-owner/businesses/${bizId}/verification/submit`)
      .set(OWNER_B);
    expect(submit.status).toBe(200);
    expect(submit.body.data.verificationStatus).toBe('submitted');

    const ownerReview = await request(app)
      .patch(`/api/v1/business-owner/businesses/${bizId}/verification/review`)
      .set(OWNER_B)
      .send({ status: 'approved' });
    expect(ownerReview.status).toBe(403);

    const underReview = await request(app)
      .patch(`/api/v1/business-owner/businesses/${bizId}/verification/review`)
      .set(ADMIN)
      .send({ status: 'under_review' });
    expect(underReview.status).toBe(200);
    expect(underReview.body.data.verificationStatus).toBe('under_review');
  });

  it('E2E-3 financials: revenue -> expense -> ledger -> P&L / balance sheet / cash flow / reconciliation', async () => {
    const rev = await request(app)
      .post(`${base()}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Batch 1 machined flanges',
        amount: '25000.00',
        currency: 'INR',
        revenueDate: '2026-05-10T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
        referenceNumber: 'REV-B1',
        customerName: 'Bharat Pumps Ltd',
      });
    expect(rev.status).toBe(201);
    expect(rev.body.data.ledgerTransactionId).toBeTruthy();

    const exp = await request(app)
      .post(`${base()}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'MIDC Industrial Estate',
        description: 'Workshop monthly lease',
        amount: '15000.00',
        currency: 'INR',
        expenseDate: '2026-11-01T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5000'],
        paymentAccountId: accounts['BANK-1010'],
        referenceNumber: 'EXP-RENT-NOV',
      });
    expect(exp.status).toBe(201);

    const q = 'financialYear=FY2026-27&currency=INR';
    const pnl = await request(app).get(`${base()}/financials/statements/profit-and-loss?${q}`).set(OWNER_A);
    expect(pnl.status).toBe(200);
    expect(pnl.body.data.totals.totalRevenue).toBe('25000.00');
    expect(pnl.body.data.totals.totalExpenses).toBe('15000.00');
    expect(pnl.body.data.totals.netProfit).toBe('10000.00');

    const bs = await request(app).get(`${base()}/financials/statements/balance-sheet?${q}`).set(OWNER_A);
    expect(bs.status).toBe(200);
    expect(bs.body.data.assets.totalAssets).toBe('1010000.00');

    const cf = await request(app).get(`${base()}/financials/statements/cash-flow?${q}`).set(OWNER_A);
    expect(cf.status).toBe(200);
    expect(cf.body.data.closingCashBalance).toBe('1010000.00');
    expect(cf.body.data.reconciliation.isReconciled).toBe(true);

    const rec = await request(app).get(`${base()}/financials/reconciliation?${q}`).set(OWNER_A);
    expect(rec.status).toBe(200);
    expect(rec.body.data.status).toBe('reconciled');
    expect(rec.body.data.discrepancies).toHaveLength(0);
  });

  it('E2E-4 procurement: item -> supplier -> PO -> approve -> goods receipt -> stock update', async () => {
    const itemRes = await request(app)
      .post(`${base()}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'ALU-BAR-20',
        name: 'Aluminum Bar 20mm',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '10.000',
        currency: 'INR',
      });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id;

    const supRes = await request(app)
      .post(`${base()}/suppliers`)
      .set(OWNER_A)
      .send({
        supplierCode: 'SUP-VIZAG-01',
        name: 'Vizag Metals Pvt Ltd',
        gstin: '37AABCV1234E1Z5',
        contact: { contactPerson: 'Suresh Reddy', email: 'sales@vizagmetals.in', phone: '+919849012345' },
        address: {
          line1: 'Plot 14, Steel Plant Road',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530031',
        },
        suppliedCategories: ['metals_and_alloys'],
        suppliedItemIds: [itemId],
        paymentTerms: { termType: 'net_30', creditDays: 30 },
      });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.id;

    const poRes = await request(app)
      .post(`${base()}/purchase-orders`)
      .set(OWNER_A)
      .send({
        poNumber: 'PO-2026-001',
        supplierId,
        orderDate: '2026-04-10T10:00:00.000Z',
        currency: 'INR',
        lines: [
          { itemId, orderedQuantity: '20.000', unitPrice: '130.00', discountAmount: '0.00', taxRatePercent: '0.00' },
        ],
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.data.id;
    const poLineId = poRes.body.data.lines[0].id;

    const approve = await request(app).post(`${base()}/purchase-orders/${poId}/approve`).set(OWNER_A);
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe('approved');

    const receipt = await request(app)
      .post(`${base()}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-12T10:00:00.000Z',
        supplierInvoiceNumber: 'VM-INV-01',
        idempotencyKey: 'grn-po1-full',
        inventoryAccountId: accounts['INV-RM'],
        payableAccountId: accounts['AP-2000'],
        lines: [{ poLineId, receivedQuantity: '20.000' }],
      });
    expect(receipt.status).toBe(201);
    expect(receipt.body.data.receipt.totalReceiptValue).toBe('2600.00');

    const dup = await request(app)
      .post(`${base()}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-12T10:00:00.000Z',
        idempotencyKey: 'grn-po1-full',
        lines: [{ poLineId, receivedQuantity: '1.000' }],
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_GOODS_RECEIPT');

    const item = await request(app).get(`${base()}/inventory/items/${itemId}`).set(OWNER_A);
    expect(item.status).toBe(200);
    expect(item.body.data.availableQuantity).toBe('20.000');
  });

  it('E2E-5 operations: project -> work order -> material issue -> machinery -> production batch', async () => {
    const mkItem = async (payload: Record<string, unknown>) => {
      const r = await request(app).post(`${base()}/inventory/items`).set(OWNER_A).send(payload);
      expect(r.status).toBe(201);
      return r.body.data.id as string;
    };
    const steelItemId = await mkItem({
      itemCode: 'CAST-SS316',
      name: 'SS316 Valve Body Casting',
      itemType: 'raw_material',
      category: 'metals_and_alloys',
      unitOfMeasure: 'piece',
      minimumStockQuantity: '10.000',
      currency: 'INR',
      inventoryAccountId: accounts['INV-RM'],
    });
    const finishedValveId = await mkItem({
      itemCode: 'FG-VALVE-25MM',
      name: '25mm Industrial Ball Valve',
      itemType: 'finished_good',
      category: 'finished_products',
      unitOfMeasure: 'piece',
      minimumStockQuantity: '5.000',
      currency: 'INR',
      inventoryAccountId: accounts['INV-FG'],
    });

    const stockIn = await request(app)
      .post(`${base()}/inventory/items/${steelItemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        movementDate: '2026-04-05T10:00:00.000Z',
        quantity: '100.000',
        unitCost: '150.00',
        reason: 'Opening raw material stock',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['BANK-1010'],
      });
    expect(stockIn.status).toBe(201);

    const proj = await request(app)
      .post(`${base()}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-2026-01',
        name: 'BHEL Valve Assembly Contract',
        description: 'Custom batch of 25mm valves for power plant',
        objectives: ['Deliver 50 QA-certified valves'],
        budgetAmount: '150000.00',
        allocatedBudget: '120000.00',
        startDate: '2026-04-10T00:00:00.000Z',
        targetEndDate: '2026-06-30T00:00:00.000Z',
        milestones: [{ title: 'Raw material procurement', dueDate: '2026-04-20T00:00:00.000Z', weightPercent: 100 }],
        assignments: [{ memberName: 'Ramesh Rao', role: 'Production Lead', userId: 'emp-01' }],
      });
    expect(proj.status).toBe(201);
    expect(proj.body.data.actualCost).toBe('0.00');
    const projectId = proj.body.data.id;

    const wo = await request(app)
      .post(`${base()}/work-orders`)
      .set(OWNER_A)
      .send({
        workOrderNumber: 'WO-2026-001',
        projectId,
        title: 'CNC Valve Body Machining',
        priority: 'high',
        dueDate: '2026-05-15T00:00:00.000Z',
        plannedQuantity: '20.000',
        bomItems: [{ itemId: steelItemId, plannedQuantity: '20.000' }],
      });
    expect(wo.status).toBe(201);
    const woId = wo.body.data.id;

    expect((await request(app).post(`${base()}/work-orders/${woId}/approve`).set(OWNER_A)).status).toBe(200);
    expect((await request(app).post(`${base()}/work-orders/${woId}/start`).set(OWNER_A)).status).toBe(200);

    const reserve = await request(app)
      .post(`${base()}/work-orders/${woId}/materials/reserve`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '20.000',
        movementDate: '2026-04-12T10:00:00.000Z',
        reason: 'Reserve castings for WO-2026-001',
      });
    expect(reserve.status).toBe(201);

    const issue = await request(app)
      .post(`${base()}/work-orders/${woId}/materials/issue`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '15.000',
        movementDate: '2026-04-13T10:00:00.000Z',
        reason: 'Issue reserved castings to shop floor',
        consumeFromReserved: true,
        idempotencyKey: 'wo-issue-cast-1',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(issue.status).toBe(201);
    expect(issue.body.data.totalMaterialCost).toBe('2250.00');

    const mach = await request(app)
      .post(`${base()}/machinery`)
      .set(OWNER_A)
      .send({
        equipmentCode: 'CNC-LATHE-01',
        name: 'Mazak CNC Turning Center',
        category: 'cnc_machine',
        manufacturer: 'Yamazaki Mazak',
        purchaseDate: '2025-05-01T00:00:00.000Z',
        purchaseCost: '1800000.00',
        location: 'Bay A - Machining',
        maintenanceIntervalDays: 90,
      });
    expect(mach.status).toBe(201);
    const machineryId = mach.body.data.id;

    const plan = await request(app)
      .post(`${base()}/production/plans`)
      .set(OWNER_A)
      .send({
        planCode: 'PLAN-VALVE-APR',
        title: 'April Valve Batch Plan',
        projectId,
        finishedGoodItemId: finishedValveId,
        plannedQuantity: '50.000',
        scheduledStartDate: '2026-04-15T00:00:00.000Z',
        scheduledEndDate: '2026-04-30T00:00:00.000Z',
      });
    expect(plan.status).toBe(201);

    const batch = await request(app)
      .post(`${base()}/production/batches`)
      .set(OWNER_A)
      .send({
        batchNumber: 'BATCH-2026-001',
        planId: plan.body.data.id,
        projectId,
        finishedGoodItemId: finishedValveId,
        assignedEquipmentIds: [machineryId],
        plannedQuantity: '25.000',
        plannedMaterials: [{ itemId: steelItemId, plannedQuantity: '25.000' }],
      });
    expect(batch.status).toBe(201);
    const batchId = batch.body.data.id;

    expect((await request(app).post(`${base()}/production/batches/${batchId}/start`).set(OWNER_A)).status).toBe(200);

    const consume = await request(app)
      .post(`${base()}/production/batches/${batchId}/materials/consume`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '25.000',
        movementDate: '2026-04-20T09:00:00.000Z',
        reason: 'Batch 001 castings',
        idempotencyKey: 'batch-1-cast',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(consume.status).toBe(201);

    const qa = await request(app)
      .post(`${base()}/production/batches/${batchId}/quality-inspection`)
      .set(OWNER_A)
      .send({ status: 'passed', remarks: '22 passed hydro-test, 2 scrap, 1 rejected' });
    expect(qa.status).toBe(200);

    const complete = await request(app)
      .post(`${base()}/production/batches/${batchId}/complete`)
      .set(OWNER_A)
      .send({
        actualOutputQuantity: '25.000',
        goodOutputQuantity: '22.000',
        scrapQuantity: '2.000',
        rejectedQuantity: '1.000',
        completionDate: '2026-04-22T17:00:00.000Z',
        conversionCost: '1600.00',
        finishedGoodsInventoryAccountId: accounts['INV-FG'],
        wipOrCounterAccountId: accounts['WIP-5100'],
        conversionExpenseAccountId: accounts['LAB-5200'],
        conversionPaymentAccountId: accounts['BANK-1010'],
        idempotencyKey: 'batch-1-complete',
      });
    expect(complete.status).toBe(200);

    const fg = await request(app).get(`${base()}/inventory/items/${finishedValveId}`).set(OWNER_A);
    expect(fg.status).toBe(200);
    expect(fg.body.data.availableQuantity).toBe('22.000');
  });

  it('E2E-6 dashboard -> analytics -> PDF report generation -> download -> notifications', async () => {
    const rev = await request(app)
      .post(`${base()}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Batch 1 machined flanges',
        amount: '25000.00',
        currency: 'INR',
        revenueDate: '2026-05-10T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
        referenceNumber: 'REV-B1',
      });
    expect(rev.status).toBe(201);

    const dash = await request(app)
      .get(`${base()}/dashboard/overview`)
      .set(OWNER_A)
      .query({ financialYear: 'FY2026-27' });
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.totalRevenue).toBe('25000.00');

    const analytics = await request(app)
      .get(`${base()}/analytics/revenue`)
      .set(OWNER_A)
      .query({ financialYear: 'FY2026-27' });
    expect(analytics.status).toBe(200);

    const gen = await request(app)
      .post(`${base()}/reports/generate`)
      .set(OWNER_A)
      .send({ reportType: 'profit_and_loss', financialYear: 'FY2026-27', currency: 'INR' });
    expect(gen.status).toBe(201);
    expect(gen.body.data.status).toBe('completed');
    expect(gen.body.data.mimeType).toBe('application/pdf');

    const dl = await request(app).get(`${base()}/reports/${gen.body.data.id}/download`).set(OWNER_A);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(dl.body).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    expect((await request(app).get(`${base()}/reports/${gen.body.data.id}/download`).set(OWNER_B)).status).toBe(403);

    const notif = await request(app)
      .post(`${base()}/notifications`)
      .set(OWNER_A)
      .send({
        category: 'financial_reminder',
        severity: 'warning',
        title: 'Quarterly GST Filing Prep',
        message: 'Verify Q1 sales and expense vouchers before GST return.',
        dedupeKey: 'manual-gst-q1',
      });
    expect(notif.status).toBe(201);

    const list = await request(app).get(`${base()}/notifications`).set(OWNER_A).query({ page: 1, limit: 20 });
    expect(list.status).toBe(200);
    expect(list.body.data.unreadCount).toBe(1);

    const read = await request(app)
      .patch(`${base()}/notifications/${list.body.data.items[0].id}/read`)
      .set(OWNER_A);
    expect(read.status).toBe(200);
    expect(read.body.data.isRead).toBe(true);

    const after = await request(app).get(`${base()}/notifications`).set(OWNER_A);
    expect(after.body.data.unreadCount).toBe(0);
  });

  it('E2E-7 AI: insights, root-cause analysis, and honest unavailable-provider handling', async () => {
    const insights = await request(app)
      .get(`${base()}/ai/insights`)
      .set(OWNER_A)
      .query({ financialYear: 'FY2026-27' });
    expect(insights.status).toBe(200);

    const rca = await request(app)
      .post(`${base()}/ai/root-cause-analysis`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', includeAiNarrative: true });
    expect(rca.status).toBe(200);
    expect(rca.body.data.aiNarrativeStatus).toBe('skipped_unconfigured');

    const chat = await request(app)
      .post(`${base()}/ai/chat`)
      .set(OWNER_A)
      .send({ message: 'Analyze profit margin' });
    expect(chat.status).toBe(503);
    expect(chat.body.error.code).toBe('AI_PROVIDER_UNCONFIGURED');

    expect((await request(app).get(`${base()}/ai/insights`).set(OWNER_B)).status).toBe(403);
  });
});
