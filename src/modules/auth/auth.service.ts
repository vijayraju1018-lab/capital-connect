import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../core/errors';
import { SharedAuthConfig } from './auth.config';
import {
  EmailVerificationTokenModel,
  PasswordResetTokenModel,
  RevokedTokenModel,
  SecurityEventModel,
  SessionModel,
  UserDoc,
  UserModel,
} from './auth.models';
import { getEffectivePermissions, Permission, Role, ROLES, SelfRegisterRole } from './permissions';

export interface EmailVerificationDispatch {
  toEmail: string;
  fullName: string;
  verificationToken: string;
  expiresAt: Date;
}

export interface PasswordResetDispatch {
  toEmail: string;
  fullName: string;
  resetToken: string;
  expiresAt: Date;
}

export interface AuthEmailAdapter {
  sendVerificationEmail(payload: EmailVerificationDispatch): Promise<void>;
  sendPasswordResetEmail(payload: PasswordResetDispatch): Promise<void>;
}

export class SafeNoopAuthEmailAdapter implements AuthEmailAdapter {
  async sendVerificationEmail(_payload: EmailVerificationDispatch): Promise<void> {
    // Never logs raw tokens or secrets
  }
  async sendPasswordResetEmail(_payload: PasswordResetDispatch): Promise<void> {
    // Never logs raw tokens or secrets
  }
}

export class InMemoryAuthEmailAdapter implements AuthEmailAdapter {
  readonly verificationEmails: EmailVerificationDispatch[] = [];
  readonly passwordResetEmails: PasswordResetDispatch[] = [];
  async sendVerificationEmail(payload: EmailVerificationDispatch): Promise<void> {
    this.verificationEmails.push(payload);
  }
  async sendPasswordResetEmail(payload: PasswordResetDispatch): Promise<void> {
    this.passwordResetEmails.push(payload);
  }
}

const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

type NodeArgon2Fn = (
  algorithm: 'argon2id',
  parameters: {
    message: Buffer;
    nonce: Buffer;
    memory: number;
    passes: number;
    parallelism: number;
    tagLength: number;
  },
  callback: (err: Error | null, derivedKey: Buffer) => void,
) => void;

const nodeArgon2 = (crypto as unknown as { argon2: NodeArgon2Fn }).argon2;

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    nodeArgon2(
      'argon2id',
      {
        message: Buffer.from(password, 'utf8'),
        nonce: salt,
        memory: ARGON2_MEMORY_KIB,
        passes: ARGON2_PASSES,
        parallelism: ARGON2_PARALLELISM,
        tagLength: ARGON2_TAG_LENGTH,
      },
      (err: Error | null, derivedKey: Buffer) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(
          `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString('base64')}$${derivedKey.toString('base64')}`,
        );
      },
    );
  });
}

export function verifyPassword(password: string, encoded: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = encoded.split('$');
    if (parts.length !== 6 || parts[1] !== 'argon2id') {
      resolve(false);
      return;
    }
    const params = Object.fromEntries(
      parts[3].split(',').map((kv) => {
        const [k, v] = kv.split('=');
        return [k, Number(v)];
      }),
    );
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    nodeArgon2(
      'argon2id',
      {
        message: Buffer.from(password, 'utf8'),
        nonce: salt,
        memory: params.m || ARGON2_MEMORY_KIB,
        passes: params.t || ARGON2_PASSES,
        parallelism: params.p || ARGON2_PARALLELISM,
        tagLength: expected.length,
      },
      (err: Error | null, derivedKey: Buffer) => {
        if (err || derivedKey.length !== expected.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(derivedKey, expected));
      },
    );
  });
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function parseDurationMs(ttl: string): number {
  const match = /^(\d+)([smhd])$/i.exec(ttl.trim());
  if (!match) return 15 * 60 * 1000;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 's') return amount * 1000;
  if (unit === 'm') return amount * 60 * 1000;
  if (unit === 'h') return amount * 3600 * 1000;
  return amount * 86400 * 1000;
}

export interface AccessTokenClaims {
  sub: string;
  role: Role;
  sid: string;
  tv: number;
  jti: string;
  type: 'access';
}

export interface RefreshTokenClaims {
  sub: string;
  sid: string;
  fam: string;
  tv: number;
  jti: string;
  type: 'refresh';
}

export function signAccessToken(
  input: Omit<AccessTokenClaims, 'jti' | 'type'>,
  config: SharedAuthConfig,
): { token: string; expiresInMs: number; jti: string } {
  const jti = crypto.randomUUID();
  const expiresInMs = parseDurationMs(config.jwtAccessTtl);
  const token = jwt.sign(
    { ...input, jti, type: 'access' },
    config.jwtAccessSecret,
    {
      algorithm: 'HS256',
      expiresIn: Math.floor(expiresInMs / 1000),
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    },
  );
  return { token, expiresInMs, jti };
}

export function signRefreshToken(
  input: Omit<RefreshTokenClaims, 'jti' | 'type'>,
  config: SharedAuthConfig,
): { token: string; expiresInMs: number; expiresAt: Date; jti: string } {
  const jti = crypto.randomUUID();
  const expiresInMs = parseDurationMs(config.jwtRefreshTtl);
  const expiresAt = new Date(Date.now() + expiresInMs);
  const token = jwt.sign(
    { ...input, jti, type: 'refresh' },
    config.jwtRefreshSecret,
    {
      algorithm: 'HS256',
      expiresIn: Math.floor(expiresInMs / 1000),
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    },
  );
  return { token, expiresInMs, expiresAt, jti };
}

export function verifyAccessToken(token: string, config: SharedAuthConfig): AccessTokenClaims {
  const decoded = jwt.verify(token, config.jwtAccessSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  }) as Partial<AccessTokenClaims> & { exp?: number; iat?: number };

  if (
    decoded.type !== 'access' ||
    typeof decoded.sub !== 'string' ||
    !decoded.sub ||
    typeof decoded.role !== 'string' ||
    !ROLES.includes(decoded.role as Role) ||
    typeof decoded.sid !== 'string' ||
    !decoded.sid ||
    !Number.isSafeInteger(decoded.tv) ||
    (decoded.tv ?? -1) < 0 ||
    typeof decoded.jti !== 'string' ||
    !decoded.jti ||
    !Number.isSafeInteger(decoded.iat) ||
    !Number.isSafeInteger(decoded.exp) ||
    (decoded.exp ?? 0) <= (decoded.iat ?? 0)
  ) {
    throw new UnauthorizedError('Invalid access token claims', 'INVALID_TOKEN');
  }
  return decoded as AccessTokenClaims;
}

export function verifyRefreshToken(token: string, config: SharedAuthConfig): RefreshTokenClaims {
  const decoded = jwt.verify(token, config.jwtRefreshSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  }) as Partial<RefreshTokenClaims> & { exp?: number; iat?: number };

  if (
    decoded.type !== 'refresh' ||
    typeof decoded.sub !== 'string' ||
    !decoded.sub ||
    typeof decoded.sid !== 'string' ||
    !decoded.sid ||
    typeof decoded.fam !== 'string' ||
    !decoded.fam ||
    !Number.isSafeInteger(decoded.tv) ||
    (decoded.tv ?? -1) < 0 ||
    typeof decoded.jti !== 'string' ||
    !decoded.jti ||
    !Number.isSafeInteger(decoded.iat) ||
    !Number.isSafeInteger(decoded.exp) ||
    (decoded.exp ?? 0) <= (decoded.iat ?? 0)
  ) {
    throw new UnauthorizedError('Invalid refresh token claims', 'INVALID_REFRESH_TOKEN');
  }
  return decoded as RefreshTokenClaims;
}

export interface SafeUserView {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  customPermissions: Permission[];
  status: UserDoc['status'];
  emailVerified: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export function toSafeUserView(user: UserDoc): SafeUserView {
  return {
    id: user._id.toString(),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    customPermissions: user.customPermissions ?? [],
    status: user.status,
    emailVerified: user.emailVerified,
    lastLoginAt: user.lastLoginAt?.toISOString(),
    createdAt: user.createdAt.toISOString(),
  };
}

let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('DummyTimingEqualization#2026!');
  return dummyHashPromise;
}

export interface AuthRequestMeta {
  ipAddress: string;
  userAgent: string;
  deviceName?: string;
  requestId?: string;
}

export class SharedAuthService {
  constructor(
    private readonly config: SharedAuthConfig,
    private readonly emailAdapter: AuthEmailAdapter,
  ) {}

  async register(
    input: { email: string; fullName: string; password: string; role: SelfRegisterRole },
    meta: AuthRequestMeta,
  ): Promise<{ user: SafeUserView; message: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await UserModel.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      throw new ConflictError(
        'An account with this email already exists',
        'AUTH_EMAIL_ALREADY_REGISTERED',
      );
    }

    const passwordHash = await hashPassword(input.password);
    const requiresEmailVerification = this.config.requireEmailVerification;
    const user = await UserModel.create({
      email: normalizedEmail,
      fullName: input.fullName.trim(),
      passwordHash,
      role: input.role,
      status: requiresEmailVerification ? 'PENDING_VERIFICATION' : 'ACTIVE',
      emailVerified: !requiresEmailVerification,
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });

    if (requiresEmailVerification) {
      const rawToken = generateSecureToken(32);
      const expiresAt = new Date(Date.now() + this.config.emailVerifyTtlMinutes * 60 * 1000);
      await EmailVerificationTokenModel.create({
        userId: user._id,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
      });

      await this.emailAdapter.sendVerificationEmail({
        toEmail: user.email,
        fullName: user.fullName,
        verificationToken: rawToken,
        expiresAt,
      });
    }

    await SecurityEventModel.create({
      eventType: 'REGISTER',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      user: toSafeUserView(user),
      message: requiresEmailVerification
        ? 'Account created. Please verify your email address before signing in.'
        : 'Account created successfully. You may now sign in.',
    };
  }

  async verifyEmail(rawToken: string, meta: AuthRequestMeta): Promise<{ message: string }> {
    const record = await EmailVerificationTokenModel.findOne({ tokenHash: sha256Hex(rawToken) });
    if (!record || record.consumedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestError(
        'Verification token is invalid or expired',
        'AUTH_INVALID_VERIFICATION_TOKEN',
      );
    }

    const user = await UserModel.findById(record.userId);
    if (!user) throw new NotFoundError('Account not found', 'USER_NOT_FOUND');

    record.consumedAt = new Date();
    await record.save();

    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    if (user.status === 'PENDING_VERIFICATION') user.status = 'ACTIVE';
    await user.save();

    await SecurityEventModel.create({
      eventType: 'EMAIL_VERIFIED',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return { message: 'Email verified successfully. You may now sign in.' };
  }

  async login(
    input: { email: string; password: string; deviceName?: string },
    meta: AuthRequestMeta,
  ): Promise<{
    user: SafeUserView;
    permissions: readonly Permission[];
    accessToken: string;
    refreshToken: string;
    expiresInMs: number;
    refreshExpiresInMs: number;
    sessionId: string;
  }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail }).select('+passwordHash');

    if (!user) {
      await verifyPassword(input.password, await getDummyHash());
      throw new UnauthorizedError('Invalid email or password', 'AUTH_INVALID_CREDENTIALS');
    }

    if (user.status === 'LOCKED' && user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new ForbiddenError('Account is temporarily locked', 'AUTH_ACCOUNT_LOCKED');
    }
    if (user.status === 'LOCKED' && (!user.lockedUntil || user.lockedUntil.getTime() <= Date.now())) {
      user.status = user.emailVerified ? 'ACTIVE' : 'PENDING_VERIFICATION';
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
      await user.save();
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= this.config.loginMaxAttempts) {
        user.status = 'LOCKED';
        user.lockedUntil = new Date(Date.now() + this.config.loginLockoutMinutes * 60 * 1000);
      }
      await user.save();
      await SecurityEventModel.create({
        eventType: 'LOGIN_FAILED',
        outcome: 'FAILURE',
        userId: user._id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
      });
      throw new UnauthorizedError('Invalid email or password', 'AUTH_INVALID_CREDENTIALS');
    }

    if (user.status === 'PENDING_VERIFICATION' || !user.emailVerified) {
      throw new ForbiddenError(
        'Please verify your email address before signing in',
        'AUTH_EMAIL_NOT_VERIFIED',
      );
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenError(`Account is ${user.status}`, `AUTH_ACCOUNT_${user.status}`);
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.lastLoginAt = new Date();
    user.lastLoginIp = meta.ipAddress;
    await user.save();

    const tokenFamilyId = crypto.randomUUID();
    const session = new SessionModel({
      userId: user._id,
      tokenFamilyId,
      currentRefreshTokenHash: 'pending',
      deviceName: input.deviceName ?? meta.deviceName ?? 'Web Browser',
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
      status: 'ACTIVE',
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + parseDurationMs(this.config.jwtRefreshTtl)),
    });

    const refresh = signRefreshToken(
      { sub: user._id.toString(), sid: session._id.toString(), fam: tokenFamilyId, tv: user.tokenVersion },
      this.config,
    );
    session.currentRefreshTokenHash = sha256Hex(refresh.token);
    session.expiresAt = refresh.expiresAt;
    await session.save();

    const access = signAccessToken(
      { sub: user._id.toString(), role: user.role, sid: session._id.toString(), tv: user.tokenVersion },
      this.config,
    );

    await SecurityEventModel.create({
      eventType: 'LOGIN_SUCCESS',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return {
      user: toSafeUserView(user),
      permissions: getEffectivePermissions(user.role, user.customPermissions),
      accessToken: access.token,
      refreshToken: refresh.token,
      expiresInMs: access.expiresInMs,
      refreshExpiresInMs: refresh.expiresInMs,
      sessionId: session._id.toString(),
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: AuthRequestMeta,
  ): Promise<{
    user: SafeUserView;
    permissions: readonly Permission[];
    accessToken: string;
    refreshToken: string;
    expiresInMs: number;
    refreshExpiresInMs: number;
    sessionId: string;
  }> {
    const claims = verifyRefreshToken(rawRefreshToken, this.config);
    const tokenHash = sha256Hex(rawRefreshToken);

    const revoked = await RevokedTokenModel.findOne({ tokenHash }).lean();
    if (revoked) {
      await SessionModel.updateMany(
        { tokenFamilyId: claims.fam, status: 'ACTIVE' },
        { $set: { status: 'COMPROMISED', revokedAt: new Date(), revokedReason: 'TOKEN_REUSE_DETECTED' } },
      );
      throw new UnauthorizedError('Refresh token reuse detected; session family revoked', 'AUTH_REFRESH_REUSE');
    }

    const session = await SessionModel.findById(claims.sid);
    if (!session || session.status !== 'ACTIVE' || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError('Session is expired or revoked', 'AUTH_SESSION_EXPIRED');
    }
    if (session.currentRefreshTokenHash !== tokenHash) {
      session.status = 'COMPROMISED';
      session.revokedAt = new Date();
      session.revokedReason = 'TOKEN_REUSE_DETECTED';
      await session.save();
      throw new UnauthorizedError('Refresh token reuse detected', 'AUTH_REFRESH_REUSE');
    }

    const user = await UserModel.findById(claims.sub);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) {
      throw new UnauthorizedError('Account session is no longer valid', 'AUTH_TOKEN_REVOKED');
    }

    await RevokedTokenModel.create({
      tokenHash,
      tokenType: 'refresh',
      userId: user._id,
      sessionId: session._id,
      tokenFamilyId: session.tokenFamilyId,
      reason: 'ROTATED',
      revokedAt: new Date(),
      expiresAt: session.expiresAt,
    });

    const nextRefresh = signRefreshToken(
      { sub: user._id.toString(), sid: session._id.toString(), fam: session.tokenFamilyId, tv: user.tokenVersion },
      this.config,
    );
    session.currentRefreshTokenHash = sha256Hex(nextRefresh.token);
    session.lastUsedAt = new Date();
    session.expiresAt = nextRefresh.expiresAt;
    session.ipAddress = meta.ipAddress;
    await session.save();

    const access = signAccessToken(
      { sub: user._id.toString(), role: user.role, sid: session._id.toString(), tv: user.tokenVersion },
      this.config,
    );

    return {
      user: toSafeUserView(user),
      permissions: getEffectivePermissions(user.role, user.customPermissions),
      accessToken: access.token,
      refreshToken: nextRefresh.token,
      expiresInMs: access.expiresInMs,
      refreshExpiresInMs: nextRefresh.expiresInMs,
      sessionId: session._id.toString(),
    };
  }

  async logoutSession(userId: string, sessionId: string, reason = 'USER_LOGOUT'): Promise<void> {
    const session = await SessionModel.findOne({ _id: sessionId, userId });
    if (!session || session.status !== 'ACTIVE') return;
    session.status = 'REVOKED';
    session.revokedAt = new Date();
    session.revokedReason = reason;
    await session.save();
    await RevokedTokenModel.updateOne(
      { tokenHash: session.currentRefreshTokenHash },
      {
        $setOnInsert: {
          tokenHash: session.currentRefreshTokenHash,
          tokenType: 'refresh',
          userId: session.userId,
          sessionId: session._id,
          tokenFamilyId: session.tokenFamilyId,
          reason,
          revokedAt: new Date(),
          expiresAt: session.expiresAt,
        },
      },
      { upsert: true },
    );
  }

  async revokeAllUserSessions(userId: string, reason: string): Promise<number> {
    const user = await UserModel.findById(userId);
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    user.tokenVersion += 1;
    await user.save();

    const sessions = await SessionModel.find({ userId: user._id, status: 'ACTIVE' });
    const now = new Date();
    for (const s of sessions) {
      s.status = 'REVOKED';
      s.revokedAt = now;
      s.revokedReason = reason;
      await s.save();
      await RevokedTokenModel.updateOne(
        { tokenHash: s.currentRefreshTokenHash },
        {
          $setOnInsert: {
            tokenHash: s.currentRefreshTokenHash,
            tokenType: 'refresh',
            userId: user._id,
            sessionId: s._id,
            tokenFamilyId: s.tokenFamilyId,
            reason,
            revokedAt: now,
            expiresAt: s.expiresAt,
          },
        },
        { upsert: true },
      );
    }
    return sessions.length;
  }

  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const genericMsg =
      'If an account with that email exists, password reset instructions have been sent.';
    const user = await UserModel.findOne({ email: email.trim().toLowerCase() });
    if (!user || user.status === 'DELETED' || user.status === 'DISABLED') {
      return { message: genericMsg };
    }
    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + this.config.passwordResetTtlMinutes * 60 * 1000);
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: sha256Hex(rawToken),
      expiresAt,
    });
    await this.emailAdapter.sendPasswordResetEmail({
      toEmail: user.email,
      fullName: user.fullName,
      resetToken: rawToken,
      expiresAt,
    });
    return { message: genericMsg };
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<{ message: string }> {
    const record = await PasswordResetTokenModel.findOne({ tokenHash: sha256Hex(rawToken) });
    if (!record || record.consumedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestError('Password reset token is invalid or expired', 'AUTH_INVALID_RESET_TOKEN');
    }
    const user = await UserModel.findById(record.userId);
    if (!user) throw new NotFoundError('Account not found', 'USER_NOT_FOUND');

    record.consumedAt = new Date();
    await record.save();
    user.passwordHash = await hashPassword(newPassword);
    await user.save();
    await this.revokeAllUserSessions(user._id.toString(), 'PASSWORD_RESET');
    return { message: 'Password updated successfully. Please sign in with your new password.' };
  }

  async resendVerification(email: string): Promise<{ message: string }> {
    const genericMsg =
      'If an unverified account exists for that email, a fresh verification link has been sent.';
    const user = await UserModel.findOne({ email: email.trim().toLowerCase() });
    if (!user || user.emailVerified || user.status !== 'PENDING_VERIFICATION') {
      return { message: genericMsg };
    }
    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + this.config.emailVerifyTtlMinutes * 60 * 1000);
    await EmailVerificationTokenModel.create({
      userId: user._id,
      tokenHash: sha256Hex(rawToken),
      expiresAt,
    });
    await this.emailAdapter.sendVerificationEmail({
      toEmail: user.email,
      fullName: user.fullName,
      verificationToken: rawToken,
      expiresAt,
    });
    return { message: genericMsg };
  }
}
