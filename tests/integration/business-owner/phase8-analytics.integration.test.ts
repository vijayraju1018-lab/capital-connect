import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';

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

const OWNER_A = {
  'x-test-user-id': 'p8-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p8-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 8 Business Intelligence, Dashboard & Chart APIs Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let accounts: Record<string, string>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');

    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
      },
    });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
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
        contact: {
          email: 'bi@deccanprecision.in',
          phone: '+919849012345',
        },
      });
    expect(bizRes.status).toBe(201);
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'AR-1200', name: 'Accounts Receivable', accountType: 'asset', subType: 'accounts_receivable' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'INV-FG', name: 'Finished Goods Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Equity', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Product Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'REV-4100', name: 'Service Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'COGS-5000', name: 'Cost of Goods Sold', accountType: 'expense', subType: 'cost_of_goods_sold' },
      { accountCode: 'EXP-5200', name: 'Operating & Utility Expenses', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'MNT-5300', name: 'Maintenance Expense', accountType: 'expense', subType: 'operating_expense' },
    ];

    accounts = {};
    for (const acc of chart) {
      const r = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('returns non-fabricated empty-data analytics, handles invalid date filters, and enforces auth & cross-business isolation', async () => {
    const fy = 'FY2026-27';
    const [dash, fin, rev, exp, cf, inv, ops, prod, proj, perf] = await Promise.all([
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/revenue`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/expenses`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/cash-flow`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/inventory`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/operations`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/production`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/projects`).set(OWNER_A).query({ financialYear: fy }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/performance`).set(OWNER_A).query({ financialYear: fy }),
    ]);

    for (const r of [dash, fin, rev, exp, cf, inv, ops, prod, proj, perf]) {
      expect(r.status).toBe(200);
    }

    expect(dash.body.data.kpis.totalRevenue).toBe('0.00');
    expect(dash.body.data.kpis.grossProfitMarginPercent).toBeNull();
    expect(dash.body.data.kpis.operatingProfitMarginPercent).toBeNull();
    expect(dash.body.data.kpis.netProfitMarginPercent).toBeNull();
    expect(dash.body.data.kpis.workingCapital).toBe('0.00');
    expect(dash.body.data.kpis.inventoryValuation).toBe('0.00');
    expect(dash.body.data.dataAvailability.hasFinancialData).toBe(false);
    expect(dash.body.data.dataAvailability.financialTotalsComplete).toBe(true);
    expect(dash.body.data.productionOverview.yieldPercent).toBeNull();

    // Undefined ratios must be null (never fabricated)
    expect(fin.body.data.healthIndicators.netProfitMarginPercent).toBeNull();
    expect(fin.body.data.healthIndicators.financialTotalsComplete).toBe(true);
    expect(fin.body.data.healthIndicators.currentRatio).toBeNull();
    expect(fin.body.data.financialYearComparison.revenue.percentageChange).toBeNull();
    expect(rev.body.data.dataAvailability.hasData).toBe(false);
    expect(rev.body.data.dataAvailability.valueBasis).toBe('actual_posted_revenue_records');
    expect(rev.body.data.dataAvailability.missingCategories.length).toBeGreaterThan(0);
    expect(exp.body.data.dataAvailability.hasData).toBe(false);
    expect(exp.body.data.dataAvailability.valueBasis).toBe('actual_incurred_expense_records');
    expect(exp.body.data.dataAvailability.missingCategories.length).toBeGreaterThan(0);
    expect(ops.body.data.summary.workOrderCompletionRatePercent).toBeNull();
    expect(prod.body.data.summary.overallYieldPercent).toBeNull();

    // Validation guards
    const badRange = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/revenue`)
      .set(OWNER_A)
      .query({ fromDate: '2026-06-01T00:00:00.000Z', toDate: '2026-04-01T00:00:00.000Z' });
    expect(badRange.status).toBe(422);

    const badQuarter = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial`)
      .set(OWNER_A)
      .query({ quarter: 'Q1' });
    expect(badQuarter.status).toBe(422);

    const badFy = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`)
      .set(OWNER_A)
      .query({ financialYear: '2026' });
    expect(badFy.status).toBe(422);

    // Unauthenticated & Cross-business isolation
    const unauth = await request(app).get(
      `/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`
    );
    expect(unauth.status).toBe(401);

    const crossDash = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`)
      .set(OWNER_B);
    expect(crossDash.status).toBe(403);

    const crossPerf = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/performance`)
      .set(OWNER_B);
    expect(crossPerf.status).toBe(403);
  });

  it('scopes quarterly financial metrics, growth comparisons, and margins to the requested FY quarter', async () => {
    const revenue = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'direct_sales',
        category: 'product_sales',
        description: 'Quarterly product sale',
        amount: '100.00',
        revenueDate: '2026-04-01T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
    expect(revenue.status).toBe(201);

    const expense = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'Quarterly Utility Provider',
        description: 'Quarterly operating expense',
        amount: '25.25',
        expenseDate: '2026-04-02T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5200'],
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(expense.status).toBe(201);

    const quarter = { financialYear: 'FY2026-27', quarter: 'Q1' };
    const [financial, financialMonth, dashboard] = await Promise.all([
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial`)
        .set(OWNER_A)
        .query(quarter),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial`)
        .set(OWNER_A)
        .query({ month: '2026-04' }),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`)
        .set(OWNER_A)
        .query(quarter),
    ]);

    expect(financial.status).toBe(200);
    expect(financial.body.data.financialPeriodComparison.revenue).toMatchObject({
      previousTotal: '0.00',
      currentTotal: '100.00',
      percentageChange: null,
    });
    expect(financial.body.data.financialPeriodComparison.expenses.currentTotal).toBe('25.25');
    expect(financial.body.data.healthIndicators.grossProfitMarginPercent).toBe('100.00');
    expect(financial.body.data.healthIndicators.operatingProfitMarginPercent).toBe('74.75');
    expect(financial.body.data.healthIndicators.netProfitMarginPercent).toBe('74.75');
    expect(financial.body.data.healthIndicators.workingCapital).toBe('74.75');
    expect(financial.body.data.healthIndicators.financialTotalsComplete).toBe(true);

    expect(financialMonth.status).toBe(200);
    expect(financialMonth.body.data.reportingPeriod.month).toBe('2026-04');
    expect(financialMonth.body.data.financialPeriodComparison.revenue.currentTotal).toBe(
      '100.00'
    );
    expect(financialMonth.body.data.healthIndicators.netProfitMarginPercent).toBe('74.75');

    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.kpis.totalRevenue).toBe('100.00');
    expect(dashboard.body.data.kpis.totalExpenses).toBe('25.25');
    expect(dashboard.body.data.kpis.netProfit).toBe('74.75');
    expect(dashboard.body.data.kpis.netProfitMarginPercent).toBe('74.75');
    expect(dashboard.body.data.kpis.workingCapital).toBe('74.75');
    expect(dashboard.body.data.financialPeriodComparison.revenue.currentTotal).toBe('100.00');
  });

  it('computes accurate cross-phase dashboard, FY boundaries, financial/revenue/expense/cash-flow charts, industrial velocity, and production/project performance', async () => {
    // 1. Capital injection & Prior FY (FY2025-26: Mar 31, 2026) baseline revenue
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-03-31T09:00:00.000Z',
        description: 'Capital injection',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '500000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '500000.00' },
        ],
      });

    // FY2025-26 last day revenue (must stay strictly in FY2025-26, NOT FY2026-27!)
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'direct_sales',
        category: 'product_sales',
        description: 'Prior FY Q4 batch sale on March 31',
        amount: '20000.00',
        revenueDate: '2026-03-31T14:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });

    // FY2026-27 Revenue #1: Cash received directly (10,000.00 in Q1 Apr 2026)
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'April B2B valve supply',
        amount: '10000.00',
        revenueDate: '2026-04-01T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });

    // FY2026-27 Revenue #2: Accrued on credit (AR-1200, NOT cash received! 15,000.00 in Q2 Jul 2026)
    // Total FY2026-27 Revenue = 25,000.00 vs Prior FY 20,000.00 -> +25.00%
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'service_contract',
        category: 'service_revenue',
        description: 'Q2 Machining & Inspection service',
        amount: '15000.00',
        revenueDate: '2026-07-10T10:00:00.000Z',
        paymentMethod: 'credit_account',
        debitAccountId: accounts['AR-1200'],
        revenueAccountId: accounts['REV-4100'],
      });

    // Paid Expense (4,000.00 in Q1 May 2026) + Pending/Overdue Expense (2,000.00 due in past!)
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'TS Industrial Sheds',
        description: 'Factory power & utilities',
        amount: '4000.00',
        expenseDate: '2026-05-05T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['EXP-5200'],
        paymentAccountId: accounts['BANK-1010'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'professional_fees',
        vendorName: 'ISO Audit Associates',
        description: 'Quarterly calibration certification',
        amount: '2000.00',
        expenseDate: '2026-05-15T10:00:00.000Z',
        dueDate: '2026-05-20T10:00:00.000Z',
        paymentMethod: 'credit_account',
        paymentStatus: 'pending',
        expenseAccountId: accounts['EXP-5200'],
        payableAccountId: accounts['AP-2000'],
      });

    // Inventory + Supplier + PO + Goods Receipt + Partial Payment
    const steelRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'RM-BAR-20',
        name: '20mm Alloy Steel Bar',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '50.000',
        inventoryAccountId: accounts['INV-RM'],
      });
    const steelId = steelRes.body.data.id;

    // Low-stock consumable item (avail 0 <= min 10)
    const oilRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'CONS-COOL-01',
        name: 'Synthetic Cutting Fluid',
        itemType: 'consumable',
        category: 'consumables',
        unitOfMeasure: 'liter',
        minimumStockQuantity: '10.000',
      });
    expect(oilRes.status).toBe(201);

    const fgRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'FG-HOUSING-01',
        name: 'CNC Valve Housing',
        itemType: 'finished_good',
        category: 'finished_products',
        unitOfMeasure: 'piece',
        minimumStockQuantity: '5.000',
        inventoryAccountId: accounts['INV-FG'],
      });
    const fgId = fgRes.body.data.id;

    const supRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/suppliers`)
      .set(OWNER_A)
      .send({
        supplierCode: 'SUP-MET-01',
        name: 'Telangana Alloys Ltd',
        contact: {
          contactPerson: 'Suresh Reddy',
          email: 'sales@tsalloys.in',
          phone: '+919848000001',
        },
        address: {
          line1: 'Plot 21, Balanagar Industrial Estate',
          city: 'Hyderabad',
          district: 'Medchal-Malkajgiri',
          state: 'Telangana',
          pinCode: '500055',
        },
      });
    expect(supRes.status).toBe(201);
    const supId = supRes.body.data.id;

    // PO 100 kg @ 100.00 = 10,000.00 -> receive full -> pay 6,000.00 -> 4,000.00 outstanding
    const poRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders`)
      .set(OWNER_A)
      .send({
        poNumber: 'PO-2026-801',
        supplierId: supId,
        orderDate: '2026-04-02T09:00:00.000Z',
        lines: [{ itemId: steelId, orderedQuantity: '100.000', unitPrice: '100.00' }],
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.data.id;
    const poLineId = poRes.body.data.lines[0].id;
    expect(
      (
        await request(app)
          .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/approve`)
          .set(OWNER_A)
      ).status
    ).toBe(200);

    const grnRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-05T10:00:00.000Z',
        supplierInvoiceNumber: 'INV-TSA-801',
        inventoryAccountId: accounts['INV-RM'],
        payableAccountId: accounts['AP-2000'],
        lines: [{ poLineId, receivedQuantity: '100.000' }],
      });
    expect(grnRes.status).toBe(201);

    const supPayRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/payments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-04-08T10:00:00.000Z',
        amount: '6000.00',
        paymentMethod: 'bank_transfer',
        referenceNumber: 'UTR-TSA-801',
        payableAccountId: accounts['AP-2000'],
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(supPayRes.status).toBe(201);

    // Project + Work Order + Machinery + Production Batch
    const projRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-801',
        name: 'Power Plant Housing Batch',
        budgetAmount: '50000.00',
        startDate: '2026-04-01T00:00:00.000Z',
        targetEndDate: '2026-09-30T00:00:00.000Z',
        milestones: [
          { title: 'Procurement', dueDate: '2026-04-15T00:00:00.000Z', weightPercent: 50 },
          { title: 'Machining', dueDate: '2026-08-30T00:00:00.000Z', weightPercent: 50 },
        ],
      });
    const projectId = projRes.body.data.id;
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects/${projectId}/status`)
      .set(OWNER_A)
      .send({ status: 'active' });

    const woRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders`)
      .set(OWNER_A)
      .send({
        workOrderNumber: 'WO-801',
        projectId,
        title: 'Rough & Finish Turning',
        dueDate: '2026-06-30T00:00:00.000Z',
        plannedQuantity: '10.000',
        bomItems: [{ itemId: steelId, plannedQuantity: '10.000' }],
      });
    const woId = woRes.body.data.id;
    await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/approve`).set(OWNER_A);
    await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/start`).set(OWNER_A);
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/materials/issue`)
      .set(OWNER_A)
      .send({
        itemId: steelId,
        quantity: '10.000',
        movementDate: '2026-05-02T10:00:00.000Z',
        reason: 'Issue steel for WO-801',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['COGS-5000'],
      });
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/costs`)
      .set(OWNER_A)
      .send({
        costType: 'labour',
        description: 'Lathe labour',
        amount: '1500.00',
        incurredDate: '2026-05-03T10:00:00.000Z',
        expenseAccountId: accounts['EXP-5200'],
        paymentOrPayableAccountId: accounts['BANK-1010'],
      });
    await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/complete`).set(OWNER_A).send({});

    // Machinery with upcoming maintenance
    const machRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery`)
      .set(OWNER_A)
      .send({
        equipmentCode: 'VMC-801',
        name: 'Vertical Machining Center',
        category: 'cnc_machine',
        location: 'Shop Floor B',
        maintenanceIntervalDays: 10,
      });
    const machId = machRes.body.data.id;
    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machId}/maintenance`)
      .set(OWNER_A)
      .send({
        maintenanceType: 'preventive',
        performedDate: '2026-05-10T10:00:00.000Z',
        description: 'Axis lubrication',
        technicianOrVendor: 'Inhouse Tech',
        downtimeMinutes: 60,
        cost: '800.00',
        projectId,
        nextScheduledDate: futureDue,
        expenseAccountId: accounts['MNT-5300'],
        paymentOrPayableAccountId: accounts['BANK-1010'],
      });

    // Production Batch consuming 30 kg steel (@100 = 3000.00) -> 27 good, 2 scrap, 1 rejected
    const batchRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches`)
      .set(OWNER_A)
      .send({
        batchNumber: 'PB-801',
        projectId,
        finishedGoodItemId: fgId,
        plannedQuantity: '30.000',
        plannedMaterials: [{ itemId: steelId, plannedQuantity: '30.000' }],
      });
    const batchId = batchRes.body.data.id;
    await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/start`).set(OWNER_A);

    // Issue 3 times (>=3 outbound movements total with WO issue -> RM-BAR-20 becomes fast_moving!)
    for (const q of ['10.000', '20.000']) {
      await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/materials/consume`)
        .set(OWNER_A)
        .send({
          itemId: steelId,
          quantity: q,
          movementDate: '2026-06-05T10:00:00.000Z',
          reason: `Consume ${q} steel for PB-801`,
          inventoryAccountId: accounts['INV-RM'],
          counterAccountId: accounts['COGS-5000'],
        });
    }

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/complete`)
      .set(OWNER_A)
      .send({
        actualOutputQuantity: '30.000',
        goodOutputQuantity: '27.000',
        scrapQuantity: '2.000',
        rejectedQuantity: '1.000',
        completionDate: '2026-06-15T16:00:00.000Z',
        finishedGoodsInventoryAccountId: accounts['INV-FG'],
        wipOrCounterAccountId: accounts['COGS-5000'],
      });

    // Query ALL Phase 8 BI endpoints
    const [
      dashRes,
      finRes,
      revRes,
      revCatRes,
      expRes,
      cfRes,
      invRes,
      invCatRes,
      opsRes,
      prodRes,
      projAnalRes,
      perfRes,
    ] = await Promise.all([
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/dashboard/overview`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/revenue`).set(OWNER_A).query({ financialYear: 'FY2026-27', page: 1, limit: 1 }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/revenue`).set(OWNER_A).query({ financialYear: 'FY2026-27', revenueCategory: 'service_revenue' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/expenses`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/cash-flow`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/inventory`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/inventory`).set(OWNER_A).query({ financialYear: 'FY2026-27', inventoryCategory: 'metals_and_alloys' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/operations`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/production`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/projects`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/analytics/performance`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
    ]);

    for (const r of [dashRes, finRes, revRes, revCatRes, expRes, cfRes, invRes, invCatRes, opsRes, prodRes, projAnalRes, perfRes]) {
      expect(r.status).toBe(200);
    }

    // 1. Dashboard Overview Assertions
    const dash = dashRes.body.data;
    // FY2026-27 Revenue = 10,000 + 15,000 = 25,000.00 (excludes Mar 31, 2026 20,000.00!)
    expect(dash.kpis.totalRevenue).toBe('25000.00');
    // Inventory Valuation = Remaining Steel (60 kg @ 100 = 6,000.00) + Finished Valve Housings (27 pcs @ total batch cost 3,000.00) = 9,000.00
    expect(dash.kpis.inventoryValuation).toBe('9000.00');
    expect(dash.kpis.outstandingSupplierPayments).toBe('4000.00');
    expect(dash.kpis.activeProjectsCount).toBe(1);
    expect(dash.kpis.lowStockAlertCount).toBe(1); // CONS-COOL-01 (0 <= 10)
    expect(dash.kpis.upcomingMaintenanceCount).toBe(1);
    expect(dash.charts.revenueVsExpense.chartType).toBe('line');
    expect(dash.charts.revenueVsExpense.labels).toHaveLength(12);

    // 2. Financial Analytics + YoY FY Comparison (25,000 vs 20,000 = +25.00%)
    const fin = finRes.body.data;
    expect(fin.financialYearComparison.revenue.previousTotal).toBe('20000.00');
    expect(fin.financialYearComparison.revenue.currentTotal).toBe('25000.00');
    expect(fin.financialYearComparison.revenue.percentageChange).toBe('25.00');
    expect(fin.outstandingPayments.unpaidBillsTotal).toBe('2000.00');
    expect(fin.outstandingPayments.supplierPayablesOutstanding).toBe('4000.00');
    expect(fin.outstandingPayments.totalObligationsTracked).toBeNull();
    expect(fin.outstandingPayments.totalObligationsAvailability).toBe(
      'unavailable_due_to_possible_overlap'
    );
    expect(fin.healthIndicators.netProfitMarginPercent).not.toBeNull();
    expect(fin.charts.assetAndLiabilityTrend.labels).toHaveLength(12);

    // 3. Revenue Analytics (Accrual != Cash, Category Filter, Pagination)
    expect(revRes.body.data.summary.totalRevenue).toBe('25000.00');
    expect(revRes.body.data.records.pagination.total).toBe(2);
    expect(revRes.body.data.records.items).toHaveLength(1);
    expect(revCatRes.body.data.summary.totalRevenue).toBe('15000.00');

    // 4. Expense Analytics
    expect(expRes.body.data.summary.totalExpenses).toBe('6000.00');
    expect(expRes.body.data.summary.paidTotal).toBe('4000.00');

    // 5. Cash Flow Analytics (Cash Received != Revenue! Cash revenue was 10,000, while accrual was 25,000)
    expect(cfRes.body.data.summary.reconciliation.isReconciled).toBe(true);
    expect(cfRes.body.data.charts.activityBreakdown.labels).toEqual([
      'operating',
      'investing',
      'financing',
      'unclassified',
    ]);

    // 6. Inventory Analytics (Fast-moving, Category filter, Charts)
    expect(invRes.body.data.summary.fastMovingCount).toBe(1); // RM-BAR-20 has 3 outbound movements (40 kg)
    expect(invCatRes.body.data.summary.totalItems).toBe(1); // Only RM-BAR-20 in metals_and_alloys
    expect(invCatRes.body.data.summary.totalInventoryValue).toBe('6000.00');

    // 7. Operations Analytics
    expect(opsRes.body.data.summary.workOrderCompletionRatePercent).toBe('100.00');
    expect(opsRes.body.data.summary.totalDowntimeMinutes).toBe(60);
    expect(opsRes.body.data.summary.totalMaintenanceCost).toBe('800.00');

    // 8. Production Analytics (27 good / 30 actual = 90.00% yield, 2/30 = 6.67% scrap)
    expect(prodRes.body.data.summary.overallYieldPercent).toBe('90.00');
    expect(prodRes.body.data.summary.overallScrapRatePercent).toBe('6.67');

    // 9. Projects Analytics (WO 1000+1500 + Maint 800 = 3300 actual cost vs 50000 budget)
    expect(projAnalRes.body.data.summary.totalBudgetAmount).toBe('50000.00');
    expect(projAnalRes.body.data.summary.totalActualCost).toBe('3300.00');

    // 10. Performance Scorecard
    expect(perfRes.body.data.scorecard.financial.totalRevenue).toBe('25000.00');
    expect(perfRes.body.data.scorecard.workOrders.completionRatePercent).toBe('100.00');
    expect(perfRes.body.data.scorecard.production.yieldPercent).toBe('90.00');

    const monthRevenue = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/revenue`)
      .set(OWNER_A)
      .query({ month: '2026-04' });
    expect(monthRevenue.status).toBe(200);
    expect(monthRevenue.body.data.summary.comparison).toMatchObject({
      comparisonPeriod: '2025-04',
      previousTotal: '0.00',
      currentTotal: '10000.00',
      percentageChange: null,
    });

    const monthCashFlow = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/cash-flow`)
      .set(OWNER_A)
      .query({ month: '2026-04' });
    expect(monthCashFlow.status).toBe(200);
    expect(monthCashFlow.body.data.summary.comparison.comparisonPeriod).toBe('2025-04');
  });
});
