import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { SecurityEventModel } from '../../src/modules/audit/securityEvent.model';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import { EmailVerificationTokenModel } from '../../src/modules/auth/emailVerificationToken.model';
import { PasswordResetTokenModel } from '../../src/modules/auth/passwordResetToken.model';
import { RevokedTokenModel } from '../../src/modules/auth/revokedToken.model';
import { SessionModel } from '../../src/modules/auth/session.model';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from '../integration/mongoTestHelper';

describe('Phase 1 Security Suite: RBAC, Isolation, IDOR, Brute-Force & Indexes (lbi_test)', () => {
  let dbCtx: TestDbContext;
  let emailAdapter: InMemoryEmailAdapter;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    emailAdapter = new InMemoryEmailAdapter();
    app = createApp({ config: dbCtx.config, emailAdapter });
  });

  beforeEach(async () => {
    await clearTestCollections();
    emailAdapter.clear();
  });

  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  async function seedActiveUserAndLogin(email: string, role: Role, password = 'LbiUser#2026!') {
    const passwordHash = await hashPassword(password);
    const user = await UserModel.create({
      email,
      fullName: `User ${role}`,
      passwordHash,
      role,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return {
      userId: user._id.toString(),
      accessToken: loginRes.body.data.accessToken as string,
      sessionId: loginRes.body.data.sessionId as string,
      setCookie: loginRes.headers['set-cookie'],
    };
  }

  it('enforces RBAC: non-admin portals cannot access admin endpoints', async () => {
    const owner = await seedActiveUserAndLogin('owner@lbi.test', 'BUSINESS_OWNER');
    const investor = await seedActiveUserAndLogin('investor@lbi.test', 'INVESTOR');
    const customer = await seedActiveUserAndLogin('customer@lbi.test', 'CUSTOMER');

    for (const actor of [owner, investor, customer]) {
      const usersRes = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${actor.accessToken}`);
      expect(usersRes.status).toBe(403);
      expect(usersRes.body.code).toBe('FORBIDDEN_PERMISSION');

      const auditRes = await request(app)
        .get('/api/v1/admin/audit-events')
        .set('Authorization', `Bearer ${actor.accessToken}`);
      expect(auditRes.status).toBe(403);
    }
  });

  it('enforces Admin vs Super Admin boundaries and immediate suspension token revocation', async () => {
    const superAdmin = await seedActiveUserAndLogin('super@lbi.test', 'SUPER_ADMIN');
    const admin = await seedActiveUserAndLogin('admin@lbi.test', 'ADMIN');
    const owner = await seedActiveUserAndLogin('target-owner@lbi.test', 'BUSINESS_OWNER');

    // Standard ADMIN cannot change user roles (SUPER_ADMIN only)
    const adminRoleAttempt = await request(app)
      .patch(`/api/v1/admin/users/${owner.userId}/role`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ role: 'ADMIN' });
    expect(adminRoleAttempt.status).toBe(403);

    // Standard ADMIN cannot suspend SUPER_ADMIN
    const suspendSuperAttempt = await request(app)
      .post(`/api/v1/admin/users/${superAdmin.userId}/suspend`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(suspendSuperAttempt.status).toBe(403);
    expect(suspendSuperAttempt.body.code).toBe('FORBIDDEN_ADMIN_BOUNDARY');

    // SUPER_ADMIN cannot change own role
    const selfRoleAttempt = await request(app)
      .patch(`/api/v1/admin/users/${superAdmin.userId}/role`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ role: 'CUSTOMER' });
    expect(selfRoleAttempt.status).toBe(403);

    // Standard ADMIN suspends Business Owner -> existing access token fails immediately
    const suspendRes = await request(app)
      .post(`/api/v1/admin/users/${owner.userId}/suspend`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Compliance investigation hold' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.user.status).toBe('SUSPENDED');

    const ownerMeAfterSuspend = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(ownerMeAfterSuspend.status).toBe(401);
    expect(ownerMeAfterSuspend.body.code).toBe('AUTH_ACCOUNT_SUSPENDED');

    // Reactivate allows fresh login
    const reactivateRes = await request(app)
      .post(`/api/v1/admin/users/${owner.userId}/reactivate`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.user.status).toBe('ACTIVE');

    const reLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'target-owner@lbi.test', password: 'LbiUser#2026!' });
    expect(reLogin.status).toBe(200);

    // SUPER_ADMIN can reassign role to another user
    const roleChangeRes = await request(app)
      .patch(`/api/v1/admin/users/${owner.userId}/role`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ role: 'INVESTOR' });
    expect(roleChangeRes.status).toBe(200);
    expect(roleChangeRes.body.data.user.role).toBe('INVESTOR');
  });

  it('prevents cross-business data access and IDOR between independent Business Owners', async () => {
    const ownerA = await seedActiveUserAndLogin('ownerA@lbi.test', 'BUSINESS_OWNER');
    const ownerB = await seedActiveUserAndLogin('ownerB@lbi.test', 'BUSINESS_OWNER');
    const investor = await seedActiveUserAndLogin('inv-cross@lbi.test', 'INVESTOR');

    const wsA = await request(app)
      .post('/api/v1/businesses/workspaces')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        businessName: 'Godavari Precision Works',
        industryCategory: 'Mechanical Fabrication',
        state: 'Andhra Pradesh',
        district: 'Visakhapatnam',
      });
    expect(wsA.status).toBe(201);

    const wsB = await request(app)
      .post('/api/v1/businesses/workspaces')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        businessName: 'Krishna Foundry Pvt Ltd',
        industryCategory: 'Industrial Casting',
        state: 'Andhra Pradesh',
        district: 'Vijayawada',
      });
    expect(wsB.status).toBe(201);

    // Owner B list sees ONLY Workspace B
    const listB = await request(app)
      .get('/api/v1/businesses/workspaces')
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data.workspaces).toHaveLength(1);
    expect(listB.body.data.workspaces[0].id).toBe(wsB.body.data.id);

    // IDOR attempt: Owner B requesting Owner A's workspace directly by ID
    const idorAttempt = await request(app)
      .get(`/api/v1/businesses/workspaces/${wsA.body.data.id}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(idorAttempt.status).toBe(403);
    expect(idorAttempt.body.code).toBe('FORBIDDEN_OWNERSHIP');

    // Investor cannot access Business Owner workspace endpoint
    const crossRoleAttempt = await request(app)
      .get(`/api/v1/businesses/workspaces/${wsA.body.data.id}`)
      .set('Authorization', `Bearer ${investor.accessToken}`);
    expect(crossRoleAttempt.status).toBe(403);

    const violation = await SecurityEventModel.findOne({
      eventType: 'OWNERSHIP_VIOLATION',
      resourceType: 'BusinessWorkspace',
    });
    expect(violation).toBeTruthy();
  });

  it('prevents cross-investor data access and cross-user session revocation IDOR', async () => {
    const invA = await seedActiveUserAndLogin('investorA@lbi.test', 'INVESTOR');
    const invB = await seedActiveUserAndLogin('investorB@lbi.test', 'INVESTOR');

    const profA = await request(app)
      .put('/api/v1/investors/profile')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({
        displayName: 'Investor A Capital',
        investorType: 'ANGEL',
        preferredStates: ['Andhra Pradesh'],
        privateNotes: 'CONFIDENTIAL_INVESTOR_A_THESIS',
      });
    expect(profA.status).toBe(200);

    // Investor B attempting direct IDOR access to Investor A profile
    const idorProf = await request(app)
      .get(`/api/v1/investors/profiles/${profA.body.data.id}`)
      .set('Authorization', `Bearer ${invB.accessToken}`);
    expect(idorProf.status).toBe(403);
    expect(idorProf.body.code).toBe('FORBIDDEN_OWNERSHIP');
    expect(JSON.stringify(idorProf.body)).not.toContain('CONFIDENTIAL_INVESTOR_A_THESIS');

    // Investor B attempting to revoke Investor A's session by sessionId
    const idorSession = await request(app)
      .delete(`/api/v1/auth/sessions/${invA.sessionId}`)
      .set('Authorization', `Bearer ${invB.accessToken}`);
    expect(idorSession.status).toBe(403);
    expect(idorSession.body.code).toBe('FORBIDDEN_OWNERSHIP');
  });

  it('enforces brute-force account lockout, IP rate limiting, and NoSQL operator sanitization', async () => {
    await seedActiveUserAndLogin('lockout@lbi.test', 'CUSTOMER', 'CorrectPass#2026!');

    // NoSQL injection payload must be sanitized & rejected by validation
    const nosqlAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: '' }, password: { $gt: '' } });
    expect(nosqlAttempt.status).toBe(400);
    expect(nosqlAttempt.body.code).toBe('VALIDATION_ERROR');

    // 5 failed logins trigger account lockout (423 AUTH_ACCOUNT_LOCKED)
    for (let i = 0; i < 4; i += 1) {
      const fail = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'lockout@lbi.test', password: 'WrongPassword#1!' });
      expect(fail.status).toBe(401);
    }

    const fifthFail = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'lockout@lbi.test', password: 'WrongPassword#1!' });
    expect(fifthFail.status).toBe(423);
    expect(fifthFail.body.code).toBe('AUTH_ACCOUNT_LOCKED');

    // Separate app instance with strict auth rate limit (max 3) verifies HTTP 429
    const tightConfig = { ...dbCtx.config, RATE_LIMIT_AUTH_MAX: 3 };
    const tightApp = createApp({ config: tightConfig, emailAdapter });
    for (let i = 0; i < 3; i += 1) {
      await request(tightApp)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'ratelimit@lbi.test' });
    }
    const limited = await request(tightApp)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'ratelimit@lbi.test' });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('verifies MongoDB unique indexes and TTL expiration indexes exist in lbi_test', async () => {
    expect(mongoose.connection.db?.databaseName).toBe('lbi_test');

    const userIndexes = await UserModel.collection.indexes();
    expect(userIndexes.some((idx) => idx.key.email === 1 && idx.unique === true)).toBe(true);

    const sessionIndexes = await SessionModel.collection.indexes();
    expect(
      sessionIndexes.some((idx) => idx.key.currentRefreshTokenHash === 1 && idx.unique === true),
    ).toBe(true);
    expect(
      sessionIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    ).toBe(true);

    const revokedIndexes = await RevokedTokenModel.collection.indexes();
    expect(revokedIndexes.some((idx) => idx.key.tokenHash === 1 && idx.unique === true)).toBe(true);
    expect(
      revokedIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    ).toBe(true);

    const verifyIndexes = await EmailVerificationTokenModel.collection.indexes();
    expect(verifyIndexes.some((idx) => idx.key.tokenHash === 1 && idx.unique === true)).toBe(true);
    expect(
      verifyIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    ).toBe(true);

    const resetIndexes = await PasswordResetTokenModel.collection.indexes();
    expect(resetIndexes.some((idx) => idx.key.tokenHash === 1 && idx.unique === true)).toBe(true);
    expect(
      resetIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    ).toBe(true);
  });
});
