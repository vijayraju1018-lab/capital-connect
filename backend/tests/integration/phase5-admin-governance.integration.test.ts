import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { DocumentReviewAuditModel } from '../../src/modules/admin/governance.models';
import { AdminActionLogModel } from '../../src/modules/audit/audit.models';
import {
  BusinessDocumentModel,
  BusinessModel,
  BusinessVerificationModel,
} from '../../src/modules/business/business.models';
import { FinancialRecordModel } from '../../src/modules/finance/finance.models';
import { InvestorVerificationModel } from '../../src/modules/investor/investor.models';
import { PERMISSIONS, type Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

let dbCtx: TestDbContext;
let app: ReturnType<typeof createApp>;

async function createVerifiedUserAndLogin(email: string, role: Role, fullName = 'Test User') {
  const password = 'StrongPassword#2026!';
  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({
    email,
    fullName,
    passwordHash,
    role,
    status: 'ACTIVE',
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password, deviceName: 'Phase5Test' });
  expect(loginRes.status).toBe(200);
  return {
    userId: user._id.toString(),
    accessToken: loginRes.body.data.accessToken as string,
  };
}

describe('Phase 5 Admin Portal, Specialized RBAC, Governance, Support, Analytics & AI Fallback (lbi_test)', () => {
  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    app = createApp({ config: dbCtx.config, aiProvider: null });
  }, 60000);

  beforeEach(async () => {
    await clearTestCollections();
  });

  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  it('enforces specialized admin RBAC boundaries and prevents privilege escalation', async () => {
    const superAdmin = await createVerifiedUserAndLogin(
      'sa@lbi.test',
      'SUPER_ADMIN',
      'Super Admin',
    );
    const admin = await createVerifiedUserAndLogin('admin@lbi.test', 'ADMIN', 'Ops Admin');
    const supportAdmin = await createVerifiedUserAndLogin(
      'support@lbi.test',
      'SUPPORT_ADMIN',
      'Support Admin',
    );
    const bizVerifier = await createVerifiedUserAndLogin(
      'bv@lbi.test',
      'BUSINESS_VERIFIER',
      'Biz Verifier',
    );
    const owner = await createVerifiedUserAndLogin('owner@lbi.test', 'BUSINESS_OWNER', 'Owner');

    // Non-admin cannot access admin dashboard
    const ownerDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(ownerDash.status).toBe(403);

    // SUPPORT_ADMIN cannot list/verify businesses or assign roles
    const supportBiz = await request(app)
      .get('/api/v1/admin/businesses')
      .set('Authorization', `Bearer ${supportAdmin.accessToken}`);
    expect(supportBiz.status).toBe(403);

    // ADMIN cannot suspend SUPER_ADMIN or assign custom permissions
    const adminSuspendSa = await request(app)
      .post(`/api/v1/admin/users/${superAdmin.userId}/suspend`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Unauthorized attempt to suspend super admin' });
    expect(adminSuspendSa.status).toBe(403);

    const adminPermAssign = await request(app)
      .patch(`/api/v1/admin/users/${owner.userId}/permissions`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ permissions: [PERMISSIONS.ADMIN_USERS_READ], reason: 'Attempt escalation' });
    expect(adminPermAssign.status).toBe(403);

    // SUPER_ADMIN cannot grant SUPER_ADMIN-only permissions to a non-SUPER_ADMIN
    const escalateRes = await request(app)
      .patch(`/api/v1/admin/users/${bizVerifier.userId}/permissions`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        permissions: [PERMISSIONS.SUPER_ADMIN_ROLE_ASSIGN],
        reason: 'Must be blocked by privilege escalation guard',
      });
    expect(escalateRes.status).toBe(403);

    // SUPER_ADMIN can grant non-super-admin custom permission and revoke sessions
    const validPermRes = await request(app)
      .patch(`/api/v1/admin/users/${bizVerifier.userId}/permissions`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        permissions: [PERMISSIONS.ADMIN_ANALYTICS_READ],
        reason: 'Grant read-only analytics visibility',
      });
    expect(validPermRes.status).toBe(200);
    expect(validPermRes.body.data.user.customPermissions).toContain(
      PERMISSIONS.ADMIN_ANALYTICS_READ,
    );

    const revokeRes = await request(app)
      .post(`/api/v1/admin/users/${owner.userId}/sessions/revoke`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Security review session revocation' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.revokedSessions).toBeGreaterThanOrEqual(1);

    // Revoked owner token is immediately rejected
    const afterRevoke = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(afterRevoke.status).toBe(401);
  });

  it('governs business verification, document review & audited download, opportunities, and investor KYC', async () => {
    const bizVerifier = await createVerifiedUserAndLogin(
      'bv2@lbi.test',
      'BUSINESS_VERIFIER',
      'Biz Verifier',
    );
    const invVerifier = await createVerifiedUserAndLogin(
      'iv2@lbi.test',
      'INVESTOR_VERIFIER',
      'Inv Verifier',
    );
    const admin = await createVerifiedUserAndLogin('admin2@lbi.test', 'ADMIN', 'Admin');
    const owner = await createVerifiedUserAndLogin(
      'owner2@lbi.test',
      'BUSINESS_OWNER',
      'Owner Two',
    );
    const investor = await createVerifiedUserAndLogin('inv2@lbi.test', 'INVESTOR', 'Investor Two');

    // Create a business, verification, and private document
    const business = await BusinessModel.create({
      ownerUserId: owner.userId,
      legalName: 'Godavari Precision Forgings Pvt Ltd',
      slug: 'godavari-precision-forgings',
      categoryName: 'Mechanical & Fabrication',
      entityType: 'PRIVATE_LIMITED',
      state: 'Andhra Pradesh',
      district: 'Visakhapatnam',
      city: 'Gajuwaka',
      isIndustrial: true,
      status: 'PENDING_VERIFICATION',
      visibilityTier: 'OWNER_PRIVATE',
    });

    await BusinessVerificationModel.create({
      businessId: business._id,
      ownerUserId: owner.userId,
      status: 'PENDING',
      submittedAt: new Date(Date.now() - 3600 * 1000),
    });

    const doc = await BusinessDocumentModel.create({
      businessId: business._id,
      ownerUserId: owner.userId,
      uploadedBy: owner.userId,
      documentType: 'GST_CERTIFICATE',
      fileName: 'gst-cert-2026.pdf',
      storageKey: 'private/biz/gst-cert-2026.pdf',
      sha256Checksum: 'a'.repeat(64),
      mimeType: 'application/pdf',
      sizeBytes: 20480,
      accessLevel: 'OWNER_ADMIN_ONLY',
      status: 'UPLOADED',
    });

    // Document review & audited download by BUSINESS_VERIFIER
    const docReview = await request(app)
      .post(`/api/v1/admin/documents/business/${doc._id.toString()}/review`)
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`)
      .send({ status: 'APPROVED', comment: 'GSTIN certificate matches registration record' });
    expect(docReview.status).toBe(200);
    expect(docReview.body.data.document.status).toBe('APPROVED');

    const docDownload = await request(app)
      .get(`/api/v1/admin/documents/business/${doc._id.toString()}/download`)
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`);
    expect(docDownload.status).toBe(200);
    expect(docDownload.body.data.auditLogged).toBe(true);

    const auditCount = await DocumentReviewAuditModel.countDocuments({
      documentId: doc._id.toString(),
    });
    expect(auditCount).toBe(2);

    // Opportunity cannot be published while business is unverified & private
    const oppCreate = await request(app)
      .post('/api/v1/admin/opportunities')
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`)
      .send({
        businessId: business._id.toString(),
        title: 'CNC Expansion Capital Disclosure',
        summary: 'Informational disclosure for adding two 5-axis CNC machines in Gajuwaka.',
        targetAmountPaise: 50000000,
        fundingPurpose: 'Machinery & workshop expansion',
        businessStage: 'EXPANSION',
      });
    expect(oppCreate.status).toBe(201);
    const oppId = oppCreate.body.data.opportunity._id as string;

    const blockedPublish = await request(app)
      .post(`/api/v1/admin/opportunities/${oppId}/review`)
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`)
      .send({ decision: 'PUBLISHED', reason: 'Attempt publish before business verification' });
    expect(blockedPublish.status).toBe(403);

    // Verify business -> now opportunity can be published
    const verifyBiz = await request(app)
      .post(`/api/v1/admin/businesses/${business._id.toString()}/verification/review`)
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Manual verification of GSTIN and ownership documents passed',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(verifyBiz.status).toBe(200);

    const okPublish = await request(app)
      .post(`/api/v1/admin/opportunities/${oppId}/review`)
      .set('Authorization', `Bearer ${bizVerifier.accessToken}`)
      .send({ decision: 'PUBLISHED', reason: 'Eligible verified business disclosure approved' });
    expect(okPublish.status).toBe(200);
    expect(okPublish.body.data.opportunity.publicationStatus).toBe('PUBLISHED');

    // Investor KYC review by INVESTOR_VERIFIER + compliance flag by ADMIN
    await InvestorVerificationModel.create({
      investorUserId: investor.userId,
      kycStatus: 'PENDING',
      panMasked: 'ABCDE****F',
    });

    const kycReview = await request(app)
      .post(`/api/v1/admin/investors/${investor.userId}/verification/review`)
      .set('Authorization', `Bearer ${invVerifier.accessToken}`)
      .send({ decision: 'VERIFIED', reason: 'Manual KYC review completed' });
    expect(kycReview.status).toBe(200);
    expect(kycReview.body.data.kycStatus).toBe('VERIFIED');

    const flagRes = await request(app)
      .post(`/api/v1/admin/investors/${investor.userId}/compliance-flags`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ flagType: 'HIGH_VOLUME_ENQUIRY', severity: 'LOW', note: 'Routine compliance check' });
    expect(flagRes.status).toBe(201);
  });

  it('enforces support ticket participant isolation, internal-note privacy, analytics, config, audit immutability & AI fallback', async () => {
    const supportAdmin = await createVerifiedUserAndLogin(
      'sup3@lbi.test',
      'SUPPORT_ADMIN',
      'Support Admin',
    );
    const admin = await createVerifiedUserAndLogin('admin3@lbi.test', 'ADMIN', 'Admin Three');
    const owner1 = await createVerifiedUserAndLogin('owner3@lbi.test', 'BUSINESS_OWNER', 'Owner 1');
    const owner2 = await createVerifiedUserAndLogin('owner4@lbi.test', 'BUSINESS_OWNER', 'Owner 2');

    // Owner 1 creates a support ticket
    const createTicket = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .send({
        category: 'VERIFICATION',
        subject: 'Need clarity on Udyam certificate upload',
        description: 'Please confirm acceptable PDF format for Udyam registration certificate.',
        priority: 'HIGH',
      });
    expect(createTicket.status).toBe(201);
    const ticketId = createTicket.body.data.ticket.id as string;

    // Owner 2 cannot view Owner 1's ticket
    const crossTicket = await request(app)
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${owner2.accessToken}`);
    expect(crossTicket.status).toBe(403);

    // SUPPORT_ADMIN adds an INTERNAL_NOTE and a USER_VISIBLE response and resolves ticket
    const internalRes = await request(app)
      .post(`/api/v1/admin/support/tickets/${ticketId}/responses`)
      .set('Authorization', `Bearer ${supportAdmin.accessToken}`)
      .send({ visibility: 'INTERNAL_NOTE', message: 'Internal review: no red flags detected.' });
    expect(internalRes.status).toBe(201);

    const visibleRes = await request(app)
      .post(`/api/v1/admin/support/tickets/${ticketId}/responses`)
      .set('Authorization', `Bearer ${supportAdmin.accessToken}`)
      .send({
        visibility: 'USER_VISIBLE',
        message: 'PDF format under 10 MB is accepted in Business Settings.',
      });
    expect(visibleRes.status).toBe(201);

    const resolveRes = await request(app)
      .patch(`/api/v1/admin/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${supportAdmin.accessToken}`)
      .send({ status: 'RESOLVED', note: 'Answered owner documentation query' });
    expect(resolveRes.status).toBe(200);

    // Owner 1 sees ONLY USER_VISIBLE response, NEVER INTERNAL_NOTE
    const ownerView = await request(app)
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${owner1.accessToken}`);
    expect(ownerView.status).toBe(200);
    expect(ownerView.body.data.ticket.responses).toHaveLength(1);
    expect(ownerView.body.data.ticket.responses[0].visibility).toBe('USER_VISIBLE');

    // Add real financial record to verify BI analytics aggregation
    const biz = await BusinessModel.create({
      ownerUserId: owner1.userId,
      legalName: 'Vijayawada Gear Works',
      slug: 'vijayawada-gear-works',
      categoryName: 'Precision CNC & Machining',
      entityType: 'PROPRIETORSHIP',
      state: 'Andhra Pradesh',
      district: 'NTR',
      city: 'Vijayawada',
      isIndustrial: true,
      status: 'ACTIVE',
      visibilityTier: 'INVESTOR_DISCLOSED',
    });
    await FinancialRecordModel.create({
      businessId: biz._id,
      ownerUserId: owner1.userId,
      kind: 'SALE',
      category: 'Machining',
      amountPaise: 25000000,
      paidAmountPaise: 25000000,
      paymentStatus: 'PAID',
      paymentMode: 'BANK',
      occurredOn: new Date('2026-06-15T00:00:00Z'),
      financialYear: 'FY2026-27',
    });

    // Dashboard, Analytics, Config, Audit immutability & AI Analyst fallback
    const dashRes = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.kpis.totalUsers).toBe(4);
    expect(dashRes.body.data.kpis.registeredBusinesses).toBe(1);

    const analyticsRes = await request(app)
      .get('/api/v1/admin/analytics')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.businessPerformanceDistribution.totalRecordedRevenuePaise).toBe(
      25000000,
    );

    const aiRes = await request(app)
      .post('/api/v1/admin/ai-analyst')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ mode: 'PLATFORM_SUMMARY' });
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.data.aiStatus).toBe('UNAVAILABLE');
    expect(aiRes.body.data.advisoryOnly).toBe(true);
    expect(aiRes.body.data.autonomousActionsPermitted).toBe(false);
    expect(aiRes.body.data.deterministicFindings.length).toBeGreaterThan(0);

    // Audit records exist and cannot be edited or deleted via admin APIs
    const actionLogs = await AdminActionLogModel.countDocuments({});
    expect(actionLogs).toBeGreaterThan(0);

    const auditEditAttempt = await request(app)
      .delete('/api/v1/admin/action-logs')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(auditEditAttempt.status).toBe(404);
  });
});
