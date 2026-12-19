import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import { createApp } from '../../../src/app';
import { env } from '../../../src/config';
import { LocalDocumentStorageProvider } from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

/**
 * Test-only auth adapter simulating Srinu's AuthMiddlewareContract via request headers.
 * Never ships in production code.
 */
function createTestAuthMiddleware(): AuthMiddlewareContract {
  return {
    authenticate: (req, _res, next) => {
      const userId = req.header('x-test-user-id');
      const role = req.header('x-test-user-role') as UserRole | undefined;
      if (!userId || !role) {
        next(new UnauthorizedError('Missing test auth headers', 'UNAUTHORIZED'));
        return;
      }

      req.user = {
        userId,
        role,
        email: `${userId}@example.test`,
      };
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

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const OWNER_A_HEADERS = {
  'x-test-user-id': 'owner-user-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B_HEADERS = {
  'x-test-user-id': 'owner-user-b',
  'x-test-user-role': 'business_owner',
};

const ADMIN_HEADERS = {
  'x-test-user-id': 'admin-user-1',
  'x-test-user-role': 'admin',
};

const sampleBusinessPayload = {
  businessName: 'Deccan Precision Tools',
  description: 'CNC machining and precision industrial component manufacturing unit.',
  businessType: 'manufacturing',
  industry: 'Precision Engineering',
  category: 'manufacturing_and_industrial',
  ownershipStructure: 'private_limited',
  address: {
    line1: 'Plot 42, Peenya Industrial Area',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pinCode: '560058',
  },
  contact: {
    email: 'info@deccanprecision.in',
    phone: '+919845012345',
  },
  identifiers: {
    cin: 'U29200KA2020PTC134567',
    gstin: '29AABCD1234E1Z5',
    pan: 'AABCD1234E',
    udyamNumber: 'UDYAM-KA-03-0045678',
  },
};

describe('Phase 2 Business Owner Integration (lbi_test)', () => {
  let mongoServer: MongoMemoryServer;
  let tempUploadDir: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');

    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-test-docs-'));
    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
        documentStorage: new LocalDocumentStorageProvider(tempUploadDir),
      },
    });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('fails closed with 503 AUTH_DEPENDENCY_MISSING when default app has no auth module wired', async () => {
    const defaultApp = createApp();
    const res = await request(defaultApp).get('/api/v1/business-owner/businesses');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DEPENDENCY_MISSING');
  });

  it('registers a business, validates invalid payloads, and prevents duplicates', async () => {
    const createRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send(sampleBusinessPayload);

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.business.verificationStatus).toBe('draft');
    expect(createRes.body.data.business.identifiers.cin).toBe('U29200KA2020PTC134567');

    // Duplicate same-owner business name + PIN rejected
    const dupOwnerRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send({
        ...sampleBusinessPayload,
        identifiers: {
          cin: 'U29200KA2021PTC139999',
        },
      });
    expect(dupOwnerRes.status).toBe(409);
    expect(dupOwnerRes.body.error.code).toBe('DUPLICATE_BUSINESS_REGISTRATION');

    // Duplicate GSTIN across owners rejected
    const dupGstinRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_B_HEADERS)
      .send({
        ...sampleBusinessPayload,
        businessName: 'Another Company Name',
        identifiers: {
          cin: 'U29200KA2021PTC199999',
          gstin: '29AABCD1234E1Z5',
        },
      });
    expect(dupGstinRes.status).toBe(409);
    expect(dupGstinRes.body.error.code).toBe('DUPLICATE_BUSINESS_IDENTIFIER');

    // Invalid registration (missing CIN for private_limited + bad PIN)
    const invalidRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send({
        ...sampleBusinessPayload,
        businessName: 'Broken Co',
        address: { ...sampleBusinessPayload.address, pinCode: '000000' },
        identifiers: {},
      });
    expect(invalidRes.status).toBe(422);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('manages owner profile and authorized representatives', async () => {
    const upsertRes = await request(app)
      .put('/api/v1/business-owner/profile')
      .set(OWNER_A_HEADERS)
      .send({
        fullName: 'Ananya Rao',
        designation: 'Managing Director',
        contact: {
          primaryEmail: 'ananya@deccanprecision.in',
          primaryPhone: '+919845012345',
        },
        address: sampleBusinessPayload.address,
      });

    expect(upsertRes.status).toBe(200);
    expect(upsertRes.body.data.fullName).toBe('Ananya Rao');

    const addRepRes = await request(app)
      .post('/api/v1/business-owner/profile/representatives')
      .set(OWNER_A_HEADERS)
      .send({
        fullName: 'Karthik Nair',
        designation: 'Compliance Officer',
        email: 'karthik@deccanprecision.in',
        phone: '+919900112233',
        userId: 'rep-user-1',
        permissions: ['view', 'manage_documents'],
      });

    expect(addRepRes.status).toBe(201);
    const repId = addRepRes.body.data.authorizedRepresentatives[0]._id;

    const patchRepRes = await request(app)
      .patch(`/api/v1/business-owner/profile/representatives/${repId}`)
      .set(OWNER_A_HEADERS)
      .send({
        permissions: ['view', 'edit_profile', 'manage_documents'],
      });
    expect(patchRepRes.status).toBe(200);
    expect(patchRepRes.body.data.authorizedRepresentatives[0].permissions).toContain('edit_profile');

    const getProfileRes = await request(app)
      .get('/api/v1/business-owner/profile')
      .set(OWNER_A_HEADERS);
    expect(getProfileRes.status).toBe(200);
    expect(getProfileRes.body.data.profileCompleted).toBe(true);

    const delRepRes = await request(app)
      .delete(`/api/v1/business-owner/profile/representatives/${repId}`)
      .set(OWNER_A_HEADERS);
    expect(delRepRes.status).toBe(200);
    expect(delRepRes.body.data.authorizedRepresentatives[0].isActive).toBe(false);
  });

  it('enforces cross-business isolation and document upload/download/versioning security', async () => {
    const createRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send(sampleBusinessPayload);
    const businessId = createRes.body.data.business._id;

    // Upload spoofed PDF (wrong magic bytes) -> 400
    const spoofedRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
      .set(OWNER_A_HEADERS)
      .field('documentType', 'cin_certificate')
      .field('title', 'Certificate of Incorporation')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'cin.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedRes.status).toBe(400);
    expect(spoofedRes.body.error.code).toBe('INVALID_FILE_CONTENT');

    const oversizedRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
      .set(OWNER_A_HEADERS)
      .field('documentType', 'cin_certificate')
      .field('title', 'Oversized Certificate')
      .attach('file', Buffer.alloc(env.MAX_DOCUMENT_SIZE_MB * 1024 * 1024 + 1), {
        filename: 'oversized.pdf',
        contentType: 'application/pdf',
      });
    expect(oversizedRes.status).toBe(400);
    expect(oversizedRes.body.error.code).toBe('FILE_TOO_LARGE');

    // Upload valid PDF v1
    const uploadV1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
      .set(OWNER_A_HEADERS)
      .field('documentType', 'cin_certificate')
      .field('title', 'CIN Certificate v1')
      .attach('file', VALID_PDF_BUFFER, {
        filename: 'cin-v1.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadV1.status).toBe(201);
    expect(uploadV1.body.data.version).toBe(1);

    // Re-upload replaces active single-instance certificate with v2
    const uploadV2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
      .set(OWNER_A_HEADERS)
      .field('documentType', 'cin_certificate')
      .field('title', 'CIN Certificate v2')
      .attach('file', VALID_PDF_BUFFER, {
        filename: 'cin-v2.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadV2.status).toBe(201);
    expect(uploadV2.body.data.version).toBe(2);
    const docId = uploadV2.body.data.id;

    // Owner B cannot view business, list docs, or download doc
    const crossBizRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}`)
      .set(OWNER_B_HEADERS);
    expect(crossBizRes.status).toBe(403);
    expect(crossBizRes.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');

    const crossDownloadRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}/documents/${docId}/download`)
      .set(OWNER_B_HEADERS);
    expect(crossDownloadRes.status).toBe(403);

    // Owner A downloads own document
    const downloadRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}/documents/${docId}/download`)
      .set(OWNER_A_HEADERS);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.compare(downloadRes.body, VALID_PDF_BUFFER)).toBe(0);
  });

  it('executes full verification workflow: incomplete block -> submit -> resubmission -> approval -> audit logs', async () => {
    const createRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A_HEADERS)
      .send(sampleBusinessPayload);
    const businessId = createRes.body.data.business._id;

    const crossBusinessUpdate = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}`)
      .set(OWNER_B_HEADERS)
      .send({ businessName: 'Unauthorized Update' });
    expect(crossBusinessUpdate.status).toBe(403);

    // Submitting before owner profile & docs should fail with 422
    const incompleteSubmit = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/verification/submit`)
      .set(OWNER_A_HEADERS);
    expect(incompleteSubmit.status).toBe(422);
    expect(incompleteSubmit.body.error.code).toBe('INCOMPLETE_SUBMISSION');

    // Complete owner profile
    await request(app)
      .put('/api/v1/business-owner/profile')
      .set(OWNER_A_HEADERS)
      .send({
        fullName: 'Ananya Rao',
        contact: {
          primaryEmail: 'ananya@deccanprecision.in',
          primaryPhone: '+919845012345',
        },
        address: sampleBusinessPayload.address,
      });

    // Upload mandatory documents for private_limited: cin_certificate, owner_identity_proof, address_proof
    const docTypes = ['cin_certificate', 'owner_identity_proof', 'address_proof'] as const;
    const uploadedDocIds: string[] = [];

    for (const docType of docTypes) {
      const up = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessId}/documents`)
        .set(OWNER_A_HEADERS)
        .field('documentType', docType)
        .field('title', `${docType} file`)
        .attach('file', docType === 'owner_identity_proof' ? VALID_PNG_BUFFER : VALID_PDF_BUFFER, {
          filename: docType === 'owner_identity_proof' ? 'id.png' : `${docType}.pdf`,
          contentType: docType === 'owner_identity_proof' ? 'image/png' : 'application/pdf',
        });
      expect(up.status).toBe(201);
      uploadedDocIds.push(up.body.data.id);
    }

    // Completion should now be 100%
    const completionRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}/completion`)
      .set(OWNER_A_HEADERS);
    expect(completionRes.status).toBe(200);
    expect(completionRes.body.data.completionPercentage).toBe(100);
    expect(completionRes.body.data.isReadyForSubmission).toBe(true);

    // Submit for verification
    const submitRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/verification/submit`)
      .set(OWNER_A_HEADERS);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.verificationStatus).toBe('submitted');

    // Even an admin-role request is denied when the reviewer is the business owner.
    const ownerAdminHeaders = {
      'x-test-user-id': OWNER_A_HEADERS['x-test-user-id'],
      'x-test-user-role': 'admin',
    };
    const selfReview = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/verification/review`)
      .set(ownerAdminHeaders)
      .send({ status: 'under_review' });
    expect(selfReview.status).toBe(403);
    expect(selfReview.body.error.code).toBe('SELF_VERIFICATION_FORBIDDEN');
    const selfDocumentReview = await request(app)
      .patch(
        `/api/v1/business-owner/businesses/${businessId}/documents/${uploadedDocIds[0]}/verify`
      )
      .set(ownerAdminHeaders)
      .send({ status: 'approved', remarks: 'Self-verification must be denied' });
    expect(selfDocumentReview.status).toBe(403);
    expect(selfDocumentReview.body.error.code).toBe('SELF_VERIFICATION_FORBIDDEN');

    // Changing submitted details returns the business to draft and requires a fresh submission.
    const editedSubmittedBusiness = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}`)
      .set(OWNER_A_HEADERS)
      .send({ businessName: 'Deccan Precision Tools Updated' });
    expect(editedSubmittedBusiness.status, JSON.stringify(editedSubmittedBusiness.body)).toBe(200);
    expect(editedSubmittedBusiness.body.data.business.verificationStatus).toBe('draft');
    const resubmitAfterEdit = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/verification/submit`)
      .set(OWNER_A_HEADERS);
    expect(resubmitAfterEdit.status).toBe(200);
    expect(resubmitAfterEdit.body.data.verificationStatus).toBe('submitted');

    // Non-admin owner cannot approve/review
    const nonAdminReview = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/verification/review`)
      .set(OWNER_A_HEADERS)
      .send({ status: 'approved' });
    expect(nonAdminReview.status).toBe(403);

    // Admin moves to under_review
    const underReviewRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/verification/review`)
      .set(ADMIN_HEADERS)
      .send({ status: 'under_review' });
    expect(underReviewRes.status).toBe(200);
    expect(underReviewRes.body.data.verificationStatus).toBe('under_review');

    // Edits blocked while under_review
    const lockedUpdate = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}`)
      .set(OWNER_A_HEADERS)
      .send({ businessName: 'Attempted Edit While Locked' });
    expect(lockedUpdate.status).toBe(409);

    // Admin requests resubmission
    const resubRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/verification/review`)
      .set(ADMIN_HEADERS)
      .send({
        status: 'resubmission_required',
        resubmissionNotes: 'Please upload a clearer address proof document.',
        requiredActions: ['Re-upload utility bill'],
      });
    expect(resubRes.status).toBe(200);
    expect(resubRes.body.data.verificationStatus).toBe('resubmission_required');

    // Owner resubmits
    const resubmitRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/verification/submit`)
      .set(OWNER_A_HEADERS);
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.data.verificationStatus).toBe('submitted');

    // Admin verifies a document & approves business
    const docVerifyRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/documents/${uploadedDocIds[0]}/verify`)
      .set(ADMIN_HEADERS)
      .send({ status: 'approved', remarks: 'CIN verified against MCA registry' });
    expect(docVerifyRes.status).toBe(200);
    expect(docVerifyRes.body.data.verificationStatus).toBe('approved');

    const approveRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}/verification/review`)
      .set(ADMIN_HEADERS)
      .send({ status: 'approved' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.verificationStatus).toBe('approved');

    const editApprovedBusiness = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessId}`)
      .set(OWNER_A_HEADERS)
      .send({ businessName: 'Edited After Approval' });
    expect(editApprovedBusiness.status).toBe(200);
    expect(editApprovedBusiness.body.data.business.verificationStatus).toBe('draft');
    const resubmitApprovedEdit = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessId}/verification/submit`)
      .set(OWNER_A_HEADERS);
    expect(resubmitApprovedEdit.status).toBe(200);
    expect(resubmitApprovedEdit.body.data.verificationStatus).toBe('submitted');

    // Audit history contains all events
    const auditRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessId}/audit-logs`)
      .set(OWNER_A_HEADERS);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(6);
  });
});
