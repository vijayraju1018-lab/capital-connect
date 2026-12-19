import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { runInTransaction } from '../../../src/config';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  BusinessAuditLogModel,
  BusinessModel,
  FinancialAccountModel,
} from '../../../src/modules/business-owner';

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

const OWNER_A_HEADERS = {
  'x-test-user-id': 'fin-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B_HEADERS = {
  'x-test-user-id': 'fin-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 3 Financial Records & Ledger Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let businessBId: string;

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

    const resA = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send({
        businessName: 'Cauvery Agro Processing',
        description: 'Cold-storage and agro processing enterprise in Mysuru.',
        businessType: 'manufacturing',
        industry: 'Agro Processing',
        category: 'agriculture_and_agritech',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '100 Hebbal Industrial Area',
          city: 'Mysuru',
          district: 'Mysuru',
          state: 'Karnataka',
          pinCode: '570016',
        },
        contact: {
          email: 'accounts@cauveryagro.in',
          phone: '+919844001122',
        },
      });
    businessAId = resA.body.data.business._id;

    const resB = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_B_HEADERS)
      .send({
        businessName: 'Sahyadri Textiles',
        description: 'Cotton weaving and garment export business in Coimbatore.',
        businessType: 'manufacturing',
        industry: 'Textiles',
        category: 'textiles_and_apparel',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '25 Avinashi Road',
          city: 'Coimbatore',
          district: 'Coimbatore',
          state: 'Tamil Nadu',
          pinCode: '641004',
        },
        contact: {
          email: 'accounts@sahyadritextiles.in',
          phone: '+919842201133',
        },
      });
    businessBId = resB.body.data.business._id;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  async function createChartOfAccounts(bizId: string, headers: Record<string, string>) {
    const accountsToCreate = [
      { accountCode: 'CASH-1000', name: 'Cash on Hand', accountType: 'asset', subType: 'cash' },
      { accountCode: 'BANK-1010', name: 'HDFC Current Account', accountType: 'asset', subType: 'bank' },
      {
        accountCode: 'AR-1200',
        name: 'Accounts Receivable',
        accountType: 'asset',
        subType: 'accounts_receivable',
      },
      { accountCode: 'LOAN-2100', name: 'Working Capital Loan', accountType: 'liability', subType: 'loan' },
      {
        accountCode: 'REV-4000',
        name: 'Product Sales Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
      },
      {
        accountCode: 'EXP-5000',
        name: 'Raw Materials Expense',
        accountType: 'expense',
        subType: 'cost_of_goods_sold',
      },
    ];

    const created: Record<string, string> = {};
    for (const acc of accountsToCreate) {
      const res = await request(app)
        .post(`/api/v1/business-owner/businesses/${bizId}/financial-accounts`)
        .set(headers)
        .send(acc);
      expect(res.status).toBe(201);
      created[acc.accountCode] = res.body.data.id;
    }
    return created;
  }

  it('manages financial accounts, prevents duplicates, and blocks structural edits after posting', async () => {
    const accounts = await createChartOfAccounts(businessAId, OWNER_A_HEADERS);

    // Duplicate accountCode rejected
    const dupRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
      .set(OWNER_A_HEADERS)
      .send({
        accountCode: 'cash-1000',
        name: 'Duplicate Cash',
        accountType: 'asset',
        subType: 'cash',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_ACCOUNT_CODE');

    // Post a revenue entry touching BANK-1010 and REV-4000
    const revRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Direct bank sale of turmeric powder',
        category: 'product_sales',
        amount: '5000.00',
        currency: 'INR',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
    expect(revRes.status).toBe(201);

    // Changing currency or accountType after posting is blocked
    const lockedPatch = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts/${accounts['BANK-1010']}`)
      .set(OWNER_A_HEADERS)
      .send({ currency: 'USD' });
    expect(lockedPatch.status).toBe(409);
    expect(lockedPatch.body.error.code).toBe('ACCOUNT_HAS_POSTED_TRANSACTIONS');

    // Deactivating account with non-zero balance is blocked
    const deactivateNonZero = await request(app)
      .delete(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts/${accounts['BANK-1010']}`)
      .set(OWNER_A_HEADERS);
    expect(deactivateNonZero.status).toBe(409);
    expect(deactivateNonZero.body.error.code).toBe('ACCOUNT_NON_ZERO_BALANCE');

    // Deactivating unused account succeeds
    const deactivateUnused = await request(app)
      .delete(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts/${accounts['CASH-1000']}`)
      .set(OWNER_A_HEADERS);
    expect(deactivateUnused.status).toBe(200);
    expect(deactivateUnused.body.data.isActive).toBe(false);
  });

  it('enforces balanced entries, currency match, duplicate prevention, and cross-business isolation', async () => {
    const accountsA = await createChartOfAccounts(businessAId, OWNER_A_HEADERS);
    const accountsB = await createChartOfAccounts(businessBId, OWNER_B_HEADERS);

    // Unbalanced transaction rejected (422)
    const unbalanced = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Unbalanced journal',
        lines: [
          { accountId: accountsA['BANK-1010'], side: 'debit', amount: '100.00' },
          { accountId: accountsA['REV-4000'], side: 'credit', amount: '99.00' },
        ],
      });
    expect(unbalanced.status).toBe(422);

    const zeroValue = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Zero-value journal',
        category: 'general_journal',
        lines: [
          { accountId: accountsA['BANK-1010'], side: 'debit', amount: '0.00' },
          { accountId: accountsA['REV-4000'], side: 'credit', amount: '0.00' },
        ],
      });
    expect(zeroValue.status).toBe(422);

    // Referencing Business B's account inside Business A's ledger fails (400)
    const crossAccRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Cross business account leak attempt',
        lines: [
          { accountId: accountsB['BANK-1010'], side: 'debit', amount: '100.00' },
          { accountId: accountsA['REV-4000'], side: 'credit', amount: '100.00' },
        ],
      });
    expect(crossAccRes.status).toBe(400);
    expect(crossAccRes.body.error.code).toBe('INVALID_LEDGER_ACCOUNT');

    // Duplicate referenceNumber and idempotencyKey prevented
    const first = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Invoice #INV-101',
        category: 'product_sales',
        amount: '2500.00',
        currency: 'INR',
        paymentMethod: 'upi',
        debitAccountId: accountsA['BANK-1010'],
        revenueAccountId: accountsA['REV-4000'],
        referenceNumber: 'INV-101',
        idempotencyKey: 'idem-inv-101',
      });
    expect(first.status).toBe(201);

    const dupRef = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Duplicate Invoice #INV-101',
        category: 'product_sales',
        amount: '2500.00',
        currency: 'INR',
        paymentMethod: 'upi',
        debitAccountId: accountsA['BANK-1010'],
        revenueAccountId: accountsA['REV-4000'],
        referenceNumber: 'INV-101',
      });
    expect(dupRef.status).toBe(409);
    expect(dupRef.body.error.code).toBe('DUPLICATE_TRANSACTION_REFERENCE');

    const dupIdem = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-05T10:00:00.000Z',
        description: 'Retry Invoice #INV-101',
        category: 'product_sales',
        amount: '2500.00',
        currency: 'INR',
        paymentMethod: 'upi',
        debitAccountId: accountsA['BANK-1010'],
        revenueAccountId: accountsA['REV-4000'],
        idempotencyKey: 'idem-inv-101',
      });
    expect(dupIdem.status).toBe(409);
    expect(dupIdem.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    const journalEntry = {
      transactionDate: '2026-12-05T11:00:00.000Z',
      description: 'Paise-precision duplicate journal test',
      category: 'general_journal',
      currency: 'INR',
      status: 'posted',
      idempotencyKey: 'journal-idem-101',
      lines: [
        { accountId: accountsA['BANK-1010'], side: 'debit', amount: '1.07' },
        { accountId: accountsA['REV-4000'], side: 'credit', amount: '1.07' },
      ],
    };
    const firstJournal = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send(journalEntry);
    expect(firstJournal.status).toBe(201);
    expect(firstJournal.body.data.lines[0].amount).toBe('1.07');

    const duplicateJournal = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send(journalEntry);
    expect(duplicateJournal.status).toBe(409);
    expect(duplicateJournal.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    // Cross-business access denied for Owner B on Owner A's endpoints
    const crossList = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_B_HEADERS);
    expect(crossList.status).toBe(403);
    expect(crossList.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');

    const crossSummary = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/summary`)
      .set(OWNER_B_HEADERS);
    expect(crossSummary.status).toBe(403);
  });

  it('enforces immutable posted history, draft voiding, reversals, and adjustments', async () => {
    const accounts = await createChartOfAccounts(businessAId, OWNER_A_HEADERS);

    // 1. Draft creation -> edit -> void
    const draftRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-06T10:00:00.000Z',
        description: 'Draft purchase entry',
        status: 'draft',
        lines: [
          { accountId: accounts['EXP-5000'], side: 'debit', amount: '1000.00' },
          { accountId: accounts['CASH-1000'], side: 'credit', amount: '1000.00' },
        ],
      });
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.body.data.id;

    const editDraft = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${draftId}`)
      .set(OWNER_A_HEADERS)
      .send({ description: 'Updated draft purchase entry' });
    expect(editDraft.status).toBe(200);

    const voidDraft = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${draftId}/void`)
      .set(OWNER_A_HEADERS)
      .send({ reason: 'Entered by mistake before posting' });
    expect(voidDraft.status).toBe(200);
    expect(voidDraft.body.data.status).toBe('voided');

    // 2. Posted transaction cannot be edited or voided; must be reversed or adjusted
    const postedRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-06T12:00:00.000Z',
        description: 'Wholesale order',
        category: 'product_sales',
        amount: '4000.00',
        currency: 'INR',
        paymentMethod: 'bank_transfer',
        debitAccountId: accounts['BANK-1010'],
        revenueAccountId: accounts['REV-4000'],
      });
    const postedId = postedRes.body.data.id;

    const editPosted = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${postedId}`)
      .set(OWNER_A_HEADERS)
      .send({ description: 'Silent mutation attempt' });
    expect(editPosted.status).toBe(409);
    expect(editPosted.body.error.code).toBe('IMMUTABLE_POSTED_TRANSACTION');

    const voidPosted = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${postedId}/void`)
      .set(OWNER_A_HEADERS)
      .send({ reason: 'Attempt to void posted entry' });
    expect(voidPosted.status).toBe(409);
    expect(voidPosted.body.error.code).toBe('IMMUTABLE_POSTED_TRANSACTION');

    // Reverse posted transaction -> zeros net balances cleanly
    const reverseRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${postedId}/reverse`)
      .set(OWNER_A_HEADERS)
      .send({ reason: 'Customer cancelled order before dispatch' });
    expect(reverseRes.status).toBe(201);
    expect(reverseRes.body.data.original.status).toBe('reversed');
    expect(reverseRes.body.data.reversal.entryType).toBe('reversal');
    expect(reverseRes.body.data.reversal.status).toBe('posted');

    // Double reversal blocked
    const doubleReverse = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${postedId}/reverse`)
      .set(OWNER_A_HEADERS)
      .send({ reason: 'Second reversal attempt' });
    expect(doubleReverse.status).toBe(409);
    expect(doubleReverse.body.error.code).toBe('ALREADY_REVERSED');

    const bankAcc = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts/${accounts['BANK-1010']}`)
      .set(OWNER_A_HEADERS);
    expect(bankAcc.body.data.netBalance).toBe('0.00');
  });

  it('strictly separates Profit from Cash Flow, verifies Trial Balance, and writes audit logs', async () => {
    const accounts = await createChartOfAccounts(businessAId, OWNER_A_HEADERS);

    // 1. Credit sale of INR 10,000.00 (Revenue increases profit, NO cash flow yet)
    const creditSale = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/revenue`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-07T10:00:00.000Z',
        description: 'Credit invoice to distributor',
        category: 'product_sales',
        amount: '10000.00',
        currency: 'INR',
        paymentMethod: 'credit_account',
        debitAccountId: accounts['AR-1200'],
        revenueAccountId: accounts['REV-4000'],
      });
    expect(creditSale.status).toBe(201);

    // 2. Working capital loan receipt of INR 50,000.00 into Bank (Cash inflow, NOT profit)
    const loanReceipt = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-07T11:00:00.000Z',
        description: 'Working capital loan disbursement',
        category: 'general_journal',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '50000.00' },
          { accountId: accounts['LOAN-2100'], side: 'credit', amount: '50000.00' },
        ],
      });
    expect(loanReceipt.status).toBe(201);

    // 3. Raw material expense paid in cash: INR 2,500.00 (Reduces both profit and cash flow)
    const expense = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/expenses`)
      .set(OWNER_A_HEADERS)
      .send({
        transactionDate: '2026-12-07T12:00:00.000Z',
        description: 'Purchased raw grain batch',
        category: 'raw_materials',
        amount: '2500.00',
        currency: 'INR',
        paymentMethod: 'cash',
        expenseAccountId: accounts['EXP-5000'],
        creditAccountId: accounts['CASH-1000'],
      });
    expect(expense.status).toBe(201);

    // 4. Adjustment entry of INR 500.00 additional freight expense via bank on the expense entry
    const adjustment = await request(app)
      .post(
        `/api/v1/business-owner/businesses/${businessAId}/ledger/transactions/${expense.body.data.id}/adjust`
      )
      .set(OWNER_A_HEADERS)
      .send({
        reason: 'Include missed unloading charge',
        transactionDate: '2026-12-07T13:00:00.000Z',
        description: 'Unloading charge adjustment',
        lines: [
          { accountId: accounts['EXP-5000'], side: 'debit', amount: '500.00' },
          { accountId: accounts['BANK-1010'], side: 'credit', amount: '500.00' },
        ],
      });
    expect(adjustment.status).toBe(201);
    expect(adjustment.body.data.entryType).toBe('adjustment');

    const trialBalanceRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/trial-balance?currency=INR`)
      .set(OWNER_A_HEADERS);
    expect(trialBalanceRes.status).toBe(200);
    expect(trialBalanceRes.body.data.isBalanced).toBe(true);
    expect(trialBalanceRes.body.data.totalDebits).toBe('63000.00');
    expect(trialBalanceRes.body.data.totalCredits).toBe('63000.00');

    const summaryRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/summary?currency=INR`)
      .set(OWNER_A_HEADERS);
    expect(summaryRes.status).toBe(200);

    // Profit = 10000.00 - (2500.00 + 500.00) = 7000.00
    expect(summaryRes.body.data.profitAndLoss).toEqual({
      totalRevenue: '10000.00',
      totalExpenses: '3000.00',
      netProfit: '7000.00',
    });

    // Cash Flow = +50000.00 (loan) - 2500.00 (cash) - 500.00 (bank) = 47000.00
    expect(summaryRes.body.data.cashFlow).toEqual({
      cashInflows: '50000.00',
      cashOutflows: '3000.00',
      netCashFlow: '47000.00',
      closingCashBalance: '47000.00',
    });

    const auditCount = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: { $in: ['financial_account', 'ledger_transaction'] },
    });
    expect(auditCount).toBeGreaterThanOrEqual(10);
  });

  it('rolls back partial writes cleanly when an error occurs inside runInTransaction', async () => {
    const business = await BusinessModel.findById(businessAId);
    expect(business).not.toBeNull();

    await expect(
      runInTransaction(async (session) => {
        await FinancialAccountModel.create(
          [
            {
              businessId: business!._id,
              ownerId: business!.ownerId,
              accountCode: 'TEMP-9999',
              name: 'Should Roll Back',
              accountType: 'asset',
              normalBalance: 'debit',
              subType: 'cash',
              currency: 'INR',
              isCashEquivalent: true,
              createdBy: business!.ownerId,
            },
          ],
          { session }
        );
        throw new Error('Simulated mid-transaction failure');
      })
    ).rejects.toThrow('Simulated mid-transaction failure');

    const rolledBack = await FinancialAccountModel.findOne({
      businessId: businessAId,
      accountCode: 'TEMP-9999',
    });
    expect(rolledBack).toBeNull();
  });
});
