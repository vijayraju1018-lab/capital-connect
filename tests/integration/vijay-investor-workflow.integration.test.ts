import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../src/app';
import {
  hashPassword,
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  UserModel,
} from '../../src/modules/auth';
import { LocalDocumentStorageProvider } from '../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

describe('Vijay Investor Backend Integration — Complete 15-Step Cross-Portal Workflow & Isolation (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let emailAdapter: InMemoryAuthEmailAdapter;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    email: string,
    fullName: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR',
  ) {
    const password = 'StrongInvestorFlow#2026!';
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, fullName, password, role });
    expect(reg.status).toBe(201);
    const mail = emailAdapter.verificationEmails.find((e) => e.toEmail === email.toLowerCase());
    expect(mail).toBeTruthy();
    const ver = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: mail!.verificationToken });
    expect(ver.status).toBe(200);
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    return {
      userId: login.body.data.user.id as string,
      token: login.body.data.accessToken as string,
    };
  }

  async function seedAdminLogin(email: string) {
    const password = 'AdminInvestorFlow#2026!';
    await UserModel.create({
      email,
      fullName: 'Governance Admin',
      passwordHash: await hashPassword(password),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    return login.body.data.accessToken as string;
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-vijay-workflow-'));
    emailAdapter = new InMemoryAuthEmailAdapter();
    app = createIntegratedApp({
      routerOptions: {
        authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 500 }),
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
      },
    });
  }, 60000);

  beforeEach(async () => {
    emailAdapter.verificationEmails.length = 0;
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('executes all 15 cross-portal Investor-Business-Admin steps with real MongoDB persistence, integer paise, and strict isolation', async () => {
    const adminToken = await seedAdminLogin('admin.vijay@lbi.test');
    const owner1 = await registerVerifyLogin('owner1.vijay@lbi.test', 'Raju Hydraulics', 'BUSINESS_OWNER');
    const owner2 = await registerVerifyLogin('owner2.vijay@lbi.test', 'Anil Forgings', 'BUSINESS_OWNER');
    const investor1 = await registerVerifyLogin('vijay.inv1@lbi.test', 'Vijay Primary Investor', 'INVESTOR');
    const investor2 = await registerVerifyLogin('vijay.inv2@lbi.test', 'Secondary Investor', 'INVESTOR');

    // Helper: create business + post revenue
    async function onboardBusiness(
      ownerToken: string,
      ownerEmail: string,
      opts: {
        name: string;
        city: string;
        district: string;
        pan: string;
        cin: string;
        gstin: string;
        revenueInr: string;
        verifyAndDisclose: boolean;
      },
    ) {
      await request(app)
        .put('/api/v1/business-owner/profile')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: opts.name,
          contact: { primaryEmail: ownerEmail, primaryPhone: '+919848077788' },
          address: {
            line1: 'Industrial Estate Plot 14',
            city: opts.city,
            district: opts.district,
            state: 'Andhra Pradesh',
            pinCode: '530012',
          },
        });

      const biz = await request(app)
        .post('/api/v1/business-owner/businesses')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          businessName: opts.name,
          description: `${opts.name} industrial manufacturing unit in Andhra Pradesh`,
          businessType: 'manufacturing',
          industry: 'Mechanical Engineering',
          category: 'manufacturing_and_industrial',
          ownershipStructure: 'private_limited',
          address: {
            line1: 'Industrial Estate Plot 14',
            city: opts.city,
            district: opts.district,
            state: 'Andhra Pradesh',
            pinCode: '530012',
          },
          contact: { email: ownerEmail, phone: '+919848077788' },
          identifiers: { pan: opts.pan, cin: opts.cin, gstin: opts.gstin },
        });
      expect(biz.status).toBe(201);
      const bizId = biz.body.data.business._id as string;
      const base = `/api/v1/business-owner/businesses/${bizId}`;

      const docUp = await request(app)
        .post(`${base}/documents`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('documentType', 'gst_certificate')
        .field('title', 'GST Registration')
        .attach('file', VALID_PDF_BUFFER, { filename: 'gst.pdf', contentType: 'application/pdf' });
      expect(docUp.status).toBe(201);

      if (opts.verifyAndDisclose) {
        // Step 2: Admin verifies business & approves document
        const ver = await request(app)
          .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            decision: 'VERIFIED',
            reason: 'Manual verification passed with corporate filings',
            visibilityTier: 'INVESTOR_DISCLOSED',
          });
        expect(ver.status).toBe(200);

        await request(app)
          .post(`/api/v1/admin/documents/business/${docUp.body.data.id}/review`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'APPROVED', comment: 'GST verified and investor disclosable' });

        await request(app)
          .patch(`${base}/investor-disclosure`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ profileDiscoverable: true, financialSummaryEnabled: true });
      }

      // Post real double-entry revenue
      const bank = await request(app)
        .post(`${base}/financial-accounts`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ accountCode: 'BANK-1010', name: 'Bank', accountType: 'asset', subType: 'bank' });
      const rev = await request(app)
        .post(`${base}/financial-accounts`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ accountCode: 'REV-4000', name: 'Sales', accountType: 'revenue', subType: 'operating_revenue' });

      const revRes = await request(app)
        .post(`${base}/revenues`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          source: 'b2b_contract',
          category: 'product_sales',
          description: 'Industrial order fulfillment',
          amount: opts.revenueInr,
          currency: 'INR',
          revenueDate: '2026-07-15T10:00:00.000Z',
          paymentMethod: 'bank_transfer',
          debitAccountId: bank.body.data.id,
          revenueAccountId: rev.body.data.id,
        });
      expect(revRes.status).toBe(201);

      return bizId;
    }

    // Steps 1 & 2: Register businesses (2 verified + 1 private unverified control business)
    const biz1Id = await onboardBusiness(owner1.token, 'owner1.vijay@lbi.test', {
      name: 'Vizag Hydraulics & CNC Pvt Ltd',
      city: 'Visakhapatnam',
      district: 'Visakhapatnam',
      pan: 'AAACV1111A',
      cin: 'U29100AP2024PTC200001',
      gstin: '37AAACV1111A1Z1',
      revenueInr: '250000.00',
      verifyAndDisclose: true,
    });
    const biz2Id = await onboardBusiness(owner2.token, 'owner2.vijay@lbi.test', {
      name: 'Vijayawada Precision Forgings Pvt Ltd',
      city: 'Vijayawada',
      district: 'NTR',
      pan: 'AAACV2222B',
      cin: 'U29100AP2024PTC200002',
      gstin: '37AAACV2222B1Z2',
      revenueInr: '180000.00',
      verifyAndDisclose: true,
    });
    const privateBiz3Id = await onboardBusiness(owner2.token, 'owner2.vijay@lbi.test', {
      name: 'Unverified Private Workshop Pvt Ltd',
      city: 'Guntur',
      district: 'Guntur',
      pan: 'AAACV3333C',
      cin: 'U29100AP2024PTC200003',
      gstin: '37AAACV3333C1Z3',
      revenueInr: '999999.00',
      verifyAndDisclose: false,
    });

    // Step 3: Business owners submit investment opportunities
    const opp1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${biz1Id}/opportunities`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        title: 'CNC Hydraulic Expansion Line',
        summary: 'Add 2 horizontal machining centers for marine hydraulics export orders.',
        targetAmountPaise: 50000000,
        fundingPurpose: 'Capital machinery acquisition',
        businessStage: 'GROWTH',
      });
    expect(opp1.status).toBe(201);
    const opp1Id = opp1.body.data.opportunity._id as string;

    const opp2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${biz2Id}/opportunities`)
      .set('Authorization', `Bearer ${owner2.token}`)
      .send({
        title: 'Die-Forging Furnace Modernization',
        summary: 'Upgrade induction furnace for automotive shaft forging.',
        targetAmountPaise: 35000000,
        fundingPurpose: 'Energy-efficient furnace replacement',
        businessStage: 'ESTABLISHED',
      });
    expect(opp2.status).toBe(201);
    const opp2Id = opp2.body.data.opportunity._id as string;

    // Unverified private business cannot submit an opportunity
    const blockedOpp = await request(app)
      .post(`/api/v1/business-owner/businesses/${privateBiz3Id}/opportunities`)
      .set('Authorization', `Bearer ${owner2.token}`)
      .send({
        title: 'Should Fail Unverified',
        summary: 'Must not be accepted before verification.',
        targetAmountPaise: 10000000,
        fundingPurpose: 'Working capital',
      });
    expect(blockedOpp.status).toBe(409);

    // Step 4: Admin approves both opportunities
    for (const id of [opp1Id, opp2Id]) {
      const pub = await request(app)
        .post(`/api/v1/admin/opportunities/${id}/review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: 'PUBLISHED', reason: 'Disclosures and business verification confirmed' });
      expect(pub.status).toBe(200);
      expect(pub.body.data.opportunity.publicationStatus).toBe('PUBLISHED');
    }

    // Step 5: Investor completes profile, preferences, financial suitability, KYC -> Admin verifies KYC
    expect(
      (
        await request(app)
          .put('/api/v1/investor/profile')
          .set('Authorization', `Bearer ${investor1.token}`)
          .send({
            displayName: 'Vijay Industrial Ventures',
            investorType: 'ANGEL',
            city: 'Visakhapatnam',
            state: 'Andhra Pradesh',
          })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .put('/api/v1/investor/preferences')
          .set('Authorization', `Bearer ${investor1.token}`)
          .send({
            preferredSectors: ['Mechanical Engineering'],
            preferredStates: ['Andhra Pradesh'],
            minTicketPaise: 10000000,
            maxTicketPaise: 100000000,
            riskAppetite: 'MODERATE',
          })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .put('/api/v1/investor/financial-profile')
          .set('Authorization', `Bearer ${investor1.token}`)
          .send({
            annualIncomeBand: '25L_TO_1CR',
            investableSurplusPaise: 200000000,
            experienceYears: 6,
            suitabilityDeclared: true,
          })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post('/api/v1/investor/kyc')
          .set('Authorization', `Bearer ${investor1.token}`)
          .send({ pan: 'ABCDE9876K', documentStorageKeys: ['private/kyc/vijay-pan.pdf'] })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post(`/api/v1/admin/investors/${investor1.userId}/verification/review`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ decision: 'VERIFIED', reason: 'Manual investor KYC approved' })
      ).status,
    ).toBe(200);

    const onboard = await request(app)
      .get('/api/v1/investor/onboarding-status')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(onboard.status).toBe(200);
    expect(onboard.body.data.steps.profileCompleted).toBe(true);
    expect(onboard.body.data.steps.preferencesCompleted).toBe(true);
    expect(onboard.body.data.steps.financialSuitabilityDeclared).toBe(true);
    expect(onboard.body.data.steps.kycStatus).toBe('VERIFIED');

    // Step 6: Investor discovers eligible businesses with filters; private/unverified business NEVER exposed
    const discAll = await request(app)
      .get('/api/v1/investor/opportunities?onlyPublished=true')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(discAll.status).toBe(200);
    expect(discAll.body.data.opportunities).toHaveLength(2);
    expect(JSON.stringify(discAll.body)).not.toContain('Unverified Private Workshop');

    const discVizag = await request(app)
      .get('/api/v1/investor/opportunities?district=Visakhapatnam&onlyPublished=true')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(discVizag.status).toBe(200);
    expect(discVizag.body.data.opportunities).toHaveLength(1);
    expect(discVizag.body.data.opportunities[0].businessId).toBe(biz1Id);

    // Step 7: Investor examines Research Dossier & Lasya Financial Summary (exact integer paise)
    const dossier = await request(app)
      .get(`/api/v1/investor/opportunities/${biz1Id}/dossier?fy=FY2026-27`)
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(dossier.status).toBe(200);
    expect(dossier.body.data.financialsPaise.revenuePaise).toBe(25000000);
    expect(dossier.body.data.publishedOpportunity.id).toBe(opp1Id);
    expect(dossier.body.data.authorizedDocuments.length).toBeGreaterThanOrEqual(1);

    // Private unverified business dossier must return 404
    expect(
      (
        await request(app)
          .get(`/api/v1/investor/opportunities/${privateBiz3Id}/dossier`)
          .set('Authorization', `Bearer ${investor1.token}`)
      ).status,
    ).toBe(404);

    // Step 8: Investor compares Business 1 vs Business 2 side-by-side (isolated from Investor 2)
    const cmpCreate = await request(app)
      .post('/api/v1/investor/comparisons')
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({
        name: 'AP Mechanical Units Q2',
        financialYear: 'FY2026-27',
        businessIds: [biz1Id, biz2Id],
      });
    expect(cmpCreate.status).toBe(201);
    expect(cmpCreate.body.data.comparison.snapshot).toHaveLength(2);
    expect(cmpCreate.body.data.comparison.snapshot[0].revenuePaise).toBe(25000000);
    expect(cmpCreate.body.data.comparison.snapshot[1].revenuePaise).toBe(18000000);

    const inv2Cmps = await request(app)
      .get('/api/v1/investor/comparisons')
      .set('Authorization', `Bearer ${investor2.token}`);
    expect(inv2Cmps.status).toBe(200);
    expect(inv2Cmps.body.data.comparisons).toHaveLength(0);

    // Step 9: Investor adds Business 1 to watchlist (isolated from Investor 2)
    expect(
      (
        await request(app)
          .post('/api/v1/investor/watchlist')
          .set('Authorization', `Bearer ${investor1.token}`)
          .send({
            businessId: biz1Id,
            folderName: 'AP High Margin',
            privateNotes: 'Strong CNC order pipeline',
          })
      ).status,
    ).toBe(201);

    const inv1Wl = await request(app)
      .get('/api/v1/investor/watchlist')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(inv1Wl.body.data.watchlist).toHaveLength(1);

    const inv2Wl = await request(app)
      .get('/api/v1/investor/watchlist')
      .set('Authorization', `Bearer ${investor2.token}`);
    expect(inv2Wl.body.data.watchlist).toHaveLength(0);

    // Step 10: Risk assessment + AI Investor Research Report (deterministic fallback)
    const riskRes = await request(app)
      .get(`/api/v1/investor/opportunities/${biz1Id}/risk-assessment`)
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(riskRes.status).toBe(200);
    expect(['LOW', 'MODERATE', 'HIGH']).toContain(riskRes.body.data.riskAssessment.riskBand);

    const aiRes = await request(app)
      .post(`/api/v1/investor/opportunities/${biz1Id}/ai-research`)
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({ fy: 'FY2026-27' });
    expect(aiRes.status).toBe(201);
    expect(aiRes.body.data.financialsPaise.revenuePaise).toBe(25000000);
    expect(aiRes.body.data.dueDiligenceQuestions.length).toBeGreaterThanOrEqual(3);
    expect(aiRes.body.data.ai.available).toBe(false);

    const reportsList = await request(app)
      .get('/api/v1/investor/reports')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(reportsList.status).toBe(200);
    expect(reportsList.body.data.reports).toHaveLength(1);

    // Step 11: Investor submits non-binding Expression of Interest
    const eoi = await request(app)
      .post('/api/v1/investor/interests')
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({
        businessId: biz1Id,
        opportunityId: opp1Id,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: 50000000,
        note: 'Interested in reviewing audited FY2025-26 statements and visiting Vizag plant.',
      });
    expect(eoi.status).toBe(201);
    expect(eoi.body.data.interest.isNonBindingExpressionOnly).toBe(true);
    const interestId = eoi.body.data.interest._id as string;

    // Step 12: Business Owner 1 receives & accepts EOI; Owner 2 blocked with 403
    expect(
      (
        await request(app)
          .get(`/api/v1/business-owner/businesses/${biz1Id}/investor-interests`)
          .set('Authorization', `Bearer ${owner2.token}`)
      ).status,
    ).toBe(403);

    const ownerInterests = await request(app)
      .get(`/api/v1/business-owner/businesses/${biz1Id}/investor-interests`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(ownerInterests.status).toBe(200);
    expect(ownerInterests.body.data.interests).toHaveLength(1);

    const ownerAccept = await request(app)
      .patch(`/api/v1/business-owner/businesses/${biz1Id}/investor-interests/${interestId}`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        status: 'ACCEPTED',
        ownerResponseNote: 'Welcome! Let us schedule a Vizag plant walkthrough next Tuesday.',
      });
    expect(ownerAccept.status).toBe(200);
    expect(ownerAccept.body.data.interest.status).toBe('ACCEPTED');

    // Step 13: Bi-directional Investor <-> Owner Communication + Strict Participant Isolation + Notifications
    const invMsg = await request(app)
      .post(`/api/v1/investor/interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({ body: 'Tuesday 10:30 AM IST works great. Please share the GST summary.' });
    expect(invMsg.status).toBe(201);

    // Investor 2 cannot read or message on Investor 1's interest thread
    expect(
      (
        await request(app)
          .get(`/api/v1/investor/interests/${interestId}/messages`)
          .set('Authorization', `Bearer ${investor2.token}`)
      ).status,
    ).toBe(403);

    const ownerReply = await request(app)
      .post(`/api/v1/business-owner/businesses/${biz1Id}/investor-interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ body: 'Confirmed for Tuesday 10:30 AM IST at Autonagar Plot 14.' });
    expect(ownerReply.status).toBe(201);

    const thread = await request(app)
      .get(`/api/v1/investor/interests/${interestId}/messages`)
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(thread.status).toBe(200);
    expect(thread.body.data.messages).toHaveLength(2);

    // Verify Investor notifications, portfolio & analytics
    const notifs = await request(app)
      .get('/api/v1/investor/notifications')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(notifs.status).toBe(200);
    expect(notifs.body.data.unreadCount).toBe(2);

    const markRead = await request(app)
      .patch(`/api/v1/investor/notifications/${notifs.body.data.notifications[0]._id}/read`)
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(markRead.status).toBe(200);

    const portfolio = await request(app)
      .get('/api/v1/investor/portfolio')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(portfolio.status).toBe(200);
    expect(portfolio.body.data.summary.mode).toBe('NON_BINDING_INFORMATIONAL_ONLY');
    expect(portfolio.body.data.summary.acceptedIndicativeCommitmentPaise).toBe(50000000);
    expect(portfolio.body.data.summary.savedComparisonsCount).toBe(1);
    expect(portfolio.body.data.summary.researchReportsCount).toBe(1);

    const invAnalytics = await request(app)
      .get('/api/v1/investor/analytics')
      .set('Authorization', `Bearer ${investor1.token}`);
    expect(invAnalytics.status).toBe(200);
    expect(invAnalytics.body.data.watchlistSectorDistribution[0].industry).toBe('Mechanical Engineering');

    // Step 14: Admin monitors the live workflow
    const adminDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.kpis.verifiedBusinesses).toBe(2);
    expect(adminDash.body.data.kpis.activeOpportunities).toBe(2);
    expect(adminDash.body.data.kpis.investorEnquiries).toBe(1);

    // Step 15: Immutable audit logs record important workflow actions
    const audit = await request(app)
      .get('/api/v1/admin/compliance/audit-stream')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    const actionNames = audit.body.data.adminActions.map((a: { action: string }) => a.action);
    expect(actionNames).toContain('BUSINESS_VERIFICATION_REVIEWED');
    expect(actionNames).toContain('OWNER_OPPORTUNITY_SUBMITTED');
    expect(actionNames).toContain('OPPORTUNITY_REVIEWED');
    expect(actionNames).toContain('INVESTOR_KYC_REVIEWED');
    expect(actionNames).toContain('OWNER_INVESTOR_INTEREST_RESPONDED');
    expect(audit.body.data.securityEvents.some((e: { eventType: string }) => e.eventType === 'INVESTOR_INTEREST_SUBMITTED')).toBe(true);
  });
});
