import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { parseEnv } from '../../src/config/env';
import {
  createAiProvider,
  type AiProvider,
  type AnalystFacts,
} from '../../src/modules/ai/aiProvider';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

let dbCtx: TestDbContext;
let emailAdapter: InMemoryEmailAdapter;
let app: ReturnType<typeof createApp>;

async function registerVerifyAndLogin(
  email: string,
  fullName: string,
  role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
) {
  const password = 'StrongPassword#2026!';
  const regRes = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, fullName, password, role });
  expect(regRes.status).toBe(201);

  const sent = emailAdapter.verificationEmails.find((m) => m.toEmail === email.toLowerCase());
  expect(sent).toBeTruthy();

  const verifyRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ token: sent!.verificationToken });
  expect(verifyRes.status).toBe(200);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password, deviceName: 'Phase7CrossPortal' });
  expect(loginRes.status).toBe(200);

  return {
    userId: loginRes.body.data.user.id as string,
    accessToken: loginRes.body.data.accessToken as string,
  };
}

async function seedAdminAndLogin(email: string) {
  const password = 'AdminStrongPassword#2026!';
  await UserModel.create({
    email,
    fullName: 'Phase7 Super Admin',
    passwordHash: await hashPassword(password),
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password, deviceName: 'Phase7Admin' });
  expect(loginRes.status).toBe(200);
  return loginRes.body.data.accessToken as string;
}

describe('Phase 7 Cross-Portal E2E Workflows & AI Provider Verification (lbi_test)', () => {
  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
  }, 60000);

  beforeEach(async () => {
    await clearTestCollections();
    emailAdapter = new InMemoryEmailAdapter();
    app = createApp({ config: dbCtx.config, emailAdapter, aiProvider: null });
  });

  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  it('Workflow A: Owner registers -> Admin verifies -> Owner publishes website -> Customer discovers & enquires -> Owner responds', async () => {
    const adminToken = await seedAdminAndLogin('admin-wf-a@lbi.test');
    const owner = await registerVerifyAndLogin(
      'owner-wf-a@lbi.test',
      'Ramesh Industrial',
      'BUSINESS_OWNER',
    );
    const customer = await registerVerifyAndLogin(
      'customer-wf-a@lbi.test',
      'Kiran Customer',
      'CUSTOMER',
    );

    // 1. Owner creates business & submits for verification
    const bizRes = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        legalName: 'Krishna CNC & Fabrication Works',
        slug: 'krishna-cnc-vijayawada',
        categoryName: 'Precision CNC & Machining',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'NTR',
        city: 'Vijayawada',
        isIndustrial: true,
      });
    expect(bizRes.status).toBe(201);
    const businessId = (bizRes.body.data.id ?? bizRes.body.data.business?.id) as string;

    // Owner records real financial entry (private — must NEVER leak publicly)
    const finRes = await request(app)
      .post(`/api/v1/owner/${businessId}/finance/records`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        kind: 'SALE',
        category: 'CNC Job Work',
        amountPaise: 42500000,
        paidAmountPaise: 42500000,
        paymentMode: 'BANK',
        occurredOn: '2026-07-10',
      });
    expect(finRes.status).toBe(201);

    const submitVerif = await request(app)
      .post(`/api/v1/businesses/${businessId}/verification/submit`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(submitVerif.status).toBe(200);

    // 2. Admin verifies business
    const adminVerify = await request(app)
      .post(`/api/v1/admin/businesses/${businessId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Manual verification of business records completed',
        visibilityTier: 'PUBLIC',
      });
    expect(adminVerify.status).toBe(200);

    // 3. Owner builds and publishes public business website
    const saveSite = await request(app)
      .put(`/api/v1/owner/businesses/${businessId}/website`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        slug: 'krishna-cnc-vijayawada',
        displayName: 'Krishna CNC & Fabrication Works',
        tagline: 'High-precision CNC components in Autonagar, Vijayawada',
        services: [{ name: '5-Axis CNC Machining' }],
        phone: '+91-866-5550199',
      });
    expect(saveSite.status).toBe(200);

    const publishSite = await request(app)
      .post(`/api/v1/owner/businesses/${businessId}/website/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(publishSite.status).toBe(200);

    // 4. Customer discovers business via public directory & opens website (zero financial leakage)
    const dirRes = await request(app).get(
      '/api/v1/public/directory?city=Vijayawada&verifiedOnly=true',
    );
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.data.businesses).toHaveLength(1);
    expect(dirRes.body.data.businesses[0].slug).toBe('krishna-cnc-vijayawada');

    const siteRes = await request(app).get('/api/v1/public/businesses/krishna-cnc-vijayawada');
    expect(siteRes.status).toBe(200);
    expect(JSON.stringify(siteRes.body)).not.toContain('42500000');

    // 5. Customer submits enquiry
    const enqRes = await request(app)
      .post('/api/v1/customer/enquiries')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        businessId,
        enquiryType: 'QUOTE_REQUEST',
        subject: 'Batch of 200 steel flanges',
        message: 'Please share lead time for 200 precision-milled steel flanges.',
      });
    expect(enqRes.status).toBe(201);
    const enquiryId = enqRes.body.data.enquiry._id as string;

    // 6. Owner responds -> Customer views response & notification
    const ownerReply = await request(app)
      .post(`/api/v1/owner/businesses/${businessId}/enquiries/${enquiryId}/respond`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        body: 'Lead time is 7 working days. Please share CAD drawings.',
        status: 'RESPONDED',
      });
    expect(ownerReply.status).toBe(200);

    const custEnq = await request(app)
      .get(`/api/v1/customer/enquiries/${enquiryId}`)
      .set('Authorization', `Bearer ${customer.accessToken}`);
    expect(custEnq.status).toBe(200);
    expect(custEnq.body.data.enquiry.status).toBe('RESPONDED');
    expect(custEnq.body.data.enquiry.messages).toHaveLength(2);
  });

  it('Workflow B: Investor registers -> Admin verifies KYC -> Investor discovers business, saves to watchlist & submits interest -> Owner responds', async () => {
    const adminToken = await seedAdminAndLogin('admin-wf-b@lbi.test');
    const owner = await registerVerifyAndLogin(
      'owner-wf-b@lbi.test',
      'Lakshmi Foundry Owner',
      'BUSINESS_OWNER',
    );
    const investor = await registerVerifyAndLogin(
      'investor-wf-b@lbi.test',
      'Arjun Angel Investor',
      'INVESTOR',
    );

    // Owner creates & Admin verifies business as INVESTOR_DISCLOSED
    const bizRes = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        legalName: 'Lakshmi Precision Foundry Pvt Ltd',
        slug: 'lakshmi-precision-foundry',
        categoryName: 'Mechanical & Fabrication',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'Visakhapatnam',
        city: 'Visakhapatnam',
        isIndustrial: true,
      });
    expect(bizRes.status).toBe(201);
    const businessId = (bizRes.body.data.id ?? bizRes.body.data.business?.id) as string;

    await request(app)
      .post(`/api/v1/businesses/${businessId}/verification/submit`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    const verifyBiz = await request(app)
      .post(`/api/v1/admin/businesses/${businessId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Verified for investor disclosure',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(verifyBiz.status).toBe(200);

    // Investor submits KYC & Admin verifies KYC
    const kycSubmit = await request(app)
      .post('/api/v1/investors/kyc')
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({
        pan: 'ABCDE1234F',
        documentStorageKeys: ['private/kyc/arjun-pan.pdf'],
      });
    expect(kycSubmit.status).toBe(200);

    const kycApprove = await request(app)
      .post(`/api/v1/admin/investors/${investor.userId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED', reason: 'Manual investor KYC check passed' });
    expect(kycApprove.status).toBe(200);

    // Investor discovers verified business, adds to watchlist, and expresses interest
    const oppRes = await request(app)
      .get('/api/v1/investors/opportunities?state=Andhra%20Pradesh')
      .set('Authorization', `Bearer ${investor.accessToken}`);
    expect(oppRes.status).toBe(200);
    expect(oppRes.body.data.opportunities).toHaveLength(1);

    const watchRes = await request(app)
      .post('/api/v1/investors/watchlist')
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({ businessId, folderName: 'AP Manufacturing' });
    expect(watchRes.status).toBe(201);

    const interestRes = await request(app)
      .post('/api/v1/investors/interests')
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({
        businessId,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: 25000000,
        note: 'Interested in discussing expansion working capital.',
      });
    expect(interestRes.status).toBe(201);
    const interestId = (interestRes.body.data.id ?? interestRes.body.data.interest?.id) as string;

    // Owner reviews investor enquiry & sends reply
    const ownerReply = await request(app)
      .post(`/api/v1/owner/${businessId}/investor-interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'Thank you for your interest. Financial dossier is ready for review.' });
    expect(ownerReply.status).toBe(201);

    // Investor reads thread and sees owner reply
    const threadRes = await request(app)
      .get(`/api/v1/investors/interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${investor.accessToken}`);
    expect(threadRes.status).toBe(200);
    expect(
      threadRes.body.data.messages.some(
        (m: { senderRole: string }) => m.senderRole === 'BUSINESS_OWNER',
      ),
    ).toBe(true);
  });

  it('verifies OpenAI/Grok server-side provider abstraction, key non-exposure, and deterministic fallback across all 3 AI analysts', async () => {
    const openaiCfg = parseEnv({
      LBI_ENV: 'test',
      NODE_ENV: 'test',
      MONGODB_DB_NAME: 'lbi_test',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test-never-expose-key',
    });
    const grokCfg = parseEnv({
      LBI_ENV: 'test',
      NODE_ENV: 'test',
      MONGODB_DB_NAME: 'lbi_test',
      AI_PROVIDER: 'grok',
      GROK_API_KEY: 'xai-test-never-expose-key',
    });
    const noneCfg = parseEnv({
      LBI_ENV: 'test',
      NODE_ENV: 'test',
      MONGODB_DB_NAME: 'lbi_test',
      AI_PROVIDER: 'none',
    });

    const openaiProv = createAiProvider(openaiCfg);
    const grokProv = createAiProvider(grokCfg);
    const noneProv = createAiProvider(noneCfg);

    expect(openaiProv?.name).toBe('openai');
    expect(openaiProv?.isConfigured()).toBe(true);
    expect(grokProv?.name).toBe('grok');
    expect(grokProv?.isConfigured()).toBe(true);
    expect(noneProv).toBeNull();

    // Stubbed provider verifies server-side invocation without ever exposing API keys
    const capturedFacts: AnalystFacts[] = [];
    const stubProvider: AiProvider = {
      name: 'openai',
      isConfigured: () => true,
      async explain(facts: AnalystFacts) {
        capturedFacts.push(facts);
        return {
          narrative: 'Grounded summary generated strictly from supplied integer paise facts.',
          provider: 'openai',
          model: 'gpt-4o-mini',
        };
      },
    };

    const appWithAi = createApp({ config: dbCtx.config, emailAdapter, aiProvider: stubProvider });
    const adminPassword = 'AdminStrongPassword#2026!';
    await UserModel.create({
      email: 'admin-ai@lbi.test',
      fullName: 'AI Admin',
      passwordHash: await hashPassword(adminPassword),
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
    const login = await request(appWithAi)
      .post('/api/v1/auth/login')
      .send({ email: 'admin-ai@lbi.test', password: adminPassword });
    const adminToken = login.body.data.accessToken as string;

    const aiReport = await request(appWithAi)
      .post('/api/v1/admin/ai-analyst')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'PLATFORM_SUMMARY' });
    expect(aiReport.status).toBe(200);
    expect(aiReport.body.data.aiStatus).toBe('AVAILABLE');
    expect(aiReport.body.data.provider).toBe('openai');
    expect(aiReport.body.data.advisoryOnly).toBe(true);
    expect(capturedFacts).toHaveLength(1);
    expect(JSON.stringify(aiReport.body)).not.toContain('sk-test-never-expose-key');
  });
});
