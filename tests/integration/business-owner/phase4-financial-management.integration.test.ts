import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import { BusinessAuditLogModel } from '../../../src/modules/business-owner';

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
  'x-test-user-id': 'p4-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p4-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 4 Revenue, Expenses, Assets & Liabilities Integration (lbi_test)', () => {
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
        businessName: 'Narmada Engineering Works',
        description: 'Industrial fabrication and sheet-metal machinery workshop.',
        businessType: 'manufacturing',
        industry: 'Industrial Fabrication',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '18 MIDC Sector B',
          city: 'Nashik',
          district: 'Nashik',
          state: 'Maharashtra',
          pinCode: '422007',
        },
        contact: {
          email: 'finance@narmadaeng.in',
          phone: '+919823012345',
        },
      });
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'AR-1200', name: 'Receivables', accountType: 'asset', subType: 'accounts_receivable' },
      { accountCode: 'MACH-1500', name: 'CNC Machinery', accountType: 'asset', subType: 'fixed_asset' },
      {
        accountCode: 'ACCDEP-1590',
        name: 'Accumulated Depreciation - Machinery',
        accountType: 'asset',
        subType: 'accumulated_depreciation',
      },
      { accountCode: 'AP-2000', name: 'Accounts Payable', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'LOAN-2100', name: 'Equipment Loan', accountType: 'liability', subType: 'loan' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'GAIN-4900', name: 'Gain on Asset Disposal', accountType: 'revenue', subType: 'gain_on_disposal' },
      { accountCode: 'EXP-5000', name: 'Operating Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'DEP-5200', name: 'Depreciation Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'INT-5300', name: 'Interest Expense', accountType: 'expense', subType: 'operating_expense' },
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

    // Seed initial owner capital deposit of INR 200,000.00 via valid ledger entry
    const capRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Initial owner capital injection',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '200000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '200000.00' },
        ],
      });
    expect(capRes.status).toBe(201);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('tracks multi-source revenue records linked to ledger with period summaries and duplicate protection', async () => {
    const rev1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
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
    expect(rev1.status).toBe(201);
    expect(rev1.body.data.ledgerTransactionId).toBeTruthy();

    const rev2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'online_store',
        category: 'service_revenue',
        description: 'Custom laser cutting service',
        amount: '10000.00',
        currency: 'INR',
        revenueDate: '2026-11-15T10:00:00.000Z',
        paymentMethod: 'upi',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
        referenceNumber: 'REV-B2',
      });
    expect(rev2.status).toBe(201);

    // Duplicate reference rejected
    const dupRev = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'online_store',
        category: 'service_revenue',
        description: 'Duplicate ref',
        amount: '1000.00',
        currency: 'INR',
        revenueDate: '2026-11-15T10:00:00.000Z',
        paymentMethod: 'upi',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
        referenceNumber: 'REV-B2',
      });
    expect(dupRev.status).toBe(409);

    const fySummary = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/revenues/summary?currency=INR&groupBy=financial_year`)
      .set(OWNER_A);
    expect(fySummary.status).toBe(200);
    expect(fySummary.body.data.totalRevenue).toBe('35000.00');
    expect(fySummary.body.data.byPeriod).toEqual([
      { period: 'FY2026-27', total: '35000.00', count: 2 },
    ]);
    expect(fySummary.body.data.bySource).toHaveLength(2);
  });

  it('tracks paid, pending, overdue, and recurring expenses and settles pending bills', async () => {
    // 1. Recurring paid rent expense
    const paidExp = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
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
        isRecurring: true,
        recurrenceFrequency: 'monthly',
        expenseAccountId: accounts['EXP-5000'],
        paymentAccountId: accounts['BANK-1010'],
        referenceNumber: 'EXP-RENT-NOV',
      });
    expect(paidExp.status).toBe(201);
    expect(paidExp.body.data.isRecurring).toBe(true);
    expect(paidExp.body.data.nextDueDate).toBeTruthy();

    // 2. Pending accrued vendor bill past due date (detected as overdue)
    const pendingExp = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'raw_materials',
        vendorName: 'Jindal Steel Distributors',
        description: 'Cold-rolled steel sheets',
        amount: '8000.00',
        currency: 'INR',
        expenseDate: '2026-10-01T10:00:00.000Z',
        dueDate: '2026-10-15T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'pending',
        expenseAccountId: accounts['EXP-5000'],
        payableAccountId: accounts['AP-2000'],
        referenceNumber: 'EXP-STEEL-01',
      });
    expect(pendingExp.status).toBe(201);
    expect(pendingExp.body.data.effectivePaymentStatus).toBe('overdue');
    const pendingId = pendingExp.body.data.id;

    // Filter overdue expenses
    const overdueList = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/expenses?paymentStatus=overdue`)
      .set(OWNER_A);
    expect(overdueList.status).toBe(200);
    expect(overdueList.body.data).toHaveLength(1);

    // Pay pending expense -> posts settlement ledger entry
    const payRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses/${pendingId}/pay`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-11-05T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
        referenceNumber: 'PAY-STEEL-01',
      });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.paymentStatus).toBe('paid');
    expect(payRes.body.data.paymentLedgerTransactionId).toBeTruthy();

    // Double payment rejected
    const doublePay = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses/${pendingId}/pay`)
      .set(OWNER_A)
      .send({
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(doublePay.status).toBe(409);

    const expSummary = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/expenses/summary?currency=INR&groupBy=month`)
      .set(OWNER_A);
    expect(expSummary.status).toBe(200);
    expect(expSummary.body.data.totalExpenses).toBe('23000.00');
    expect(expSummary.body.data.paidTotal).toBe('23000.00');
    expect(expSummary.body.data.recurringCount).toBe(1);
  });

  it('registers assets, runs depreciation with history preservation, prevents duplicate period, and disposes with gain/loss', async () => {
    const assetRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets`)
      .set(OWNER_A)
      .send({
        assetCode: 'CNC-01',
        name: '5-Axis CNC Lathe',
        category: 'machinery_and_equipment',
        purchaseDate: '2026-04-02T10:00:00.000Z',
        purchaseCost: '120000.00',
        salvageValue: '20000.00',
        usefulLifeMonths: 50,
        depreciationMethod: 'straight_line',
        currency: 'INR',
        assetAccountId: accounts['MACH-1500'],
        fundingAccountId: accounts['BANK-1010'],
      });
    expect(assetRes.status).toBe(201);
    const assetId = assetRes.body.data.id;
    expect(assetRes.body.data.currentBookValue).toBe('120000.00');

    // Depreciate 1 month: (120000 - 20000) / 50 = 2000.00
    const depRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetId}/depreciate`)
      .set(OWNER_A)
      .send({
        periodLabel: '2026-04',
        periodMonths: 1,
        depreciationDate: '2026-04-30T10:00:00.000Z',
        depreciationExpenseAccountId: accounts['DEP-5200'],
        accumulatedDepreciationAccountId: accounts['ACCDEP-1590'],
      });
    expect(depRes.status).toBe(201);
    expect(depRes.body.data.depreciationRecord.depreciationAmount).toBe('2000.00');
    expect(depRes.body.data.asset.accumulatedDepreciation).toBe('2000.00');
    expect(depRes.body.data.asset.currentBookValue).toBe('118000.00');

    // Duplicate period depreciation blocked
    const dupDep = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetId}/depreciate`)
      .set(OWNER_A)
      .send({
        periodLabel: '2026-04',
        periodMonths: 1,
        depreciationDate: '2026-04-30T10:00:00.000Z',
        depreciationExpenseAccountId: accounts['DEP-5200'],
        accumulatedDepreciationAccountId: accounts['ACCDEP-1590'],
      });
    expect(dupDep.status).toBe(409);
    expect(dupDep.body.error.code).toBe('DUPLICATE_DEPRECIATION_PERIOD');

    // Dispose asset for 121000.00 -> Gain of 3000.00 over 118000.00 book value
    const disposeRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetId}/dispose`)
      .set(OWNER_A)
      .send({
        disposalDate: '2026-05-15T10:00:00.000Z',
        disposalProceeds: '121000.00',
        proceedsAccountId: accounts['BANK-1010'],
        accumulatedDepreciationAccountId: accounts['ACCDEP-1590'],
        gainLossAccountId: accounts['GAIN-4900'],
        reason: 'Upgraded to larger CNC model',
      });
    expect(disposeRes.status).toBe(200);
    expect(disposeRes.body.data.status).toBe('disposed');
    expect(disposeRes.body.data.disposal.gainOrLoss).toBe('3000.00');
    expect(disposeRes.body.data.purchaseCost).toBe('120000.00');

    // Cannot depreciate disposed asset
    const postDisposeDep = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetId}/depreciate`)
      .set(OWNER_A)
      .send({
        periodLabel: '2026-06',
        periodMonths: 1,
        depreciationDate: '2026-06-30T10:00:00.000Z',
        depreciationExpenseAccountId: accounts['DEP-5200'],
        accumulatedDepreciationAccountId: accounts['ACCDEP-1590'],
      });
    expect(postDisposeDep.status).toBe(409);

    const detail = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetId}`)
      .set(OWNER_A);
    expect(detail.status).toBe(200);
    expect(detail.body.data.depreciationHistory).toHaveLength(1);
  });

  it('tracks liabilities, repayments, overpayment/duplicate guards, net worth, overview, and cross-business isolation', async () => {
    // Active asset: INR 50,000.00 machinery
    const assetRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets`)
      .set(OWNER_A)
      .send({
        assetCode: 'PRESS-01',
        name: 'Hydraulic Press',
        category: 'machinery_and_equipment',
        purchaseDate: '2026-04-05T10:00:00.000Z',
        purchaseCost: '50000.00',
        salvageValue: '5000.00',
        usefulLifeMonths: 60,
        depreciationMethod: 'written_down_value',
        annualDepreciationRatePercent: '15.00',
        currency: 'INR',
        assetAccountId: accounts['MACH-1500'],
        fundingAccountId: accounts['BANK-1010'],
      });
    expect(assetRes.status).toBe(201);

    // Originate liability: INR 60,000.00 equipment loan into bank
    const liabRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities`)
      .set(OWNER_A)
      .send({
        liabilityCode: 'TERM-01',
        name: 'SIDBI Equipment Term Loan',
        liabilityType: 'equipment_finance',
        lenderName: 'SIDBI',
        principalAmount: '60000.00',
        interestRatePercent: '10.50',
        startDate: '2026-04-10T10:00:00.000Z',
        dueDate: '2028-04-10T10:00:00.000Z',
        currency: 'INR',
        liabilityAccountId: accounts['LOAN-2100'],
        proceedsAccountId: accounts['BANK-1010'],
      });
    expect(liabRes.status).toBe(201);
    const liabilityId = liabRes.body.data.id;

    // Overpayment blocked (422)
    const overpay = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities/${liabilityId}/repayments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-05-10T10:00:00.000Z',
        principalAmount: '65000.00',
        interestAmount: '0.00',
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(overpay.status).toBe(422);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // Partial repayment: 20000.00 principal + 500.00 interest
    const repay1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities/${liabilityId}/repayments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-05-10T10:00:00.000Z',
        principalAmount: '20000.00',
        interestAmount: '500.00',
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
        interestExpenseAccountId: accounts['INT-5300'],
        referenceNumber: 'EMI-001',
      });
    expect(repay1.status).toBe(201);
    expect(repay1.body.data.liability.status).toBe('partially_paid');
    expect(repay1.body.data.liability.outstandingPrincipal).toBe('40000.00');

    // Duplicate repayment reference blocked
    const dupRepay = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities/${liabilityId}/repayments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-05-10T10:00:00.000Z',
        principalAmount: '10000.00',
        interestAmount: '0.00',
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
        referenceNumber: 'EMI-001',
      });
    expect(dupRepay.status).toBe(409);
    expect(dupRepay.body.error.code).toBe('DUPLICATE_REPAYMENT_REFERENCE');

    // Financial overview reconciles Assets, Liabilities, Net Worth, P&L, and Cash Flow distinctly
    const overviewRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/overview?currency=INR&groupBy=month`)
      .set(OWNER_A);
    expect(overviewRes.status).toBe(200);
    // Bank: +200000 (capital) - 50000 (press) + 60000 (loan) - 20500 (repayment) = 189500.00
    // Machinery: +50000.00 => Total Assets = 239500.00
    // Loan outstanding = 40000.00 => Balance sheet Net Worth = 239500.00 - 40000.00 = 199500.00
    expect(overviewRes.body.data.balanceSheet.totalAssets).toBe('239500.00');
    expect(overviewRes.body.data.balanceSheet.totalLiabilities).toBe('40000.00');
    expect(overviewRes.body.data.balanceSheet.netWorth).toBe('199500.00');
    expect(overviewRes.body.data.profitAndLoss.netProfit).toBe('-500.00');
    expect(overviewRes.body.data.cashFlow.closingCashBalance).toBe('189500.00');

    // Trial balance remains strictly balanced
    const tb = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/trial-balance?currency=INR`)
      .set(OWNER_A);
    expect(tb.body.data.isBalanced).toBe(true);

    // Cross-business isolation enforced for Owner B
    const crossOverview = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/overview`)
      .set(OWNER_B);
    expect(crossOverview.status).toBe(403);
    expect(crossOverview.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');

    const crossRepay = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities/${liabilityId}/repayments`)
      .set(OWNER_B)
      .send({
        paymentDate: '2026-06-10T10:00:00.000Z',
        principalAmount: '1000.00',
        paymentMethod: 'cash',
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(crossRepay.status).toBe(403);

    const auditCount = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: { $in: ['business_asset', 'business_liability', 'liability_repayment'] },
    });
    expect(auditCount).toBeGreaterThanOrEqual(3);
  });
});
