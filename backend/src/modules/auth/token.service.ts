import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import type { AppEnv } from '../../config/env';
import type { Role } from '../rbac/permissions';
import { UnauthorizedError } from '../../shared/errors';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  sid: string;
  tv: number;
  jti: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  fid: string;
  tv: number;
  jti: string;
  type: 'refresh';
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Unsupported duration format: "${duration}"`);
  }
  const amount = Number(match[1]);
  const unit = match[2];
  switch (unit) {
    case 's':
      return amount * 1000;
    case 'm':
      return amount * 60 * 1000;
    case 'h':
      return amount * 60 * 60 * 1000;
    case 'd':
      return amount * 24 * 60 * 60 * 1000;
    default:
      throw new Error(`Unsupported duration unit: "${unit}"`);
  }
}

export function signAccessToken(
  input: Omit<AccessTokenPayload, 'jti' | 'type'>,
  config: AppEnv,
): { token: string; jti: string; expiresInMs: number } {
  const jti = crypto.randomUUID();
  const payload: AccessTokenPayload = {
    ...input,
    jti,
    type: 'access',
  };
  const expiresInMs = parseDurationToMs(config.JWT_ACCESS_TTL);
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: Math.floor(expiresInMs / 1000),
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  };
  const token = jwt.sign(payload, config.JWT_ACCESS_SECRET, options);
  return { token, jti, expiresInMs };
}

export function verifyAccessToken(token: string, config: AppEnv): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    }) as JwtPayload & Partial<AccessTokenPayload>;

    if (
      decoded.type !== 'access' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.tv !== 'number' ||
      typeof decoded.role !== 'string'
    ) {
      throw new UnauthorizedError('AUTH_INVALID_TOKEN', 'Invalid access token');
    }

    return {
      sub: decoded.sub,
      role: decoded.role as Role,
      sid: decoded.sid,
      tv: decoded.tv,
      jti: decoded.jti,
      type: 'access',
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError('AUTH_TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new UnauthorizedError('AUTH_INVALID_TOKEN', 'Invalid access token');
  }
}

export function signRefreshToken(
  input: Omit<RefreshTokenPayload, 'jti' | 'type'>,
  config: AppEnv,
): { token: string; jti: string; expiresAt: Date } {
  const jti = crypto.randomUUID();
  const payload: RefreshTokenPayload = {
    ...input,
    jti,
    type: 'refresh',
  };
  const expiresInMs = parseDurationToMs(config.JWT_REFRESH_TTL);
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: Math.floor(expiresInMs / 1000),
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  };
  const token = jwt.sign(payload, config.JWT_REFRESH_SECRET, options);
  return { token, jti, expiresAt: new Date(Date.now() + expiresInMs) };
}

export function verifyRefreshToken(token: string, config: AppEnv): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    }) as JwtPayload & Partial<RefreshTokenPayload>;

    if (
      decoded.type !== 'refresh' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.fid !== 'string' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.tv !== 'number'
    ) {
      throw new UnauthorizedError('AUTH_INVALID_REFRESH_TOKEN', 'Invalid refresh token');
    }

    return {
      sub: decoded.sub,
      sid: decoded.sid,
      fid: decoded.fid,
      tv: decoded.tv,
      jti: decoded.jti,
      type: 'refresh',
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError('AUTH_REFRESH_EXPIRED', 'Refresh token has expired');
    }
    throw new UnauthorizedError('AUTH_INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }
}
