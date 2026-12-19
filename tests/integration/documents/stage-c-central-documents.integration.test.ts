import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../../src/app';
import {
  InMemoryAuthEmailAdapter,
  SecurityEventModel,
  UserModel,
} from '../../../src/modules/auth';
import {
  BusinessDocumentRecordModel,
  LocalDocumentStorageProvider,
} from '../../../src/modules/business-owner';
import { validateAndNormalizeDocumentFilename } from '../../../src/modules/business-owner/middlewares/document-upload.middleware';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

function makePdf(tag: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% Stage C Test Content: ${tag}\n%%EOF\n`,
    'utf8',
  );
}

describe('Stage C — Central Document Management, Versioning & Storage Security (lbi_test)', () => {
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
      password: 'StageC#StrongPassword99',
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
      password: 'StageC#StrongPassword99',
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-stage-c-docs-'));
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

  it('enforces storage security, path-traversal protection, checksum integrity, atomic concurrent versioning, archival, and cross-tenant isolation across Business and Deal documents', async () => {
    // 1. Setup users: Admin, Owner1, Owner2, Investor1, Investor2, Customer
    const adminSeed = await registerVerifyLogin('Stage C Admin', 'admin.stagec@lbi.test', 'CUSTOMER');
    await UserModel.updateOne({ _id: adminSeed.userId }, { $set: { role: 'SUPER_ADMIN' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin.stagec@lbi.test',
      password: 'StageC#StrongPassword99',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const owner1 = await registerVerifyLogin('Owner One', 'owner1.stagec@lbi.test', 'BUSINESS_OWNER');
    const owner2 = await registerVerifyLogin('Owner Two', 'owner2.stagec@lbi.test', 'BUSINESS_OWNER');
    const investor1 = await registerVerifyLogin('Investor One', 'inv1.stagec@lbi.test', 'INVESTOR');
    const investor2 = await registerVerifyLogin('Investor Two', 'inv2.stagec@lbi.test', 'INVESTOR');
    const customer = await registerVerifyLogin('Customer One', 'cust.stagec@lbi.test', 'CUSTOMER');

    // Register & verify Business 1 (owned by owner1)
    const biz1Res = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({
        businessName: 'Godavari Forgings Pvt Ltd',
        description: 'Heavy forging and CNC industrial machining plant in Andhra Pradesh.',
        businessType: 'manufacturing',
        industry: 'Mechanical Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Plot 8, Autonagar',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530012',
        },
        contact: { email: 'ops@godavariforgings.in', phone: '+919848022211' },
        identifiers: { pan: 'AABCG1111A', gstin: '37AABCG1111A1Z1', cin: 'U28100AP2021PTC100001' },
      });
    expect(biz1Res.status).toBe(201);
    const biz1Id = (biz1Res.body.data.business?._id ?? biz1Res.body.data._id) as string;

    // Approve Business 1 so a deal can be created
    const approveBiz = await request(app)
      .post(`/api/v1/admin/businesses/${biz1Id}/verification/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Verified for Stage C test',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(approveBiz.status).toBe(200);

    // TEST 8a: Storage-level path traversal protection
    await expect(storage.readBuffer('../outside-secret.pdf')).rejects.toThrow();
    await expect(storage.readBuffer('%2e%2e/outside.pdf')).rejects.toThrow();
    await expect(storage.readBuffer('C:\\Windows\\win.ini')).rejects.toThrow();

    // TEST 7: Invalid MIME type & spoofed magic bytes rejection
    const badMime = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', biz1Id)
      .field('scope', 'BUSINESS')
      .field('documentType', 'gst_certificate')
      .field('title', 'Malicious HTML')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.html',
        contentType: 'text/html',
      });
    expect(badMime.status).toBe(400);

    const spoofedPdf = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', biz1Id)
      .field('scope', 'BUSINESS')
      .field('documentType', 'gst_certificate')
      .field('title', 'Spoofed PDF')
      .attach('file', Buffer.from('NOT_A_REAL_PDF_HEADER_DATA'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedPdf.status).toBe(400);
    expect(spoofedPdf.body.error.code).toBe('INVALID_FILE_CONTENT');

    // TEST 8b: Path traversal filename rejection (validator + HTTP multipart with '..')
    expect(() =>
      validateAndNormalizeDocumentFilename('../../escape.pdf', 'application/pdf'),
    ).toThrow(/Unsafe characters/i);

    const traversalUpload = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', biz1Id)
      .field('scope', 'BUSINESS')
      .field('documentType', 'gst_certificate')
      .field('title', 'Traversal Attempt')
      .attach('file', makePdf('traversal'), {
        filename: '..escape.pdf',
        contentType: 'application/pdf',
      });
    expect(traversalUpload.status).toBe(400);
    expect(traversalUpload.body.error.code).toBe('INVALID_FILE_NAME');

    // TEST 2: Unauthorized upload (owner2, investor1, customer cannot upload to biz1)
    for (const badActor of [owner2, investor1, customer]) {
      const denied = await request(app)
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${badActor.token}`)
        .field('businessId', biz1Id)
        .field('scope', 'BUSINESS')
        .field('documentType', 'gst_certificate')
        .field('title', 'Unauthorized Upload')
        .attach('file', makePdf('unauth'), {
          filename: 'unauth.pdf',
          contentType: 'application/pdf',
        });
      expect(denied.status).toBe(403);
    }

    // TEST 1: Authorized upload via central /api/v1/documents (verifies no storageKey or disk path leaked)
    const v1Buf = makePdf('GST-Certificate-Version-1');
    const v1ExpectedHash = crypto.createHash('sha256').update(v1Buf).digest('hex');
    const upV1 = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('businessId', biz1Id)
      .field('scope', 'BUSINESS')
      .field('documentType', 'gst_certificate')
      .field('title', 'GST Registration Certificate')
      .field('changeSummary', 'Initial GST filing upload')
      .attach('file', v1Buf, {
        filename: 'gst-cert-v1.pdf',
        contentType: 'application/pdf',
      });
    expect(upV1.status).toBe(201);
    const docV1 = upV1.body.data.document;
    expect(docV1.version).toBe(1);
    expect(docV1.isCurrentVersion).toBe(true);
    expect(docV1.sha256Checksum).toBe(v1ExpectedHash);
    expect(docV1.storageKey).toBeUndefined();
    expect(docV1.storedFileName).toBeUndefined();
    expect(JSON.stringify(docV1)).not.toContain(tempDir);

    // TEST 3 & 5: Authorized download + SHA-256 integrity verification
    const dlV1 = await request(app)
      .get(`/api/v1/documents/${docV1.id}/download`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .buffer(true);
    expect(dlV1.status).toBe(200);
    expect(dlV1.headers['content-type']).toContain('application/pdf');
    expect(dlV1.headers['content-disposition']).toContain('attachment');
    expect(dlV1.headers['x-content-type-options']).toBe('nosniff');
    expect(dlV1.headers['x-document-sha256']).toBe(v1ExpectedHash);
    expect(dlV1.body.equals(v1Buf)).toBe(true);

    // TEST 9: Secure preview headers
    const prevV1 = await request(app)
      .get(`/api/v1/documents/${docV1.id}/preview`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .buffer(true);
    expect(prevV1.status).toBe(200);
    expect(prevV1.headers['content-disposition']).toContain('inline');
    expect(prevV1.headers['content-security-policy']).toContain('sandbox');
    expect(prevV1.headers['x-content-type-options']).toBe('nosniff');
    expect(prevV1.headers['x-frame-options']).toBe('DENY');
    expect(prevV1.headers['cache-control']).toContain('no-store');

    // TEST 4 & 16a: Unauthorized access (Owner 2, non-disclosed Investor 1, Customer all blocked with 403)
    for (const unauthorizedActor of [owner2, investor1, customer]) {
      const metaDenied = await request(app)
        .get(`/api/v1/documents/${docV1.id}`)
        .set('Authorization', `Bearer ${unauthorizedActor.token}`);
      expect(metaDenied.status).toBe(403);

      const dlDenied = await request(app)
        .get(`/api/v1/documents/${docV1.id}/download`)
        .set('Authorization', `Bearer ${unauthorizedActor.token}`);
      expect(dlDenied.status).toBe(403);
    }

    // TEST 10: Sequential new version creation (v2)
    const v2Buf = makePdf('GST-Certificate-Version-2-Amended');
    const upV2 = await request(app)
      .post(`/api/v1/documents/${docV1.id}/versions`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('changeSummary', 'Amended GST address page')
      .attach('file', v2Buf, {
        filename: 'gst-cert-v2.pdf',
        contentType: 'application/pdf',
      });
    expect(upV2.status).toBe(201);
    expect(upV2.body.data.document.version).toBe(2);
    expect(upV2.body.data.document.logicalDocumentId).toBe(docV1.logicalDocumentId);

    // TEST 11: Concurrent version creation (5 simultaneous uploads must yield unique versions 3,4,5,6,7)
    const concurrentUploads = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        request(app)
          .post(`/api/v1/documents/${docV1.id}/versions`)
          .set('Authorization', `Bearer ${owner1.token}`)
          .field('changeSummary', `Concurrent revision batch #${n}`)
          .attach('file', makePdf(`GST-Concurrent-${n}`), {
            filename: `gst-concurrent-${n}.pdf`,
            contentType: 'application/pdf',
          }),
      ),
    );
    for (const res of concurrentUploads) {
      expect(res.status).toBe(201);
    }
    const concurrentVersions = concurrentUploads
      .map((r) => r.body.data.document.version as number)
      .sort((a, b) => a - b);
    expect(concurrentVersions).toEqual([3, 4, 5, 6, 7]);

    // TEST 12: Historical version retrieval (all 7 versions present + v1 bytes still downloadable!)
    const versionsRes = await request(app)
      .get(`/api/v1/documents/${docV1.id}/versions`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.data.totalVersions).toBe(7);
    expect(versionsRes.body.data.versions.map((v: { version: number }) => v.version)).toEqual([
      7, 6, 5, 4, 3, 2, 1,
    ]);

    const dlHistV1 = await request(app)
      .get(`/api/v1/documents/${docV1.id}/download?version=1`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .buffer(true);
    expect(dlHistV1.status).toBe(200);
    expect(dlHistV1.body.equals(v1Buf)).toBe(true);
    expect(dlHistV1.headers['x-document-version']).toBe('1');

    // TEST 6: Corrupted file detection (tamper v2 blob on disk -> download fails with DOCUMENT_INTEGRITY_FAILED)
    const rawV2Record = await BusinessDocumentRecordModel.findById(upV2.body.data.document.id).lean();
    expect(rawV2Record).toBeTruthy();
    const diskPathV2 = path.resolve(tempDir, rawV2Record!.fileMetadata.storageKey);
    await fs.writeFile(diskPathV2, Buffer.from('%PDF-1.4\nCORRUPTED_BYTES_TAMPERED\n%%EOF'));

    const corruptedRes = await request(app)
      .get(`/api/v1/documents/${docV1.id}/download?version=2`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(corruptedRes.status).toBe(500);
    expect(corruptedRes.body.error.code).toBe('DOCUMENT_INTEGRITY_FAILED');

    const integrityAudit = await SecurityEventModel.findOne({
      eventType: 'DOCUMENT_INTEGRITY_FAILED',
      outcome: 'FAILURE',
    }).lean();
    expect(integrityAudit).toBeTruthy();

    // TEST 13: Non-destructive archival (hidden from default active list, history + v1 file preserved!)
    const archiveRes = await request(app)
      .post(`/api/v1/documents/${docV1.id}/archive`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .send({ reason: 'Superseded by FY2026-27 consolidated GST filing' });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.filesPreserved).toBe(true);

    const activeList = await request(app)
      .get(`/api/v1/documents?businessId=${biz1Id}`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(activeList.status).toBe(200);
    expect(
      activeList.body.data.items.some(
        (d: { logicalDocumentId: string }) => d.logicalDocumentId === docV1.logicalDocumentId,
      ),
    ).toBe(false);

    // Archived v1 file is STILL preserved & downloadable by authorized owner/admin
    const archivedV1Dl = await request(app)
      .get(`/api/v1/documents/${docV1.id}/download?version=1`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true);
    expect(archivedV1Dl.status).toBe(200);
    expect(archivedV1Dl.body.equals(v1Buf)).toBe(true);

    // TEST 14: Business document integration (upload via Lasya's route -> accessible & versionable via /api/v1/documents)
    const lasyaUp = await request(app)
      .post(`/api/v1/business-owner/businesses/${biz1Id}/documents`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .field('documentType', 'pan_card')
      .field('title', 'Company PAN Card')
      .attach('file', makePdf('Lasya-PAN-v1'), {
        filename: 'pan.pdf',
        contentType: 'application/pdf',
      });
    expect(lasyaUp.status).toBe(201);
    const lasyaDocId = lasyaUp.body.data.id as string;

    const viaCentral = await request(app)
      .get(`/api/v1/documents/${lasyaDocId}`)
      .set('Authorization', `Bearer ${owner1.token}`);
    expect(viaCentral.status).toBe(200);
    expect(viaCentral.body.data.document.documentType).toBe('pan_card');

    // TEST 15 & 16b: Deal document integration + strict cross-investor isolation
    const dealCreate = await request(app)
      .post('/api/v1/deals')
      .set('Authorization', `Bearer ${investor1.token}`)
      .send({
        businessId: biz1Id,
        title: 'Godavari Forgings Expansion Deal',
        instrumentType: 'EQUITY',
        investmentAmountPaise: 30000000,
        milestones: [
          { title: 'Diligence Completion', dueDate: '2026-07-15', trancheAmountPaise: 10000000 },
          { title: 'Forging Press Delivery', dueDate: '2026-09-15', trancheAmountPaise: 10000000 },
          { title: 'Commercial Audit', dueDate: '2026-12-15', trancheAmountPaise: 10000000 },
        ],
      });
    expect(dealCreate.status).toBe(201);
    const dealId = dealCreate.body.data.deal._id as string;

    const dealDocBuf = makePdf('Deal-Due-Diligence-Report-v1');
    const dealDocUp = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${investor1.token}`)
      .field('businessId', biz1Id)
      .field('dealId', dealId)
      .field('scope', 'DEAL')
      .field('documentType', 'supporting_document')
      .field('title', 'Deal Due Diligence Packet')
      .attach('file', dealDocBuf, {
        filename: 'dd-packet-v1.pdf',
        contentType: 'application/pdf',
      });
    expect(dealDocUp.status).toBe(201);
    const dealDocId = dealDocUp.body.data.document.id as string;
    expect(dealDocUp.body.data.document.scope).toBe('DEAL');
    expect(dealDocUp.body.data.document.dealId).toBe(dealId);

    // Owner 1 (deal participant) CAN download deal doc
    const ownerDealDl = await request(app)
      .get(`/api/v1/documents/${dealDocId}/download`)
      .set('Authorization', `Bearer ${owner1.token}`)
      .buffer(true);
    expect(ownerDealDl.status).toBe(200);
    expect(ownerDealDl.body.equals(dealDocBuf)).toBe(true);

    // Investor 2 (NOT a participant) & Owner 2 & Customer CANNOT access or list the deal doc!
    for (const outsider of [investor2, owner2, customer]) {
      const denied = await request(app)
        .get(`/api/v1/documents/${dealDocId}/download`)
        .set('Authorization', `Bearer ${outsider.token}`);
      expect(denied.status).toBe(403);

      const outsiderList = await request(app)
        .get(`/api/v1/documents?dealId=${dealId}`)
        .set('Authorization', `Bearer ${outsider.token}`);
      expect(outsiderList.status).toBe(200);
      expect(outsiderList.body.data.items).toHaveLength(0);
    }

    // Verify audit events were recorded for upload, download, preview, version creation, archive, and access denied
    const recordedEventTypes = await SecurityEventModel.distinct('eventType');
    expect(recordedEventTypes).toEqual(
      expect.arrayContaining([
        'DOCUMENT_UPLOADED',
        'DOCUMENT_VERSION_CREATED',
        'DOCUMENT_DOWNLOADED',
        'DOCUMENT_PREVIEWED',
        'DOCUMENT_ARCHIVED',
        'DOCUMENT_ACCESS_DENIED',
        'DOCUMENT_INTEGRITY_FAILED',
      ]),
    );
  }, 60_000);
});
