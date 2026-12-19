import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BusinessModel,
  FinancialAccountModel,
  LedgerTransactionModel,
  getWorkingCapitalBalances,
} from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

describe('Working capital financial intelligence integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let businessAId: string;
  let businessBId: string;
  let accountsA: Record<string, mongoose.Types.ObjectId>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const createBusiness = async (ownerId: string, suffix: string) => {
      const business = await BusinessModel.create({
        ownerId,
        businessName: `Financial Intelligence ${suffix}`,
        description: 'Financial intelligence test business.',
        businessType: 'manufacturing',
        industry: 'Manufacturing',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: '1 Test Road',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          country: 'India',
        },
        contact: { email: `${suffix.toLowerCase()}@example.test`, phone: '+911234567890' },
      });
      return business._id.toString();
    };

    businessAId = await createBusiness('owner-a', 'A');
    businessBId = await createBusiness('owner-b', 'B');

    const createAccount = async (
      businessId: string,
      accountCode: string,
      accountType: 'asset' | 'liability' | 'revenue' | 'expense',
      subType: 'accounts_receivable' | 'accounts_payable' | 'operating_revenue' | 'operating_expense',
      currency: 'INR' | 'USD' = 'INR'
    ) => {
      const account = await FinancialAccountModel.create({
        businessId,
        ownerId: businessId === businessAId ? 'owner-a' : 'owner-b',
        accountCode,
        name: accountCode,
        accountType,
        subType,
        currency,
        createdBy: businessId === businessAId ? 'owner-a' : 'owner-b',
      });
      return account._id;
    };

    accountsA = {
      receivable: await createAccount(businessAId, 'AR-100', 'asset', 'accounts_receivable'),
      payable: await createAccount(businessAId, 'AP-200', 'liability', 'accounts_payable'),
      revenue: await createAccount(businessAId, 'REV-400', 'revenue', 'operating_revenue'),
      expense: await createAccount(businessAId, 'EXP-500', 'expense', 'operating_expense'),
    };
    const businessBReceivable = await createAccount(
      businessBId,
      'AR-100',
      'asset',
      'accounts_receivable'
    );
    const businessBRevenue = await createAccount(
      businessBId,
      'REV-400',
      'revenue',
      'operating_revenue'
    );
    const businessAUsdReceivable = await createAccount(
      businessAId,
      'AR-USD',
      'asset',
      'accounts_receivable',
      'USD'
    );
    const businessAUsdRevenue = await createAccount(
      businessAId,
      'REV-USD',
      'revenue',
      'operating_revenue',
      'USD'
    );

    const createTransaction = async (params: {
      businessId: string;
      number: string;
      date: string;
      currency?: 'INR' | 'USD';
      lines: Array<{
        accountId: mongoose.Types.ObjectId;
        accountCode: string;
        accountType: 'asset' | 'liability' | 'revenue' | 'expense';
        side: 'debit' | 'credit';
        amount: string;
      }>;
    }) => {
      const ownerId = params.businessId === businessAId ? 'owner-a' : 'owner-b';
      await LedgerTransactionModel.create({
        businessId: params.businessId,
        ownerId,
        transactionNumber: params.number,
        entryType: 'journal',
        transactionDate: new Date(params.date),
        description: params.number,
        category: 'general_journal',
        currency: params.currency ?? 'INR',
        status: 'posted',
        lines: params.lines.map((line) => ({
          ...line,
          accountName: line.accountCode,
          amount: mongoose.Types.Decimal128.fromString(line.amount),
        })),
        totalDebit: mongoose.Types.Decimal128.fromString('0.00'),
        totalCredit: mongoose.Types.Decimal128.fromString('0.00'),
        createdBy: ownerId,
      });
    };

    const entryDate = '2026-04-01T12:00:00.000Z';
    await createTransaction({
      businessId: businessAId,
      number: 'A-SALE',
      date: entryDate,
      lines: [
        { accountId: accountsA.receivable, accountCode: 'AR-100', accountType: 'asset', side: 'debit', amount: '100.05' },
        { accountId: accountsA.revenue, accountCode: 'REV-400', accountType: 'revenue', side: 'credit', amount: '100.05' },
      ],
    });
    await createTransaction({
      businessId: businessAId,
      number: 'A-REFUND',
      date: entryDate,
      lines: [
        { accountId: accountsA.revenue, accountCode: 'REV-400', accountType: 'revenue', side: 'debit', amount: '20.02' },
        { accountId: accountsA.receivable, accountCode: 'AR-100', accountType: 'asset', side: 'credit', amount: '20.02' },
      ],
    });
    await createTransaction({
      businessId: businessAId,
      number: 'A-EXPENSE',
      date: entryDate,
      lines: [
        { accountId: accountsA.expense, accountCode: 'EXP-500', accountType: 'expense', side: 'debit', amount: '500.06' },
        { accountId: accountsA.payable, accountCode: 'AP-200', accountType: 'liability', side: 'credit', amount: '500.06' },
      ],
    });
    await createTransaction({
      businessId: businessAId,
      number: 'A-EXPENSE-REVERSAL',
      date: entryDate,
      lines: [
        { accountId: accountsA.payable, accountCode: 'AP-200', accountType: 'liability', side: 'debit', amount: '100.01' },
        { accountId: accountsA.expense, accountCode: 'EXP-500', accountType: 'expense', side: 'credit', amount: '100.01' },
      ],
    });
    await createTransaction({
      businessId: businessAId,
      number: 'A-FUTURE-SALE',
      date: '2026-04-02T00:00:00.000Z',
      lines: [
        { accountId: accountsA.receivable, accountCode: 'AR-100', accountType: 'asset', side: 'debit', amount: '70.00' },
        { accountId: accountsA.revenue, accountCode: 'REV-400', accountType: 'revenue', side: 'credit', amount: '70.00' },
      ],
    });
    await createTransaction({
      businessId: businessBId,
      number: 'B-SALE',
      date: entryDate,
      lines: [
        { accountId: businessBReceivable, accountCode: 'AR-100', accountType: 'asset', side: 'debit', amount: '999.99' },
        { accountId: businessBRevenue, accountCode: 'REV-400', accountType: 'revenue', side: 'credit', amount: '999.99' },
      ],
    });
    await createTransaction({
      businessId: businessAId,
      number: 'A-USD-SALE',
      date: entryDate,
      currency: 'USD',
      lines: [
        { accountId: businessAUsdReceivable, accountCode: 'AR-USD', accountType: 'asset', side: 'debit', amount: '9.99' },
        { accountId: businessAUsdRevenue, accountCode: 'REV-USD', accountType: 'revenue', side: 'credit', amount: '9.99' },
      ],
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('reads business-isolated balances as of the cutoff, netting refunds and reversals', async () => {
    const result = await getWorkingCapitalBalances(businessAId, {
      currency: 'INR',
      asOfDate: new Date('2026-04-01T23:59:59.999Z'),
    });

    expect(result.accountsReceivable).toEqual({
      amount: '80.03',
      accountCount: 1,
      isAvailable: true,
    });
    expect(result.accountsPayable).toEqual({
      amount: '400.05',
      accountCount: 1,
      isAvailable: true,
    });
    expect(result.duplicateTransactionCount).toBe(0);
    expect(result.unclassifiedAccountCount).toBe(0);

    const usdResult = await getWorkingCapitalBalances(businessAId, {
      currency: 'USD',
      asOfDate: new Date('2026-04-01T23:59:59.999Z'),
    });
    expect(usdResult.accountsReceivable.amount).toBe('9.99');
    expect(usdResult.accountsPayable.isAvailable).toBe(false);
  });

  it('reports absent receivable/payable configuration as unavailable rather than a measured zero', async () => {
    const result = await getWorkingCapitalBalances(businessBId, {
      currency: 'INR',
      asOfDate: new Date('2026-04-01T23:59:59.999Z'),
    });

    expect(result.accountsReceivable.amount).toBe('999.99');
    expect(result.accountsReceivable.isAvailable).toBe(true);
    expect(result.accountsPayable).toEqual({
      amount: '0.00',
      accountCount: 0,
      isAvailable: false,
    });
  });
});
