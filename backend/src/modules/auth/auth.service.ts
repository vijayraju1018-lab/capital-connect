import crypto from 'node:crypto';
import type { AppEnv } from '../../config/env';
import { recordSecurityEvent } from '../audit/securityEvent.model';
import {
  getEffectivePermissions,
  type Permission,
  type Role,
  type SelfRegisterRole,
} from '../rbac/permissions';
import { UserModel, type UserDoc } from '../users/user.model';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/errors';
import {
  generateSecureToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../shared/security';
import type { EmailDeliveryAdapter } from './email.adapter';
import { EmailVerificationTokenModel } from './emailVerificationToken.model';
import { PasswordResetTokenModel } from './passwordResetToken.model';
import { RevokedTokenModel } from './revokedToken.model';
import { SessionModel, type SessionDoc } from './session.model';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from './token.service';

export interface RequestMeta {
  ipAddress: string;
  userAgent: string;
  deviceName?: string;
  requestId?: string;
}

export interface SafeUserView {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  customPermissions?: Permission[];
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
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('DummyTimingEqualization#2026!');
  }
  return dummyHashPromise;
}

export class AuthService {
  constructor(
    private readonly config: AppEnv,
    private readonly emailAdapter: EmailDeliveryAdapter,
  ) {}

  async register(
    input: { email: string; fullName: string; password: string; role: SelfRegisterRole },
    meta: RequestMeta,
  ): Promise<{ user: SafeUserView; message: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await UserModel.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      throw new ConflictError(
        'AUTH_EMAIL_ALREADY_REGISTERED',
        'An account with this email already exists',
      );
    }

    const passwordHash = await hashPassword(input.password);
    const user = await UserModel.create({
      email: normalizedEmail,
      fullName: input.fullName.trim(),
      passwordHash,
      role: input.role,
      status: 'PENDING_VERIFICATION',
      emailVerified: false,
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + this.config.EMAIL_VERIFY_TTL_MINUTES * 60 * 1000);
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

    await recordSecurityEvent({
      eventType: 'REGISTER',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { role: user.role },
    });

    return {
      user: toSafeUserView(user),
      message:
        'Registration successful. Please verify your email address to activate your account.',
    };
  }

  async verifyEmail(rawToken: string, meta: RequestMeta): Promise<{ message: string }> {
    const tokenHash = sha256Hex(rawToken.trim());
    const record = await EmailVerificationTokenModel.findOne({ tokenHash });

    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError(
        'AUTH_VERIFICATION_TOKEN_INVALID',
        'Email verification token is invalid or has expired',
      );
    }

    const user = await UserModel.findById(record.userId);
    if (!user) {
      throw new NotFoundError('Account not found', 'AUTH_USER_NOT_FOUND');
    }

    record.usedAt = new Date();
    await record.save();

    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    if (user.status === 'PENDING_VERIFICATION') {
      user.status = 'ACTIVE';
    }
    await user.save();

    await recordSecurityEvent({
      eventType: 'EMAIL_VERIFIED',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { message: 'Email verified successfully. You may now sign in.' };
  }

  async resendVerification(email: string, meta: RequestMeta): Promise<{ message: string }> {
    const genericMessage =
      'If an unverified account exists for this email, a new verification link has been sent.';
    const normalizedEmail = email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail });

    if (!user || user.emailVerified || user.status !== 'PENDING_VERIFICATION') {
      return { message: genericMessage };
    }

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + this.config.EMAIL_VERIFY_TTL_MINUTES * 60 * 1000);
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

    await recordSecurityEvent({
      eventType: 'REGISTER',
      outcome: 'SUCCESS',
      userId: user._id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { action: 'resend_verification' },
    });

    return { message: genericMessage };
  }

  async login(
    input: { email: string; password: string; deviceName?: string },
    meta: RequestMeta,
  ): Promise<{
    user: SafeUserView;
    permissions: readonly Permission[];
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
    expiresInMs: number;
    sessionId: string;
  }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail }).select('+passwordHash');

    if (!user) {
      await verifyPassword(input.password, await getDummyHash());
      await recordSecurityEvent({
        eventType: 'LOGIN_FAILED',
        outcome: 'FAILURE',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedError('AUTH_INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.status === 'PENDING_VERIFICATION' || !user.emailVerified) {
      await recordSecurityEvent({
        eventType: 'LOGIN_FAILED',
        outcome: 'BLOCKED',
        userId: user._id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'email_not_verified' },
      });
      throw new ForbiddenError(
        'AUTH_EMAIL_NOT_VERIFIED',
        'Please verify your email address before signing in',
      );
    }

    if (user.status === 'LOCKED') {
      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        await recordSecurityEvent({
          eventType: 'LOGIN_LOCKED',
          outcome: 'BLOCKED',
          userId: user._id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
        throw new AppError(
          423,
          'AUTH_ACCOUNT_LOCKED',
          'Account is temporarily locked due to repeated failed sign-in attempts',
        );
      }
      user.status = 'ACTIVE';
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
    }

    if (user.status !== 'ACTIVE') {
      await recordSecurityEvent({
        eventType: 'LOGIN_FAILED',
        outcome: 'BLOCKED',
        userId: user._id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: `status_${user.status}` },
      });
      throw new ForbiddenError(
        `AUTH_ACCOUNT_${user.status}`,
        `Account cannot sign in (status: ${user.status})`,
      );
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= this.config.LOGIN_MAX_ATTEMPTS) {
        user.status = 'LOCKED';
        user.lockedUntil = new Date(Date.now() + this.config.LOGIN_LOCKOUT_MINUTES * 60 * 1000);
        await user.save();

        await recordSecurityEvent({
          eventType: 'LOGIN_LOCKED',
          outcome: 'BLOCKED',
          userId: user._id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { failedAttempts: user.failedLoginAttempts },
        });
        throw new AppError(
          423,
          'AUTH_ACCOUNT_LOCKED',
          'Account is temporarily locked due to repeated failed sign-in attempts',
        );
      }

      await user.save();
      await recordSecurityEvent({
        eventType: 'LOGIN_FAILED',
        outcome: 'FAILURE',
        userId: user._id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { failedAttempts: user.failedLoginAttempts },
      });
      throw new UnauthorizedError('AUTH_INVALID_CREDENTIALS', 'Invalid email or password');
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.lastLoginAt = new Date();
    user.lastLoginIp = meta.ipAddress;
    await user.save();

    const tokenFamilyId = crypto.randomUUID();
    const sessionPlaceholderId = new SessionModel()._id;
    const refreshIssued = signRefreshToken(
      {
        sub: user._id.toString(),
        sid: sessionPlaceholderId.toString(),
        fid: tokenFamilyId,
        tv: user.tokenVersion,
      },
      this.config,
    );

    const session = await SessionModel.create({
      _id: sessionPlaceholderId,
      userId: user._id,
      tokenFamilyId,
      currentRefreshTokenHash: sha256Hex(refreshIssued.token),
      previousRefreshTokenHashes: [],
      deviceName: input.deviceName?.trim() || meta.deviceName || 'Web Client',
      userAgent: meta.userAgent.slice(0, 512),
      ipAddress: meta.ipAddress.slice(0, 64),
      status: 'ACTIVE',
      lastUsedAt: new Date(),
      expiresAt: refreshIssued.expiresAt,
    });

    const accessIssued = signAccessToken(
      {
        sub: user._id.toString(),
        role: user.role,
        sid: session._id.toString(),
        tv: user.tokenVersion,
      },
      this.config,
    );

    await recordSecurityEvent({
      eventType: 'LOGIN_SUCCESS',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { sessionId: session._id.toString(), deviceName: session.deviceName },
    });

    return {
      user: toSafeUserView(user),
      permissions: getEffectivePermissions(user.role, user.customPermissions),
      accessToken: accessIssued.token,
      refreshToken: refreshIssued.token,
      refreshExpiresAt: refreshIssued.expiresAt,
      expiresInMs: accessIssued.expiresInMs,
      sessionId: session._id.toString(),
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: RequestMeta,
  ): Promise<{
    user: SafeUserView;
    permissions: readonly Permission[];
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
    expiresInMs: number;
    sessionId: string;
  }> {
    const claims = verifyRefreshToken(rawRefreshToken, this.config);
    const presentedHash = sha256Hex(rawRefreshToken);

    const session = await SessionModel.findById(claims.sid);
    if (!session) {
      throw new UnauthorizedError('AUTH_SESSION_NOT_FOUND', 'Session does not exist');
    }

    const isReuseAttempt =
      session.previousRefreshTokenHashes.includes(presentedHash) ||
      (session.currentRefreshTokenHash !== presentedHash &&
        Boolean(await RevokedTokenModel.exists({ tokenHash: presentedHash })));

    if (isReuseAttempt || session.status === 'COMPROMISED') {
      const now = new Date();
      await SessionModel.updateMany(
        { tokenFamilyId: session.tokenFamilyId },
        {
          $set: {
            status: 'COMPROMISED',
            revokedAt: now,
            revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED',
          },
        },
      );

      await RevokedTokenModel.updateOne(
        { tokenHash: session.currentRefreshTokenHash },
        {
          $setOnInsert: {
            tokenHash: session.currentRefreshTokenHash,
            tokenType: 'refresh',
            userId: session.userId,
            sessionId: session._id,
            tokenFamilyId: session.tokenFamilyId,
            reason: 'REUSE_DETECTED',
            revokedAt: now,
            expiresAt: session.expiresAt,
          },
        },
        { upsert: true },
      );

      await recordSecurityEvent({
        eventType: 'REFRESH_REUSE_DETECTED',
        outcome: 'BLOCKED',
        userId: session.userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { tokenFamilyId: session.tokenFamilyId, sessionId: session._id.toString() },
      });

      throw new UnauthorizedError(
        'AUTH_REFRESH_REUSE_DETECTED',
        'Refresh token reuse detected. Session family has been revoked.',
      );
    }

    if (session.status !== 'ACTIVE' || session.currentRefreshTokenHash !== presentedHash) {
      throw new UnauthorizedError('AUTH_TOKEN_REVOKED', 'Refresh token has been revoked');
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      session.status = 'EXPIRED';
      await session.save();
      throw new UnauthorizedError('AUTH_SESSION_EXPIRED', 'Session has expired');
    }

    const user = await UserModel.findById(session.userId);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) {
      session.status = 'REVOKED';
      session.revokedAt = new Date();
      session.revokedReason = 'ACCOUNT_INACTIVE_OR_VERSION_MISMATCH';
      await session.save();
      throw new UnauthorizedError('AUTH_TOKEN_REVOKED', 'Account session is no longer valid');
    }

    // Rotate refresh token atomically
    const nextRefresh = signRefreshToken(
      {
        sub: user._id.toString(),
        sid: session._id.toString(),
        fid: session.tokenFamilyId,
        tv: user.tokenVersion,
      },
      this.config,
    );
    const nextHash = sha256Hex(nextRefresh.token);
    const now = new Date();

    await RevokedTokenModel.updateOne(
      { tokenHash: presentedHash },
      {
        $setOnInsert: {
          tokenHash: presentedHash,
          tokenType: 'refresh',
          userId: user._id,
          sessionId: session._id,
          tokenFamilyId: session.tokenFamilyId,
          reason: 'ROTATED',
          revokedAt: now,
          expiresAt: session.expiresAt,
        },
      },
      { upsert: true },
    );

    session.previousRefreshTokenHashes.push(presentedHash);
    if (session.previousRefreshTokenHashes.length > 20) {
      session.previousRefreshTokenHashes = session.previousRefreshTokenHashes.slice(-20);
    }
    session.currentRefreshTokenHash = nextHash;
    session.lastUsedAt = now;
    session.expiresAt = nextRefresh.expiresAt;
    await session.save();

    const nextAccess = signAccessToken(
      {
        sub: user._id.toString(),
        role: user.role,
        sid: session._id.toString(),
        tv: user.tokenVersion,
      },
      this.config,
    );

    await recordSecurityEvent({
      eventType: 'REFRESH_ROTATED',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { sessionId: session._id.toString() },
    });

    return {
      user: toSafeUserView(user),
      permissions: getEffectivePermissions(user.role, user.customPermissions),
      accessToken: nextAccess.token,
      refreshToken: nextRefresh.token,
      refreshExpiresAt: nextRefresh.expiresAt,
      expiresInMs: nextAccess.expiresInMs,
      sessionId: session._id.toString(),
    };
  }

  async logoutSession(
    userId: string,
    sessionId: string,
    meta: RequestMeta,
    reason: 'LOGOUT' | 'SESSION_REVOKED' = 'LOGOUT',
  ): Promise<void> {
    const session = await SessionModel.findById(sessionId);
    if (!session) {
      return;
    }

    if (session.userId.toString() !== userId) {
      throw new ForbiddenError('FORBIDDEN_OWNERSHIP', 'Cannot revoke another user session');
    }

    const now = new Date();
    session.status = 'REVOKED';
    session.revokedAt = now;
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
          revokedAt: now,
          expiresAt: session.expiresAt,
        },
      },
      { upsert: true },
    );

    await recordSecurityEvent({
      eventType: reason === 'LOGOUT' ? 'LOGOUT' : 'SESSION_REVOKED',
      outcome: 'SUCCESS',
      userId: session.userId,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { sessionId: session._id.toString() },
    });
  }

  async logoutAllSessions(userId: string, meta: RequestMeta): Promise<number> {
    const now = new Date();
    const activeSessions = await SessionModel.find({ userId, status: 'ACTIVE' });

    for (const session of activeSessions) {
      session.status = 'REVOKED';
      session.revokedAt = now;
      session.revokedReason = 'LOGOUT_ALL';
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
            reason: 'SESSION_REVOKED',
            revokedAt: now,
            expiresAt: session.expiresAt,
          },
        },
        { upsert: true },
      );
    }

    await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });

    await recordSecurityEvent({
      eventType: 'LOGOUT_ALL',
      outcome: 'SUCCESS',
      userId,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { revokedCount: activeSessions.length },
    });

    return activeSessions.length;
  }

  async listUserSessions(userId: string): Promise<
    Array<{
      id: string;
      deviceName: string;
      userAgent: string;
      ipAddress: string;
      status: SessionDoc['status'];
      lastUsedAt: string;
      expiresAt: string;
      createdAt: string;
    }>
  > {
    const sessions = await SessionModel.find({ userId }).sort({ lastUsedAt: -1 }).limit(50);
    return sessions.map((s) => ({
      id: s._id.toString(),
      deviceName: s.deviceName,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      status: s.status,
      lastUsedAt: s.lastUsedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async forgotPassword(email: string, meta: RequestMeta): Promise<{ message: string }> {
    const genericMessage =
      'If an account with that email exists, password reset instructions have been sent.';
    const normalizedEmail = email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail });

    if (!user || user.status === 'DELETED') {
      return { message: genericMessage };
    }

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + this.config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: sha256Hex(rawToken),
      requestedIp: meta.ipAddress,
      expiresAt,
    });

    await this.emailAdapter.sendPasswordResetEmail({
      toEmail: user.email,
      fullName: user.fullName,
      resetToken: rawToken,
      expiresAt,
    });

    await recordSecurityEvent({
      eventType: 'PASSWORD_RESET_REQUESTED',
      outcome: 'SUCCESS',
      userId: user._id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { message: genericMessage };
  }

  async resetPassword(
    input: { token: string; newPassword: string },
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const tokenHash = sha256Hex(input.token.trim());
    const record = await PasswordResetTokenModel.findOne({ tokenHash });

    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError(
        'AUTH_RESET_TOKEN_INVALID',
        'Password reset token is invalid or has expired',
      );
    }

    const user = await UserModel.findById(record.userId).select('+passwordHash');
    if (!user || user.status === 'DELETED') {
      throw new NotFoundError('Account not found', 'AUTH_USER_NOT_FOUND');
    }

    record.usedAt = new Date();
    await record.save();

    user.passwordHash = await hashPassword(input.newPassword);
    user.tokenVersion += 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    if (user.status === 'LOCKED') {
      user.status = 'ACTIVE';
    }
    await user.save();

    // Revoke all existing sessions immediately
    const now = new Date();
    const sessions = await SessionModel.find({ userId: user._id, status: 'ACTIVE' });
    for (const s of sessions) {
      s.status = 'REVOKED';
      s.revokedAt = now;
      s.revokedReason = 'PASSWORD_RESET';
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
            reason: 'PASSWORD_RESET',
            revokedAt: now,
            expiresAt: s.expiresAt,
          },
        },
        { upsert: true },
      );
    }

    await recordSecurityEvent({
      eventType: 'PASSWORD_RESET_COMPLETED',
      outcome: 'SUCCESS',
      userId: user._id,
      actorUserId: user._id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { message: 'Password updated successfully. All existing sessions have been revoked.' };
  }
}
