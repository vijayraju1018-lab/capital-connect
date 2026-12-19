import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { SecurityEventModel } from '../../src/modules/audit/securityEvent.model';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import { EmailVerificationTokenModel } from '../../src/modules/auth/emailVerificationToken.model';
import { PasswordResetTokenModel } from '../../src/modules/auth/passwordResetToken.model';
import { RevokedTokenModel } from '../../src/modules/auth/revokedToken.model';
import { SessionModel } from '../../src/modules/auth/session.model';
import { UserModel } from '../../src/modules/users/user.model';
import { sha256Hex } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

function extractCookie(setCookieHeader: string | string[] | undefined, name: string): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = cookies.find((c) => c.startsWith(`${name}=`));
  if (!match) return '';
  return match.split(';')[0] ?? '';
}

describe('Phase 1 Authentication Lifecycle & Token Security (Isolated lbi_test)', () => {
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

  async function registerAndVerify(email: string, password: string, role: string) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, fullName: 'Test User', password, role });
    expect(reg.status).toBe(201);

    const dispatched = emailAdapter.verificationEmails.find((e) => e.toEmail === email);
    expect(dispatched).toBeTruthy();

    const verify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: dispatched!.verificationToken });
    expect(verify.status).toBe(200);
    return {
      userId: reg.body.data.user.id as string,
      verificationToken: dispatched!.verificationToken,
    };
  }

  it('registers user, stores only hashed verification token, blocks unverified login, then verifies and logs in', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'owner1@lbi.test',
      fullName: 'Ramesh Industrial',
      password: 'StrongPassword#2026!',
      role: 'BUSINESS_OWNER',
    });

    expect(reg.status).toBe(201);
    expect(reg.body.data.user.status).toBe('PENDING_VERIFICATION');
    expect(reg.body.data.user.passwordHash).toBeUndefined();

    // Ensure raw token is NOT stored in MongoDB
    const sent = emailAdapter.verificationEmails[0]!;
    const dbToken = await EmailVerificationTokenModel.findOne({
      tokenHash: sha256Hex(sent.verificationToken),
    });
    expect(dbToken).toBeTruthy();
    expect(dbToken!.tokenHash).not.toBe(sent.verificationToken);

    // Login before email verification must be blocked
    const unverifiedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner1@lbi.test',
      password: 'StrongPassword#2026!',
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.code).toBe('AUTH_EMAIL_NOT_VERIFIED');

    // Verify email
    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: sent.verificationToken });
    expect(verifyRes.status).toBe(200);

    // Reusing verification token must fail
    const reuseVerify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: sent.verificationToken });
    expect(reuseVerify.status).toBe(401);

    // Login succeeds and sets HttpOnly refresh cookie
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'owner1@lbi.test',
      password: 'StrongPassword#2026!',
      deviceName: 'Chrome on Windows',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.accessToken).toBeTruthy();
    expect(loginRes.body.data.permissions).toContain('business:workspace:read:own');

    const rawSetCookie = loginRes.headers['set-cookie'] as unknown as string[];
    expect(
      rawSetCookie.some((c) => c.includes('lbi_refresh_token=') && c.includes('HttpOnly')),
    ).toBe(true);

    // Access protected /me
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('owner1@lbi.test');
  });

  it('rejects invalid credentials and prevents privilege escalation during registration', async () => {
    const escRes = await request(app).post('/api/v1/auth/register').send({
      email: 'attacker@lbi.test',
      fullName: 'Privilege Attacker',
      password: 'StrongPassword#2026!',
      role: 'SUPER_ADMIN',
    });
    expect(escRes.status).toBe(403);
    expect(escRes.body.code).toBe('FORBIDDEN_PRIVILEGE_ESCALATION');

    await registerAndVerify('cust1@lbi.test', 'StrongPassword#2026!', 'CUSTOMER');
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'cust1@lbi.test',
      password: 'WrongPassword#2026!',
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('rotates refresh tokens and revokes the entire token family on refresh-token reuse', async () => {
    await registerAndVerify('investor1@lbi.test', 'StrongPassword#2026!', 'INVESTOR');

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'investor1@lbi.test',
      password: 'StrongPassword#2026!',
    });
    const cookie1 = extractCookie(loginRes.headers['set-cookie'], 'lbi_refresh_token');
    expect(cookie1).toBeTruthy();

    // Legitimate rotation 1 -> 2
    const refresh1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', [cookie1]);
    expect(refresh1.status).toBe(200);
    const cookie2 = extractCookie(refresh1.headers['set-cookie'], 'lbi_refresh_token');
    expect(cookie2).toBeTruthy();
    expect(cookie2).not.toBe(cookie1);

    // Replay old rotated token cookie1 -> triggers REUSE DETECTION!
    const replayRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', [cookie1]);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.code).toBe('AUTH_REFRESH_REUSE_DETECTED');

    // Even the newer cookie2 in the same compromised family must now be rejected!
    const afterCompromise = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [cookie2]);
    expect(afterCompromise.status).toBe(401);

    // Access token from compromised session must also fail
    const meBlocked = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refresh1.body.data.accessToken}`);
    expect(meBlocked.status).toBe(401);

    const reuseEvent = await SecurityEventModel.findOne({ eventType: 'REFRESH_REUSE_DETECTED' });
    expect(reuseEvent).toBeTruthy();
  });

  it('supports session listing, logout, token revocation, and expired session rejection', async () => {
    await registerAndVerify('sessions@lbi.test', 'StrongPassword#2026!', 'BUSINESS_OWNER');

    const loginA = await request(app).post('/api/v1/auth/login').send({
      email: 'sessions@lbi.test',
      password: 'StrongPassword#2026!',
      deviceName: 'Laptop A',
    });
    const loginB = await request(app).post('/api/v1/auth/login').send({
      email: 'sessions@lbi.test',
      password: 'StrongPassword#2026!',
      deviceName: 'Phone B',
    });

    const listRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${loginA.body.data.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.sessions).toHaveLength(2);

    // Logout session A
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${loginA.body.data.accessToken}`);
    expect(logoutRes.status).toBe(200);

    // Session A token immediately fails; Session B remains active
    const meA = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginA.body.data.accessToken}`);
    expect(meA.status).toBe(401);

    const meB = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginB.body.data.accessToken}`);
    expect(meB.status).toBe(200);

    // Simulate expired session B in MongoDB
    await SessionModel.updateOne(
      { _id: loginB.body.data.sessionId },
      { $set: { expiresAt: new Date(Date.now() - 10_000) } },
    );

    const meExpired = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginB.body.data.accessToken}`);
    expect(meExpired.status).toBe(401);
    expect(meExpired.body.code).toBe('AUTH_SESSION_EXPIRED');

    const cookieB = extractCookie(loginB.headers['set-cookie'], 'lbi_refresh_token');
    const refreshExpired = await request(app).post('/api/v1/auth/refresh').set('Cookie', [cookieB]);
    expect(refreshExpired.status).toBe(401);
    expect(refreshExpired.body.code).toBe('AUTH_SESSION_EXPIRED');

    expect(await RevokedTokenModel.countDocuments({})).toBeGreaterThanOrEqual(1);
  });

  it('prevents email enumeration on forgot-password and revokes all sessions on password reset', async () => {
    await registerAndVerify('reset@lbi.test', 'OldPassword#2026!', 'INVESTOR');
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'reset@lbi.test',
      password: 'OldPassword#2026!',
    });

    const forgotKnown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset@lbi.test' });
    const forgotUnknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'does-not-exist@lbi.test' });

    expect(forgotKnown.status).toBe(200);
    expect(forgotUnknown.status).toBe(200);
    expect(forgotKnown.body.data.message).toBe(forgotUnknown.body.data.message);

    // Only hashed reset token stored in MongoDB
    const dispatched = emailAdapter.passwordResetEmails[0]!;
    expect(dispatched.toEmail).toBe('reset@lbi.test');
    const dbReset = await PasswordResetTokenModel.findOne({
      tokenHash: sha256Hex(dispatched.resetToken),
    });
    expect(dbReset).toBeTruthy();

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: dispatched.resetToken,
      newPassword: 'NewStrongPassword#2026!',
    });
    expect(resetRes.status).toBe(200);

    // Old access token must fail immediately after password reset
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(oldMe.status).toBe(401);

    // Old password rejected, new password succeeds
    const oldPwdLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'reset@lbi.test',
      password: 'OldPassword#2026!',
    });
    expect(oldPwdLogin.status).toBe(401);

    const newPwdLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'reset@lbi.test',
      password: 'NewStrongPassword#2026!',
    });
    expect(newPwdLogin.status).toBe(200);

    // Verify no raw secrets or passwords were stored in audit events
    const events = await SecurityEventModel.find({}).lean();
    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain('OldPassword#2026!');
    expect(serialized).not.toContain('NewStrongPassword#2026!');
    expect(serialized).not.toContain(dispatched.resetToken);

    const userDoc = await UserModel.findOne({ email: 'reset@lbi.test' }).lean();
    expect(userDoc?.tokenVersion).toBe(1);
  });
});
