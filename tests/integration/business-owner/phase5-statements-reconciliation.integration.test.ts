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
  'x-test-user-id': 'p5-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p5-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 5 Financial Statements, Reconciliation & Period Closing Integration (lbi_test)', () => {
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
        businessName: 'Kaveri Precision Castings',
        description: 'Industrial aluminum die-casting and machining plant.',
        businessType: 'manufacturing',
        industry: 'Metallurgy',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '12 SIPCOT Industrial Park',
          city: 'Hosur',
          district: 'Krishnagiri',
          state: 'Tamil Nadu',
          pinCode: '635126',
        },
        contact: {
          email: 'accounts@kavericastings.in',
          phone: '+919843012345',
        },
      });
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Current Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'MACH-1500', name: 'Die Casting Machine', accountType: 'asset', subType: 'fixed_asset' },
      {
        accountCode: 'ACCDEP-1590',
        name: 'Accumulated Depreciation',
        accountType: 'asset',
        subType: 'accumulated_depreciation',
      },
      { accountCode: 'LOAN-2100', name: 'Term Loan', accountType: 'liability', subType: 'loan' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'REV-4000', name: 'Sales Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'COGS-5000', name: 'Direct Raw Materials', accountType: 'expense', subType: 'cost_of_goods_sold' },
      { accountCode: 'OPEX-5100', name: 'Factory Rent', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'DEP-5200', name: 'Depreciation Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'INT-5300', name: 'Interest Expense', accountType: 'expense', subType: 'operating_expense' },
    ];

    accounts = {};
    for (const acc of chart) {
      const res = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(res.status).toBe(201);
      accounts[acc.accountCode] = res.body.data.id;
    }

    // Prior FY (FY2025-26: 2026-03-31) capital + revenue -> establishes opening cash 120000.00 for FY2026-27
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-03-31T10:00:00.000Z',
        description: 'Prior FY owner capital deposit',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '100000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '100000.00' },
        ],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'direct_sales',
        category: 'product_sales',
        description: 'Prior FY end sale',
        amount: '20000.00',
        currency: 'INR',
        revenueDate: '2026-03-31T14:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });

    // Current FY (FY2026-27): Q1 revenue, COGS, operating expense, asset + depreciation, loan + repayment
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'b2b_contract',
        category: 'product_sales',
        description: 'Q1 FY2026-27 castings order',
        amount: '50000.00',
        currency: 'INR',
        revenueDate: '2026-04-01T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'raw_materials',
        vendorName: 'Hindalco Ingots',
        description: 'Aluminum alloy ingots',
        amount: '18000.00',
        currency: 'INR',
        expenseDate: '2026-04-10T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['COGS-5000'],
        paymentAccountId: accounts['BANK-1010'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/expenses`)
      .set(OWNER_A)
      .send({
        category: 'rent_and_utilities',
        vendorName: 'SIPCOT',
        description: 'Factory rent Q1',
        amount: '7000.00',
        currency: 'INR',
        expenseDate: '2026-04-15T10:00:00.000Z',
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseAccountId: accounts['OPEX-5100'],
        paymentAccountId: accounts['BANK-1010'],
      });

    const assetRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets`)
      .set(OWNER_A)
      .send({
        assetCode: 'DIE-01',
        name: 'Die Casting Machine',
        category: 'machinery_and_equipment',
        purchaseDate: '2026-04-20T10:00:00.000Z',
        purchaseCost: '40000.00',
        salvageValue: '4000.00',
        usefulLifeMonths: 36,
        depreciationMethod: 'straight_line',
        currency: 'INR',
        assetAccountId: accounts['MACH-1500'],
        fundingAccountId: accounts['BANK-1010'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/assets/${assetRes.body.data.id}/depreciate`)
      .set(OWNER_A)
      .send({
        periodLabel: '2026-04',
        periodMonths: 1,
        depreciationDate: '2026-04-30T10:00:00.000Z',
        depreciationExpenseAccountId: accounts['DEP-5200'],
        accumulatedDepreciationAccountId: accounts['ACCDEP-1590'],
      });

    const liabRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities`)
      .set(OWNER_A)
      .send({
        liabilityCode: 'TL-01',
        name: 'Machinery Loan',
        liabilityType: 'term_loan',
        lenderName: 'SBI',
        principalAmount: '30000.00',
        interestRatePercent: '10.00',
        startDate: '2026-05-01T10:00:00.000Z',
        currency: 'INR',
        liabilityAccountId: accounts['LOAN-2100'],
        proceedsAccountId: accounts['BANK-1010'],
      });

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/liabilities/${liabRes.body.data.id}/repayments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-06-01T10:00:00.000Z',
        principalAmount: '5000.00',
        interestAmount: '500.00',
        paymentMethod: 'bank_transfer',
        paymentAccountId: accounts['BANK-1010'],
        interestExpenseAccountId: accounts['INT-5300'],
      });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('reports working capital as current assets less current liabilities', async () => {
    const payableAccount = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
      .set(OWNER_A)
      .send({
        accountCode: 'AP-2000',
        name: 'Accounts Payable',
        accountType: 'liability',
        subType: 'accounts_payable',
      });
    expect(payableAccount.status).toBe(201);

    const accruedExpense = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-07-01T10:00:00.000Z',
        description: 'Accrued supplier expense',
        category: 'general_journal',
        currency: 'INR',
        status: 'posted',
        lines: [
          { accountId: accounts['OPEX-5100'], side: 'debit', amount: '125.37' },
          { accountId: payableAccount.body.data.id, side: 'credit', amount: '125.37' },
        ],
      });
    expect(accruedExpense.status).toBe(201);

    const dashboard = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/dashboard?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);

    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.annualSummary.balanceSheet.assets.currentAssets).toBe('129500.00');
    expect(dashboard.body.data.annualSummary.balanceSheet.liabilities.currentLiabilities).toBe(
      '125.37'
    );
    expect(dashboard.body.data.kpis.workingCapital).toBe('129374.63');
  });

  it('generates FY-isolated P&L, Balance Sheet (Assets = Liabilities + Equity), and Cash Flow statements', async () => {
    // 1. P&L for FY2026-27 excludes FY2025-26 revenue
    const pnlRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/profit-and-loss?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.data.totals).toEqual({
      totalRevenue: '50000.00',
      grossProfit: '32000.00',
      operatingProfit: '23500.00',
      totalExpenses: '26500.00',
      netProfit: '23500.00',
    });
    expect(pnlRes.body.data.dataAvailability.grossProfitAvailable).toBe(true);

    // 2. Balance Sheet verifies Assets === Liabilities + Equity
    const bsRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/balance-sheet?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(bsRes.status).toBe(200);
    expect(bsRes.body.data.assets.currentAssets).toBe('129500.00');
    expect(bsRes.body.data.assets.grossNonCurrentAssets).toBe('40000.00');
    expect(bsRes.body.data.assets.accumulatedDepreciation).toBe('1000.00');
    expect(bsRes.body.data.assets.netNonCurrentAssets).toBe('39000.00');
    expect(bsRes.body.data.assets.totalAssets).toBe('168500.00');
    expect(bsRes.body.data.liabilities.totalLiabilities).toBe('25000.00');
    expect(bsRes.body.data.equity.contributedEquity).toBe('100000.00');
    expect(bsRes.body.data.equity.retainedEarnings).toBe('43500.00');
    expect(bsRes.body.data.accountingEquation).toEqual({
      assets: '168500.00',
      liabilitiesPlusEquity: '168500.00',
      difference: '0.00',
      isBalanced: true,
    });

    // 3. Cash Flow carries opening cash 120000.00 from FY2025-26 and reconciles closing 129500.00
    const cfRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/cash-flow?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(cfRes.status).toBe(200);
    expect(cfRes.body.data.openingCashBalance).toBe('120000.00');
    expect(cfRes.body.data.activities.operating.netCashFlow).toBe('25000.00');
    expect(cfRes.body.data.activities.investing.netCashFlow).toBe('-40000.00');
    expect(cfRes.body.data.activities.financing.netCashFlow).toBe('24500.00');
    expect(cfRes.body.data.netChangeInCash).toBe('9500.00');
    expect(cfRes.body.data.closingCashBalance).toBe('129500.00');
    expect(cfRes.body.data.reconciliation.isReconciled).toBe(true);
  });

  it('reports grossProfit as null (never fabricated) when no COGS accounts exist', async () => {
    const biz2Res = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
        businessName: 'Kaveri Advisory Services',
        description: 'Industrial engineering consulting firm.',
        businessType: 'services',
        industry: 'Consulting',
        category: 'professional_services',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '10 Anna Salai',
          city: 'Chennai',
          district: 'Chennai',
          state: 'Tamil Nadu',
          pinCode: '600002',
        },
        contact: {
          email: 'advisory@kaveri.in',
          phone: '+919840011223',
        },
      });
    const biz2Id = biz2Res.body.data.business._id;

    const pnlRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${biz2Id}/financials/statements/profit-and-loss?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.data.totals.grossProfit).toBeNull();
    expect(pnlRes.body.data.dataAvailability.grossProfitAvailable).toBe(false);
    expect(pnlRes.body.data.dataAvailability.hasTransactions).toBe(false);
  });

  it('reconciles cleanly and detects ledger-vs-register discrepancies without modifying records', async () => {
    const cleanRec = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(cleanRec.status).toBe(200);
    expect(cleanRec.body.data.status).toBe('reconciled');
    expect(cleanRec.body.data.discrepancies).toHaveLength(0);

    // Post a direct manual journal credit to REV-4000 bypassing RevenueRecord
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-07-01T10:00:00.000Z',
        description: 'Manual unlinked revenue journal entry',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '2500.00' },
          { accountId: accounts['REV-4000'], side: 'credit', amount: '2500.00' },
        ],
      });

    const dirtyRec = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(dirtyRec.status).toBe(200);
    expect(dirtyRec.body.data.status).toBe('discrepancies_found');
    expect(dirtyRec.body.data.checks.revenueReconciliation.isReconciled).toBe(false);
    expect(dirtyRec.body.data.checks.revenueReconciliation.difference).toBe('2500.00');
    expect(dirtyRec.body.data.discrepancies[0].code).toBe('REVENUE_LEDGER_MISMATCH');
  });

  it('reports the gross paise imbalance when unequal journal entries cancel in aggregate', async () => {
    const decimal = (amount: string) => mongoose.Types.Decimal128.fromString(amount);
    const baseTransaction = {
      businessId: new mongoose.Types.ObjectId(businessAId),
      ownerId: 'p5-owner-a',
      entryType: 'journal',
      transactionDate: new Date('2026-07-01T10:00:00.000Z'),
      category: 'adjustment',
      currency: 'INR',
      status: 'posted',
      createdBy: 'p5-owner-a',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await mongoose.connection.collection('ledger_transactions').insertMany([
      {
        ...baseTransaction,
        transactionNumber: 'CORRUPT-JE-001',
        description: 'Test-only debit-side imbalance',
        totalDebit: decimal('100.07'),
        totalCredit: decimal('100.00'),
        lines: [
          {
            accountId: new mongoose.Types.ObjectId(accounts['BANK-1010']),
            accountCode: 'BANK-1010',
            accountName: 'Bank Current Account',
            accountType: 'asset',
            side: 'debit',
            amount: decimal('100.07'),
          },
          {
            accountId: new mongoose.Types.ObjectId(accounts['REV-4000']),
            accountCode: 'REV-4000',
            accountName: 'Sales Revenue',
            accountType: 'revenue',
            side: 'credit',
            amount: decimal('100.00'),
          },
        ],
      },
      {
        ...baseTransaction,
        transactionNumber: 'CORRUPT-JE-002',
        description: 'Test-only credit-side imbalance',
        totalDebit: decimal('200.00'),
        totalCredit: decimal('200.07'),
        lines: [
          {
            accountId: new mongoose.Types.ObjectId(accounts['BANK-1010']),
            accountCode: 'BANK-1010',
            accountName: 'Bank Current Account',
            accountType: 'asset',
            side: 'debit',
            amount: decimal('200.00'),
          },
          {
            accountId: new mongoose.Types.ObjectId(accounts['REV-4000']),
            accountCode: 'REV-4000',
            accountName: 'Sales Revenue',
            accountType: 'revenue',
            side: 'credit',
            amount: decimal('200.07'),
          },
        ],
      },
    ]);

    const transactionCount = await mongoose.connection
      .collection('ledger_transactions')
      .countDocuments({ businessId: new mongoose.Types.ObjectId(businessAId) });
    const response = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);

    expect(response.status).toBe(200);
    expect(response.body.data.checks.trialBalance.totalDebits).toBe(
      response.body.data.checks.trialBalance.totalCredits
    );
    expect(response.body.data.checks.trialBalance.isBalanced).toBe(false);
    expect(response.body.data.checks.trialBalance.unbalancedTransactionCount).toBe(2);
    expect(
      response.body.data.discrepancies.find(
        (discrepancy: { code: string }) => discrepancy.code === 'TRIAL_BALANCE_MISMATCH'
      ).difference
    ).toBe('0.14');
    expect(
      await mongoose.connection
        .collection('ledger_transactions')
        .countDocuments({ businessId: new mongoose.Types.ObjectId(businessAId) })
    ).toBe(transactionCount);
  });

  it('reports ledger lines whose account is missing from the business chart', async () => {
    const decimal = mongoose.Types.Decimal128.fromString;
    await mongoose.connection.collection('ledger_transactions').insertOne({
      businessId: new mongoose.Types.ObjectId(businessAId),
      ownerId: 'p5-owner-a',
      transactionNumber: 'CORRUPT-JE-MISSING-ACCOUNT',
      entryType: 'journal',
      transactionDate: new Date('2026-07-02T10:00:00.000Z'),
      description: 'Test-only missing account reference',
      category: 'adjustment',
      currency: 'INR',
      status: 'posted',
      totalDebit: decimal('42.11'),
      totalCredit: decimal('42.11'),
      lines: [
        {
          accountId: new mongoose.Types.ObjectId(accounts['BANK-1010']),
          accountCode: 'BANK-1010',
          accountName: 'Bank Current Account',
          accountType: 'asset',
          side: 'debit',
          amount: decimal('42.11'),
        },
        {
          accountId: new mongoose.Types.ObjectId(),
          accountCode: 'MISSING-ACCOUNT',
          accountName: 'Missing account fixture',
          accountType: 'equity',
          side: 'credit',
          amount: decimal('42.11'),
        },
      ],
      createdBy: 'p5-owner-a',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(response.status).toBe(200);
    expect(
      response.body.data.discrepancies.find(
        (discrepancy: { code: string }) => discrepancy.code === 'MISSING_LEDGER_ACCOUNT'
      )
    ).toMatchObject({
      difference: '42.11',
      explanation: expect.stringContaining('1 ledger line'),
    });
  });

  it('excludes and discloses revenue lines whose account is missing instead of classifying them as operating', async () => {
    const decimal = mongoose.Types.Decimal128.fromString;
    await mongoose.connection.collection('ledger_transactions').insertOne({
      businessId: new mongoose.Types.ObjectId(businessAId),
      ownerId: 'p5-owner-a',
      transactionNumber: 'CORRUPT-JE-MISSING-REVENUE',
      entryType: 'journal',
      transactionDate: new Date('2026-07-03T10:00:00.000Z'),
      description: 'Test-only unclassified revenue account',
      category: 'general_journal',
      currency: 'INR',
      status: 'posted',
      totalDebit: decimal('99.99'),
      totalCredit: decimal('99.99'),
      lines: [
        {
          accountId: new mongoose.Types.ObjectId(accounts['BANK-1010']),
          accountCode: 'BANK-1010',
          accountName: 'Bank Current Account',
          accountType: 'asset',
          side: 'debit',
          amount: decimal('99.99'),
        },
        {
          accountId: new mongoose.Types.ObjectId(),
          accountCode: 'MISSING-REVENUE',
          accountName: 'Missing revenue account fixture',
          accountType: 'revenue',
          side: 'credit',
          amount: decimal('99.99'),
        },
      ],
      createdBy: 'p5-owner-a',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/profit-and-loss?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);

    expect(response.status).toBe(200);
    expect(response.body.data.totals.totalRevenue).toBe('50000.00');
    expect(response.body.data.totals.grossProfit).toBeNull();
    expect(response.body.data.dataAvailability.financialTotalsComplete).toBe(false);
    expect(response.body.data.dataAvailability.unclassifiedLineCount).toBe(1);
    expect(response.body.data.dataAvailability.unavailableFields).toContain(
      '1 revenue/expense ledger line(s) excluded (missing or mismatched account)'
    );

    const summaryResponse = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/summary?fromDate=2026-04-01T00:00:00.000Z&toDate=2027-03-31T23:59:59.999Z&currency=INR`)
      .set(OWNER_A);
    expect(summaryResponse.status).toBe(200);
    expect(summaryResponse.body.data.profitAndLoss.totalRevenue).toBe('50000.00');
    expect(summaryResponse.body.data.dataAvailability).toEqual({
      financialTotalsComplete: false,
      unclassifiedLineCount: 1,
    });

    const cashFlowResponse = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/cash-flow?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(cashFlowResponse.status).toBe(200);
    expect(cashFlowResponse.body.data.activities.unclassified.inflows).toBe('99.99');
    expect(cashFlowResponse.body.data.activities.operating.inflows).toBe('50000.00');
    expect(cashFlowResponse.body.data.reconciliation.isReconciled).toBe(true);
  });

  it('rejects account-type mismatches across P&L, summary, balance sheet, and dashboard series', async () => {
    const decimal = mongoose.Types.Decimal128.fromString;
    await mongoose.connection.collection('ledger_transactions').insertOne({
      businessId: new mongoose.Types.ObjectId(businessAId),
      ownerId: 'p5-owner-a',
      transactionNumber: 'CORRUPT-JE-MISMATCHED-ACCOUNT-TYPES',
      entryType: 'journal',
      transactionDate: new Date('2026-04-02T10:00:00.000Z'),
      description: 'Test-only mismatched account classifications',
      category: 'general_journal',
      currency: 'INR',
      status: 'posted',
      totalDebit: decimal('10.01'),
      totalCredit: decimal('10.01'),
      lines: [
        {
          accountId: new mongoose.Types.ObjectId(accounts['BANK-1010']),
          accountCode: 'BANK-1010',
          accountName: 'Bank Current Account',
          accountType: 'revenue',
          side: 'debit',
          amount: decimal('10.01'),
        },
        {
          accountId: new mongoose.Types.ObjectId(accounts['REV-4000']),
          accountCode: 'REV-4000',
          accountName: 'Sales Revenue',
          accountType: 'asset',
          side: 'credit',
          amount: decimal('10.01'),
        },
      ],
      createdBy: 'p5-owner-a',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const [pnl, summary, balanceSheet, dashboard, analytics] = await Promise.all([
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/profit-and-loss?financialYear=FY2026-27&currency=INR`)
        .set(OWNER_A),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/financials/summary?fromDate=2026-04-01T00:00:00.000Z&toDate=2027-03-31T23:59:59.999Z&currency=INR`)
        .set(OWNER_A),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/balance-sheet?financialYear=FY2026-27&currency=INR`)
        .set(OWNER_A),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/financials/dashboard?financialYear=FY2026-27&currency=INR`)
        .set(OWNER_A),
      request(app)
        .get(`/api/v1/business-owner/businesses/${businessAId}/analytics/financial?financialYear=FY2026-27&currency=INR`)
        .set(OWNER_A),
    ]);

    expect(pnl.status).toBe(200);
    expect(pnl.body.data.totals.totalRevenue).toBe('50000.00');
    expect(pnl.body.data.dataAvailability).toMatchObject({
      financialTotalsComplete: false,
      unclassifiedLineCount: 2,
    });
    expect(summary.status).toBe(200);
    expect(summary.body.data.profitAndLoss.totalRevenue).toBe('50000.00');
    expect(summary.body.data.dataAvailability).toEqual({
      financialTotalsComplete: false,
      unclassifiedLineCount: 2,
    });
    expect(balanceSheet.status).toBe(200);
    expect(balanceSheet.body.data.dataAvailability).toEqual({
      retainedEarningsComplete: false,
      unclassifiedProfitLossLineCount: 2,
    });
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.monthlySeries[0].revenue).toBe('50000.00');
    expect(dashboard.body.data.dataAvailability.financialTotalsComplete).toBe(false);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.charts.assetAndLiabilityTrend.series[0].values[11]).toBe(
      balanceSheet.body.data.assets.totalAssets
    );
  });

  it('does not count transfers between cash accounts as gross cash inflows or outflows', async () => {
    const cashAccount = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
      .set(OWNER_A)
      .send({
        accountCode: 'CASH-1020',
        name: 'Cash on Hand',
        accountType: 'asset',
        subType: 'cash',
      });
    expect(cashAccount.status).toBe(201);

    const summaryUrl = `/api/v1/business-owner/businesses/${businessAId}/financials/summary?fromDate=2026-04-01T00:00:00.000Z&toDate=2027-03-31T23:59:59.999Z&currency=INR`;
    const before = await request(app).get(summaryUrl).set(OWNER_A);
    expect(before.status).toBe(200);

    const transfer = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-02T10:00:00.000Z',
        description: 'Transfer between cash accounts',
        category: 'general_journal',
        status: 'posted',
        lines: [
          { accountId: cashAccount.body.data.id, side: 'debit', amount: '10.01' },
          { accountId: accounts['BANK-1010'], side: 'credit', amount: '10.01' },
        ],
      });
    expect(transfer.status).toBe(201);

    const after = await request(app).get(summaryUrl).set(OWNER_A);
    expect(after.status).toBe(200);
    expect(after.body.data.cashFlow).toEqual(before.body.data.cashFlow);
  });

  it('enforces financial period closing, blocks drafts & post-close writes, permits authorized adjustments, and returns dashboard data', async () => {
    // 1. Create a draft in FY2026-27 -> blocks closing
    const draftRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-08-01T10:00:00.000Z',
        description: 'Unposted draft blocking close',
        status: 'draft',
        lines: [
          { accountId: accounts['OPEX-5100'], side: 'debit', amount: '100.00' },
          { accountId: accounts['BANK-1010'], side: 'credit', amount: '100.00' },
        ],
      });

    const blockedClose = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/close`)
      .set(OWNER_A)
      .send({ confirmClose: true, currency: 'INR' });
    expect(blockedClose.status).toBe(409);
    expect(blockedClose.body.error.code).toBe('OPEN_DRAFTS_IN_PERIOD');

    // Void draft so close can proceed
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${draftRes.body.data.id}/void`)
      .set(OWNER_A)
      .send({ reason: 'Cleared before FY close' });

    const closeRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/close`)
      .set(OWNER_A)
      .send({ confirmClose: true, currency: 'INR', notes: 'FY2026-27 audited close' });
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.status).toBe('closed');
    expect(closeRes.body.data.closingSnapshot.netProfit).toBe('23500.00');

    // Normal revenue entry inside closed FY2026-27 is blocked
    const blockedWrite = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/revenues`)
      .set(OWNER_A)
      .send({
        source: 'direct_sales',
        category: 'product_sales',
        description: 'Accidental backdated sale',
        amount: '500.00',
        currency: 'INR',
        revenueDate: '2026-09-01T10:00:00.000Z',
        paymentMethod: 'cash',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
    expect(blockedWrite.status).toBe(409);
    expect(blockedWrite.body.error.code).toBe('FINANCIAL_PERIOD_CLOSED');

    // Authorized closed-period adjustment succeeds
    const adjRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/adjustments`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-12-01T10:00:00.000Z',
        description: 'Year-end audit rent accrual adjustment',
        reason: 'Auditor-approved adjustment entry',
        currency: 'INR',
        lines: [
          { accountId: accounts['OPEX-5100'], side: 'debit', amount: '1500.00' },
          { accountId: accounts['BANK-1010'], side: 'credit', amount: '1500.00' },
        ],
      });
    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.entryType).toBe('adjustment');

    // Dashboard returns 12-month Apr-Mar series, 4 quarters, KPIs & closed period status
    const dashRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/dashboard?financialYear=FY2026-27&currency=INR`)
      .set(OWNER_A);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.selectedPeriod.periodStatus).toBe('closed');
    expect(dashRes.body.data.monthlySeries).toHaveLength(12);
    expect(dashRes.body.data.monthlySeries[0].period).toBe('2026-04');
    expect(dashRes.body.data.monthlySeries[11].period).toBe('2027-03');
    expect(dashRes.body.data.quarterlySeries).toHaveLength(4);
    expect(dashRes.body.data.kpis.netProfit).toBe('22000.00'); // 23500 - 1500 adjustment

    // Reopen period
    const reopenRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/reopen`)
      .set(OWNER_A)
      .send({ reason: 'Reopening for additional Q4 vendor invoices' });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.status).toBe('open');

    // Cross-business access denied for Owner B
    const crossDash = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/dashboard`)
      .set(OWNER_B);
    expect(crossDash.status).toBe(403);
    expect(crossDash.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');

    const periodAudits = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: 'financial_period',
    });
    expect(periodAudits).toBe(3);
  });
});
