import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  CentralRiskAssessmentAdapter,
  FinancialRiskAssessmentRequest,
} from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';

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
      if (!req.user || !roles.includes(req.user.role)) {
        next(new ForbiddenError('Insufficient test role', 'FORBIDDEN_ROLE'));
        return;
      }
      next();
    },
  };
}

const OWNER_A = {
  'x-test-user-id': 'risk-owner-a',
  'x-test-user-role': 'business_owner',
};
const OWNER_B = {
  'x-test-user-id': 'risk-owner-b',
  'x-test-user-role': 'business_owner',
};

const validAssessment = {
  score: 42,
  category: 'moderate',
  topReasons: ['reason one', 'reason two', 'reason three'] as [string, string, string],
  redFlags: [],
  modelVersion: 'central-model-version',
};

describe('Business financial risk integration boundary', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let businessBId: string;
  let capturedRequest: FinancialRiskAssessmentRequest | undefined;
  let adapter: CentralRiskAssessmentAdapter;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_risk_test' });
    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        riskAssessmentAdapter: {
          assessFinancialRisk: async (financialRequest) => {
            capturedRequest = financialRequest;
            return validAssessment;
          },
        },
      },
    });
  });

  beforeEach(async () => {
    capturedRequest = undefined;
    adapter = {
      assessFinancialRisk: async (financialRequest) => {
        capturedRequest = financialRequest;
        return validAssessment;
      },
    };
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const createBusiness = async (owner: typeof OWNER_A, businessName: string) => {
      const response = await request(app)
        .post('/api/v1/business-owner/businesses')
        .set(owner)
        .send({
          businessName,
          description: 'Risk adapter test business',
          businessType: 'manufacturing',
          industry: 'Agriculture',
          category: 'manufacturing_and_industrial',
          ownershipStructure: 'proprietorship',
          address: {
            line1: '1 Test Road',
            city: 'Mysuru',
            district: 'Mysuru',
            state: 'Karnataka',
            pinCode: '570016',
          },
          contact: { email: `${owner['x-test-user-id']}@example.test`, phone: '+919845000099' },
        });
      expect(response.status).toBe(201);
      return response.body.data.business._id as string;
    };

    businessAId = await createBusiness(OWNER_A, 'Risk Test Business A');
    businessBId = await createBusiness(OWNER_B, 'Risk Test Business B');
    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        riskAssessmentAdapter: adapter,
      },
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('passes validated financial period and explicit missing values to the adapter', async () => {
    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ai/financial-risk-assessment`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(200);
    expect(capturedRequest?.businessId).toBe(businessAId);
    expect(capturedRequest?.financialYear).toBe('FY2026-27');
    expect(capturedRequest?.currency).toBe('INR');
    expect(capturedRequest?.metrics.totalRevenue).toMatchObject({
      value: null,
      availability: 'missing',
    });
    expect(capturedRequest?.completeness.missingMetrics).toContain('totalRevenue');
    expect(response.body.data.riskAssessment.modelVersion).toBe('central-model-version');
  });

  it('passes actual classified ledger totals without losing paise precision', async () => {
    const accountIds: Record<string, string> = {};
    const accounts = [
      { accountCode: 'RISK-BANK', name: 'Cash at bank', accountType: 'asset', subType: 'bank' },
      {
        accountCode: 'RISK-REV',
        name: 'Sales revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
      },
      {
        accountCode: 'RISK-COGS',
        name: 'Cost of goods sold',
        accountType: 'expense',
        subType: 'cost_of_goods_sold',
      },
      {
        accountCode: 'RISK-OPEX',
        name: 'Operating expense',
        accountType: 'expense',
        subType: 'operating_expense',
      },
    ];

    for (const account of accounts) {
      const response = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(account);
      expect(response.status).toBe(201);
      accountIds[account.accountCode] = response.body.data.id;
    }

    const postTransaction = async (
      description: string,
      date: string,
      lines: Array<{ accountId: string; side: 'debit' | 'credit'; amount: string }>
    ) => {
      const response = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
        .set(OWNER_A)
        .send({
          transactionDate: date,
          description,
          category: 'general_journal',
          paymentMethod: 'bank_transfer',
          status: 'posted',
          lines,
        });
      expect(response.status).toBe(201);
    };

    await postTransaction('Risk integration revenue', '2026-04-10T09:00:00.000Z', [
      { accountId: accountIds['RISK-BANK'], side: 'debit', amount: '15000.25' },
      { accountId: accountIds['RISK-REV'], side: 'credit', amount: '15000.25' },
    ]);
    await postTransaction('Risk integration COGS', '2026-04-11T09:00:00.000Z', [
      { accountId: accountIds['RISK-COGS'], side: 'debit', amount: '4000.15' },
      { accountId: accountIds['RISK-BANK'], side: 'credit', amount: '4000.15' },
    ]);
    await postTransaction('Risk integration operating cost', '2026-04-12T09:00:00.000Z', [
      { accountId: accountIds['RISK-OPEX'], side: 'debit', amount: '2000.10' },
      { accountId: accountIds['RISK-BANK'], side: 'credit', amount: '2000.10' },
    ]);

    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ai/financial-risk-assessment`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(200);
    expect(capturedRequest?.metrics.totalRevenue).toMatchObject({
      value: '15000.25',
      availability: 'actual',
    });
    expect(capturedRequest?.metrics.totalExpenses).toMatchObject({
      value: '6000.25',
      availability: 'actual',
    });
    expect(capturedRequest?.metrics.grossProfit.value).toBe('11000.10');
    expect(capturedRequest?.metrics.operatingProfit.value).toBe('9000.00');
    expect(capturedRequest?.metrics.netProfit.value).toBe('9000.00');
    expect(capturedRequest?.metrics.netCashFlow.value).toBe('9000.00');
    expect(capturedRequest?.completeness.currentPeriodTotalsComplete).toBe(true);
    expect(capturedRequest?.metrics.activeLoanPrincipalOutstanding.basis).toBe(
      'current_snapshot'
    );
    expect(capturedRequest?.dataSources.some((source) => source.observationDate !== null)).toBe(
      true
    );
  });

  it('rejects cross-business access before calling the adapter', async () => {
    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessBId}/ai/financial-risk-assessment`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(403);
    expect(capturedRequest).toBeUndefined();
  });

  it('rejects roles without business-owner financial access', async () => {
    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ai/financial-risk-assessment`)
      .set({ 'x-test-user-id': 'risk-investor', 'x-test-user-role': 'investor' })
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(403);
    expect(capturedRequest).toBeUndefined();
  });

  it('returns service unavailable when no central adapter is configured', async () => {
    app = createApp({ routerOptions: { auth: createTestAuthMiddleware() } });
    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ai/financial-risk-assessment`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(503);
  });

  it('rejects malformed normalized central responses', async () => {
    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        riskAssessmentAdapter: {
          assessFinancialRisk: async () => ({ score: 'not-a-number' }),
        },
      },
    });
    const response = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ai/financial-risk-assessment`)
      .set(OWNER_A)
      .send({ financialYear: 'FY2026-27', currency: 'INR' });

    expect(response.status).toBe(502);
  });
});
