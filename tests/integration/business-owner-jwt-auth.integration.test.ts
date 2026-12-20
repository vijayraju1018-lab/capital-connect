import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegratedApp } from '../../src/app';
import { SessionModel, UserModel } from '../../src/modules/auth/auth.models';
import type { SharedAuthConfig } from '../../src/modules/auth/auth.config';
import { Role } from '../../src/modules/auth/permissions';
import { InMemoryAuthEmailAdapter, signAccessToken } from '../../src/modules/auth/auth.service';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const authConfig: SharedAuthConfig = {
  jwtAccessSecret: 'test-access-secret-value-with-more-than-32-characters',
  jwtRefreshSecret: 'test-refresh-secret-value-with-more-than-32-characters',
  jwtAccessTtl: '15m',
  jwtRefreshTtl: '7d',
  jwtIssuer: 'lbi-test-auth',
  jwtAudience: 'lbi-test-api',
  cookieSecure: false,
  cookieSameSite: 'lax',
  requireEmailVerification: true,
  emailVerifyTtlMinutes: 60,
  passwordResetTtlMinutes: 30,
  loginMaxAttempts: 5,
  loginLockoutMinutes: 15,
  rateLimitWindowMs: 60_000,
  rateLimitAuthMax: 100,
};

const emailAdapter = new InMemoryAuthEmailAdapter();

describe('JWT authentication for Business Owner APIs (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  const app = createIntegratedApp({
    routerOptions: { authConfig, authEmailAdapter: emailAdapter },
  });
  let ownerA: { userId: string; token: string };
  let ownerB: { userId: string; token: string };
  let investor: { userId: string; token: string };
  let businessAId: string;

  async function createIdentity(role: Role, suffix: string): Promise<{ userId: string; token: string }> {
    const user = await UserModel.create({
      email: `${suffix}@example.test`,
      fullName: `Test ${suffix}`,
      passwordHash: 'test-only-password-hash',
      role,
      customPermissions: [],
      status: 'ACTIVE',
      emailVerified: true,
      tokenVersion: 0,
    });
    const session = await SessionModel.create({
      userId: user._id,
      tokenFamilyId: new mongoose.Types.ObjectId().toString(),
      currentRefreshTokenHash: `test-refresh-hash-${suffix}`,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const token = signAccessToken(
      { sub: user._id.toString(), role, sid: session._id.toString(), tv: user.tokenVersion },
      authConfig,
    ).token;
    return { userId: user._id.toString(), token };
  }

  async function registerBusiness(token: string): Promise<string> {
    const response = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        businessName: 'JWT Test Business',
        description: 'Isolated business created for JWT integration tests.',
        businessType: 'manufacturing',
        industry: 'Manufacturing',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'proprietorship',
        address: {
          line1: '10 Test Industrial Road',
          city: 'Chennai',
          district: 'Chennai',
          state: 'Tamil Nadu',
          pinCode: '600001',
        },
        contact: {
          email: 'owner@example.test',
          phone: '+919999999999',
        },
      });
    expect(response.status).toBe(201);
    return response.body.data.business._id as string;
  }

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
    emailAdapter.verificationEmails.length = 0;
    emailAdapter.passwordResetEmails.length = 0;

    ownerA = await createIdentity('BUSINESS_OWNER', 'owner-a');
    ownerB = await createIdentity('BUSINESS_OWNER', 'owner-b');
    investor = await createIdentity('INVESTOR', 'investor');
    businessAId = await registerBusiness(ownerA.token);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('returns 401 for missing, invalid, expired, and non-expiring JWTs', async () => {
    const missing = await request(app).get('/api/v1/business-owner/businesses');
    expect(missing.status).toBe(401);

    const invalid = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?currency=INR`)
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.message).toBe('Invalid authentication token');

    const invalidSignature = jwt.sign(
      {
        sub: ownerA.userId,
        role: 'BUSINESS_OWNER',
        sid: new mongoose.Types.ObjectId().toString(),
        tv: 0,
        jti: 'wrong-signature-test-token',
        type: 'access',
      },
      'different-secret-with-sufficient-length',
      {
        algorithm: 'HS256',
        expiresIn: '5m',
        issuer: authConfig.jwtIssuer,
        audience: authConfig.jwtAudience,
      },
    );
    const invalidSignatureResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${invalidSignature}`);
    expect(invalidSignatureResponse.status).toBe(401);
    expect(invalidSignatureResponse.body.error.message).toBe('Invalid authentication token');

    const userId = new mongoose.Types.ObjectId().toString();
    const sessionId = new mongoose.Types.ObjectId().toString();
    const expired = jwt.sign(
      {
        sub: userId,
        role: 'BUSINESS_OWNER',
        sid: sessionId,
        tv: 0,
        jti: 'expired-test-token',
        type: 'access',
        exp: Math.floor(Date.now() / 1000) - 60,
      },
      authConfig.jwtAccessSecret,
      { algorithm: 'HS256', issuer: authConfig.jwtIssuer, audience: authConfig.jwtAudience },
    );
    const expiredResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${expired}`);
    expect(expiredResponse.status).toBe(401);

    const noExpiry = jwt.sign(
      {
        sub: ownerA.userId,
        role: 'BUSINESS_OWNER',
        sid: new mongoose.Types.ObjectId().toString(),
        tv: 0,
        jti: 'missing-exp-test-token',
        type: 'access',
      },
      authConfig.jwtAccessSecret,
      { algorithm: 'HS256', issuer: authConfig.jwtIssuer, audience: authConfig.jwtAudience },
    );
    const noExpiryResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${noExpiry}`);
    expect(noExpiryResponse.status).toBe(401);
    expect(noExpiryResponse.body.error.code).toBe('INVALID_TOKEN');
  });

  it('accepts a valid JWT and returns 403 when the authenticated role is not permitted', async () => {
    const ownBusinesses = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownBusinesses.status).toBe(200);

    const investorResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${investor.token}`);
    expect(investorResponse.status).toBe(403);
    expect(investorResponse.body.error.code).toBe('FORBIDDEN_ROLE');

    const staleRoleToken = signAccessToken(
      {
        sub: ownerA.userId,
        role: 'INVESTOR',
        sid: new mongoose.Types.ObjectId().toString(),
        tv: 0,
      },
      authConfig,
    ).token;
    const staleRoleResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${staleRoleToken}`);
    expect(staleRoleResponse.status).toBe(401);
    expect(staleRoleResponse.body.error.code).toBe('AUTH_TOKEN_REVOKED');
  });

  it('issues a JWT through the mounted registration, verification, and login routes', async () => {
    const credentials = {
      email: 'registered-owner@example.test',
      fullName: 'Registered Test Owner',
      password: 'LbiPhase12Secure!2026',
      role: 'BUSINESS_OWNER',
    };
    const registration = await request(app).post('/api/v1/auth/register').send(credentials);
    expect(registration.status).toBe(201);
    expect(emailAdapter.verificationEmails).toHaveLength(1);

    const verification = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: emailAdapter.verificationEmails[0].verificationToken });
    expect(verification.status).toBe(200);

    const login = await request(app).post('/api/v1/auth/login').send({
      email: credentials.email,
      password: credentials.password,
    });
    expect(login.status).toBe(200);
    expect(login.body.data.accessToken).toEqual(expect.any(String));

    const protectedResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    expect(protectedResponse.status).toBe(200);

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    expect(logout.status).toBe(200);

    const revokedResponse = await request(app)
      .get('/api/v1/business-owner/businesses')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    expect(revokedResponse.status).toBe(401);
  });

  it('protects financial and AI APIs and enforces business ownership', async () => {
    const financialPath = `/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation?financialYear=FY2026-27&currency=INR`;
    const aiPath = `/api/v1/business-owner/businesses/${businessAId}/ai/insights?financialYear=FY2026-27&currency=INR`;

    const unauthenticatedFinancial = await request(app).get(financialPath);
    expect(unauthenticatedFinancial.status).toBe(401);
    const unauthenticatedAi = await request(app).get(aiPath);
    expect(unauthenticatedAi.status).toBe(401);

    const ownFinancial = await request(app)
      .get(financialPath)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownFinancial.status).toBe(200);
    expect(ownFinancial.body.data.businessId).toBe(businessAId);

    const ownAi = await request(app)
      .get(aiPath)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownAi.status).toBe(200);

    const crossBusinessFinancial = await request(app)
      .get(financialPath)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossBusinessFinancial.status).toBe(403);

    const crossBusinessAi = await request(app)
      .get(aiPath)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossBusinessAi.status).toBe(403);
  });
});
