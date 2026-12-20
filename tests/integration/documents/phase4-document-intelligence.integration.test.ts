import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import { InMemoryAuthEmailAdapter, SecurityEventModel, UserModel } from '../../../src/modules/auth';
import {
  LocalDocumentStorageProvider,
  RevenueRecordModel,
} from '../../../src/modules/business-owner';
import { DocumentIntelligenceRecordModel } from '../../../src/modules/documents';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';
process.env.AI_PROVIDER = 'none';

function renderImageWithText(lines: string[], format: 'image/png' | 'image/jpeg'): Buffer {
  const w = 920;
  const h = Math.max(220, lines.length * 64 + 80);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 34px sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, 36, 72 + i * 60));
  return format === 'image/jpeg' ? c.toBuffer('image/jpeg', 94) : c.toBuffer('image/png');
}

function buildValidMultiPagePdf(pagesLines: string[][]): Buffer {
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [0];
  const addObj = (body: string) => {
    offsets.push(Buffer.concat(chunks).length);
    chunks.push(Buffer.from(body, 'latin1'));
  };

  const pageIds = pagesLines.map((_, idx) => 4 + idx * 2);
  addObj('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  addObj(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pagesLines.length} >>\nendobj\n`);
  addObj('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  pagesLines.forEach((lines, idx) => {
    const pageId = 4 + idx * 2;
    const contentId = pageId + 1;
    const ops = lines
      .map((line, li) => {
        const esc = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
        return `BT /F1 12 Tf 40 ${740 - li * 22} Td (${esc}) Tj ET`;
      })
      .join('\n');
    addObj(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    addObj(`${contentId} 0 obj\n<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream\nendobj\n`);
  });

  const totalObjs = offsets.length;
  const xrefPos = Buffer.concat(chunks).length;
  let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
  for (let i = 1; i < totalObjs; i += 1) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

function buildScannedPdf(lines: string[]): Buffer {
  const jpg = renderImageWithText(lines, 'image/jpeg');
  const w = 920;
  const h = Math.max(220, lines.length * 64 + 80);
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [0];
  const addBuf = (b: Buffer) => {
    offsets.push(Buffer.concat(chunks).length);
    chunks.push(b);
  };
  addBuf(Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'));
  addBuf(Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'));
  addBuf(
    Buffer.from(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    ),
  );
  addBuf(
    Buffer.concat([
      Buffer.from(
        `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`,
      ),
      jpg,
      Buffer.from('\nendstream\nendobj\n'),
    ]),
  );
  const cs = `q\n${w} 0 0 ${h} 0 0 cm\n/Im0 Do\nQ\n`;
  addBuf(Buffer.from(`5 0 obj\n<< /Length ${cs.length} >>\nstream\n${cs}endstream\nendobj\n`));
  const xrefPos = Buffer.concat(chunks).length;
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i += 1) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

describe('Phase 4 — Complete Document Intelligence, Real OCR, Financial Extraction, Review Workflow, Versioning & Master AI Integration (lbi_test)', () => {
  const emailAdapter = new InMemoryAuthEmailAdapter();
  let replSet: MongoMemoryReplSet;
  let tempDir: string;
  let storage: LocalDocumentStorageProvider;
  let app: ReturnType<typeof createIntegratedApp>;

  async function registerVerifyLogin(
    fullName: string,
    email: string,
    role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
  ): Promise<{ token: string; userId: string }> {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName,
      email,
      password: 'Phase4#StrongPassword99',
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
      password: 'Phase4#StrongPassword99',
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-phase4-docs-'));
    storage = new LocalDocumentStorageProvider(tempDir);
    app = createIntegratedApp({
      routerOptions: {
        authEmailAdapter: emailAdapter,
        documentStorage: storage,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('executes real OCR (PNG/JPEG/Scanned PDF), multi-page native PDF financial extraction, classification, manual corrections, approve/reject/resubmit workflow, version comparison, duplicate-processing prevention, strict RBAC/isolation, and Master AI integration', async () => {
    // 0. Create accounts: Admin, Owner1, Owner2, Investor, Customer
    const adminSeed = await registerVerifyLogin('Phase 4 Admin', 'admin.p4@lbi.test', 'CUSTOMER');
    await UserModel.updateOne({ _id: adminSeed.userId }, { $set: { role: 'SUPER_ADMIN' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin.p4@lbi.test',
      password: 'Phase4#StrongPassword99',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const owner1 = await registerVerifyLogin('Owner One', 'owner1.p4@lbi.test', 'BUSINESS_OWNER');
    const owner2 = await registerVerifyLogin('Owner Two', 'owner2.p4@lbi.test', 'BUSINESS_OWNER');
    const investor = await registerVerifyLogin('Investor One', 'inv1.p4@lbi.test', 'INVESTOR');
    const customer = await registerVerifyLogin('Customer One', 'cust1.p4@lbi.test', 'CUSTOMER');

    // Create & approve Business 1 (owned by owner1)
    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        businessName: 'Krishna Precision Hydraulics Pvt Ltd',
        description: 'Industrial hydraulic manifolds and precision machining facility in Vijayawada.',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 12, Autonagar',
          city: 'Vijayawada',
          district: 'NTR',
          state: 'Andhra Pradesh',
          pinCode: '520007',
        },
        contact: { email: 'finance@krishnahydraulics.in', phone: '+919848099900' },
        identifiers: { pan: 'AABCK1234M', gstin: '37AABCK1234M1Z8', cin: 'U28100AP2021PTC112233' },
      });
    expect(bizRes.status).toBe(201);
    const bizId = String(bizRes.body.data.business?._id ?? bizRes.body.data._id);

    const approveBiz = await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Verified business for Phase 4 tests',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(approveBiz.status).toBe(200);

    // 1. Invalid & unsupported file rejections
    const badMime = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Unsupported Script')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'bad.html',
        contentType: 'text/html',
      });
    expect(badMime.status).toBe(400);

    const spoofedImg = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Spoofed PNG')
      .attach('file', Buffer.from('FAKE_NOT_A_PNG_BYTES'), {
        filename: 'spoof.png',
        contentType: 'image/png',
      });
    expect(spoofedImg.status).toBe(400);
    expect(spoofedImg.body.error.code).toBe('INVALID_FILE_CONTENT');

    // 2. Upload multi-page native financial PDF (v1 — OWNER_PRIVATE)
    const revBeforeCount = await RevenueRecordModel.countDocuments({ businessId: new mongoose.Types.ObjectId(bizId) });
    const v1Pdf = buildValidMultiPagePdf([
      [
        'Profit and Loss Statement FY 2025-26',
        'GSTIN: 37AABCK1234M1Z8 | CIN: U28100AP2021PTC112233',
        'Total Revenue: INR 1,80,00,000.00',
        'Total Expenses: INR 1,35,00,000.00',
        'Gross Profit: INR 72,00,000.00',
        'Net Profit: INR 45,00,000.00',
      ],
      [
        'Balance Sheet & Capital Schedule FY 2025-26',
        'Total Assets: INR 2,90,00,000.00',
        'Total Liabilities: INR 95,00,000.00',
        'Total Debt: INR 40,00,000.00',
        'Inventory: INR 30,00,000.00',
        'Working Capital: INR 65,00,000.00',
        'Cash Flow: INR 38,00,000.00',
        'Funding Requirement: INR 85,00,000.00',
        'Draft note v1 pending CA signature.',
      ],
    ]);

    const upV1 = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Audited P&L and Balance Sheet FY2025-26')
      .field('accessClassification', 'OWNER_PRIVATE')
      .attach('file', v1Pdf, { filename: 'financials-v1.pdf', contentType: 'application/pdf' });
    expect(upV1.status).toBe(201);
    const v1DocId = String(upV1.body.data.document.id);

    // Check status before analysis -> UPLOADED
    const statusInit = await request(app)
      .get(`/api/v1/documents/${v1DocId}/status`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(statusInit.status).toBe(200);
    expect(statusInit.body.data.status.workflowStatus).toBe('UPLOADED');
    expect(statusInit.body.data.status.ocrRuntime.available).toBe(true);

    // Analyze v1 -> multi-page native PDF extraction + classification + 13-field financials + AI summary
    const analyzeV1 = await request(app)
      .post(`/api/v1/documents/${v1DocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({});
    expect(analyzeV1.status).toBe(200);
    const a1 = analyzeV1.body.data.analysis;
    expect(a1.extractionMethod).toBe('pdf_native_multi_page');
    expect(a1.pageCount).toBe(2);
    expect(a1.documentCategory).toBe('profit_and_loss_statement');
    expect(a1.financialExtraction.metrics.revenue.amountPaise).toBe(1_800_000_000);
    expect(a1.financialExtraction.metrics.revenue.pageNumber).toBe(1);
    expect(a1.financialExtraction.metrics.assets.pageNumber).toBe(2);
    expect(a1.financialExtraction.status).toBe('PENDING_REVIEW');
    expect(a1.financialExtraction.safeguards.autoOverwritesFinancialLedger).toBe(false);
    expect(a1.aiSummary.provider).toBe('deterministic_fallback');
    expect(a1.aiSummary.promptInjectionDefenseApplied).toBe(true);
    expect(a1.safeguards.autoApproved).toBe(false);
    expect(a1.safeguards.financialRecordsModified).toBe(false);

    // Verified financial ledger MUST remain completely untouched!
    const revAfterCount = await RevenueRecordModel.countDocuments({ businessId: new mongoose.Types.ObjectId(bizId) });
    expect(revAfterCount).toBe(revBeforeCount);

    // 3. Duplicate processing prevention (2nd analyze reuses cached extraction!)
    const analyzeV1Repeat = await request(app)
      .post(`/api/v1/documents/${v1DocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({});
    expect(analyzeV1Repeat.status).toBe(200);
    expect(analyzeV1Repeat.body.data.analysis.reusedCachedResult).toBe(true);
    expect(analyzeV1Repeat.body.data.analysis.processingAttempts).toBe(1);

    // Concurrent PROCESSING lock simulation -> 409 DOCUMENT_ALREADY_PROCESSING
    await DocumentIntelligenceRecordModel.updateOne(
      { documentId: new mongoose.Types.ObjectId(v1DocId) },
      {
        $set: {
          workflowStatus: 'PROCESSING',
          processingLockId: 'lock_simulated_in_flight',
          processingStartedAt: new Date(),
        },
      },
    );
    const concurrentBlocked = await request(app)
      .post(`/api/v1/documents/${v1DocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ forceReprocess: true });
    expect(concurrentBlocked.status).toBe(409);
    expect(concurrentBlocked.body.error.code).toBe('DOCUMENT_ALREADY_PROCESSING');

    // Clear simulated lock & verify safe forceReprocess retry increments processingAttempts to 2
    await DocumentIntelligenceRecordModel.updateOne(
      { documentId: new mongoose.Types.ObjectId(v1DocId) },
      { $set: { workflowStatus: 'EXTRACTED' }, $unset: { processingLockId: 1 } },
    );
    const retryRes = await request(app)
      .post(`/api/v1/documents/${v1DocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ forceReprocess: true });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.analysis.reusedCachedResult).toBe(false);
    expect(retryRes.body.data.analysis.processingAttempts).toBe(2);

    // Verify dedicated GET /ocr, /classification, /financials, /summary endpoints
    const [ocrRes, clsRes, finRes, sumRes] = await Promise.all([
      request(app).get(`/api/v1/documents/${v1DocId}/ocr`).set('Authorization', `Bearer ${owner1.token}`),
      request(app).get(`/api/v1/documents/${v1DocId}/classification`).set('Authorization', `Bearer ${owner1.token}`),
      request(app).get(`/api/v1/documents/${v1DocId}/financials`).set('Authorization', `Bearer ${owner1.token}`),
      request(app).get(`/api/v1/documents/${v1DocId}/summary`).set('Authorization', `Bearer ${owner1.token}`),
    ]);
    expect(ocrRes.status).toBe(200);
    expect(ocrRes.body.data.ocr.pages.length).toBe(2);
    expect(clsRes.status).toBe(200);
    expect(clsRes.body.data.classification.documentCategory).toBe('profit_and_loss_statement');
    expect(finRes.status).toBe(200);
    expect(finRes.body.data.financials.financialExtraction.extractedMetricCount).toBe(11);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.aiSummary.fallbackUsed).toBe(true);

    // 4. Cross-account isolation & unauthorized download rejection (Owner2, Investor on OWNER_PRIVATE, Customer)
    for (const actor of [owner2, investor, customer]) {
      expect(
        (await request(app).get(`/api/v1/documents/${v1DocId}/download`).set('Authorization', `Bearer ${actor.token}`)).status,
      ).toBe(403);
      expect(
        (await request(app).get(`/api/v1/documents/${v1DocId}/ocr`).set('Authorization', `Bearer ${actor.token}`)).status,
      ).toBe(403);
      expect(
        (await request(app).get(`/api/v1/documents/${v1DocId}/financials`).set('Authorization', `Bearer ${actor.token}`)).status,
      ).toBe(403);
    }

    // 5. Real Scanned PDF OCR + Real PNG Image OCR end-to-end
    const scannedPdfBuf = buildScannedPdf([
      'PROFIT AND LOSS STATEMENT FY2025-26',
      'REVENUE INR 9500000',
      'NET PROFIT INR 1950000',
    ]);
    const upScan = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Scanned Financial Statement')
      .attach('file', scannedPdfBuf, { filename: 'scanned-fin.pdf', contentType: 'application/pdf' });
    expect(upScan.status).toBe(201);
    const scanDocId = String(upScan.body.data.document.id);

    const analyzeScan = await request(app)
      .post(`/api/v1/documents/${scanDocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({});
    expect(analyzeScan.status).toBe(200);
    expect(analyzeScan.body.data.analysis.extractionMethod).toBe('pdf_scanned_ocr');
    expect(analyzeScan.body.data.analysis.ocrApplied).toBe(true);
    expect(analyzeScan.body.data.analysis.financialExtraction.metrics.revenue.amountPaise).toBe(950_000_000);

    const invoicePng = renderImageWithText(
      ['TAX INVOICE INV-99', 'GSTIN 37AABCK1234M1Z8', 'REVENUE INR 320000'],
      'image/png',
    );
    const upPng = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', bizId)
      .field('scope', 'BUSINESS')
      .field('documentType', 'supporting_document')
      .field('title', 'Scanned Tax Invoice Image')
      .attach('file', invoicePng, { filename: 'invoice-scan.png', contentType: 'image/png' });
    expect(upPng.status).toBe(201);
    const pngDocId = String(upPng.body.data.document.id);

    const analyzePng = await request(app)
      .post(`/api/v1/documents/${pngDocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({});
    expect(analyzePng.status).toBe(200);
    expect(analyzePng.body.data.analysis.extractionMethod).toBe('image_ocr');
    expect(analyzePng.body.data.analysis.ocrApplied).toBe(true);
    expect(analyzePng.body.data.analysis.documentCategory).toBe('invoice');

    // 6. Manual correction -> Submit for Review -> Unauthorized Approve 403 -> Admin Reject -> Owner Resubmit v2 -> Version Comparison -> Admin Approve v2!
    const corrRes = await request(app)
      .patch(`/api/v1/documents/${v1DocId}/intelligence/correction`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        correctedDocumentCategory: 'financial_statement',
        correctedFinancialMetrics: {
          netProfit: { amountPaise: 460_000_000, currency: 'INR' },
        },
        correctionNote: 'Corrected Net Profit after final tax adjustment schedule.',
      });
    expect(corrRes.status).toBe(200);
    expect(corrRes.body.data.documentCategory).toBe('financial_statement');
    expect(corrRes.body.data.reviewStatus).toBe('CORRECTED_PENDING_REVIEW');
    expect(corrRes.body.data.safeguards.autoApproved).toBe(false);

    const submitRes = await request(app)
      .post(`/api/v1/documents/${v1DocId}/review/submit`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ comments: 'Ready for admin compliance review' });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.submission.workflowStatus).toBe('PENDING_REVIEW');

    // Owner and Investor MUST NOT approve or reject (403)
    expect(
      (await request(app).post(`/api/v1/documents/${v1DocId}/approve`).set('Authorization', `Bearer ${owner1.token}`).send({ comments: 'Self approve' })).status,
    ).toBe(403);
    expect(
      (await request(app).post(`/api/v1/documents/${v1DocId}/reject`).set('Authorization', `Bearer ${investor.token}`).send({ rejectionReason: 'Investor cannot reject' })).status,
    ).toBe(403);

    // Admin rejects v1 with reason
    const rejectV1 = await request(app)
      .post(`/api/v1/documents/${v1DocId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rejectionReason: 'Upload CA-signed final version with UDIN reference',
        comments: 'Needs signed final PDF',
        allowResubmission: true,
      });
    expect(rejectV1.status).toBe(200);
    expect(rejectV1.body.data.rejection.workflowStatus).toBe('REJECTED');

    // Owner uploads v2 resubmission preserving v1 intact!
    const v2Pdf = buildValidMultiPagePdf([
      [
        'Audited Financial Statements FY 2025-26',
        'Chartered Accountant UDIN 26099881 | GSTIN: 37AABCK1234M1Z8',
        'Total Revenue: INR 2,16,00,000.00',
        'Total Expenses: INR 1,56,00,000.00',
        'Gross Profit: INR 86,00,000.00',
        'Net Profit: INR 60,00,000.00',
      ],
      [
        'Balance Sheet Schedule FY 2025-26',
        'Total Assets: INR 3,20,00,000.00',
        'Total Liabilities: INR 95,00,000.00',
        'CA Signed & Verified Final Copy.',
      ],
    ]);
    const upV2 = await request(app)
      .post(`/api/v1/documents/${v1DocId}/versions`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('changeSummary', 'Uploaded CA-signed final financial statements with UDIN')
      .attach('file', v2Pdf, { filename: 'financials-v2-signed.pdf', contentType: 'application/pdf' });
    expect(upV2.status).toBe(201);
    const v2DocId = String(upV2.body.data.document.id);
    expect(upV2.body.data.document.version).toBe(2);

    // Compare v1 vs v2 (both via /documents/:id/versions/compare AND /ai/master/documents/compare-versions!)
    const cmpRes = await request(app)
      .get(`/api/v1/documents/${v2DocId}/versions/compare`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(cmpRes.status).toBe(200);
    const cmp = cmpRes.body.data.comparison;
    expect(cmp.fromVersion.version).toBe(1);
    expect(cmp.toVersion.version).toBe(2);
    expect(cmp.changedFinancialValues.some((c: { metricKey: string }) => c.metricKey === 'revenue')).toBe(true);
    expect(cmp.addedInformation.some((l: string) => l.includes('UDIN'))).toBe(true);
    expect(cmp.safeguards.previousVersionsPreserved).toBe(true);

    const masterCmp = await request(app)
      .post('/api/v1/ai/master/documents/compare-versions')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ documentId: v2DocId, fromVersion: 1, toVersion: 2 });
    expect(masterCmp.status).toBe(200);
    expect(masterCmp.body.data.comparison.toVersion.version).toBe(2);

    // Admin approves v2 -> v2 becomes APPROVED and locked against silent forceReprocess overwrite!
    const approveV2 = await request(app)
      .post(`/api/v1/documents/${v2DocId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ comments: 'Verified CA-signed audited financial statement v2.' });
    expect(approveV2.status).toBe(200);
    expect(approveV2.body.data.approval.workflowStatus).toBe('APPROVED');

    // Attempt to force-reprocess approved v2 -> 409 APPROVED_DOCUMENT_LOCKED
    const lockedReprocess = await request(app)
      .post(`/api/v1/documents/${v2DocId}/analyze`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ forceReprocess: true });
    expect(lockedReprocess.status).toBe(409);
    expect(lockedReprocess.body.error.code).toBe('APPROVED_DOCUMENT_LOCKED');

    // Review history returns full audit & approval trail without raw document text
    const histRes = await request(app)
      .get(`/api/v1/documents/${v2DocId}/review-history`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history.workflowStatus).toBe('APPROVED');
    expect(histRes.body.data.history.approvalHistory.length).toBeGreaterThanOrEqual(1);

    // 7. Master AI Integration: natural-language queries + /master/documents/summarize
    const masterSummarize = await request(app)
      .post('/api/v1/ai/master/documents/summarize')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ documentId: v2DocId, refresh: true });
    expect(masterSummarize.status).toBe(200);
    expect(masterSummarize.body.data.aiSummary.promptInjectionDefenseApplied).toBe(true);
    expect(masterSummarize.body.data.aiSummary.provider).toBe('deterministic_fallback');

    const chatSummarize = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        query: 'Summarize this financial statement.',
        businessId: bizId,
        documentIds: [v2DocId],
      });
    expect(chatSummarize.status).toBe(200);
    expect(chatSummarize.body.data.response.intent).toBe('DOCUMENT_ANALYSIS');
    expect(chatSummarize.body.data.response.agentsUsed).toContain('document_intelligence_agent');

    const chatCompare = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        query: 'Compare the latest document with the previous version.',
        businessId: bizId,
        documentIds: [v2DocId],
      });
    expect(chatCompare.status).toBe(200);
    expect(chatCompare.body.data.response.intent).toBe('DOCUMENT_ANALYSIS');
    expect(chatCompare.body.data.response.agentsUsed).toContain('document_intelligence_agent');

    const chatMissingDd = await request(app)
      .post('/api/v1/ai/master/chat')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        query: 'Identify missing due diligence documents.',
        businessId: bizId,
      });
    expect(chatMissingDd.status).toBe(200);
    expect(chatMissingDd.body.data.response.intent).toBe('DOCUMENT_ANALYSIS');
    expect(chatMissingDd.body.data.response.agentsUsed).toContain('document_intelligence_agent');

    // Audit hygiene check: SecurityEventModel records exist AND NEVER contain raw financial text or secrets
    const events = await SecurityEventModel.find({ 'metadata.documentId': v2DocId }).lean();
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(events)).not.toContain('Chartered Accountant UDIN');
  }, 120_000);
});
