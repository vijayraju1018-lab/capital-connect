import crypto from 'node:crypto';
import { promisify } from 'node:util';

type NodeArgon2Fn = (
  algorithm: 'argon2id',
  parameters: {
    message: Buffer | string;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: (err: Error | null, derivedKey: Buffer) => void,
) => void;

const argon2Async = promisify((crypto as unknown as { argon2: NodeArgon2Fn }).argon2);

const ARGON2_TAG_LENGTH = 32;
const ARGON2_SALT_LENGTH = 16;

function getArgon2Params(): { memory: number; passes: number; parallelism: number } {
  // OWASP minimum for Argon2id is >= 19 MiB (t=2, p=1); production/dev uses 64 MiB (t=3, p=1)
  if (process.env.NODE_ENV === 'test') {
    return { memory: 19456, passes: 2, parallelism: 1 };
  }
  return { memory: 65536, passes: 3, parallelism: 1 };
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const { memory, passes, parallelism } = getArgon2Params();
  const nonce = crypto.randomBytes(ARGON2_SALT_LENGTH);
  const derived = await argon2Async('argon2id', {
    message: Buffer.from(plainPassword, 'utf8'),
    nonce,
    parallelism,
    tagLength: ARGON2_TAG_LENGTH,
    memory,
    passes,
  });

  const saltB64 = nonce.toString('base64').replace(/=+$/, '');
  const hashB64 = derived.toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${saltB64}$${hashB64}`;
}

export async function verifyPassword(plainPassword: string, phcHash: string): Promise<boolean> {
  const parts = phcHash.split('$');
  // Expected: ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', '<saltB64>', '<hashB64>']
  if (parts.length !== 6 || parts[1] !== 'argon2id' || parts[2] !== 'v=19') {
    return false;
  }

  const paramPart = parts[3] ?? '';
  const saltPart = parts[4] ?? '';
  const hashPart = parts[5] ?? '';

  const match = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(paramPart);
  if (!match) {
    return false;
  }

  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  const nonce = Buffer.from(saltPart, 'base64');
  const expected = Buffer.from(hashPart, 'base64');

  if (expected.length === 0 || nonce.length === 0) {
    return false;
  }

  const derived = await argon2Async('argon2id', {
    message: Buffer.from(plainPassword, 'utf8'),
    nonce,
    parallelism,
    tagLength: expected.length,
    memory,
    passes,
  });

  if (derived.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(derived, expected);
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sanitizeNoSqlValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNoSqlValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = sanitizeNoSqlValue(val);
    }
    return clean;
  }
  return value;
}

const SENSITIVE_KEY_PATTERN =
  /pass|secret|token|authorization|cookie|jwt|otp|credential|apikey|api_key/i;

export function redactSensitive(obj: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      safe[key] = '[REDACTED]';
    } else if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      safe[key] = redactSensitive(val as Record<string, unknown>);
    } else {
      safe[key] = val;
    }
  }
  return safe;
}
