import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { AiProvider, AnalystFacts } from '../../src/modules/ai/aiProvider';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import { BusinessDocumentModel, BusinessModel } from '../../src/modules/business/business.models';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

class StubInvestorAi implements AiProvider {
  readonly name = 'grok' as const;
  calls = 0;
  isConfigured() {
    return true;
  }
  async explain(facts: AnalystFacts) {
    this.calls += 1;
    return {
      narrative: `Research summary for ${facts.periodLabel} based strictly on disclosed records.`,
      provider: this.name,
      model: 'grok-test',
    };
  }
}

describe('Phase 4 Investor Portal: Discovery, Due Diligence, Comparisons, Comms, Portfolio & Isolation (lbi_test)', () => {
  let dbCtx: TestDbContext;
  const aiStub = new StubInvestorAi();
  let app: ReturnType<typeof createApp>;
  let appNoAi: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    const email = new InMemoryEmailAdapter();
    app = createApp({ config: dbCtx.config, emailAdapter: email, aiProvider: aiStub });
    appNoAi = createApp({ config: dbCtx.config, emailAdapter: email, aiProvider: null });
  });
  beforeEach(async () => {
    await clearTestCollections();
    aiStub.calls = 0;
  });
  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  async function seed(email: string, role: Role) {
    const password = 'InvestorP4#2026!';
    const user = await UserModel.create({
      email,
      fullName: `User ${email}`,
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

  async function createVerifiedBusiness(ownerToken: string, slug: string, district: string) {
    const r = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        legalName: `Enterprise ${slug}`,
        slug,
        categoryName: 'Mechanical Fabrication',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district,
        city: district,
        isIndustrial: true,
      });
    expect(r.status).toBe(201);
    const id = r.body.data.id as string;
    await BusinessModel.updateOne(
      { _id: id },
      { status: 'ACTIVE', visibilityTier: 'INVESTOR_DISCLOSED' },
    );
    return id;
  }

  it('tracks investor onboarding checklist, filters disclosed opportunities, and blocks private/draft businesses and owner-only docs', async () => {
    const owner = await seed('p4-owner@lbi.test', 'BUSINESS_OWNER');
    const invA = await seed('p4-invA@lbi.test', 'INVESTOR');
    const customer = await seed('p4-cust@lbi.test', 'CUSTOMER');

    // Customer cannot access investor discovery (RBAC)
    expect(
      (
        await request(app)
          .get('/api/v1/investors/opportunities')
          .set('Authorization', `Bearer ${customer.token}`)
      ).status,
    ).toBe(403);

    // Onboarding status starts incomplete
    const status0 = await request(app)
      .get('/api/v1/investors/onboarding-status')
      .set('Authorization', `Bearer ${invA.token}`);
    expect(status0.status).toBe(200);
    expect(status0.body.data.steps.profileCompleted).toBe(false);

    // Complete profile & preferences
    await request(app)
      .put('/api/v1/investors/profile')
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ displayName: 'Andhra Angel Syndicate', investorType: 'ANGEL' });
    await request(app)
      .put('/api/v1/investors/preferences')
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ preferredStates: ['Andhra Pradesh'], riskAppetite: 'MODERATE' });

    const status1 = await request(app)
      .get('/api/v1/investors/onboarding-status')
      .set('Authorization', `Bearer ${invA.token}`);
    expect(status1.body.data.steps.profileCompleted).toBe(true);
    expect(status1.body.data.steps.preferencesCompleted).toBe(true);

    // Create 1 private DRAFT business + 1 verified INVESTOR_DISCLOSED business
    const draftRes = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        legalName: 'Private Draft Co',
        slug: 'private-draft-co',
        categoryName: 'Foundry',
        entityType: 'LLP',
        state: 'Andhra Pradesh',
        district: 'Guntur',
        city: 'Guntur',
      });
    const draftId = draftRes.body.data.id as string;
    const disclosedId = await createVerifiedBusiness(owner.token, 'vizag-turbine', 'Visakhapatnam');

    // Upload 1 OWNER_ADMIN_ONLY doc + 1 INVESTOR_AUTHORIZED doc on disclosed business
    await BusinessDocumentModel.create([
      {
        businessId: disclosedId,
        ownerUserId: owner.userId,
        uploadedBy: owner.userId,
        documentType: 'PAN_CARD',
        fileName: 'secret-pan.pdf',
        storageKey: 'private/pan.pdf',
        sha256Checksum: 'a'.repeat(64),
        mimeType: 'application/pdf',
        sizeBytes: 1000,
        accessLevel: 'OWNER_ADMIN_ONLY',
      },
      {
        businessId: disclosedId,
        ownerUserId: owner.userId,
        uploadedBy: owner.userId,
        documentType: 'FINANCIAL_STATEMENT',
        fileName: 'fy26-summary.pdf',
        storageKey: 'disclosed/fy26.pdf',
        sha256Checksum: 'b'.repeat(64),
        mimeType: 'application/pdf',
        sizeBytes: 2000,
        accessLevel: 'INVESTOR_AUTHORIZED',
      },
    ]);

    // Discovery must return ONLY disclosedId, never draftId
    const disc = await request(app)
      .get('/api/v1/investors/opportunities?state=Andhra%20Pradesh&district=Visakhapatnam')
      .set('Authorization', `Bearer ${invA.token}`);
    expect(disc.status).toBe(200);
    expect(disc.body.data.opportunities).toHaveLength(1);
    expect(disc.body.data.opportunities[0].id).toBe(disclosedId);

    // Direct access to draft business is blocked (403 BUSINESS_NOT_DISCLOSED)
    const draftAccess = await request(app)
      .get(`/api/v1/investors/opportunities/${draftId}`)
      .set('Authorization', `Bearer ${invA.token}`);
    expect(draftAccess.status).toBe(403);

    // Research dossier on disclosed business returns ONLY INVESTOR_AUTHORIZED doc, NEVER OWNER_ADMIN_ONLY
    const detail = await request(app)
      .get(`/api/v1/investors/opportunities/${disclosedId}?fy=FY2026-27`)
      .set('Authorization', `Bearer ${invA.token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.authorizedDocuments).toHaveLength(1);
    expect(detail.body.data.authorizedDocuments[0].fileName).toBe('fy26-summary.pdf');
    expect(JSON.stringify(detail.body)).not.toContain('secret-pan.pdf');
  });

  it('enforces cross-investor isolation on due diligence, comparisons, conversations, portfolio, and AI fallback', async () => {
    const owner = await seed('p4-owner2@lbi.test', 'BUSINESS_OWNER');
    const invA = await seed('p4-invA2@lbi.test', 'INVESTOR');
    const invB = await seed('p4-invB2@lbi.test', 'INVESTOR');

    const biz1 = await createVerifiedBusiness(owner.token, 'kakinada-valve', 'Kakinada');
    const biz2 = await createVerifiedBusiness(owner.token, 'vijayawada-cnc', 'Vijayawada');

    // Add real financial record on biz1 for FY2026-27
    await request(app)
      .post(`/api/v1/owner/${biz1}/finance/records`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'SALE',
        category: 'Industrial Valves',
        amountPaise: 2500000,
        paidAmountPaise: 2000000,
        occurredOn: '2026-05-10',
      });

    // Investor A creates private due-diligence note -> Investor B cannot see or mutate it (IDOR 403)
    const noteA = await request(app)
      .post('/api/v1/investors/due-diligence')
      .set('Authorization', `Bearer ${invA.token}`)
      .send({
        businessId: biz1,
        title: 'Check receivable aging',
        category: 'FINANCIAL',
        content: 'PRIVATE_NOTE_INV_A',
        riskRating: 'MEDIUM',
      });
    expect(noteA.status).toBe(201);

    const idorNote = await request(app)
      .patch(`/api/v1/investors/due-diligence/${noteA.body.data.note._id}`)
      .set('Authorization', `Bearer ${invB.token}`)
      .send({ status: 'RESOLVED' });
    expect(idorNote.status).toBe(403);
    expect(idorNote.body.code).toBe('FORBIDDEN_OWNERSHIP');

    // Side-by-side comparison saved in MongoDB for Investor A only
    const compA = await request(app)
      .post('/api/v1/investors/comparisons')
      .set('Authorization', `Bearer ${invA.token}`)
      .send({
        name: 'AP Industrial Q1 Comparison',
        financialYear: 'FY2026-27',
        businessIds: [biz1, biz2],
      });
    expect(compA.status).toBe(201);
    expect(compA.body.data.comparison.snapshot).toHaveLength(2);
    expect(compA.body.data.comparison.snapshot[0].revenuePaise).toBe(2500000);

    const compB = await request(app)
      .get('/api/v1/investors/comparisons')
      .set('Authorization', `Bearer ${invB.token}`);
    expect(compB.body.data.comparisons).toHaveLength(0);

    // Investor A submits interest -> sends message -> Owner accepts -> Portfolio reflects indicative commitment
    const intA = await request(app)
      .post('/api/v1/investors/interests')
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ businessId: biz1, proposedAmountPaise: 50000000, note: 'Requesting plant visit' });
    expect(intA.status).toBe(201);
    const interestId = intA.body.data.id as string;

    const msgA = await request(app)
      .post(`/api/v1/investors/interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ body: 'Could we schedule a plant inspection next week?' });
    expect(msgA.status).toBe(201);

    // Investor B cannot read or post to Investor A's conversation thread (403)
    expect(
      (
        await request(app)
          .get(`/api/v1/investors/interests/${interestId}/messages`)
          .set('Authorization', `Bearer ${invB.token}`)
      ).status,
    ).toBe(403);

    // Owner accepts expression of interest
    const dec = await request(app)
      .patch(`/api/v1/owner/${biz1}/investor-interests/${interestId}/decision`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'ACCEPTED' });
    expect(dec.status).toBe(200);

    const portA = await request(app)
      .get('/api/v1/investors/portfolio')
      .set('Authorization', `Bearer ${invA.token}`);
    expect(portA.status).toBe(200);
    expect(portA.body.data.summary.mode).toBe('NON_BINDING_INDICATIVE_ONLY');
    expect(portA.body.data.summary.acceptedIndicativeCommitmentPaise).toBe(50000000);

    // AI Research Analyst with provider vs unavailable fallback
    const aiOk = await request(app)
      .post(`/api/v1/investors/opportunities/${biz1}/ai-research`)
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ fy: 'FY2026-27' });
    expect(aiOk.status).toBe(200);
    expect(aiOk.body.data.ai.available).toBe(true);
    expect(aiStub.calls).toBe(1);

    const aiFallback = await request(appNoAi)
      .post(`/api/v1/investors/opportunities/${biz1}/ai-research`)
      .set('Authorization', `Bearer ${invA.token}`)
      .send({ fy: 'FY2026-27' });
    expect(aiFallback.status).toBe(200);
    expect(aiFallback.body.data.ai.available).toBe(false);
    expect(aiFallback.body.data.dueDiligenceQuestions.length).toBeGreaterThan(0);
  });
});
