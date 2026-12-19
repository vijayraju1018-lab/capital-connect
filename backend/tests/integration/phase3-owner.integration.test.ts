import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { AiProvider, AnalystFacts } from '../../src/modules/ai/aiProvider';
import { AuditLogModel } from '../../src/modules/audit/audit.models';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import { BusinessModel } from '../../src/modules/business/business.models';
import {
  detectExpenseAnomalies,
  buildFinancialSummary,
} from '../../src/modules/finance/finance.calc';
import { FinancialRecordModel } from '../../src/modules/finance/finance.models';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

class CapturingProvider implements AiProvider {
  readonly name = 'openai' as const;
  captured: AnalystFacts[] = [];
  isConfigured() {
    return true;
  }
  async explain(facts: AnalystFacts) {
    this.captured.push(facts);
    return {
      narrative: 'Test narrative from provided facts only.',
      provider: this.name,
      model: 'test',
    };
  }
}

describe('Phase 3 Owner Finance, Analytics, AI Isolation & Investor Enquiries (lbi_test)', () => {
  let dbCtx: TestDbContext;
  const provider = new CapturingProvider();
  let app: ReturnType<typeof createApp>;
  let appNoAi: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    const emailAdapter = new InMemoryEmailAdapter();
    app = createApp({ config: dbCtx.config, emailAdapter, aiProvider: provider });
    appNoAi = createApp({ config: dbCtx.config, emailAdapter, aiProvider: null });
  });
  beforeEach(async () => {
    await clearTestCollections();
    provider.captured = [];
  });
  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  async function seed(email: string, role: Role) {
    const password = 'Phase3Secure#2026!';
    const user = await UserModel.create({
      email,
      fullName: `T ${role}`,
      passwordHash: await hashPassword(password),
      role,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });
    const r = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(r.status).toBe(200);
    return { userId: user._id.toString(), token: r.body.data.accessToken as string };
  }

  async function newBusiness(token: string, slug: string) {
    const r = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        legalName: `Firm ${slug}`,
        slug,
        categoryName: 'Mechanical Fabrication',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'Guntur',
        city: 'Guntur',
        isIndustrial: true,
      });
    expect(r.status).toBe(201);
    return r.body.data.id as string;
  }

  const post = (token: string, path: string, body: unknown, a = app) =>
    request(a)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send(body as object);
  const get = (token: string, path: string, a = app) =>
    request(a).get(path).set('Authorization', `Bearer ${token}`);

  it('calculates P&L, cash flow, receivables and payables exactly in integer paise', async () => {
    const owner = await seed('fin@lbi.test', 'BUSINESS_OWNER');
    const biz = await newBusiness(owner.token, 'fin-firm');
    const base = `/api/v1/owner/${biz}/finance/records`;

    const sale = await post(owner.token, base, {
      kind: 'SALE',
      category: 'Fabrication',
      amountPaise: 1000000,
      paidAmountPaise: 400000,
      occurredOn: '2026-04-10',
      bankReference: 'UTR123',
    });
    expect(sale.status).toBe(201);
    expect(sale.body.data.record.paymentStatus).toBe('PARTIAL');
    expect(sale.body.data.record.financialYear).toBe('FY2026-27');

    await post(owner.token, base, {
      kind: 'PURCHASE',
      category: 'Steel',
      amountPaise: 300000,
      paidAmountPaise: 300000,
      occurredOn: '2026-04-15',
    });
    await post(owner.token, base, {
      kind: 'EXPENSE',
      category: 'Power',
      amountPaise: 100000,
      occurredOn: '2026-05-02',
    });

    // Overpaying a payment is refused; paying the exact balance closes the receivable
    const over = await post(owner.token, `${base}/${sale.body.data.record._id}/payments`, {
      amountPaise: 600001,
    });
    expect(over.status).toBe(400);

    const s = await get(
      owner.token,
      `/api/v1/owner/${biz}/analytics/financial-summary?fy=FY2026-27`,
    );
    expect(s.status).toBe(200);
    expect(s.body.data.totals).toMatchObject({
      revenuePaise: 1000000,
      cogsPaise: 300000,
      expensePaise: 100000,
      grossProfitPaise: 700000,
      netProfitPaise: 600000,
      cashInPaise: 400000,
      cashOutPaise: 300000,
      netCashFlowPaise: 100000,
    });
    expect(s.body.data.receivablesPaise).toBe(600000);
    expect(s.body.data.payablesPaise).toBe(100000);
    expect(s.body.data.months.map((m: { month: string }) => m.month)).toEqual([
      '2026-04',
      '2026-05',
    ]);

    const pay = await post(owner.token, `${base}/${sale.body.data.record._id}/payments`, {
      amountPaise: 600000,
      mode: 'UPI',
      bankReference: 'UPI-9',
    });
    expect(pay.body.data.record.paymentStatus).toBe('PAID');

    const out = await get(owner.token, `${base}?outstanding=true`);
    expect(out.body.data.records).toHaveLength(1); // only the unpaid expense remains
    expect(await AuditLogModel.countDocuments({ action: 'FINANCIAL_RECORD_CREATED' })).toBe(3);
  });

  it('rejects invalid money, FY range and non-owner roles', async () => {
    const owner = await seed('val@lbi.test', 'BUSINESS_OWNER');
    const investor = await seed('inv-val@lbi.test', 'INVESTOR');
    const biz = await newBusiness(owner.token, 'val-firm');
    const base = `/api/v1/owner/${biz}/finance/records`;

    expect(
      (
        await post(owner.token, base, {
          kind: 'SALE',
          category: 'x1',
          amountPaise: 10.5,
          occurredOn: '2026-04-10',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(owner.token, base, {
          kind: 'SALE',
          category: 'x1',
          amountPaise: -5,
          occurredOn: '2026-04-10',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(owner.token, base, {
          kind: 'SALE',
          category: 'x1',
          amountPaise: 100,
          paidAmountPaise: 200,
          occurredOn: '2026-04-10',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await get(
          owner.token,
          `/api/v1/owner/${biz}/analytics/financial-summary?from=2026-06-01&to=2026-05-01`,
        )
      ).status,
    ).toBe(400);
    expect((await get(investor.token, base)).status).toBe(403);
  });

  it('prevents cross-business access to finance, analytics, payments and AI', async () => {
    const a = await seed('xa@lbi.test', 'BUSINESS_OWNER');
    const b = await seed('xb@lbi.test', 'BUSINESS_OWNER');
    const bizA = await newBusiness(a.token, 'x-firm-a');
    const bizB = await newBusiness(b.token, 'x-firm-b');

    const recA = await post(a.token, `/api/v1/owner/${bizA}/finance/records`, {
      kind: 'SALE',
      category: 'Secret A',
      amountPaise: 111111,
      occurredOn: '2026-04-10',
    });
    await post(b.token, `/api/v1/owner/${bizB}/finance/records`, {
      kind: 'SALE',
      category: 'Secret B',
      amountPaise: 987654321,
      occurredOn: '2026-04-11',
    });

    expect((await get(b.token, `/api/v1/owner/${bizA}/finance/records`)).status).toBe(403);
    expect((await get(b.token, `/api/v1/owner/${bizA}/analytics/financial-summary`)).status).toBe(
      403,
    );
    expect((await get(b.token, `/api/v1/owner/${bizA}/analytics/operations`)).status).toBe(403);
    expect((await post(b.token, `/api/v1/owner/${bizA}/ai/analysis`, {})).status).toBe(403);
    // IDOR via record id: B's own businessId but A's record id -> not found, no mutation
    const idor = await post(
      b.token,
      `/api/v1/owner/${bizB}/finance/records/${recA.body.data.record._id}/payments`,
      { amountPaise: 100 },
    );
    expect(idor.status).toBe(404);
    expect((await FinancialRecordModel.findById(recA.body.data.record._id))!.paidAmountPaise).toBe(
      0,
    );
    expect(provider.captured).toHaveLength(0); // blocked AI call sent nothing to the provider

    // AI for A sends only A's aggregates
    const ai = await post(a.token, `/api/v1/owner/${bizA}/ai/analysis`, { fy: 'FY2026-27' });
    expect(ai.status).toBe(200);
    expect(ai.body.data.ai.available).toBe(true);
    expect(provider.captured).toHaveLength(1);
    const sent = JSON.stringify(provider.captured[0]);
    expect(sent).toContain('111111');
    expect(sent).not.toContain('987654321');
    expect(sent).not.toContain('Secret');
    expect(sent).not.toMatch(/token|password|apikey/i);
  });

  it('shows a clear unavailable state with deterministic analytics when AI is not configured', async () => {
    const o = await seed('noai@lbi.test', 'BUSINESS_OWNER');
    const biz = await newBusiness(o.token, 'noai-firm');
    const r = await post(o.token, `/api/v1/owner/${biz}/ai/analysis`, {}, appNoAi);
    expect(r.status).toBe(200);
    expect(r.body.data.ai.available).toBe(false);
    expect(r.body.data.ai.reason).toMatch(/not configured/i);
    expect(r.body.data.deterministic.facts.dataGaps.length).toBeGreaterThan(0);
  });

  it('flags expense anomalies only with enough data and never invents them', () => {
    const mk = (month: string, e: number) => ({ month, expensePaise: e }) as never;
    expect(detectExpenseAnomalies([mk('2026-04', 100), mk('2026-05', 900)])).toEqual([]);
    const flagged = detectExpenseAnomalies([
      mk('2026-04', 100),
      mk('2026-05', 100),
      mk('2026-06', 500),
    ]);
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.month).toBe('2026-06');
    expect(buildFinancialSummary([]).totals.netProfitPaise).toBe(0);
  });

  it('serves active agreements through sanitizeFilter-safe $in queries (regression)', async () => {
    const admin = await seed('agr-admin@lbi.test', 'ADMIN');
    const investor = await seed('agr-inv@lbi.test', 'INVESTOR');
    const t = await post(admin.token, '/api/v1/agreements/templates', {
      code: 'REG_TERMS',
      category: 'INVESTOR_AGREEMENT',
      title: 'Regression Terms',
      applicableRoles: ['INVESTOR'],
    });
    await post(admin.token, '/api/v1/agreements/versions', {
      templateId: t.body.data.id,
      versionNumber: '1.0.0',
      effectiveDate: '2026-04-01',
      contentMarkdown: '# Terms\nRegression content.',
    });
    const r = await get(investor.token, '/api/v1/agreements/active');
    expect(r.status).toBe(200);
    expect(r.body.data.agreements).toHaveLength(1);
  });

  it('supports investor enquiry workflow: investor interest -> owner review -> owner reply, isolated per business', async () => {
    const owner = await seed('ir-owner@lbi.test', 'BUSINESS_OWNER');
    const other = await seed('ir-other@lbi.test', 'BUSINESS_OWNER');
    const investor = await seed('ir-inv@lbi.test', 'INVESTOR');
    const biz = await newBusiness(owner.token, 'ir-firm');
    const otherBiz = await newBusiness(other.token, 'ir-other-firm');
    await BusinessModel.updateOne(
      { _id: biz },
      { status: 'ACTIVE', visibilityTier: 'INVESTOR_DISCLOSED' },
    );

    const interest = await post(investor.token, '/api/v1/investors/interests', {
      businessId: biz,
      note: 'Interested in capacity expansion',
    });
    expect(interest.status).toBe(201);

    const list = await get(owner.token, `/api/v1/owner/${biz}/investor-interests`);
    expect(list.status).toBe(200);
    expect(list.body.data.interests).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain('investorUserId');

    // another owner cannot see or reply
    expect((await get(other.token, `/api/v1/owner/${biz}/investor-interests`)).status).toBe(403);
    const crossReply = await post(
      other.token,
      `/api/v1/owner/${otherBiz}/investor-interests/${interest.body.data.id}/messages`,
      { body: 'hi' },
    );
    expect(crossReply.status).toBe(404);

    const reply = await post(
      owner.token,
      `/api/v1/owner/${biz}/investor-interests/${interest.body.data.id}/messages`,
      {
        body: 'Thanks, we can share disclosed financials.',
      },
    );
    expect(reply.status).toBe(201);
    expect(await AuditLogModel.countDocuments({ action: 'INVESTOR_ENQUIRY_RESPONDED' })).toBe(1);
    // investors cannot use owner endpoints
    expect((await get(investor.token, `/api/v1/owner/${biz}/investor-interests`)).status).toBe(403);
  });
});
