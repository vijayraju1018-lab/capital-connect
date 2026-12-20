import { env } from '../../config/env';

export interface SharedAuthConfig {
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtl: string;
  jwtRefreshTtl: string;
  jwtIssuer: string;
  jwtAudience: string;
  cookieSecure: boolean;
  cookieSameSite: 'lax' | 'strict' | 'none';
  requireEmailVerification: boolean;
  emailVerifyTtlMinutes: number;
  passwordResetTtlMinutes: number;
  loginMaxAttempts: number;
  loginLockoutMinutes: number;
  rateLimitWindowMs: number;
  rateLimitAuthMax: number;
}

export function loadSharedAuthConfig(overrides: Partial<SharedAuthConfig> = {}): SharedAuthConfig {
  const isProd = env.NODE_ENV === 'production';

  const jwtAccessSecret =
    overrides.jwtAccessSecret ??
    process.env.JWT_ACCESS_SECRET ??
    (isProd ? '' : 'lbi-local-dev-only-access-secret-not-for-prod-32chars');
  const jwtRefreshSecret =
    overrides.jwtRefreshSecret ??
    process.env.JWT_REFRESH_SECRET ??
    (isProd ? '' : 'lbi-local-dev-only-refresh-secret-not-for-prod-32chars');

  if (isProd && (jwtAccessSecret.length < 32 || jwtRefreshSecret.length < 32)) {
    throw new Error(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (min 32 chars) are required in production',
    );
  }
  if (isProd && jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production');
  }

  return {
    jwtAccessSecret,
    jwtRefreshSecret,
    jwtAccessTtl: overrides.jwtAccessTtl ?? process.env.JWT_ACCESS_TTL ?? '15m',
    jwtRefreshTtl: overrides.jwtRefreshTtl ?? process.env.JWT_REFRESH_TTL ?? '7d',
    jwtIssuer: overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? 'lbi-core-auth',
    jwtAudience: overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? 'lbi-platform',
    cookieSecure:
      overrides.cookieSecure ??
      (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd),
    cookieSameSite:
      overrides.cookieSameSite ??
      ((process.env.COOKIE_SAMESITE as 'lax' | 'strict' | 'none' | undefined) ?? 'lax'),
    requireEmailVerification:
      overrides.requireEmailVerification ??
      (process.env.REQUIRE_EMAIL_VERIFICATION !== undefined
        ? process.env.REQUIRE_EMAIL_VERIFICATION === 'true'
        : env.NODE_ENV === 'production' || env.NODE_ENV === 'test'),
    emailVerifyTtlMinutes:
      overrides.emailVerifyTtlMinutes ?? Number(process.env.EMAIL_VERIFY_TTL_MINUTES ?? 60),
    passwordResetTtlMinutes:
      overrides.passwordResetTtlMinutes ?? Number(process.env.PASSWORD_RESET_TTL_MINUTES ?? 30),
    loginMaxAttempts: overrides.loginMaxAttempts ?? Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
    loginLockoutMinutes:
      overrides.loginLockoutMinutes ?? Number(process.env.LOGIN_LOCKOUT_MINUTES ?? 15),
    rateLimitWindowMs:
      overrides.rateLimitWindowMs ?? Number(process.env.RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000),
    rateLimitAuthMax: overrides.rateLimitAuthMax ?? Number(process.env.RATE_LIMIT_AUTH_MAX ?? 25),
  };
}
