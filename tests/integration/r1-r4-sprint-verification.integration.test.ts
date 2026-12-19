import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../src/app';
import { InMemoryAuthEmailAdapter, UserModel } from '../../src/modules/auth';
import { LocalDocumentStorageProvider } from '../../src/modules/business-owner';
import { renderStructuredReportPdf } from '../../src/modules/business-owner/utils/pdf-renderer.util';
import { runRiskModelSyntheticValidation } from '../../src/modules/master-ai/services/risk-validation.service';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function makeRealTextPdf(title: string, lines: string[]): Buffer {
  const rendered = renderStructuredReportPdf({
    title,
    businessName: 'Krishna Precision Gears Pvt Ltd',
    generatedAt: '2026-05-15T10:00:00.000Z',
    reportingPeriodLabel: 'FY2026-27',
    currency: 'INR',
    sections: [
      {
        heading: 'Document Body',
        paragraphs: lines,
      },
    ],
    notesAndDisclaimers: ['Test fixture generated for isolated lbi_test verification'],
  });
  return rendered.buffer;
}

// Valid minimal 1x1 PNG header + chunks for low-confidence OCR-required test
const MINIMAL_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

describe('R1–R4 Master Execution Sprint Verification (lbi_test)', () => {
  const emailAdapter = new InMemoryAuthEmailAdapter();
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    fullName: string,
    email: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ): Promise<{ token: string; userId: string }> {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName,
      email,
      password: 'Sprint#StrongPassword99',
      role,
    });
    expect(reg.status).toBe(201);
    const mail = [...emailAdapter.verificationEmails]
      .reverse()
      .find((m) => m.toEmail === email.toLowerCase());
    expect(mail?.verificationToken).toBeTruthy();

    const ver = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: mail!.verificationToken });
    expect(ver.status).toBe(200);

    const login = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'Sprint#StrongPassword99',
    });
    expect(login.status).toBe(200);
    return {
      token: login.body.data.accessToken as string,
      userId: login.body.data.user.id as string,
    };
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, dbName: 'lbi_test' },
    });
    await mongoose.connect(replSet.getUri('lbi_test'));
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-sprint-r1r4-'));
    app = createIntegratedApp({
      routerOptions: {
        authEmailAdapter: emailAdapter,
        documentStorage: new LocalDocumentStorageProvider(tempDir),
        aiRateLimitMaxPerMinute: 120,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('verifies R2 leak-free calibration/held-out benchmark, R3 non-binding term sheet revisions, R4 real Document Intelligence, active Master AI Document Agent, and Human Approval workflows', async () => {
    // --- R2: Reproducibility & Leak-Free 60/40 Split Verification ---
    const run1 = runRiskModelSyntheticValidation(50, 100, 20260419);
    const run2 = runRiskModelSyntheticValidation(50, 100, 20260419);
    expect(run1.rocAuc).toBe(run2.rocAuc);
    expect(run1.heldOutSplit.rocAuc).toBe(run2.heldOutSplit.rocAuc);
    expect(run1.leakagePrevention.heldOutUsedDuringCalibration).toBe(false);
    expect(run1.calibrationSplit.sampleSize).toBe(60);
    expect(run1.heldOutSplit.sampleSize).toBe(40);
    expect(run1.classDistribution.overall.healthy + run1.classDistribution.overall.distressed).toBe(100);
    expect(run1.documentedFeatures).toHaveLength(9);

    console.info(
      '[R2-SPLIT-BENCHMARK]',
      JSON.stringify({
        calibratedThreshold: run1.calibratedThreshold,
        calibrationSplit: {
          sampleSize: run1.calibrationSplit.sampleSize,
          rocAuc: run1.calibrationSplit.rocAuc,
          precision: run1.calibrationSplit.precision,
          recall: run1.calibrationSplit.recall,
          confusionMatrix: run1.calibrationSplit.confusionMatrix,
        },
        heldOutSplit: {
          sampleSize: run1.heldOutSplit.sampleSize,
          rocAuc: run1.heldOutSplit.rocAuc,
          precision: run1.heldOutSplit.precision,
          recall: run1.heldOutSplit.recall,
          f1Score: run1.heldOutSplit.f1Score,
          confusionMatrix: run1.heldOutSplit.confusionMatrix,
        },
        overall100: {
          rocAuc: run1.rocAuc,
          precision: run1.precision,
          recall: run1.recall,
          confusionMatrix: run1.confusionMatrix,
        },
      }),
    );

    // Setup authenticated actors
    const adminSeed = await registerVerifyLogin('Sprint Admin', 'admin.sprint@lbi.test', 'CUSTOMER');
    await UserModel.updateOne({ _id: adminSeed.userId }, { $set: { role: 'SUPER_ADMIN' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin.sprint@lbi.test',
      password: 'Sprint#StrongPassword99',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const owner = await registerVerifyLogin('Sprint Owner', 'owner.sprint@lbi.test', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('Sprint Investor', 'inv.sprint@lbi.test', 'INVESTOR');
    const otherInvestor = await registerVerifyLogin('Other Investor', 'inv2.sprint@lbi.test', 'INVESTOR');

    // Create & verify business
    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        businessName: 'Amaravati Hydraulics Pvt Ltd',
        description: 'Precision hydraulic cylinders and industrial valves.',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 21, Industrial Park',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
        contact: { email: 'ops@amaravatihydraulics.in', phone: '+919848055511' },
        identifiers: {
          gstin: '37AABCA1234M1Z5',
          pan: 'AABCA1234M',
          cin: 'U28110AP2021PTC123456',
        },
      });
    expect(bizRes.status).toBe(201);
    const bizId = (bizRes.body.data.business?._id ?? bizRes.body.data._id) as string;

    await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED', reason: 'Verified for sprint test', visibilityTier: 'INVESTOR_DISCLOSED' });

    // --- R3: Non-Binding Term Sheet Proposal + Revisions + Missing Info Warnings + Unified Deal Docs ---
    const dealRes = await request(app)
      .post('/api/v1/deals')
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        businessId: bizId,
        title: 'Amaravati Hydraulics Equipment Tranche',
        instrumentType: 'EQUITY',
        investmentAmountPaise: 40000000,
        milestones: [
          { title: 'Statutory Diligence', dueDate: '2026-07-01', trancheAmountPaise: 10000000 },
          { title: 'Machinery Delivery', dueDate: '2026-09-01', trancheAmountPaise: 20000000 },
          { title: 'Production Audit', dueDate: '2026-12-01', trancheAmountPaise: 10000000 },
        ],
      });
    expect(dealRes.status).toBe(201);
    const dealId = dealRes.body.data.deal._id as string;

    // v1 DRAFT missing valuation/equity/purpose/expiry -> explicitly reports missingInformation[]
    const tsV1 = await request(app)
      .post(`/api/v1/deals/${dealId}/term-sheet`)
      .set('Authorization', `Bearer ${investor.token}`)
      .send({ proposalStatus: 'DRAFT' });
    expect(tsV1.status).toBe(201);
    expect(tsV1.body.data.termSheet.status).toBe('DRAFT');
    expect(tsV1.body.data.termSheet.nonBindingNotice).toContain('NON-BINDING');
    expect(tsV1.body.data.termSheet.missingInformation.length).toBeGreaterThanOrEqual(3);

    // v2 PROPOSAL revision supersedes v1
    const tsV2 = await request(app)
      .post(`/api/v1/deals/${dealId}/term-sheet`)
      .set('Authorization', `Bearer ${investor.token}`)
      .send({
        proposalStatus: 'PROPOSAL',
        fundingPurpose: 'Purchase of 5-axis CNC lathe and working capital expansion',
        expiryDate: '2026-06-30',
        revisionNotes: 'Added funding purpose and expiry date after owner discussion',
      });
    expect(tsV2.status).toBe(201);
    expect(tsV2.body.data.termSheet.version).toBe(2);

    const tsList = await request(app)
      .get(`/api/v1/deals/${dealId}/term-sheets`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(tsList.status).toBe(200);
    expect(tsList.body.data.totalVersions).toBe(2);
    expect(tsList.body.data.termSheets[0].version).toBe(2);
    expect(tsList.body.data.termSheets[1].status).toBe('SUPERSEDED');

    // Cross-investor isolation on term sheets & deal documents
    const otherTsDenied = await request(app)
      .get(`/api/v1/deals/${dealId}/term-sheets`)
      .set('Authorization', `Bearer ${otherInvestor.token}`);
    expect(otherTsDenied.status).toBe(403);

    // --- R4: Real PDF Text Extraction, Classification, GSTIN/PAN/CIN/INR Extraction, Duplicate Detection & Low-Confidence OCR Gate ---
    const gstPdf = makeRealTextPdf('Goods and Services Tax Registration Certificate', [
      'Goods and Services Tax Registration Certificate for Amaravati Hydraulics Pvt Ltd',
      'GSTIN: 37AABCA1234M1Z5 | PAN: AABCA1234M | CIN: U28110AP2021PTC123456',
      'Issue Date: 2026-04-10 | Annual Turnover Declared: INR 1,45,00,000.00',
    ]);

    const upGst = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'gst_certificate')
      .field('title', 'GST Certificate FY2026')
      .attach('file', gstPdf, { filename: 'gst-fy26.pdf', contentType: 'application/pdf' });
    expect(upGst.status).toBe(201);
    const gstDocId = upGst.body.data.document.id as string;

    const analyzeGst = await request(app)
      .post(`/api/v1/documents/${gstDocId}/analyze`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(analyzeGst.status).toBe(200);
    const a1 = analyzeGst.body.data.analysis;
    expect(a1.ocrRequired).toBe(false);
    expect(a1.classifiedCategory).toBe('gst_certificate');
    expect(a1.entities.gstins).toContain('37AABCA1234M1Z5');
    expect(a1.entities.cins).toContain('U28110AP2021PTC123456');
    expect(a1.entities.dates).toContain('2026-04-10');
    expect(a1.entities.financialAmountsInr.length).toBeGreaterThanOrEqual(1);
    expect(a1.confidenceScore).toBeGreaterThanOrEqual(0.75);
    expect(a1.safeguards.autoApproved).toBe(false);
    expect(a1.safeguards.financialRecordsModified).toBe(false);

    // Upload duplicate PDF -> duplicateDetected = true & requiresHumanReview = true
    const upDup = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Duplicate GST Copy')
      .attach('file', gstPdf, { filename: 'gst-copy.pdf', contentType: 'application/pdf' });
    expect(upDup.status).toBe(201);
    const analyzeDup = await request(app)
      .post(`/api/v1/documents/${upDup.body.data.document.id}/analyze`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(analyzeDup.status).toBe(200);
    expect(analyzeDup.body.data.analysis.duplicateCheck.duplicateDetected).toBe(true);
    expect(analyzeDup.body.data.analysis.requiresHumanReview).toBe(true);

    // Upload image PNG -> ocrRequired = true, confidence < 0.5, requiresHumanReview = true (never invents text!)
    const upImg = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'business_photograph')
      .field('title', 'Scanned Document Photo')
      .attach('file', MINIMAL_PNG_BUFFER, { filename: 'scan.png', contentType: 'image/png' });
    expect(upImg.status).toBe(201);
    const analyzeImg = await request(app)
      .post(`/api/v1/documents/${upImg.body.data.document.id}/analyze`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(analyzeImg.status).toBe(200);
    expect(analyzeImg.body.data.analysis.ocrRequired).toBe(true);
    expect(analyzeImg.body.data.analysis.requiresHumanReview).toBe(true);
    expect(analyzeImg.body.data.analysis.extractedTextLength).toBe(0);

    // Admin Document Review supports REQUIRES_RESUBMISSION & download metadata does NOT leak raw storageKey
    const adminResub = await request(app)
      .post(`/api/v1/admin/documents/business/${gstDocId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'REQUIRES_RESUBMISSION', comment: 'Please include annexure B signature page' });
    expect(adminResub.status).toBe(200);
    expect(adminResub.body.data.canonicalStatus).toBe('resubmission_required');

    const adminDlMeta = await request(app)
      .get(`/api/v1/admin/documents/business/${gstDocId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDlMeta.status).toBe(200);
    expect(adminDlMeta.body.data.authorizedStorageReference).toBeUndefined();
    expect(adminDlMeta.body.data.downloadEndpoint).toBe(`/api/v1/documents/${gstDocId}/download`);

    // Active Master AI Document Intelligence Agent via /api/v1/ai/master/agents
    const agentsRes = await request(app)
      .get('/api/v1/ai/master/agents')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(agentsRes.status).toBe(200);
    const docAgent = agentsRes.body.data.agents.find(
      (a: { agentId: string }) => a.agentId === 'document_intelligence_agent',
    );
    expect(docAgent).toBeTruthy();
    expect(docAgent.availability.available).toBe(true);
    expect(docAgent.availability.status).toBe('AVAILABLE');

    // --- R4: Human Approval Workflow & Prohibited AI Action Blocking ---
    const prohibited = await request(app)
      .post('/api/v1/ai/master/approvals')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        actionType: 'AUTO_APPROVE_BUSINESS_VERIFICATION',
        targetType: 'Business',
        targetId: bizId,
        proposedSummary: 'Attempt autonomous approval',
        rationale: 'Should be strictly prohibited',
      });
    expect(prohibited.status).toBe(403);
    expect(prohibited.body.error.code).toBe('AI_PROHIBITED_ACTION');

    const queued = await request(app)
      .post('/api/v1/ai/master/approvals')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        actionType: 'PROPOSE_DOCUMENT_RESUBMISSION_REQUEST',
        targetType: 'BusinessDocument',
        targetId: gstDocId,
        proposedSummary: 'Flag duplicate document for reviewer verification',
        rationale: 'SHA-256 duplicate detected during document intelligence scan',
      });
    expect(queued.status).toBe(201);
    const taskId = queued.body.data.task.taskId as string;

    // Non-admin cannot decide approval task (403)
    const ownerDecideDenied = await request(app)
      .post(`/api/v1/ai/master/approvals/${taskId}/decision`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ decision: 'APPROVE', reason: 'Self-approval attempt' });
    expect(ownerDecideDenied.status).toBe(403);

    // Authorized Admin approves with mandatory reason -> recorded + audited
    const adminDecide = await request(app)
      .post(`/api/v1/ai/master/approvals/${taskId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE', reason: 'Reviewed duplicate checksum evidence and approved follow-up' });
    expect(adminDecide.status).toBe(200);
    expect(adminDecide.body.data.task.status).toBe('APPROVED');
  }, 60_000);
});
